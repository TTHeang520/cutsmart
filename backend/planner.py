CALORIES_PER_KG = 7700
GOALS = ("lose", "maintain", "bulk")
MAX_DAILY_SURPLUS = 500
STEADY_SURPLUS_SHARE = 0.10
FASTEST_SURPLUS_SHARE = 0.20
GUIDED_FAT_PERCENT = 25

# Guided protein in g per kg of reference weight: (does not lift, lifts weights).
GUIDED_PROTEIN_G_PER_KG = {
    "lose": (1.2, 1.6),
    "maintain": (1.2, 1.6),
    "bulk": (1.6, 1.8),
}

def exact_bmi(weight_kg, height_cm):
    """Unrounded BMI, for comparing with a limit."""
    height_m = height_cm / 100
    return weight_kg / (height_m * height_m)

def calculate_bmi(weight_kg, height_cm):
    """BMI rounded for display."""
    return round(exact_bmi(weight_kg, height_cm), 1)

def get_bmi_category(bmi):
    if bmi < 18.5:
        return "underweight"
    elif bmi < 25:
        return "normal"
    elif bmi < 30:
        return "overweight"
    else:
        return "obese"
    
def calculate_bmr(gender, age, weight_kg, height_cm):
    if gender == "male":
        return 10 * weight_kg + 6.25 * height_cm - 5 * age + 5
    elif gender == "female":
        return 10 * weight_kg + 6.25 * height_cm - 5 * age - 161
    else:
        return None
    
def calculate_bmr_katch_mcardle(weight_kg, body_fat_percent):
    lean_weight_kg = weight_kg * (1 - body_fat_percent / 100)
    return 370 + 21.6 * lean_weight_kg

def get_safety_floor(gender):
    return {"female": 1200, "male": 1500}.get(gender)

def get_activity_multiplier(daily_activity_level):
    activity_multipliers = {
        "mostly_sitting": 1.2,
        "light_daily_movement": 1.3,
        "on_feet_often": 1.4,
        "physical_daily_routine": 1.5
    }
    return activity_multipliers.get(daily_activity_level)

def calculate_maintenance_calories(daily_activity_level, bmr):
    activity_multiplier = get_activity_multiplier(daily_activity_level)

    if activity_multiplier is None:
        return None

    return bmr * activity_multiplier

def calculate_daily_deficit(maintenance_calories, gender):
    default_deficit = 500

    if gender == "female":
        safety_floor = 1200
    elif gender == "male":
        safety_floor = 1500
    else:
        return None

    target_calories = maintenance_calories - default_deficit

    if target_calories < safety_floor:
        return maintenance_calories - safety_floor

    return default_deficit

def split_deficit_by_strategy(daily_deficit, strategy):
    if strategy == "diet":
        diet_deficit = daily_deficit * 0.8
        exercise_deficit = daily_deficit * 0.2
    elif strategy == "balanced":
        diet_deficit = daily_deficit * 0.6
        exercise_deficit = daily_deficit * 0.4
    elif strategy == "exercise":
        diet_deficit = daily_deficit * 0.4
        exercise_deficit = daily_deficit * 0.6
    else:
        return None

    return {
        "diet_deficit": round(diet_deficit),
        "exercise_deficit": round(exercise_deficit)
    }

def calculate_target_calories(maintenance_calories, diet_deficit):
    return round(maintenance_calories - diet_deficit)

def guided_protein_g_per_kg(goal, lifts_weights):
    not_lifting, lifting = GUIDED_PROTEIN_G_PER_KG[goal]
    return lifting if lifts_weights else not_lifting

def protein_reference_weight_kg(weight_kg, height_cm):
    """Weight used for g/kg protein: actual weight, or the BMI 25 weight from BMI 30 up."""
    if exact_bmi(weight_kg, height_cm) < 30:
        return weight_kg

    height_m = height_cm / 100
    return round(25 * height_m * height_m, 2)

def calculate_macros(target_calories, current_weight_kg, protein_g_per_kg=1.2, fat_percent=25):
    protein_g = current_weight_kg * protein_g_per_kg
    protein_calories = protein_g * 4

    fat_calories = target_calories * fat_percent / 100
    fat_g = fat_calories / 9

    remaining_calories = target_calories - protein_calories - fat_calories
    carbs_g = remaining_calories / 4

    return {
        "protein_g": round(protein_g),
        "carbs_g": round(carbs_g),
        "fat_g": round(fat_g)
    }

def calculate_recommended_timeline(current_weight_kg, target_weight_kg, daily_deficit):
    weight_to_lose_kg = current_weight_kg - target_weight_kg
    total_deficit_needed = weight_to_lose_kg * 7700
    recommended_timeline_days = total_deficit_needed / daily_deficit
    recommended_timeline_weeks = recommended_timeline_days / 7

    # A very small goal still takes some time; never show a 0-week timeline.
    return max(1, round(recommended_timeline_weeks))

def calculate_deficit_from_timeline(current_weight_kg, target_weight_kg, desired_timeline_weeks):
    weight_to_lose_kg = current_weight_kg - target_weight_kg
    total_deficit_needed = weight_to_lose_kg * 7700
    desired_timeline_days = desired_timeline_weeks * 7
    required_daily_deficit = total_deficit_needed / desired_timeline_days

    return round(required_daily_deficit)

def plan_deficit(data, maintenance_calories, plan_option):
    """Energy part of a weight-loss plan, or None when no safe deficit exists."""
    gender = data["gender"]
    current_weight_kg = data["current_weight_kg"]
    target_weight_kg = data["target_weight_kg"]
    desired_timeline_weeks = data.get("desired_timeline_weeks")

    safety_floor = get_safety_floor(gender)
    if safety_floor is None:
        return None

    daily_deficit = calculate_daily_deficit(maintenance_calories, gender)
    timeline_status = "not_provided"
    warning = None
    alternative_plan = None

    if desired_timeline_weeks is not None:
        required_daily_deficit = calculate_deficit_from_timeline(
            current_weight_kg,
            target_weight_kg,
            desired_timeline_weeks
        )

        max_safe_deficit = min(1000, maintenance_calories - safety_floor)

        if required_daily_deficit <= max_safe_deficit:
            daily_deficit = required_daily_deficit
            timeline_status = "accepted"
        else:
            timeline_status = "adjusted"
            warning = "Requested timeline is too fast. A steady plan was returned instead."

            if max_safe_deficit > daily_deficit:
                warning = "Requested timeline is too fast. A steady plan was returned with a faster safe option."
                alternative_plan = {
                    "plan_type": "fastest_safe",
                    "daily_deficit": round(max_safe_deficit),
                    "recommended_timeline_weeks": calculate_recommended_timeline(
                        current_weight_kg,
                        target_weight_kg,
                        max_safe_deficit
                    )
                }

    if plan_option == "fastest_safe":
        if alternative_plan is None:
            return None
        daily_deficit = max_safe_deficit
        timeline_status = "fastest_safe"
        warning = "Faster option selected within CutSmart's limits. Timeline is an estimate, not a guarantee of safety or results."

    if daily_deficit <= 0:
        return None

    deficit_split = split_deficit_by_strategy(daily_deficit, data["strategy"])

    if deficit_split is None:
        return None

    weekly_loss_kg = round((daily_deficit * 7) / CALORIES_PER_KG, 2)

    return {
        "target_calories": calculate_target_calories(maintenance_calories, deficit_split["diet_deficit"]),
        "daily_deficit": round(daily_deficit),
        "diet_deficit": deficit_split["diet_deficit"],
        "exercise_deficit": deficit_split["exercise_deficit"],
        "daily_surplus": 0,
        "estimated_weight_loss_kg_per_week": weekly_loss_kg,
        "estimated_weight_change_kg_per_week": 0 - weekly_loss_kg,
        "desired_timeline_weeks": desired_timeline_weeks,
        "recommended_timeline_weeks": calculate_recommended_timeline(
            current_weight_kg,
            target_weight_kg,
            daily_deficit
        ),
        "timeline_status": timeline_status,
        "strategy": data["strategy"],
        "alternative_plan": alternative_plan,
        "warning": warning
    }

def plan_without_deficit(maintenance_calories, daily_surplus, **timeline):
    """Energy part shared by maintenance and bulking: nothing to split between diet and exercise."""
    return {
        "target_calories": round(maintenance_calories) + daily_surplus,
        "daily_deficit": 0,
        "diet_deficit": 0,
        "exercise_deficit": 0,
        "daily_surplus": daily_surplus,
        "estimated_weight_loss_kg_per_week": 0,
        "estimated_weight_change_kg_per_week": round(daily_surplus * 7 / CALORIES_PER_KG, 2),
        "strategy": "balanced",
        **timeline
    }

def plan_maintenance(maintenance_calories, plan_option):
    if plan_option != "steady":
        return None

    return plan_without_deficit(
        maintenance_calories,
        0,
        desired_timeline_weeks=None,
        recommended_timeline_weeks=0,
        timeline_status="not_applicable",
        alternative_plan=None,
        warning=None
    )

def plan_surplus(data, maintenance_calories, plan_option):
    """Energy part of a lean-bulk plan, or None when the chosen option is not available."""
    gain_kg = data["target_weight_kg"] - data["current_weight_kg"]
    desired_timeline_weeks = data.get("desired_timeline_weeks")

    # Use the maintenance figure the user sees, so the shares match what is shown.
    shown_maintenance = round(maintenance_calories)
    steady_surplus = min(MAX_DAILY_SURPLUS, round(STEADY_SURPLUS_SHARE * shown_maintenance))
    fastest_surplus = min(MAX_DAILY_SURPLUS, round(FASTEST_SURPLUS_SHARE * shown_maintenance))

    def weeks_for(surplus):
        return max(1, round(gain_kg * CALORIES_PER_KG / surplus / 7))

    daily_surplus = steady_surplus
    timeline_status = "not_provided"
    warning = None
    alternative_plan = None

    if desired_timeline_weeks is not None:
        required_surplus = round(gain_kg * CALORIES_PER_KG / (desired_timeline_weeks * 7))

        if required_surplus <= fastest_surplus:
            # A tiny gain over a long time must not round down to no surplus at all.
            daily_surplus = max(1, required_surplus)
            timeline_status = "accepted"
        else:
            timeline_status = "adjusted"
            warning = "Requested timeline is too fast. A steady plan was returned instead."

            if fastest_surplus > steady_surplus:
                warning = "Requested timeline is too fast. A steady plan was returned with a faster option."
                alternative_plan = {
                    "plan_type": "fastest_safe",
                    "daily_surplus": fastest_surplus,
                    "recommended_timeline_weeks": weeks_for(fastest_surplus)
                }

    if plan_option == "fastest_safe":
        if alternative_plan is None:
            return None
        daily_surplus = fastest_surplus
        timeline_status = "fastest_safe"
        warning = "Faster option selected within CutSmart's limits. Timeline is an estimate, not a guarantee of safety or results."

    return plan_without_deficit(
        maintenance_calories,
        daily_surplus,
        desired_timeline_weeks=desired_timeline_weeks,
        recommended_timeline_weeks=weeks_for(daily_surplus),
        timeline_status=timeline_status,
        alternative_plan=alternative_plan,
        warning=warning
    )

def generate_plan(data):
    plan_option = data.get("plan_option", "steady")
    if plan_option not in ("steady", "fastest_safe"):
        return None
    goal = data.get("goal", "lose")
    if goal not in GOALS:
        return None
    gender = data["gender"]
    height_cm = data["height_cm"]
    current_weight_kg = data["current_weight_kg"]
    # Maintenance has no separate target: the user stays at the current weight.
    target_weight_kg = current_weight_kg if goal == "maintain" else data["target_weight_kg"]
    daily_activity_level = data["daily_activity_level"]
    lifts_weights = data.get("lifts_weights", False)
    body_fat_percent = data.get("body_fat_percent")
    nutrition_mode = data.get("nutrition_mode", "guided")

    current_bmi = calculate_bmi(current_weight_kg, height_cm)
    target_bmi = calculate_bmi(target_weight_kg, height_cm)

    if body_fat_percent is None:
        bmr = calculate_bmr(gender, data["age"], current_weight_kg, height_cm)
        bmr_formula = "mifflin_st_jeor"
    else:
        bmr = calculate_bmr_katch_mcardle(current_weight_kg, body_fat_percent)
        bmr_formula = "katch_mcardle"

    maintenance_calories = calculate_maintenance_calories(daily_activity_level, bmr)

    if goal == "maintain":
        energy = plan_maintenance(maintenance_calories, plan_option)
    elif goal == "bulk":
        energy = plan_surplus(data, maintenance_calories, plan_option)
    else:
        energy = plan_deficit(data, maintenance_calories, plan_option)

    if energy is None:
        return None

    # The deficit plan already keeps to the floor; the other goals must not go below it either.
    if goal != "lose" and energy["target_calories"] < get_safety_floor(gender):
        return None

    if nutrition_mode == "custom":
        protein_g_per_kg = data["custom_protein_g_per_kg"]
        fat_percent = data["custom_fat_percent"]
    else:
        protein_g_per_kg = guided_protein_g_per_kg(goal, lifts_weights)
        fat_percent = GUIDED_FAT_PERCENT

    reference_weight_kg = protein_reference_weight_kg(current_weight_kg, height_cm)
    macros = calculate_macros(
        energy["target_calories"],
        reference_weight_kg,
        protein_g_per_kg,
        fat_percent
    )

    return {
        "goal": goal,
        "lifts_weights": lifts_weights,
        "body_fat_percent": body_fat_percent,
        "nutrition_mode": nutrition_mode,
        "custom_protein_g_per_kg": data.get("custom_protein_g_per_kg"),
        "custom_fat_percent": data.get("custom_fat_percent"),
        "current_bmi": current_bmi,
        "current_bmi_category": get_bmi_category(current_bmi),
        "target_bmi": target_bmi,
        "target_bmi_category": get_bmi_category(target_bmi),
        "bmr": round(bmr),
        "bmr_formula": bmr_formula,
        "activity_multiplier": get_activity_multiplier(daily_activity_level),
        "maintenance_calories": round(maintenance_calories),
        **energy,
        "protein_reference_weight_kg": reference_weight_kg,
        "protein_g": macros["protein_g"],
        "carbs_g": macros["carbs_g"],
        "fat_g": macros["fat_g"],
        "daily_activity_level": daily_activity_level
    }
