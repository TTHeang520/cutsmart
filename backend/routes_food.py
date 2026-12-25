"""Food lookup routes: the user's own recent foods, and the free food databases."""
import time

from flask import Blueprint, g, request

import food_lookup
from database import get_db_connection

food_bp = Blueprint("food", __name__)

MAX_QUERY_LENGTH = 80
MIN_SEARCH_LENGTH = 2
MAX_RECENT_FOODS = 20
SEARCH_LIMIT = 20
SEARCH_WINDOW_SECONDS = 5 * 60


def _error(message, status, headers=None):
    return {"success": False, "message": message}, status, headers or {}


def _consume_search(user_id):
    """Count one search. Returns 0 when allowed, otherwise the seconds to wait."""
    now = int(time.time())
    key = f"food_search:{user_id}"
    connection = get_db_connection()
    try:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute("DELETE FROM auth_limits WHERE expires_at <= ?", (now,))
        connection.execute("""INSERT INTO auth_limits VALUES (?, 1, ?)
            ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1""",
                           (key, now + SEARCH_WINDOW_SECONDS))
        row = connection.execute("SELECT * FROM auth_limits WHERE key = ?", (key,)).fetchone()
        connection.commit()
        return max(1, row["expires_at"] - now) if row["attempts"] > SEARCH_LIMIT else 0
    finally:
        connection.close()


# The login check and "user_id must be yours" check run before every /api/ route (auth.py).
@food_bp.route("/api/foods/recent/<int:user_id>", methods=["GET"])
def recent_foods(user_id):
    query = request.args.get("q", "").strip()
    if len(query) > MAX_QUERY_LENGTH:
        return _error("Search text is too long", 400)

    connection = get_db_connection()
    try:
        rows = connection.execute(
            """
            SELECT food_name, calories, protein_g, carbs_g, fat_g, logged_date
            FROM food_logs
            WHERE user_id = ?
            ORDER BY logged_date DESC, logged_time DESC, id DESC
            """,
            (user_id,),
        ).fetchall()
    finally:
        connection.close()

    # Matched in Python because SQLite's LOWER() only handles English letters.
    foods = {}
    for row in rows:
        name = row["food_name"].strip()
        key = name.lower()
        if key in foods or query.lower() not in key:
            continue
        foods[key] = {
            "food_name": name,
            "calories": row["calories"],
            "protein_g": row["protein_g"],
            "carbs_g": row["carbs_g"],
            "fat_g": row["fat_g"],
            "last_logged_date": row["logged_date"],
        }
        if len(foods) == MAX_RECENT_FOODS:
            break
    return {"success": True, "foods": list(foods.values())}


@food_bp.route("/api/food-search", methods=["GET"])
def food_search():
    query = request.args.get("q", "").strip()
    if not MIN_SEARCH_LENGTH <= len(query) <= MAX_QUERY_LENGTH:
        return _error("Search text must be 2 to 80 characters", 400)
    retry_after = _consume_search(g.user_id)
    if retry_after:
        return _error("Too many food searches. Try again in a few minutes.", 429,
                      {"Retry-After": str(retry_after)})
    return {"success": True, **food_lookup.search_foods(query)}
