import ProgressBar from "./ui/ProgressBar";
import { getEnergySummary, getPlanTheme } from "../data/planThemes";
import "../styles/day-summary.css";

const MACROS = [
  { field: "protein_g", label: "Protein (g)", tone: "accent" },
  { field: "carbs_g", label: "Carbs (g)", tone: "carbs" },
  { field: "fat_g", label: "Fat (g)", tone: "fat" },
];

// The body of a day's summary (the caller supplies the card and heading): only what was
// logged against the day's targets. No deficit or verdict: people often forget to log, so
// a day's balance would look better than it was (D24, 2026-12-28).
// summary: see utils/daySummary.js. isToday: wording for today.
// The day's weight is not repeated here: the calendar lists it under the summary.
// layout "dashboard" adds the remaining-calories number and the plan line; "calendar" is compact.
export default function DaySummary({ summary, isToday, layout = "calendar" }) {
  const { plan, eaten, burned } = summary;
  const isDashboard = layout === "dashboard";

  if (!plan) {
    return (
      <div className="cs-day-summary">
        <p className="cs-day-note">No plan was active on this day.</p>
        <p className="cs-day-line">
          Eaten <strong>{formatKcal(eaten.calories)}</strong> · Burned <strong>{formatKcal(burned.calories)}</strong>
        </p>
      </div>
    );
  }

  const target = Math.round(Number(plan.target_calories));
  const eatenKcal = Math.round(Number(eaten.calories));
  const workoutTarget = plan.goal === "lose" ? Math.round(Number(plan.exercise_deficit) || 0) : 0;
  const burnedKcal = Math.round(Number(burned.calories) || 0);
  const energy = getEnergySummary(plan);

  return (
    <div className="cs-day-summary">
      {isDashboard && <Remaining plan={plan} target={target} eaten={eatenKcal} />}

      <ProgressBar label={isToday ? "Eaten today (kcal)" : "Eaten (kcal)"} value={eatenKcal} target={target} />

      {summary.track_macros && (
        <div className="cs-day-macros">
          {MACROS.map(({ field, label, tone }) => (
            <ProgressBar key={field} label={label} tone={tone} value={Math.round(Number(eaten[field]))} target={Number(plan[field])} />
          ))}
        </div>
      )}
      {summary.track_macros && eaten.entries_without_macros > 0 && (
        <p className="cs-day-help">
          {eaten.entries_without_macros} {eaten.entries_without_macros === 1 ? "meal has" : "meals have"} no macros, so these totals are too low.
        </p>
      )}

      {workoutTarget > 0 ? (
        <ProgressBar label="Workout (kcal)" value={burnedKcal} target={workoutTarget} showOver={false} />
      ) : burned.entries > 0 && (
        <p className="cs-day-line">
          Workout <strong>{formatKcal(burnedKcal)}</strong> · {formatNumber(burned.minutes)} min
        </p>
      )}

      {isDashboard && (
        <p className="cs-day-target">
          <span>Daily target <strong>{formatKcal(target)}</strong></span>
          <span>{plan.goal === "maintain" ? energy.value : <>{energy.label} <strong>{energy.value}</strong></>}</span>
        </p>
      )}
    </div>
  );
}

function Remaining({ plan, target, eaten }) {
  const difference = target - eaten;

  return (
    <p className={difference < 0 ? "cs-day-hero is-over" : "cs-day-hero"}>
      <strong>{formatNumber(Math.abs(difference))}</strong>{" "}
      {difference < 0 ? "kcal over your target" : `kcal ${getPlanTheme(plan).remaining}`}
    </p>
  );
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 0 });
}

function formatKcal(value) {
  return `${formatNumber(value)} kcal`;
}
