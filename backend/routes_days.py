"""Day summary: one day's food, workout and weight totals, with the plan that was in force that day."""
from datetime import date, datetime, timedelta, timezone

from flask import Blueprint, request

from database import get_db_connection, get_user_preferences

days_bp = Blueprint("days", __name__)

PLAN_FIELDS = ("goal", "target_calories", "maintenance_calories", "daily_deficit",
               "exercise_deficit", "daily_surplus", "protein_g", "carbs_g", "fat_g")

# A journey's first day is its starting weight's date (the user's own day), as in
# database.get_journey_start_date().
JOURNEY_START = "COALESCE(weights.logged_date, substr(journeys.started_at, 1, 10))"


def _latest_allowed_date():
    # Same rule as app.latest_allowed_date(): users may be one day ahead of UTC.
    return datetime.now(timezone.utc).date() + timedelta(days=1)


def _plan_in_force(connection, user_id, day):
    """The plan the user followed on `day`, or None before their first journey.

    The newest journey that had started by that day; inside it, the latest plan saved
    on or before that day. A journey whose start was back-dated uses its first plan for
    the days before that plan was saved. Save times are UTC, so an update saved early in
    the morning in UTC+8 counts from the previous day.
    """
    journey = connection.execute(
        f"""
        SELECT journeys.id
        FROM plan_journeys AS journeys
        LEFT JOIN weight_logs AS weights
            ON weights.journey_id = journeys.id AND weights.is_initial = 1
        WHERE journeys.user_id = ? AND {JOURNEY_START} <= ?
        ORDER BY {JOURNEY_START} DESC, journeys.id DESC
        LIMIT 1
        """,
        (user_id, day),
    ).fetchone()

    if journey is None:
        return None, None

    plans = connection.execute(
        "SELECT * FROM user_plans WHERE user_id = ? AND journey_id = ? ORDER BY created_at, id",
        (user_id, journey["id"]),
    ).fetchall()

    if not plans:
        return None, journey["id"]

    saved_by_then = [plan for plan in plans if plan["created_at"][:10] <= day]
    plan = saved_by_then[-1] if saved_by_then else plans[0]
    return {field: plan[field] for field in PLAN_FIELDS}, journey["id"]


def _number(value):
    return round(value or 0, 2)


# The login check and "user_id must be yours" check run before every /api/ route (auth.py).
@days_bp.route("/api/days/<int:user_id>", methods=["GET"])
def day_summary(user_id):
    value = request.args.get("date", "")

    try:
        day = date.fromisoformat(value)
    except ValueError:
        day = None

    if day is None or day.isoformat() != value:
        return {"success": False, "message": "Date must be in YYYY-MM-DD format"}, 400

    if day > _latest_allowed_date():
        return {"success": False, "message": "You can't look at a future date"}, 400

    day = day.isoformat()
    connection = get_db_connection()

    try:
        plan, journey_id = _plan_in_force(connection, user_id, day)

        # Totals cover every journey, like the calendar.
        eaten = connection.execute(
            """
            SELECT SUM(calories) AS calories, SUM(protein_g) AS protein_g,
                   SUM(carbs_g) AS carbs_g, SUM(fat_g) AS fat_g, COUNT(*) AS entries,
                   SUM(protein_g IS NULL OR carbs_g IS NULL OR fat_g IS NULL) AS without_macros
            FROM food_logs WHERE user_id = ? AND logged_date = ?
            """,
            (user_id, day),
        ).fetchone()

        burned = connection.execute(
            """
            SELECT SUM(calories_burned) AS calories, SUM(duration_minutes) AS minutes, COUNT(*) AS entries
            FROM exercise_logs WHERE user_id = ? AND logged_date = ?
            """,
            (user_id, day),
        ).fetchone()

        # Prefer the in-force journey's entry, and an ordinary entry over the starting weight.
        weight = connection.execute(
            """
            SELECT weight_kg FROM weight_logs
            WHERE user_id = ? AND logged_date = ?
            ORDER BY journey_id = ? DESC, is_initial ASC, id DESC
            LIMIT 1
            """,
            (user_id, day, journey_id),
        ).fetchone()
    finally:
        connection.close()

    return {
        "success": True,
        "message": "Day summary fetched successfully",
        "date": day,
        "plan": plan,
        "eaten": {
            "calories": _number(eaten["calories"]),
            "protein_g": _number(eaten["protein_g"]),
            "carbs_g": _number(eaten["carbs_g"]),
            "fat_g": _number(eaten["fat_g"]),
            "entries": eaten["entries"],
            "entries_without_macros": eaten["without_macros"] or 0,
        },
        "burned": {
            "calories": _number(burned["calories"]),
            "minutes": _number(burned["minutes"]),
            "entries": burned["entries"],
        },
        "weight_kg": weight["weight_kg"] if weight else None,
        "track_macros": get_user_preferences(user_id)["track_macros"],
    }
