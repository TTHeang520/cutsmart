"""Yellow safety checks: each code just inside and just outside its limit."""
import unittest

from nutrition_rules import YELLOW_MESSAGES, assess_plan


def codes(goal="lose", weight=80, target=None, protein=None, fat=None, **plan):
    """Codes for a 200 cm person, so BMI is simply weight / 4."""
    custom = protein is not None or fat is not None
    clean = {
        "goal": goal, "lifts_weights": False, "current_weight_kg": weight,
        "height_cm": 200, "target_weight_kg": weight if target is None else target,
        "nutrition_mode": "custom" if custom else "guided",
        "custom_protein_g_per_kg": (1.6 if protein is None else protein) if custom else None,
        "custom_fat_percent": (25 if fat is None else fat) if custom else None,
    }
    result = {"target_calories": 2000, "protein_reference_weight_kg": weight,
              "daily_deficit": 0, "daily_surplus": 0, **plan}
    checks = assess_plan(clean, result)
    for check in checks:
        assert check == {"level": "yellow", "code": check["code"],
                         "message": YELLOW_MESSAGES[check["code"]]}, check
    return [check["code"] for check in checks]


class YellowCheckTest(unittest.TestCase):
    def test_all_green_returns_empty(self):
        self.assertEqual(codes(daily_deficit=500), [])
        self.assertEqual(codes(goal="maintain"), [])
        self.assertEqual(codes(goal="bulk", daily_surplus=250), [])
        self.assertEqual(codes(protein=1.6, fat=30), [])

    def test_protein_low(self):
        self.assertEqual(codes(protein=0.8), [])
        self.assertEqual(codes(protein=0.79), ["protein_low"])

    def test_protein_high(self):
        self.assertEqual(codes(protein=2.5), [])
        self.assertEqual(codes(protein=2.51), ["protein_high"])

    def test_fat_low(self):
        self.assertEqual(codes(fat=20), [])
        self.assertEqual(codes(fat=19.9), ["fat_low"])

    def test_fat_high(self):
        self.assertEqual(codes(fat=35), [])
        self.assertEqual(codes(fat=35.1), ["fat_high"])

    def test_carbs_very_low(self):
        # 2.4 g/kg and 35 % fat leave 140.05 of 1397 kcal, but only 139.4 of 1396 kcal.
        # The second is 34.85 g, which would pass if it were judged after rounding to 35 g.
        self.assertEqual(codes(protein=2.4, fat=35, target_calories=1397), [])
        self.assertEqual(codes(protein=2.4, fat=35, target_calories=1396), ["carbs_very_low"])

    def test_bulk_rate_fast(self):
        # 0.5 % of 80 kg is 0.4 kg a week, a 440 kcal daily surplus.
        self.assertEqual(codes(goal="bulk", daily_surplus=440), [])
        self.assertEqual(codes(goal="bulk", daily_surplus=441), ["bulk_rate_fast"])

    def test_target_bmi_high(self):
        # 119.9 kg is BMI 29.975, shown as 30.0.
        self.assertEqual(codes(goal="bulk", target=119.9), [])
        self.assertEqual(codes(goal="bulk", target=120), ["target_bmi_high"])
        self.assertEqual(codes(goal="lose", weight=130, target=124), [])

    def test_underweight(self):
        # 73.9 kg is BMI 18.475, shown as 18.5.
        for goal in ("maintain", "bulk"):
            with self.subTest(goal=goal):
                self.assertEqual(codes(goal=goal, target=74), [])
                self.assertEqual(codes(goal=goal, target=73.9), ["underweight"])

    def test_fast_loss(self):
        # 1 % of 80 kg is 0.8 kg a week, an 880 kcal daily deficit.
        self.assertEqual(codes(daily_deficit=880), [])
        self.assertEqual(codes(daily_deficit=881), ["fast_loss"])


if __name__ == "__main__":
    unittest.main()
