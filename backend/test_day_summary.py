"""GET /api/days/<user_id>?date= : one day's totals and the plan that was in force that day."""
import unittest
from datetime import datetime, timedelta, timezone

import database
from test_api_full import FullApiCase
from test_launch_fixes import PLAN_INPUT

MAINTAIN_INPUT = {
    "goal": "maintain", "age": 30, "gender": "male", "height_cm": 175,
    "current_weight_kg": 78, "daily_activity_level": "mostly_sitting",
}


class DaySummaryTest(FullApiCase):
    def day(self, value, client=None, user_id=None):
        client = client or self.client
        return client.get(f"/api/days/{user_id or self.user_id}?date={value}")

    def set_plan_created(self, plan_id, created_at):
        connection = database.get_db_connection()
        connection.execute("UPDATE user_plans SET created_at = ? WHERE id = ?", (created_at, plan_id))
        connection.commit()
        connection.close()

    def plan_ids(self):
        connection = database.get_db_connection()
        rows = connection.execute("SELECT id FROM user_plans ORDER BY id").fetchall()
        connection.close()
        return [row["id"] for row in rows]

    def test_totals_for_one_day(self):
        self.add_food(calories=500, protein_g=30, carbs_g=50, fat_g=10)
        self.add_food(calories=250.5)  # logged without macros
        self.add_food(calories=100, protein_g=5)  # only some macros: still counted as missing
        self.add_food(calories=999, logged_date="2026-10-06")  # another day
        self.add_exercise(calories_burned=300, duration_minutes=40)
        self.post("/api/weights", {"weight_kg": 79.35, "logged_date": "2026-10-05"})

        body = self.day("2026-10-05").json
        self.assertTrue(body["success"])
        self.assertEqual(body["date"], "2026-10-05")
        self.assertEqual(body["eaten"], {
            "calories": 850.5, "protein_g": 35, "carbs_g": 50, "fat_g": 10,
            "entries": 3, "entries_without_macros": 2,
        })
        self.assertEqual(body["burned"], {"calories": 300, "minutes": 40, "entries": 1})
        self.assertEqual(body["weight_kg"], 79.35)
        self.assertFalse(body["track_macros"])

    def test_plan_in_force_for_back_dated_journey(self):
        # The journey starts 2026-10-01 but its plan was saved today: days since the start use it.
        latest = self.client.get(f"/api/plans/latest/{self.user_id}").json["plan"]
        plan = self.day("2026-10-05").json["plan"]
        self.assertEqual(plan["goal"], "lose")
        for key in ("target_calories", "maintenance_calories", "daily_deficit", "exercise_deficit",
                    "daily_surplus", "protein_g", "carbs_g", "fat_g"):
            self.assertEqual(plan[key], latest[key], key)

    def test_empty_day_has_zero_totals_and_no_weight(self):
        body = self.day("2026-10-07").json
        self.assertEqual(body["eaten"]["calories"], 0)
        self.assertEqual(body["eaten"]["entries"], 0)
        self.assertEqual(body["burned"]["calories"], 0)
        self.assertIsNone(body["weight_kg"])
        self.assertIsNotNone(body["plan"])

    def test_day_on_journey_start_shows_starting_weight(self):
        body = self.day("2026-10-01").json
        self.assertEqual(body["weight_kg"], PLAN_INPUT["current_weight_kg"])

    def test_day_before_any_journey_has_no_plan(self):
        body = self.day("2026-09-30").json
        self.assertIsNone(body["plan"])
        self.assertIsNone(body["weight_kg"])

    def test_plan_update_applies_from_its_save_date(self):
        first = self.plan_ids()[0]
        self.set_plan_created(first, "2026-10-01 02:00:00")
        self.save_plan({**PLAN_INPUT, "daily_activity_level": "on_feet_often"}, mode="update")
        second = self.plan_ids()[-1]
        self.set_plan_created(second, "2026-10-10 09:00:00")

        old = self.day("2026-10-09").json["plan"]["target_calories"]
        new = self.day("2026-10-10").json["plan"]["target_calories"]
        self.assertGreater(new, old)
        self.assertEqual(self.day("2026-10-30").json["plan"]["target_calories"], new)

    def test_new_journey_keeps_old_days_on_old_plan(self):
        self.add_food(calories=400)  # 2026-10-05, first journey
        self.save_plan(MAINTAIN_INPUT, mode="new", start_date="2026-11-01")

        old_day = self.day("2026-10-05").json
        self.assertEqual(old_day["plan"]["goal"], "lose")
        self.assertEqual(old_day["eaten"]["calories"], 400)  # archived journey's logs still count
        new_day = self.day("2026-11-02").json
        self.assertEqual(new_day["plan"]["goal"], "maintain")
        self.assertEqual(new_day["plan"]["daily_deficit"], 0)
        self.assertEqual(self.day("2026-11-01").json["weight_kg"], 78)

    def test_track_macros_follows_preference(self):
        self.put(f"/api/users/{self.user_id}/preferences", {"track_macros": True})
        self.assertTrue(self.day("2026-10-05").json["track_macros"])

    def test_other_users_day_is_refused(self):
        other, other_id = self.login("other@example.com")
        self.assertEqual(self.day("2026-10-05", client=other).status_code, 403)
        self.assertEqual(self.day("2026-10-05", client=other, user_id=other_id).json["plan"], None)

    def test_date_must_be_valid_and_not_after_tomorrow(self):
        tomorrow = datetime.now(timezone.utc).date() + timedelta(days=1)
        self.assertEqual(self.day(tomorrow.isoformat()).status_code, 200)
        for value in ((tomorrow + timedelta(days=1)).isoformat(), "2026-13-01", "2026-1-5", "today", ""):
            response = self.day(value)
            self.assertEqual(response.status_code, 400, value)
            self.assertFalse(response.json["success"])
        self.assertEqual(self.client.get(f"/api/days/{self.user_id}").status_code, 400)


if __name__ == "__main__":
    unittest.main()
