"""API and migration checks for goals, nutrition modes, preferences and progress."""
import sqlite3
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

from werkzeug.security import generate_password_hash

import database
from nutrition_rules import YELLOW_MESSAGES
from test_api_full import FullApiCase
from test_launch_fixes import PLAN_INPUT

# The v1.0.0 tables, as created by init_db() before the Phase 1 columns existed.
OLD_SCHEMA = """
CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL
);
CREATE TABLE plan_journeys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    initial_weight_kg REAL NOT NULL,
    target_weight_kg REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ended_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users (id)
);
CREATE TABLE user_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    journey_id INTEGER,
    age REAL NOT NULL,
    gender TEXT NOT NULL,
    height_cm REAL NOT NULL,
    current_weight_kg REAL NOT NULL,
    target_weight_kg REAL NOT NULL,
    daily_activity_level TEXT NOT NULL,
    strategy TEXT NOT NULL,
    desired_timeline_weeks REAL,
    current_bmi REAL NOT NULL,
    current_bmi_category TEXT NOT NULL,
    target_bmi REAL NOT NULL,
    target_bmi_category TEXT NOT NULL,
    bmr REAL NOT NULL,
    activity_multiplier REAL NOT NULL,
    maintenance_calories REAL NOT NULL,
    target_calories REAL NOT NULL,
    daily_deficit REAL NOT NULL,
    diet_deficit REAL NOT NULL,
    exercise_deficit REAL NOT NULL,
    estimated_weight_loss_kg_per_week REAL NOT NULL,
    recommended_timeline_weeks REAL NOT NULL,
    timeline_status TEXT NOT NULL,
    protein_g REAL NOT NULL,
    carbs_g REAL NOT NULL,
    fat_g REAL NOT NULL,
    alternative_plan TEXT,
    warning TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users (id),
    FOREIGN KEY (journey_id) REFERENCES plan_journeys (id)
);
"""

BULK_INPUT = {**PLAN_INPUT, "goal": "bulk", "current_weight_kg": 70, "target_weight_kg": 75}
CUSTOM = {"nutrition_mode": "custom", "custom_protein_g_per_kg": 1.6, "custom_fat_percent": 30}


def utc_day(offset):
    return (datetime.now(timezone.utc).date() + timedelta(days=offset)).isoformat()


class MigrationTest(FullApiCase):
    def test_migrates_old_database(self):
        with tempfile.TemporaryDirectory() as folder:
            before = database.DATABASE_NAME
            database.DATABASE_NAME = Path(folder) / "old.sqlite"
            try:
                self.check_old_database()
            finally:
                database.DATABASE_NAME = before

    def check_old_database(self):
        connection = sqlite3.connect(database.DATABASE_NAME)
        connection.executescript(OLD_SCHEMA)
        connection.execute("INSERT INTO users VALUES (1, 'old', 'old@example.com', ?)",
                           (generate_password_hash("test-password"),))
        connection.execute("INSERT INTO plan_journeys (user_id, initial_weight_kg, target_weight_kg) "
                           "VALUES (1, 80, 72)")
        connection.execute("""
            INSERT INTO user_plans VALUES (
                1, 1, 1, 30, 'male', 175, 80, 72, 'mostly_sitting', 'balanced', 20,
                26.1, 'overweight', 23.5, 'normal', 1749, 1.2, 2098, 1834, 440, 264, 176,
                0.4, 20, 'accepted', 96, 248, 51, 'null', NULL, '2026-11-01 08:00:00')
        """)
        connection.commit()
        connection.close()

        database.init_db()
        database.init_db()  # Runs on every start, so a second run must be harmless.
        self.api.init_auth(self.api.app)

        connection = database.get_db_connection()
        plan = dict(connection.execute("SELECT * FROM user_plans").fetchone())
        journey = dict(connection.execute("SELECT * FROM plan_journeys").fetchone())
        user = dict(connection.execute("SELECT * FROM users").fetchone())
        connection.close()
        self.assertEqual(user["track_macros"], 0)
        self.assertEqual(journey["goal"], "lose")
        self.assertEqual({key: plan[key] for key in (
            "goal", "lifts_weights", "body_fat_percent", "bmr_formula", "nutrition_mode",
            "custom_protein_g_per_kg", "custom_fat_percent", "daily_surplus",
            "estimated_weight_change_kg_per_week", "safety_checks", "target_calories")}, {
            "goal": "lose", "lifts_weights": 0, "body_fat_percent": None,
            "bmr_formula": "mifflin_st_jeor", "nutrition_mode": "guided",
            "custom_protein_g_per_kg": None, "custom_fat_percent": None, "daily_surplus": 0,
            "estimated_weight_change_kg_per_week": 0, "safety_checks": None, "target_calories": 1834})

        client = self.api.app.test_client()
        client.environ_base["HTTP_X_CUTSMART_REQUEST"] = "1"
        client.post("/api/login", json={"email": "old@example.com", "password": "test-password"})
        latest = client.get("/api/plans/latest/1").json["plan"]
        self.assertEqual(latest["goal"], "lose")
        self.assertEqual(latest["checks"], [])
        self.assertIs(latest["lifts_weights"], False)
        self.assertEqual(latest["target_calories"], 1834)


class GoalApiTest(FullApiCase):
    def plan(self, **changes):
        return self.client.post("/api/plan", json={**PLAN_INPUT, **changes})

    def save(self, inputs, **extra):
        return self.post("/api/plans/save", {"input_data": inputs, **extra})

    def latest(self):
        return self.client.get(f"/api/plans/latest/{self.user_id}").json["plan"]

    def assert_rejected(self, response, message):
        self.assertEqual(response.status_code, 400, response.json)
        self.assertEqual(response.json, {"success": False, "message": message})

    def test_maintain_ignores_target_and_timeline(self):
        inputs = {**PLAN_INPUT, "goal": "maintain", "target_weight_kg": 60,
                  "desired_timeline_weeks": 5, "strategy": "diet"}
        self.assertEqual(self.client.post("/api/plan", json=inputs).status_code, 200)
        response = self.save(inputs, mode="new")
        self.assertEqual(response.status_code, 200, response.json)
        for plan in (response.json["plan"], self.latest()):
            self.assertEqual(plan["target_weight_kg"], plan["current_weight_kg"])
            self.assertIsNone(plan["desired_timeline_weeks"])
            self.assertEqual(plan["strategy"], "balanced")
            self.assertEqual(plan["goal"], "maintain")

    def test_maintain_ignores_unusable_leftovers_and_missing_fields(self):
        leftovers = self.plan(goal="maintain", target_weight_kg="abc",
                              desired_timeline_weeks=9999, strategy="nope")
        self.assertEqual(leftovers.status_code, 200, leftovers.json)
        inputs = {key: value for key, value in PLAN_INPUT.items()
                  if key not in ("target_weight_kg", "strategy", "desired_timeline_weeks")}
        response = self.client.post("/api/plan", json={**inputs, "goal": "maintain"})
        self.assertEqual(response.status_code, 200, response.json)

    def test_required_fields_follow_the_goal(self):
        self.assert_rejected(
            self.plan(strategy=None),
            "Age, gender, height, current weight, target weight, daily activity level, and strategy are required")
        self.assertEqual(self.plan(goal="bulk", target_weight_kg=85, strategy=None).status_code, 200)
        self.assert_rejected(
            self.plan(goal="bulk", target_weight_kg=None),
            "Age, gender, height, current weight, target weight, and daily activity level are required")
        self.assert_rejected(
            self.plan(goal="maintain", age=None),
            "Age, gender, height, current weight, and daily activity level are required")

    def test_bulk_requires_higher_target(self):
        for target in (72, 80):
            self.assert_rejected(
                self.plan(goal="bulk", target_weight_kg=target),
                "Target weight must be higher than current weight for a bulking plan")

    def test_invalid_new_fields(self):
        goal = "Invalid goal"
        lifts = "Lifts weights must be true or false"
        body_fat = "Body fat must be between 3 and 60 %"
        mode = "Invalid nutrition mode"
        protein = "Protein must be between 0.5 and 4 g per kg"
        fat = "Fat must be between 10 and 70 % of calories"
        cases = [
            ({"goal": "shred"}, goal), ({"goal": ["lose"]}, goal), ({"goal": True}, goal),
            ({"lifts_weights": "yes"}, lifts), ({"lifts_weights": 1}, lifts),
            ({"body_fat_percent": 2.9}, body_fat), ({"body_fat_percent": 60.1}, body_fat),
            ({"body_fat_percent": True}, body_fat), ({"body_fat_percent": "abc"}, body_fat),
            ({"body_fat_percent": "nan"}, body_fat), ({"body_fat_percent": 10 ** 400}, body_fat), ({"body_fat_percent": [20]}, body_fat),
            ({"nutrition_mode": "keto"}, mode), ({"nutrition_mode": {}}, mode),
            ({**CUSTOM, "custom_protein_g_per_kg": 0.4}, protein),
            ({**CUSTOM, "custom_protein_g_per_kg": 4.1}, protein),
            ({**CUSTOM, "custom_protein_g_per_kg": True}, protein),
            ({**CUSTOM, "custom_protein_g_per_kg": None}, protein),
            ({**CUSTOM, "custom_fat_percent": 9.9}, fat),
            ({**CUSTOM, "custom_fat_percent": 70.1}, fat),
            ({**CUSTOM, "custom_fat_percent": True}, fat),
            ({**CUSTOM, "custom_fat_percent": ""}, fat),
        ]
        for changes, message in cases:
            with self.subTest(changes=changes):
                self.assert_rejected(self.plan(**changes), message)

    def test_limits_are_inclusive_and_blank_optional_fields_are_ignored(self):
        for changes in ({"body_fat_percent": 3}, {"body_fat_percent": ""}, {"body_fat_percent": None},
                        {"goal": None, "lifts_weights": None, "nutrition_mode": None},
                        {**CUSTOM, "custom_protein_g_per_kg": 0.5, "custom_fat_percent": 70},
                        {**CUSTOM, "custom_protein_g_per_kg": 4, "custom_fat_percent": 10}):
            with self.subTest(changes=changes):
                response = self.plan(**changes)
                self.assertEqual(response.status_code, 200, response.json)

    def test_guided_mode_ignores_leftover_custom_macros(self):
        plan = self.plan(custom_protein_g_per_kg=99, custom_fat_percent=99).json["plan"]
        self.assertIsNone(plan["custom_protein_g_per_kg"])
        self.assertIsNone(plan["custom_fat_percent"])
        self.assertEqual(plan["checks"], [])

    def test_custom_macros_over_target(self):
        inputs = {**PLAN_INPUT, **CUSTOM, "custom_protein_g_per_kg": 4, "custom_fat_percent": 70}
        message = "Protein and fat add up to more than your daily calorie target. Lower one of them."
        self.assert_rejected(self.client.post("/api/plan", json=inputs), message)
        self.assert_rejected(self.save(inputs), message)

    def test_checks_returned_and_saved(self):
        inputs = {**PLAN_INPUT, **CUSTOM, "custom_protein_g_per_kg": 3.0, "lifts_weights": True}
        expected = [{"level": "yellow", "code": "protein_high",
                     "message": YELLOW_MESSAGES["protein_high"]}]
        self.assertEqual(self.client.post("/api/plan", json=inputs).json["plan"]["checks"], expected)
        saved = self.save(inputs).json
        self.assertEqual(saved["plan"]["checks"], expected)
        rows = self.client.get(
            f"/api/users/{self.user_id}/journeys/{saved['journey_id']}/plans").json["plans"]
        self.assertEqual(rows[1]["checks"], [])
        for plan in (self.latest(), rows[0]):
            self.assertEqual(plan["checks"], expected)
            self.assertNotIn("safety_checks", plan)
            self.assertIs(plan["lifts_weights"], True)
            self.assertEqual(plan["nutrition_mode"], "custom")
            self.assertEqual(plan["custom_protein_g_per_kg"], 3.0)
            self.assertEqual(plan["custom_fat_percent"], 30)
            self.assertEqual(plan["protein_reference_weight_kg"], 80)

    def test_latest_matches_the_saved_plan(self):
        inputs = {**BULK_INPUT, "body_fat_percent": 15, "desired_timeline_weeks": 5}
        saved = self.save(inputs, mode="new", plan_option="fastest_safe").json["plan"]
        latest = self.latest()
        self.assertEqual({key: latest[key] for key in saved}, saved)
        self.assertEqual(latest["timeline_status"], "fastest_safe")
        self.assertEqual(latest["bmr_formula"], "katch_mcardle")

    def test_plan_below_the_calorie_floor_is_refused(self):
        response = self.plan(goal="maintain", gender="female", age=80, height_cm=145,
                             current_weight_kg=40)
        self.assertEqual(response.status_code, 400)
        self.assertIn("minimum safe intake", response.json["message"])
        self.assertNotIn("deficit", response.json["message"])

    def test_underweight_maintain_and_bulk_are_allowed_with_a_warning(self):
        # At 175 cm, 52 kg is BMI 17.0 and 55 kg is BMI 18.0.
        for changes in ({"goal": "maintain"}, {"goal": "bulk", "target_weight_kg": 55}):
            with self.subTest(changes=changes):
                response = self.plan(current_weight_kg=52, **changes)
                self.assertEqual(response.status_code, 200, response.json)
                self.assertIn("underweight", [c["code"] for c in response.json["plan"]["checks"]])
        healthy = self.plan(current_weight_kg=52, goal="bulk", target_weight_kg=58).json["plan"]
        self.assertNotIn("underweight", [c["code"] for c in healthy["checks"]])

    def test_bmi_thresholds_use_the_exact_bmi(self):
        # At 175 cm: 91.8 kg is BMI 29.976 (shown as 30.0), 56.6 kg is BMI 18.482 (shown as 18.5).
        lose = self.plan(current_weight_kg=91.8, target_weight_kg=80).json["plan"]
        self.assertEqual(lose["current_bmi"], 30.0)
        self.assertEqual(lose["protein_reference_weight_kg"], 91.8)
        self.assertEqual(lose["protein_g"], 110)
        bulk = self.plan(goal="bulk", current_weight_kg=88, target_weight_kg=91.8).json["plan"]
        self.assertNotIn("target_bmi_high", [c["code"] for c in bulk["checks"]])
        maintain = self.plan(goal="maintain", current_weight_kg=56.6).json["plan"]
        self.assertEqual(maintain["target_bmi"], 18.5)
        self.assertEqual([c["code"] for c in maintain["checks"]], ["underweight"])

    def test_update_with_new_goal_rejected(self):
        self.assert_rejected(
            self.save(BULK_INPUT, mode="update"),
            "Changing your goal starts a new journey. Choose Start new journey instead.")
        self.assertEqual(self.latest()["goal"], "lose")

    def test_new_journey_stores_goal(self):
        self.assertEqual(self.save(BULK_INPUT, mode="new").status_code, 200)
        journeys = self.client.get(f"/api/journeys/history/{self.user_id}").json["journeys"]
        self.assertEqual([journey["goal"] for journey in journeys], ["bulk", "lose"])
        self.assertEqual(self.save({**BULK_INPUT, "target_weight_kg": 76}).status_code, 200)
        # A request from the v1.0.0 frontend has no goal, so it counts as "lose".
        self.assertEqual(self.save(PLAN_INPUT).status_code, 400)


class PreferencesTest(FullApiCase):
    def test_preferences_round_trip(self):
        path = f"/api/users/{self.user_id}/preferences"
        off = {"success": True, "preferences": {"track_macros": False}}
        on = {"success": True, "preferences": {"track_macros": True}}
        self.assertEqual(self.client.get(path).json, off)
        self.assertEqual(self.put(path, {"track_macros": True}).json, on)
        self.assertEqual(self.client.get(path).json, on)
        for bad in ("true", 1, None):
            response = self.put(path, {"track_macros": bad})
            self.assertEqual(response.status_code, 400)
            self.assertEqual(response.json["message"], "Track macros must be true or false")
        self.assertEqual(self.put(path).status_code, 400)
        self.assertEqual(self.client.put(path, json=["x"]).status_code, 400)
        self.assertEqual(self.client.get(path).json, on)

        other, other_id = self.login("other@example.com")
        self.assertEqual(other.get(path).status_code, 403)
        self.assertEqual(self.put(path, {"track_macros": False}, client=other,
                                  user_id=other_id).status_code, 403)
        self.assertEqual(other.get(f"/api/users/{other_id}/preferences").json, off)


class ProgressRouteTest(FullApiCase):
    def path(self, user_id=None):
        return f"/api/progress/{user_id or self.user_id}"

    def start(self, inputs, days_ago):
        response = self.post("/api/plans/save", {
            "input_data": inputs, "mode": "new", "start_date": utc_day(-days_ago)})
        self.assertEqual(response.status_code, 200, response.json)

    def log(self, days_ago, weight):
        response = self.post("/api/weights", {"weight_kg": weight, "logged_date": utc_day(-days_ago)})
        self.assertEqual(response.status_code, 200, response.json)

    def test_progress_route(self):
        self.start(BULK_INPUT, 14)
        self.assertEqual(self.client.get(self.path()).json["progress"]["status"], "not_enough_data")
        self.log(0, 71)
        response = self.client.get(self.path())
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.json["success"])
        progress = response.json["progress"]
        self.assertEqual(progress["status"], "too_fast")
        self.assertEqual(progress["goal"], "bulk")
        self.assertEqual(progress["weekly_change_kg"], 0.5)

        other, other_id = self.login("other@example.com")
        self.assertEqual(other.get(self.path()).status_code, 403)
        missing = other.get(self.path(other_id))
        self.assertEqual(missing.status_code, 404)
        self.assertEqual(missing.json, {"success": False, "message": "No active journey"})

    def test_only_the_last_28_days_count(self):
        self.start(PLAN_INPUT, 60)
        self.log(29, 90)
        self.log(28, 80)
        self.log(0, 78)
        progress = self.client.get(self.path()).json["progress"]
        self.assertEqual(progress["weekly_change_kg"], -0.5)
        self.assertEqual(progress["status"], "on_track")


if __name__ == "__main__":
    unittest.main()
