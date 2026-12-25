"""Yellow safety checks: unusual plan choices that are saved, but with a warning.

Hard limits (calorie floor, maximum deficit, underweight targets, age) are not here:
planner.py and validate_plan_input() refuse those plans outright.
"""
from planner import CALORIES_PER_KG, GUIDED_FAT_PERCENT, exact_bmi, guided_protein_g_per_kg

YELLOW_MESSAGES = {
    "protein_low": "Protein is below 0.8 g per kg. Most adults need at least this much.",
    "protein_high": "Protein is above 2.5 g per kg. That is more than most people need.",
    "fat_low": "Fat is below 20 % of calories. Very low fat can affect hormones and vitamin absorption.",
    "fat_high": "Fat is above 35 % of calories, the top of the usual healthy range.",
    "carbs_very_low": "Carbs are very low. That's fine if you choose it, but training may feel harder.",
    "bulk_rate_fast": (
        "This pace is faster than a lean bulk (about 0.25–0.5 % of body weight a week). "
        "More of the gain may be fat."
    ),
    "target_bmi_high": "Your target weight is in the obese BMI range for your height.",
    "underweight": (
        "This plan keeps you in the underweight BMI range for your height. "
        "A health professional can help you choose a target."
    ),
    "fast_loss": "This pace is faster than 1 % of body weight a week. Check in with how you feel.",
}


def weekly_change_percent(daily_calories, weight_kg):
    """Weekly weight change, as % of body weight, from a daily deficit or surplus."""
    return daily_calories * 7 * 100 / (CALORIES_PER_KG * weight_kg)


def assess_plan(clean_input, plan_result):
    """Return the yellow checks for a validated input and the plan made from it."""
    goal = clean_input.get("goal", "lose")
    weight_kg = clean_input["current_weight_kg"]

    target_calories = plan_result["target_calories"]
    target_bmi = exact_bmi(clean_input["target_weight_kg"], clean_input["height_cm"])

    # Compare exact values with the limits, not the rounded grams and BMI shown to the user.
    if clean_input.get("nutrition_mode") == "custom":
        protein_g_per_kg = clean_input["custom_protein_g_per_kg"]
        fat_percent = clean_input["custom_fat_percent"]
    else:
        protein_g_per_kg = guided_protein_g_per_kg(goal, clean_input.get("lifts_weights", False))
        fat_percent = GUIDED_FAT_PERCENT

    protein_calories = protein_g_per_kg * plan_result["protein_reference_weight_kg"] * 4
    carb_calories = target_calories * (1 - fat_percent / 100) - protein_calories

    rules = [
        ("protein_low", protein_g_per_kg < 0.8),
        ("protein_high", protein_g_per_kg > 2.5),
        ("fat_low", fat_percent < 20),
        ("fat_high", fat_percent > 35),
        ("carbs_very_low", carb_calories < target_calories * 0.10),
        ("bulk_rate_fast", goal == "bulk"
            and weekly_change_percent(plan_result["daily_surplus"], weight_kg) > 0.5),
        ("target_bmi_high", goal == "bulk" and target_bmi >= 30),
        # Weight-loss targets this low are refused, so this only reaches maintain and bulk.
        ("underweight", target_bmi < 18.5),
        ("fast_loss", goal == "lose"
            and weekly_change_percent(plan_result["daily_deficit"], weight_kg) > 1),
    ]

    return [
        {"level": "yellow", "code": code, "message": YELLOW_MESSAGES[code]}
        for code, triggered in rules
        if triggered
    ]
