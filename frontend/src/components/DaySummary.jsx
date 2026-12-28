import ProgressBar from "./ui/ProgressBar";
import { getEnergySummary, getPlanTheme } from "../data/planThemes";
import { getActivityTip, getDayBalance } from "../utils/daySummary";
import { formatMeasurement } from "../utils/weightUtils";
import "../styles/day-summary.css";

const MACROS = [
  { field: "protein_g", label: "Protein (g)", tone: "accent" },
  { field: "carbs_g", label: "Carbs (g)", tone: "carbs" },
  { field: "fat_g", label: "Fat (g)", tone: "fat" },
];

// The body of a day's summary (the caller supplies the card and heading).
// summary: see utils/daySummary.js. isToday: the day isn't over, so totals are "so far".
export default function DaySummary({ summary, isToday }) {
  const { plan, eaten, burned } = summary;

  if (!plan) {
    return (
      <div className="cs-day-summary">
        <p className="cs-day-note">No plan was active on this day.</p>
        <p className="cs-day-line">
          Eaten <strong>{formatKcal(eaten.calories)}</strong> · Burned <strong>{formatKcal(burned.calories)}</strong>
        </p>
        <WeightLine weight={summary.weight_kg} />
      </div>
    );
  }

  const target = Math.round(Number(plan.target_calories));
  const difference = target - Math.round(Number(eaten.calories));
  const energy = getEnergySummary(plan);

  return (
    <div className="cs-day-summary">
      {!isToday && eaten.entries === 0 ? (
        <p className="cs-day-note">No meals logged on this day.</p>
      ) : (
        <p className={difference < 0 ? "cs-day-hero is-over" : "cs-day-hero"}>
          {difference === 0 && !isToday ? (
            <strong>Right on target</strong>
          ) : (
            <>
              <strong>{formatNumber(Math.abs(difference))}</strong>{" "}
              {difference < 0
                ? "kcal over your target"
                : isToday ? `kcal ${getPlanTheme(plan).remaining}` : "kcal under your target"}
            </>
          )}
        </p>
      )}

      <ProgressBar label={isToday ? "Eaten today (kcal)" : "Eaten (kcal)"} value={Math.round(Number(eaten.calories))} target={target} />

      {summary.track_macros && (
        <div className="cs-day-macros">
          {MACROS.map(({ field, label, tone }) => (
            <ProgressBar key={field} label={label} tone={tone} value={Math.round(Number(eaten[field]))} target={Number(plan[field])} />
          ))}
        </div>
      )}
      {summary.track_macros && eaten.entries_without_macros > 0 && (
        <p className="cs-day-help">
          {eaten.entries_without_macros} {eaten.entries_without_macros === 1 ? "meal has" : "meals have"} missing macros, so these totals are too low.
        </p>
      )}

      <WorkoutLine plan={plan} burned={burned} isToday={isToday} />
      <BalanceBlock summary={summary} isToday={isToday} />
      <WeightLine weight={summary.weight_kg} />

      <p className="cs-day-target">
        <span>Daily target <strong>{formatKcal(target)}</strong></span>
        <span>{plan.goal === "maintain" ? energy.value : <>{energy.label} <strong>{energy.value}</strong></>}</span>
      </p>
    </div>
  );
}

function WorkoutLine({ plan, burned, isToday }) {
  const workoutTarget = plan.goal === "lose" ? Math.round(Number(plan.exercise_deficit) || 0) : 0;
  const amount = Math.round(Number(burned.calories) || 0);

  if (workoutTarget > 0) {
    return (
      <p className="cs-day-line">
        {amount >= workoutTarget
          ? <>Workout target reached: <strong>{formatKcal(amount)}</strong> burned (target {formatKcal(workoutTarget)}).</>
          : <><strong>{formatNumber(amount)}</strong> of {formatKcal(workoutTarget)} burned towards {isToday ? "today's" : "the"} workout target.</>}
      </p>
    );
  }

  return burned.entries > 0 ? (
    <p className="cs-day-line">
      Burned <strong>{formatKcal(amount)}</strong> in {formatNumber(burned.minutes)} min of workouts.
    </p>
  ) : null;
}

function BalanceBlock({ summary, isToday }) {
  const result = getDayBalance(summary, { isToday });
  const tip = getActivityTip(summary, { isToday });
  const soFar = isToday ? " so far" : "";

  if (!result) {
    return summary.eaten.entries === 0 && isToday ? (
      <p className="cs-day-help">Log a meal to see today&rsquo;s balance.</p>
    ) : null;
  }

  const { plan, eaten, burned } = summary;
  let label;
  let value;
  let detail;

  if (result.goal === "maintain") {
    label = isToday ? "Balance so far" : "Day's balance";
    value = result.isEven
      ? "About even with maintenance"
      : `About ${formatKcal(Math.abs(result.balance))} ${result.balance > 0 ? "below" : "above"} maintenance`;
    detail = "Your plan: eat at maintenance.";
  } else {
    const word = result.goal === "bulk" ? "surplus" : "deficit";
    label = isToday ? `${capitalize(word)} so far` : `Day's ${word}`;
    value = result.amount > 0 ? `About ${formatKcal(result.amount)}` : `No ${word}${soFar}`;
    detail = result.amount > 0
      ? getPlanDetail(result, word, isToday)
      : getOppositeDetail(result, word, soFar);
  }

  return (
    <div className={`cs-day-balance${result.verdict ? ` is-${result.verdict}` : ""}`}>
      <p className="cs-day-balance-label">{label}</p>
      <p className="cs-day-balance-value">{value}</p>
      {detail && <p className="cs-day-help">{detail}</p>}
      {tip && (
        <p className="cs-day-tip">
          About {formatKcal(tip.kcal)} of activity, such as a walk, would reach today&rsquo;s planned deficit.
        </p>
      )}
      <p className="cs-day-estimate">
        Estimate: maintenance {formatNumber(plan.maintenance_calories)} + burned {formatNumber(burned.calories)} − eaten {formatNumber(eaten.calories)} kcal.
      </p>
    </div>
  );
}

function getPlanDetail({ amount, planned, projected, verdict }, word, isToday) {
  if (planned <= 0) {
    return null;
  }

  const plan = `${formatKcal(planned)} ${word}`;

  if (isToday) {
    // Until the food target is eaten, "so far" overstates a deficit; say where the day would end.
    return projected !== amount
      ? `If you eat the rest of your target, the day ends at about ${formatKcal(Math.max(projected, 0))} ${word} (plan: ${formatKcal(planned)}).`
      : `Your plan: about ${plan} a day.`;
  }

  if (verdict === "short") {
    return `${formatKcal(planned - Math.max(amount, 0))} short of your ${plan} plan.`;
  }

  if (verdict === "above") {
    return `${formatKcal(amount - planned)} more than your ${plan} plan.`;
  }

  return amount > planned
    ? `On track: ${formatKcal(amount - planned)} more than your ${plan} plan.`
    : `On track with your ${plan} plan.`;
}

// The day went the other way from the plan (no deficit when losing, no surplus when building).
function getOppositeDetail({ amount, planned }, word, soFar) {
  const action = word === "deficit" ? "ate" : "burned";
  const other = word === "deficit" ? "burned" : "ate";
  const plan = planned > 0 ? ` (plan: ${formatKcal(planned)} ${word})` : "";
  return amount === 0
    ? `You ${action} about as much as you ${other}${soFar}${plan}.`
    : `You ${action} about ${formatKcal(-amount)} more than you ${other}${soFar}${plan}.`;
}

function WeightLine({ weight }) {
  return weight === null || weight === undefined ? null : (
    <p className="cs-day-line">Weight <strong>{formatMeasurement(weight)} kg</strong></p>
  );
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
}

function formatKcal(value) {
  return `${formatNumber(value)} kcal`;
}
