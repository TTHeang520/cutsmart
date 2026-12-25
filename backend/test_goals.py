"""Planner goals (lose / maintain / bulk), BMR formulas and macro rules."""
import unittest

from nutrition_rules import assess_plan
from planner import generate_plan, guided_protein_g_per_kg, protein_reference_weight_kg
from test_launch_fixes import PLAN_INPUT

# Output of the v1.0.0 planner for PLAN_INPUT. These numbers must not move.
LEGACY_PLAN = {
    "current_bmi": 26.1, "current_bmi_category": "overweight",
    "target_bmi": 23.5, "target_bmi_category": "normal",
    "bmr": 1749, "activity_multiplier": 1.2, "maintenance_calories": 2098,
    "target_calories": 1834, "daily_deficit": 440, "diet_deficit": 264,
    "exercise_deficit": 176, "estimated_weight_loss_kg_per_week": 0.4,
    "desired_timeline_weeks": 20, "recommended_timeline_weeks": 20,
    "timeline_status": "accepted", "protein_g": 96, "carbs_g": 248, "fat_g": 51,
    "strategy": "balanced", "daily_activity_level": "mostly_sitting",
    "alternative_plan": None, "warning": None,
}
# The same input with a 2-week timeline, which v1.0.0 adjusts.
LEGACY_ADJUSTED_PLAN = {
    **LEGACY_PLAN,
    "target_calories": 1798, "daily_deficit": 500, "diet_deficit": 300,
    "exercise_deficit": 200, "estimated_weight_loss_kg_per_week": 0.45,
    "desired_timeline_weeks": 2, "recommended_timeline_weeks": 18,
    "timeline_status": "adjusted", "carbs_g": 241, "fat_g": 50,
    "alternative_plan": {"plan_type": "fastest_safe", "daily_deficit": 598,
                         "recommended_timeline_weeks": 15},
    "warning": "Requested timeline is too fast. A steady plan was returned with a faster safe option.",
}

BULK_INPUT = {
    "age": 25, "gender": "male", "height_cm": 175, "current_weight_kg": 70,
    "target_weight_kg": 75, "daily_activity_level": "light_daily_movement",
    "goal": "bulk",
}


def make_plan(base=PLAN_INPUT, **changes):
    return generate_plan({**base, **changes})


class LoseGoalTest(unittest.TestCase):
    def test_legacy_request_unchanged(self):
        for inputs, expected in (
            (PLAN_INPUT, LEGACY_PLAN),
            ({**PLAN_INPUT, "desired_timeline_weeks": 2}, LEGACY_ADJUSTED_PLAN),
        ):
            with self.subTest(weeks=inputs["desired_timeline_weeks"]):
                plan = generate_plan(inputs)
                self.assertEqual({key: plan[key] for key in expected}, expected)
                self.assertEqual(plan["goal"], "lose")
                self.assertEqual(plan["daily_surplus"], 0)
                self.assertEqual(plan["bmr_formula"], "mifflin_st_jeor")
                self.assertIs(plan["lifts_weights"], False)
                self.assertEqual(plan["nutrition_mode"], "guided")
                self.assertIsNone(plan["body_fat_percent"])
                self.assertIsNone(plan["custom_protein_g_per_kg"])
                self.assertIsNone(plan["custom_fat_percent"])
                self.assertEqual(plan["estimated_weight_change_kg_per_week"],
                                 -expected["estimated_weight_loss_kg_per_week"])

    def test_unknown_goal_has_no_plan(self):
        self.assertIsNone(make_plan(goal="shred"))


class MaintainGoalTest(unittest.TestCase):
    def test_maintain_targets_maintenance(self):
        plan = make_plan(goal="maintain")
        self.assertEqual(plan["target_calories"], plan["maintenance_calories"])
        for key in ("daily_deficit", "diet_deficit", "exercise_deficit", "daily_surplus",
                    "estimated_weight_loss_kg_per_week", "estimated_weight_change_kg_per_week",
                    "recommended_timeline_weeks"):
            self.assertEqual(plan[key], 0, key)
        self.assertEqual(plan["timeline_status"], "not_applicable")
        self.assertIsNone(plan["desired_timeline_weeks"])
        self.assertIsNone(plan["alternative_plan"])
        self.assertEqual(plan["strategy"], "balanced")
        self.assertEqual(plan["target_bmi"], plan["current_bmi"])

    def test_maintain_works_without_target_or_strategy(self):
        inputs = {key: value for key, value in PLAN_INPUT.items()
                  if key not in ("target_weight_kg", "strategy", "desired_timeline_weeks")}
        self.assertIsNotNone(generate_plan({**inputs, "goal": "maintain"}))

    def test_maintain_has_no_faster_option(self):
        self.assertIsNone(make_plan(goal="maintain", plan_option="fastest_safe"))


class BulkGoalTest(unittest.TestCase):
    def test_bulk_steady_and_fastest(self):
        steady = make_plan(BULK_INPUT, desired_timeline_weeks=10)
        maintenance = steady["maintenance_calories"]
        fastest_surplus = min(500, round(0.20 * maintenance))
        weeks = round(5 * 7700 / fastest_surplus / 7)
        self.assertEqual(steady["daily_surplus"], round(0.10 * maintenance))
        self.assertEqual(steady["target_calories"], maintenance + steady["daily_surplus"])
        self.assertEqual(steady["timeline_status"], "adjusted")
        self.assertEqual(steady["alternative_plan"], {
            "plan_type": "fastest_safe", "daily_surplus": fastest_surplus,
            "recommended_timeline_weeks": weeks})
        self.assertEqual(steady["strategy"], "balanced")
        for key in ("daily_deficit", "diet_deficit", "exercise_deficit",
                    "estimated_weight_loss_kg_per_week"):
            self.assertEqual(steady[key], 0, key)

        fastest = make_plan(BULK_INPUT, desired_timeline_weeks=10, plan_option="fastest_safe")
        self.assertEqual(fastest["daily_surplus"], fastest_surplus)
        self.assertEqual(fastest["timeline_status"], "fastest_safe")
        self.assertEqual(fastest["recommended_timeline_weeks"], weeks)
        self.assertEqual(fastest["estimated_weight_change_kg_per_week"],
                         round(fastest_surplus * 7 / 7700, 2))

    def test_bulk_surplus_capped_at_500(self):
        inputs = {**BULK_INPUT, "height_cm": 195, "current_weight_kg": 105, "target_weight_kg": 115,
                  "daily_activity_level": "physical_daily_routine", "desired_timeline_weeks": 5}
        fastest = make_plan(inputs, plan_option="fastest_safe")
        self.assertGreater(fastest["maintenance_calories"], 2500)
        self.assertEqual(fastest["daily_surplus"], 500)

    def test_no_faster_option_when_steady_is_already_at_the_cap(self):
        # 10 % of a 5,000+ kcal maintenance reaches the 500 kcal cap by itself.
        inputs = {**BULK_INPUT, "height_cm": 240, "current_weight_kg": 250, "target_weight_kg": 270,
                  "daily_activity_level": "physical_daily_routine", "desired_timeline_weeks": 5}
        steady = generate_plan(inputs)
        self.assertGreater(steady["maintenance_calories"], 5000)
        self.assertEqual(steady["daily_surplus"], 500)
        self.assertEqual(steady["timeline_status"], "adjusted")
        self.assertIsNone(steady["alternative_plan"])
        self.assertIsNone(make_plan(inputs, plan_option="fastest_safe"))

    def test_bulk_timeline_accepted(self):
        plan = make_plan(BULK_INPUT, target_weight_kg=72, desired_timeline_weeks=10)
        self.assertEqual(plan["timeline_status"], "accepted")
        self.assertEqual(plan["daily_surplus"], round(2 * 7700 / 70))
        self.assertEqual(plan["recommended_timeline_weeks"], 10)
        self.assertIsNone(plan["alternative_plan"])

    def test_bulk_without_timeline(self):
        plan = generate_plan(BULK_INPUT)
        self.assertEqual(plan["timeline_status"], "not_provided")
        self.assertIsNone(make_plan(BULK_INPUT, plan_option="fastest_safe"))

    def test_tiny_gain_over_a_long_timeline_still_has_a_plan(self):
        # 0.1 kg in 520 weeks needs 0.2 kcal a day, which must not round to a zero surplus.
        plan = make_plan(BULK_INPUT, target_weight_kg=70.1, desired_timeline_weeks=520)
        self.assertEqual(plan["daily_surplus"], 1)


class CalorieFloorTest(unittest.TestCase):
    def test_maintain_and_bulk_never_go_below_the_floor(self):
        small = {"age": 80, "gender": "female", "height_cm": 145, "current_weight_kg": 40,
                 "target_weight_kg": 42, "daily_activity_level": "mostly_sitting"}
        self.assertIsNone(generate_plan({**small, "goal": "maintain"}))
        self.assertIsNone(generate_plan({**small, "goal": "bulk"}))


class MacroTest(unittest.TestCase):
    def test_guided_protein_table(self):
        table = {("lose", False): 1.2, ("lose", True): 1.6,
                 ("maintain", False): 1.2, ("maintain", True): 1.6,
                 ("bulk", False): 1.6, ("bulk", True): 1.8}
        for (goal, lifts), expected in table.items():
            with self.subTest(goal=goal, lifts=lifts):
                self.assertEqual(guided_protein_g_per_kg(goal, lifts), expected)
                plan = make_plan(goal=goal, lifts_weights=lifts,
                                 target_weight_kg=85 if goal == "bulk" else 72)
                self.assertEqual(plan["protein_g"], round(expected * 80))
                self.assertIs(plan["lifts_weights"], lifts)

    def test_protein_reference_weight_obese(self):
        obese = make_plan(height_cm=170, current_weight_kg=120, target_weight_kg=100)
        self.assertEqual(obese["protein_reference_weight_kg"], 72.25)
        self.assertEqual(obese["protein_g"], 87)
        self.assertEqual(protein_reference_weight_kg(70, 170), 70)

    def test_reference_weight_uses_the_exact_bmi(self):
        # At 200 cm, 119.9 kg is BMI 29.975: shown as 30.0, but still below 30.
        self.assertEqual(protein_reference_weight_kg(119.9, 200), 119.9)
        self.assertEqual(protein_reference_weight_kg(120, 200), 100)

    def test_custom_macros(self):
        plan = make_plan(nutrition_mode="custom", custom_protein_g_per_kg=2.0, custom_fat_percent=30)
        target = plan["target_calories"]
        self.assertEqual(target, LEGACY_PLAN["target_calories"])
        self.assertEqual(plan["protein_g"], round(2.0 * 80))
        self.assertEqual(plan["fat_g"], round(target * 0.30 / 9))
        self.assertEqual(plan["carbs_g"], round((target - 2.0 * 80 * 4 - target * 0.30) / 4))
        self.assertEqual(plan["custom_protein_g_per_kg"], 2.0)
        self.assertEqual(plan["custom_fat_percent"], 30)

    def test_custom_protein_uses_the_reference_weight(self):
        plan = make_plan(height_cm=170, current_weight_kg=120, target_weight_kg=100,
                         nutrition_mode="custom", custom_protein_g_per_kg=2.0, custom_fat_percent=30)
        self.assertEqual(plan["protein_g"], 144)

    def test_fat_high_boundary(self):
        for fat, expected in ((35, False), (36, True)):
            with self.subTest(fat=fat):
                inputs = {**PLAN_INPUT, "goal": "lose", "nutrition_mode": "custom",
                          "custom_protein_g_per_kg": 1.6, "custom_fat_percent": fat}
                codes = [check["code"] for check in assess_plan(inputs, generate_plan(inputs))]
                self.assertEqual("fat_high" in codes, expected)


class BmrFormulaTest(unittest.TestCase):
    def test_katch_mcardle(self):
        plan = make_plan(body_fat_percent=20)
        self.assertEqual(plan["bmr"], round(370 + 21.6 * 64))
        self.assertEqual(plan["bmr_formula"], "katch_mcardle")
        self.assertEqual(plan["body_fat_percent"], 20)


if __name__ == "__main__":
    unittest.main()
