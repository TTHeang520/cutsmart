// Wording per plan. Weight-loss plans differ by strategy; the other goals have one theme each.
const planThemes = {
  diet: {
    title: "Your plate does most of the work.",
    caption: "Spend your daily calories on meals you actually enjoy, one meal at a time.",
    remaining: "remaining today",
  },
  balanced: {
    title: "A little food. A little movement.",
    caption: "Your meals and your routine share the job, so progress fits into real life.",
    remaining: "remaining today",
  },
  exercise: {
    title: "Your movement does its share.",
    caption: "Eat enough to move well, and let your workouts do more of the work.",
    remaining: "remaining today",
  },
  maintain: {
    title: "Hold steady and get stronger.",
    caption: "Eat about as much as you burn. There is no finish line to rush to.",
    remaining: "left to reach maintenance",
  },
  bulk: {
    title: "Build slowly, build lean.",
    caption: "A small surplus gives your training something to work with.",
    remaining: "still to eat today",
  },
};

export function getPlanTheme(plan) {
  return planThemes[plan?.goal] || planThemes[plan?.strategy] || planThemes.balanced;
}

// How the daily target compares with maintenance: { label, value }.
export function getEnergySummary(plan) {
  if (plan.goal === "maintain") {
    return { label: "Calorie balance", value: "Eat at maintenance" };
  }

  return plan.goal === "bulk"
    ? { label: "Daily surplus", value: formatKcal(plan.daily_surplus) }
    : { label: "Daily deficit", value: formatKcal(plan.daily_deficit) };
}

function formatKcal(value) {
  return `${Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })} kcal`;
}
