// One day's summary, shared by the dashboard (today) and the calendar (any day).
// Shape = GET /api/days/<user_id>?date= :
// { plan, eaten: { calories, protein_g, carbs_g, fat_g, entries, entries_without_macros },
//   burned: { calories, minutes, entries }, weight_kg, track_macros }

const MACRO_FIELDS = ["protein_g", "carbs_g", "fat_g"];

// Within 10 % of the planned deficit / surplus (or better) counts as on track.
const ON_TRACK_SHARE = 0.9;
// For bulk, a surplus more than 10 % above plan is mostly extra fat, so it isn't "on track".
const BULK_ABOVE_SHARE = 1.1;
// For maintain, a day this close to maintenance counts as even.
const EVEN_KCAL = 100;

// Builds the same shape from logs the dashboard already loaded (no extra request).
export function buildDaySummary({ plan, foods, exercises, trackMacros }) {
  const sum = (items, field) => (items || []).reduce((total, item) => total + Number(item[field] || 0), 0);

  return {
    plan: plan || null,
    eaten: {
      calories: sum(foods, "calories"),
      protein_g: sum(foods, "protein_g"),
      carbs_g: sum(foods, "carbs_g"),
      fat_g: sum(foods, "fat_g"),
      entries: (foods || []).length,
      entries_without_macros: (foods || []).filter((food) =>
        MACRO_FIELDS.some((field) => food[field] === null || food[field] === undefined)
      ).length,
    },
    burned: {
      calories: sum(exercises, "calories_burned"),
      minutes: sum(exercises, "duration_minutes"),
      entries: (exercises || []).length,
    },
    weight_kg: null,
    track_macros: Boolean(trackMacros),
  };
}

// The day's energy balance against maintenance (estimates), or null when it can't be shown.
// balance > 0 means a deficit. Needs a plan and at least one meal: an empty day would
// otherwise look like a huge deficit.
// verdict: "on_track" | "short" (| "above" for bulk) on past lose / bulk days;
// null for today (the day isn't over) and maintain.
export function getDayBalance(summary, { isToday }) {
  const plan = summary?.plan;

  if (!plan || !summary.eaten?.entries) {
    return null;
  }

  const maintenance = Number(plan.maintenance_calories);

  if (!Number.isFinite(maintenance) || maintenance <= 0) {
    return null;
  }

  const balance = Math.round(maintenance + Number(summary.burned?.calories || 0) - Number(summary.eaten.calories || 0));

  if (plan.goal === "maintain") {
    return { goal: "maintain", balance, planned: 0, isEven: Math.abs(balance) <= EVEN_KCAL, verdict: null };
  }

  const isBulk = plan.goal === "bulk";
  const planned = Math.round(Number(isBulk ? plan.daily_surplus : plan.daily_deficit) || 0);
  // Positive = in the plan's direction (deficit for lose, surplus for bulk).
  const amount = isBulk ? -balance : balance;
  // Today: where the day ends if the user eats the rest of the food target (and nothing more).
  const eatenByEnd = Math.max(Number(summary.eaten.calories || 0), Number(plan.target_calories) || 0);
  const endBalance = Math.round(maintenance + Number(summary.burned?.calories || 0) - eatenByEnd);
  const projected = isToday ? (isBulk ? -endBalance : endBalance) : null;
  let verdict = null;

  if (!isToday && planned > 0) {
    verdict = amount < planned * ON_TRACK_SHARE
      ? "short"
      : isBulk && amount > planned * BULK_ABOVE_SHARE ? "above" : "on_track";
  }

  return { goal: isBulk ? "bulk" : "lose", balance, amount, planned, projected, verdict };
}

// Today only, weight loss with a workout target that isn't reached yet. D22 (option A):
// the food target never changes, and the tip only ever suggests activity, never eating less.
export function getActivityTip(summary, { isToday }) {
  const plan = summary?.plan;

  if (!isToday || !plan || plan.goal === "maintain" || plan.goal === "bulk") {
    return null;
  }

  const workoutTarget = Math.round(Number(plan.exercise_deficit) || 0);
  const missing = workoutTarget - Math.round(Number(summary.burned?.calories || 0));

  return workoutTarget > 0 && missing > 0 ? { kcal: missing } : null;
}
