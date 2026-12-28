import { apiFetch, API_BASE_URL } from "../utils/api";
import { parseServerTimestamp } from "../utils/dateUtils";
import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import WeightLineChart from "../components/WeightLineChart";
import { formatMeasurement, getWeightStats } from "../utils/weightUtils";
import { getEnergySummary } from "../data/planThemes";
import { getGoalLabel } from "../utils/planRules";

function JourneyOverview() {
  const navigate = useNavigate();
  const { journeyId } = useParams();
  const savedUser = localStorage.getItem("user");
  const user = savedUser ? JSON.parse(savedUser) : null;
  const userId = user?.id;
  const [overview, setOverview] = useState({
    plans: [],
    weights: [],
    foods: [],
    exercises: [],
    journey: null,
  });
  const [isLoading, setIsLoading] = useState(Boolean(userId));
  const [error, setError] = useState("");

  useEffect(() => {
    if (!userId || !journeyId) {
      return;
    }

    let isCurrent = true;

    async function fetchJourneyOverview() {
      setIsLoading(true);
      setError("");

      try {
        const [plansData, weightsData, foodsData, exercisesData] = await Promise.all([
          fetchJourneyData(userId, journeyId, "plans"),
          fetchOptionalJourneyData(userId, journeyId, "weights"),
          fetchOptionalJourneyData(userId, journeyId, "foods"),
          fetchOptionalJourneyData(userId, journeyId, "exercises"),
        ]);

        if (!isCurrent) {
          return;
        }

        setOverview({
          plans: Array.isArray(plansData.plans) ? plansData.plans : [],
          weights: Array.isArray(weightsData.weights) ? weightsData.weights : [],
          foods: Array.isArray(foodsData.foods) ? foodsData.foods : [],
          exercises: Array.isArray(exercisesData.exercises) ? exercisesData.exercises : [],
          journey: weightsData.journey || foodsData.journey || exercisesData.journey || null,
        });
      } catch (requestError) {
        if (isCurrent) {
          setError(requestError.message || "Could not load journey overview.");
        }
      } finally {
        if (isCurrent) {
          setIsLoading(false);
        }
      }
    }

    fetchJourneyOverview();

    return () => {
      isCurrent = false;
    };
  }, [journeyId, userId]);

  const sortedWeights = useMemo(
    () => [...overview.weights].sort((a, b) => a.logged_date.localeCompare(b.logged_date)),
    [overview.weights]
  );
  const latestPlan = overview.plans[0] || null;
  const journey = overview.journey;
  const status = journey?.status || "not available";
  const isArchivedJourney = status === "archived";
  const journeyFoods = overview.foods;
  const journeyExercises = overview.exercises;
  const weightStats = getWeightStats({ weights: sortedWeights, plan: latestPlan, journey });
  const goal = journey?.goal || latestPlan?.goal || "lose";
  // A maintenance journey has no target to move towards, so there is no percentage to show.
  const canShowProgress = goal !== "maintain"
    && Boolean(weightStats.startWeight && weightStats.latestWeight && weightStats.targetWeight);
  const remainingWeight = goal === "bulk"
    ? Math.max(weightStats.targetWeight - weightStats.latestWeight, 0)
    : weightStats.remainingWeight;
  const energy = latestPlan ? getEnergySummary(latestPlan) : null;
  const chartColors = isArchivedJourney
    ? { lineColor: "#d8b4fe", markerColor: "#d8b4fe", glowColor: "#a855f7" }
    : { lineColor: "#7cff6b", markerColor: "#7cff6b", glowColor: "#7cff6b" };
  const totalFoodCalories = sumBy(journeyFoods, "calories");
  const totalExerciseCalories = sumBy(journeyExercises, "calories_burned");
  const trackedDays = countUniqueDates([
    ...weightStats.chartData.map((entry) => entry.logged_date),
    ...journeyFoods.map((entry) => entry.logged_date),
    ...journeyExercises.map((entry) => entry.logged_date),
  ]);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <main className={`tracker-page journey-overview-page ${isArchivedJourney ? "is-archived" : "is-current"}`}>
      <section className="tracker-shell journey-overview-shell">
        <header className="journey-overview-header">
          <button type="button" onClick={() => navigate("/journey-history")} aria-label="Back to Journey History">
            ←
          </button>
          <div>
            <h1>Journey Overview</h1>
            <p>Review your plan, progress and milestones.</p>
          </div>
        </header>

        {isLoading && <JourneyEmptyState title="Loading journey" text="We are gathering this journey's details." />}

        {!isLoading && error && (
          <JourneyEmptyState title="Could not load journey" text={error} tone="error" />
        )}

        {!isLoading && !error && (
          <>
            <section className="journey-hero-card">
              <div className="journey-overview-icon" aria-hidden="true">◎</div>
              <div className="journey-hero-copy">
                <div>
                  <h2>{getGoalLabel(goal)}</h2>
                  <span className={`journey-status-pill ${status === "active" ? "is-current" : "is-archived"}`}>
                    {formatLabel(status)}
                  </span>
                </div>
                <p>Stay consistent. Small steps, big change.</p>
                <dl>
                  <JourneyFact label="Started" value={formatDate(journey?.started_at || latestPlan?.created_at)} />
                  {goal === "lose" && latestPlan && <JourneyFact label="Strategy" value={formatLabel(latestPlan.strategy)} />}
                  <JourneyFact label="Goal timeline" value={goal === "maintain" ? "Ongoing" : formatTimelineWeeks(latestPlan)} />
                  <JourneyFact label="Current status" value={formatLabel(status)} />
                </dl>
              </div>
              <div className="journey-progress-ring" style={{ "--progress": `${canShowProgress ? weightStats.progressPercent : 0}%` }}>
                <div className="journey-ring-content">
                  {canShowProgress ? (
                    <>
                      <strong>{formatNumber(weightStats.progressPercent)}%</strong>
                      <span>Progress</span>
                    </>
                  ) : (
                    <span>{goal === "maintain" ? "Ongoing" : "Progress unavailable"}</span>
                  )}
                </div>
              </div>
            </section>

            <section className="journey-overview-card">
              <div className="journey-overview-section-title">
                <h2>Plan Summary</h2>
                {status === "active" && (
                  <Link to="/plan">View Plan Details <span aria-hidden="true">›</span></Link>
                )}
              </div>
              {latestPlan ? (
                <div className="journey-summary-grid">
                  <SummaryMetric icon="◉" label="Daily Calories" value={formatKcal(latestPlan.target_calories)} />
                  <SummaryMetric icon="◒" label="Protein" value={formatGram(latestPlan.protein_g)} />
                  <SummaryMetric icon="▥" label="Carbs" value={formatGram(latestPlan.carbs_g)} />
                  <SummaryMetric icon="◍" label="Fat" value={formatGram(latestPlan.fat_g)} />
                  <SummaryMetric icon="▦" label="Maintenance" value={formatKcal(latestPlan.maintenance_calories)} />
                  <SummaryMetric icon="⌁" label={energy.label} value={energy.value} />
                </div>
              ) : (
                <JourneyEmptyState title="Plan information unavailable" text="No saved plan details were returned for this journey." />
              )}
            </section>

            <section className="journey-overview-card journey-chart-card">
              <div className="journey-overview-section-title">
                <h2>Weight Progress</h2>
                <span>All Time</span>
              </div>
              {weightStats.chartData.length > 0 ? (
                <div className="journey-weight-grid">
                  <WeightLineChart
                    entries={weightStats.chartData}
                    sampleWhenEmpty={false}
                    lineColor={chartColors.lineColor}
                    markerColor={chartColors.markerColor}
                    glowColor={chartColors.glowColor}
                  />
                  <div className="journey-weight-facts">
                    <JourneyFact label="Start weight" value={formatKg(weightStats.startWeight)} />
                    <JourneyFact label="Current weight" value={formatKg(weightStats.latestWeight)} highlight />
                    <JourneyFact label="Goal weight" value={formatKg(weightStats.targetWeight)} />
                    {goal !== "maintain" && <JourneyFact label="Remaining" value={formatKg(remainingWeight)} highlight />}
                  </div>
                </div>
              ) : (
                <JourneyEmptyState title="No weight records for this journey." text="Weight progress will appear after entries are logged." />
              )}
            </section>

            <div className="journey-overview-two-column">
              <SummaryPanel
                title="Food Summary"
                items={[
                  ["Total meals", journeyFoods.length],
                  ["Average calories", journeyFoods.length ? formatKcal(totalFoodCalories / journeyFoods.length) : "—"],
                  ["Total logged", journeyFoods.length ? formatKcal(totalFoodCalories) : "—"],
                ]}
                emptyTitle="No food records available."
                emptyText="Meals logged for this journey will appear here."
                hasData={journeyFoods.length > 0}
              />
              <SummaryPanel
                title="Exercise Summary"
                items={[
                  ["Total workouts", journeyExercises.length],
                  ["Calories burned", journeyExercises.length ? formatKcal(totalExerciseCalories) : "—"],
                  ["Categories", journeyExercises.length ? countExerciseCategories(journeyExercises) : "—"],
                ]}
                emptyTitle="No workouts recorded for this journey."
                emptyText="Exercise records for this journey will appear here."
                hasData={journeyExercises.length > 0}
              />
            </div>

            <section className="journey-overview-card">
              <h2>Journey Highlights</h2>
              <div className="journey-highlights-grid">
                <HighlightCard icon="▢" label="Weight change" value={formatChange(weightStats.weightChange)} />
                <HighlightCard icon="◌" label="Total Calories Logged" value={journeyFoods.length ? formatNumber(totalFoodCalories) : "—"} />
                <HighlightCard icon="✦" label="Total Workouts" value={journeyExercises.length ? journeyExercises.length : "—"} />
                <HighlightCard icon="▦" label="Days Tracked" value={trackedDays || "—"} />
              </div>
            </section>

            <section className="journey-info-card">
              <span aria-hidden="true">↗</span>
              <div>
                <h2>Journey Insight</h2>
                <p>{getJourneyInsight(goal, canShowProgress, weightStats.progressPercent)}</p>
              </div>
            </section>
          </>
        )}
      </section>
    </main>
  );
}

async function fetchJourneyData(userId, journeyId, resource) {
  const response = await apiFetch(`${API_BASE_URL}/api/users/${userId}/journeys/${journeyId}/${resource}`);
  const data = await response.json();

  if (!response.ok || data.success === false) {
    throw new Error(data.message || `Could not load journey ${resource}.`);
  }

  return data;
}

async function fetchOptionalJourneyData(userId, journeyId, resource) {
  try {
    return await fetchJourneyData(userId, journeyId, resource);
  } catch {
    return {};
  }
}

function JourneyFact({ label, value, highlight = false }) {
  return (
    <div className={highlight ? "journey-overview-fact is-highlight" : "journey-overview-fact"}>
      <span>{label}</span>
      <strong>{value || "—"}</strong>
    </div>
  );
}

function SummaryMetric({ icon, label, value }) {
  return (
    <article className="journey-summary-card">
      <span aria-hidden="true">{icon}</span>
      <strong>{value || "—"}</strong>
      <p>{label}</p>
    </article>
  );
}

function SummaryPanel({ title, items, hasData, emptyTitle, emptyText }) {
  return (
    <section className="journey-overview-card journey-summary-panel">
      <div className="journey-overview-section-title">
        <h2>{title}</h2>
        <span>All Time</span>
      </div>
      {hasData ? (
        <div className="journey-panel-list">
          {items.map(([label, value]) => (
            <div key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
      ) : (
        <JourneyEmptyState title={emptyTitle} text={emptyText} />
      )}
    </section>
  );
}

function HighlightCard({ icon, label, value }) {
  return (
    <article className="journey-highlight-card">
      <span aria-hidden="true">{icon}</span>
      <strong>{value}</strong>
      <p>{label}</p>
    </article>
  );
}

function JourneyEmptyState({ title, text, tone = "default" }) {
  return (
    <section className={`journey-overview-empty-state tone-${tone}`}>
      <span aria-hidden="true">□</span>
      <div>
        <strong>{title}</strong>
        <p>{text}</p>
      </div>
    </section>
  );
}

function getJourneyInsight(goal, canShowProgress, progress) {
  if (goal === "maintain") {
    return "Small ups and downs are normal. Look at the trend, not a single day.";
  }

  if (!canShowProgress) {
    return "Stay consistent and keep building healthy habits.";
  }

  if (progress >= 100) {
    return "This journey has reached its target weight.";
  }

  return progress > 0
    ? "Your logged weight has moved toward the target."
    : "Your logged weight has not moved toward the target yet.";
}

function formatTimelineWeeks(plan) {
  const weeks = plan?.recommended_timeline_weeks || plan?.desired_timeline_weeks;

  if (!weeks) {
    return "Not Available";
  }

  return `${formatNumber(weeks)} ${Number(weeks) === 1 ? "week" : "weeks"}`;
}

function countExerciseCategories(exercises) {
  const categories = new Set(
    exercises.map((exercise) => exercise.category || exercise.exercise_type || "other")
  );

  return categories.size;
}

function countUniqueDates(dates) {
  return new Set(dates.filter(Boolean)).size;
}

function sumBy(items, field) {
  return items.reduce((total, item) => total + Number(item[field] || 0), 0);
}

function formatKcal(value) {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  return `${formatNumber(value)} kcal`;
}

function formatGram(value) {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  return `${formatNumber(value)} g`;
}

function formatKg(value) {
  if (value === null || value === undefined || value === "") {
    return "—";
  }

  return `${formatMeasurement(value)} kg`;
}

function formatChange(value) {
  if (value === null || value === undefined) {
    return "—";
  }

  return Math.abs(value) < 0.005 ? "No change" : `${value > 0 ? "+" : "−"}${formatKg(Math.abs(value))}`;
}

function formatDate(value) {
  if (!value) {
    return "Not Available";
  }

  return parseServerTimestamp(value).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatLabel(value) {
  if (!value) {
    return "Not Available";
  }

  return String(value)
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString(undefined, {
    maximumFractionDigits: 1,
  });
}

export default JourneyOverview;
