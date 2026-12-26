// Rules shared by the plan pages. The server decides; these copies only give early hints.

// Keep in step with PLAN_NUMBER_LIMITS, BODY_FAT_LIMITS, CUSTOM_MACRO_LIMITS and MIN_TARGET_BMI in backend/app.py.
export const PLAN_LIMITS = {
  age: { min: 18, max: 100, label: "Age", unit: "years" },
  height_cm: { min: 100, max: 250, label: "Height", unit: "cm" },
  current_weight_kg: { min: 30, max: 350, label: "Current weight", unit: "kg" },
  target_weight_kg: { min: 30, max: 350, label: "Target weight", unit: "kg" },
  desired_timeline_weeks: { min: 1, max: 520, label: "Timeline", unit: "weeks" },
  body_fat_percent: { min: 3, max: 60, label: "Body fat", unit: "%" },
  custom_protein_g_per_kg: { min: 0.5, max: 4, label: "Protein", unit: "g per kg" },
  custom_fat_percent: { min: 10, max: 70, label: "Fat", unit: "% of calories" },
};
export const MIN_TARGET_BMI = 18.5;

export const GOALS = [
  { value: "lose", title: "Lose weight", caption: "Eat a little less than you burn, at a safe pace." },
  { value: "maintain", title: "Maintain & recomp", caption: "Keep your weight steady. With strength training, you can slowly swap fat for muscle." },
  { value: "bulk", title: "Build muscle", caption: "Eat a little more than you burn for a slow, lean gain." },
];

// Keep in step with backend/planner.py: g per kg as [does not lift, lifts weights].
const GUIDED_PROTEIN_G_PER_KG = { lose: [1.2, 1.6], maintain: [1.2, 1.6], bulk: [1.6, 1.8] };
export const GUIDED_FAT_PERCENT = 25;
const CALORIES_PER_KG = 7700;

// Same text as YELLOW_MESSAGES in backend/nutrition_rules.py.
export const YELLOW_MESSAGES = {
  protein_low: "Protein is below 0.8 g per kg. Most adults need at least this much.",
  protein_high: "Protein is above 2.5 g per kg. That is more than most people need.",
  fat_low: "Fat is below 20 % of calories. Very low fat can affect hormones and vitamin absorption.",
  fat_high: "Fat is above 35 % of calories, the top of the usual healthy range.",
  carbs_very_low: "Carbs are very low. That's fine if you choose it, but training may feel harder.",
  bulk_rate_fast:
    "This pace is faster than a lean bulk (about 0.25–0.5 % of body weight a week). More of the gain may be fat.",
  target_bmi_high: "Your target weight is in the obese BMI range for your height.",
  underweight:
    "This plan keeps you in the underweight BMI range for your height. A health professional can help you choose a target.",
  fast_loss: "This pace is faster than 1 % of body weight a week. Check in with how you feel.",
};

export function getGoalLabel(goal) {
  return (GOALS.find((option) => option.value === goal) || GOALS[0]).title;
}

export function getGuidedProteinPerKg(goal, liftsWeights) {
  return (GUIDED_PROTEIN_G_PER_KG[goal] || GUIDED_PROTEIN_G_PER_KG.lose)[liftsWeights ? 1 : 0];
}

// Signed kg per week. Plans saved before v1.1 only have the older weight-loss field.
export function getWeeklyChangeKg(plan) {
  return (plan.goal || "lose") === "lose"
    ? 0 - Number(plan.estimated_weight_loss_kg_per_week || 0)
    : Number(plan.estimated_weight_change_kg_per_week || 0);
}

// Codes of the yellow checks the server would return for this form.
// `estimate` is a plan from POST /api/plan; without it, checks that need calories are left out.
export function previewYellowChecks(formData, estimate) {
  const { goal } = formData;
  const weight = toNumber(formData.current_weight_kg);
  const height = toNumber(formData.height_cm) / 100;
  const targetBmi = toNumber(goal === "maintain" ? weight : formData.target_weight_kg) / (height * height);
  const { proteinPerKg, fatPercent } = getMacroChoice(formData);
  const calories = estimate?.target_calories;
  const carbCalories = calories - getProteinAndFatCalories(formData, estimate);
  const weeklyPercent = (dailyCalories) => (dailyCalories * 7 * 100) / (CALORIES_PER_KG * weight);

  // Missing values are NaN, and every comparison with NaN is false.
  return [
    ["protein_low", proteinPerKg < 0.8],
    ["protein_high", proteinPerKg > 2.5],
    ["fat_low", fatPercent < 20],
    ["fat_high", fatPercent > 35],
    ["carbs_very_low", carbCalories < calories * 0.1],
    ["bulk_rate_fast", goal === "bulk" && weeklyPercent(estimate?.daily_surplus) > 0.5],
    ["target_bmi_high", goal === "bulk" && targetBmi >= 30],
    ["underweight", targetBmi < MIN_TARGET_BMI],
    ["fast_loss", goal === "lose" && weeklyPercent(estimate?.daily_deficit) > 1],
  ].filter(([, isTriggered]) => isTriggered).map(([code]) => code);
}

// The server refuses custom macros whose protein and fat need more than the calorie target.
export function macrosExceedTarget(formData, estimate) {
  return formData.nutrition_mode === "custom"
    && getProteinAndFatCalories(formData, estimate) > estimate?.target_calories;
}

function getMacroChoice(formData) {
  return formData.nutrition_mode === "custom"
    ? {
        proteinPerKg: toNumber(formData.custom_protein_g_per_kg),
        fatPercent: toNumber(formData.custom_fat_percent),
      }
    : {
        proteinPerKg: getGuidedProteinPerKg(formData.goal, formData.lifts_weights),
        fatPercent: GUIDED_FAT_PERCENT,
      };
}

function getProteinAndFatCalories(formData, estimate) {
  const { proteinPerKg, fatPercent } = getMacroChoice(formData);
  return proteinPerKg * estimate?.protein_reference_weight_kg * 4 + (estimate?.target_calories * fatPercent) / 100;
}

// Unlike Number(), an empty field is not a number.
function toNumber(value) {
  return value === "" || value === null || value === undefined ? NaN : Number(value);
}
