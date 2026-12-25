"""Compare the recent weight trend with the journey's goal."""

MIN_ENTRIES = 2
MIN_SPAN_DAYS = 14

NOT_ENOUGH_DATA_MESSAGE = (
    "Log your weight for at least two weeks to see how your progress compares with your goal."
)

PROGRESS_MESSAGES = {
    ("lose", "on_track"): "Your weight is holding steady or coming down at a comfortable pace.",
    ("lose", "too_fast"): (
        "Your weight is dropping by more than 1 % a week. "
        "Eating a little more can make this easier to keep up."
    ),
    ("lose", "off_track"): (
        "Your weight has gone up a little lately. That can happen. "
        "A look at your food log or plan may help."
    ),
    ("maintain", "on_track"): "Your weight is staying steady.",
    ("maintain", "off_track"): (
        "Your weight is moving by more than 0.5 % a week. "
        "A small change to how much you eat can steady it."
    ),
    ("bulk", "on_track"): "Your weight is holding steady or going up at a lean pace.",
    ("bulk", "too_fast"): (
        "Your weight is going up by more than 0.5 % a week. "
        "Eating a little less can keep the gain leaner."
    ),
    ("bulk", "off_track"): (
        "Your weight has gone down lately. Eating a little more can get your gain going again."
    ),
}


def weight_slope_kg_per_day(weights):
    """Least-squares slope, so one unusual day does not decide the trend."""
    first_day = weights[0][0]
    days = [(day - first_day).days for day, _ in weights]
    mean_day = sum(days) / len(days)
    mean_weight = sum(weight for _, weight in weights) / len(weights)
    covariance = sum(
        (day - mean_day) * (weight - mean_weight) for day, (_, weight) in zip(days, weights)
    )
    return covariance / sum((day - mean_day) ** 2 for day in days)


def progress_status(goal, change_percent):
    if goal == "maintain":
        return "off_track" if abs(change_percent) > 0.5 else "on_track"

    if goal == "bulk":
        if change_percent > 0.5:
            return "too_fast"
        return "off_track" if change_percent < 0 else "on_track"

    if change_percent < -1:
        return "too_fast"
    return "off_track" if change_percent > 0 else "on_track"


def assess_progress(goal, weights):
    """Judge (date, weight_kg) entries. The caller limits them to the recent window."""
    weights = sorted(weights, key=lambda entry: entry[0])

    if len(weights) < MIN_ENTRIES or (weights[-1][0] - weights[0][0]).days < MIN_SPAN_DAYS:
        return {
            "status": "not_enough_data",
            "goal": goal,
            "weekly_change_kg": None,
            "weekly_change_percent": None,
            "message": NOT_ENOUGH_DATA_MESSAGE,
        }

    weekly_change = weight_slope_kg_per_day(weights) * 7
    # Adding 0.0 turns a rounded -0.0 into 0.0.
    change_percent = round(weekly_change / weights[-1][1] * 100, 2) + 0.0
    status = progress_status(goal, change_percent)

    return {
        "status": status,
        "goal": goal,
        "weekly_change_kg": round(weekly_change, 2) + 0.0,
        "weekly_change_percent": change_percent,
        "message": PROGRESS_MESSAGES[(goal, status)],
    }
