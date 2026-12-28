// One day's summary, shared by the dashboard (today) and the calendar (any day).
// Shape = GET /api/days/<user_id>?date= :
// { plan, eaten: { calories, protein_g, carbs_g, fat_g, entries, entries_without_macros },
//   burned: { calories, minutes, entries }, weight_kg, track_macros }

const MACRO_FIELDS = ["protein_g", "carbs_g", "fat_g"];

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
