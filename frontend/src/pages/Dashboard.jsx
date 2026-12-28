import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Check, Dumbbell, Plus, Utensils } from "lucide-react";
import dashboardMascot from "../assets/companions/dashboard_mascot.webp";
import WeightLineChart from "../components/WeightLineChart";
import Card from "../components/ui/Card";
import DataState from "../components/ui/DataState";
import PageHeader from "../components/ui/PageHeader";
import ProgressBar from "../components/ui/ProgressBar";
import StatusBanner from "../components/ui/StatusBanner";
import { getEnergySummary, getPlanTheme } from "../data/planThemes";
import { calculateStreak, fetchDailyActivity } from "../utils/activityUtils";
import { apiFetch, clearLocalAccountData } from "../utils/api";
import { addDays, getToday, getWeekDates } from "../utils/dateUtils";
import { cachePlan, fetchLatestPlan, readCachedPlan } from "../utils/latestPlan";
import { getGoalLabel } from "../utils/planRules";
import { usePreferences } from "../utils/preferences";
import { formatMeasurement, getWeightStats } from "../utils/weightUtils";
import "../styles/goals.css";

const macros = [
  { field: "protein_g", label: "Protein (g)", tone: "accent" },
  { field: "carbs_g", label: "Carbs (g)", tone: "carbs" },
  { field: "fat_g", label: "Fat (g)", tone: "fat" },
];

function Dashboard() {
  const user = JSON.parse(localStorage.getItem("user") || "null");
  const userId = user?.id;
  const today = getToday();
  const planData = useServerData(loadPlan, userId, today);
  const foods = useServerData(loadFoods, userId, today);
  const exercises = useServerData(loadExercises, userId, today);
  const weights = useServerData(loadWeights, userId, today);
  const activity = useServerData(loadActivity, userId, today);
  const progress = useServerData(loadProgress, userId, today);
  const { preferences } = usePreferences(userId);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // First-time users (the server says there is no plan) start on the Welcome page.
  if (planData.data?.isMissing) {
    return <Navigate to="/welcome" replace />;
  }

  const plan = planData.data?.plan || readCachedPlan(userId);

  // One retry reloads everything that failed: an outage usually hits all of them.
  function retryFailed() {
    [planData, foods, exercises, weights, activity, progress]
      .filter((source) => source.status === "error")
      .forEach((source) => source.reload());
  }

  return (
    <main className="goal-page">
      <PageHeader
        eyebrow={`Today · ${formatDate(today, { weekday: "long", day: "numeric", month: "long" })}`}
        title={`${getGreeting()}, ${user.username || "there"}`}
        action={<AccountMenu user={user} />}
      />

      <DataState
        status={plan ? "ready" : planData.status}
        errorText="We couldn't load your plan."
        onRetry={retryFailed}
      >
        {plan && (
          <div className="goal-dashboard">
            <div className="goal-column">
              <IntakeCard
                plan={plan}
                foods={foods}
                isTrackingMacros={preferences.track_macros}
                onRetry={retryFailed}
              />
              <nav className="goal-quick-add" aria-label="Quick add">
                <Link className="cs-button cs-button--primary" to="/food-log?add=1"><Plus size={18} aria-hidden="true" />Add meal</Link>
                <Link className="cs-button cs-button--secondary" to="/exercise-log?add=1"><Plus size={18} aria-hidden="true" />Workout</Link>
                <Link className="cs-button cs-button--secondary" to="/weight-track?add=1"><Plus size={18} aria-hidden="true" />Weight</Link>
              </nav>
              <ProgressNotice userId={userId} progress={progress.data} />
              <ActivityCard plan={plan} foods={foods} exercises={exercises} onRetry={retryFailed} />
            </div>

            <div className="goal-column">
              <WeightCard plan={plan} weights={weights} onRetry={retryFailed} />
              <WeekCard plan={plan} activity={activity} today={today} onRetry={retryFailed} />
              <Card>
                <div className="goal-card-heading">
                  <h2>Your plan</h2>
                  <Link className="goal-link" to="/plan">View plan</Link>
                </div>
                <p>{getPlanLine(plan)}</p>
              </Card>
              <Companion foods={foods.data} exercises={exercises.data} />
            </div>
          </div>
        )}
      </DataState>
    </main>
  );
}

function AccountMenu({ user }) {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const [error, setError] = useState("");
  const menuRef = useRef(null);
  const buttonRef = useRef(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handlePointer(event) {
      if (!menuRef.current?.contains(event.target)) {
        setIsOpen(false);
      }
    }

    function handleKey(event) {
      if (event.key === "Escape") {
        setIsOpen(false);
        buttonRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", handlePointer);
    document.addEventListener("keydown", handleKey);

    return () => {
      document.removeEventListener("pointerdown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [isOpen]);

  async function handleLogout() {
    setError("");

    try {
      const response = await apiFetch("/api/logout", { method: "POST" });
      if (!response.ok) throw new Error("Logout failed");
    } catch {
      setError("Could not log out. Check your connection and try again.");
      return;
    }

    clearLocalAccountData();
    navigate("/login");
  }

  return (
    <div className="goal-account" ref={menuRef}>
      <button
        ref={buttonRef}
        type="button"
        className="goal-avatar"
        aria-label="Account menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        {(user.username || user.email || "U").charAt(0).toUpperCase()}
      </button>
      {isOpen && (
        <div className="goal-account-menu">
          <p><strong>{user.username || "CutSmart user"}</strong>{user.email && <span>{user.email}</span>}</p>
          <Link to="/calendar">Calendar</Link>
          <Link to="/journey-history">Journey history</Link>
          <Link to="/settings">Settings</Link>
          <button type="button" onClick={handleLogout}>Log out</button>
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}

function IntakeCard({ plan, foods, isTrackingMacros, onRetry }) {
  const target = Number(plan.target_calories);
  const eaten = sumBy(foods.data, "calories");
  const difference = Math.round(target) - Math.round(eaten);
  const energy = getEnergySummary(plan);
  const mealsWithoutMacros = (foods.data || []).filter((food) =>
    macros.some(({ field }) => food[field] === null || food[field] === undefined)
  ).length;

  return (
    <Card tone="raised">
      <div className="goal-card-heading">
        <h2>Your daily intake</h2>
        <span className="goal-pill">{getGoalLabel(plan.goal)}</span>
      </div>
      <DataState status={foods.status} errorText="We couldn't load today's meals." onRetry={onRetry}>
        <p className={difference < 0 ? "goal-hero is-over" : "goal-hero"}>
          <strong>{formatNumber(Math.abs(difference))}</strong>{" "}
          {difference < 0 ? "kcal over your target" : `kcal ${getPlanTheme(plan).remaining}`}
        </p>
        <ProgressBar label="Eaten today (kcal)" value={Math.round(eaten)} target={Math.round(target)} />
        {isTrackingMacros && (
          <div className="goal-macros">
            {macros.map(({ field, label, tone }) => (
              <ProgressBar
                key={field}
                label={label}
                tone={tone}
                value={Math.round(sumBy(foods.data, field))}
                target={Number(plan[field])}
              />
            ))}
          </div>
        )}
        {isTrackingMacros && mealsWithoutMacros > 0 && (
          <p className="goal-help">
            {mealsWithoutMacros} {mealsWithoutMacros === 1 ? "meal has" : "meals have"} missing macros, so these totals are too low.
          </p>
        )}
      </DataState>
      <p className="goal-target-line">
        <span>Daily target <strong>{formatNumber(target)} kcal</strong></span>
        <span>{plan.goal === "maintain" ? energy.value : <>{energy.label} <strong>{energy.value}</strong></>}</span>
      </p>
    </Card>
  );
}

// The server compares the last four weeks of weights with the goal.
function ProgressNotice({ userId, progress }) {
  const key = `cutsmart_progress_dismissed_${userId}`;
  const signature = `${progress?.goal}-${progress?.status}`;
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem(key));

  if (!["too_fast", "off_track"].includes(progress?.status) || dismissed === signature) {
    return null;
  }

  return (
    <StatusBanner
      tone="warning"
      title={progress.status === "too_fast" ? "Your weight is changing quickly" : "Your weight is moving away from your goal"}
      onDismiss={() => {
        sessionStorage.setItem(key, signature);
        setDismissed(signature);
      }}
    >
      {progress.message}
    </StatusBanner>
  );
}

function ActivityCard({ plan, foods, exercises, onRetry }) {
  const status = combineStatus(foods, exercises);
  const meals = foods.data || [];
  const workouts = exercises.data || [];
  const burned = sumBy(workouts, "calories_burned");
  const burnTarget = Number(plan.exercise_deficit) || 0;
  const entries = [
    ...meals.map((food) => ({
      key: `food-${food.id}`,
      Icon: Utensils,
      title: food.food_name,
      detail: formatLabel(food.meal_type),
      time: food.logged_time,
      value: formatNumber(food.calories),
      unit: "kcal",
    })),
    ...workouts.map((workout) => ({
      key: `workout-${workout.id}`,
      Icon: Dumbbell,
      title: workout.exercise_name,
      detail: `${formatNumber(workout.duration_minutes)} min`,
      time: workout.logged_time,
      value: formatNumber(workout.calories_burned),
      unit: "kcal burned",
    })),
  ].sort((a, b) => String(a.time).localeCompare(String(b.time)));

  return (
    <Card>
      <div className="goal-card-heading">
        <h2>Today&rsquo;s activity</h2>
        {status === "ready" && (
          <span className="goal-muted">
            {formatCount(meals.length, "meal")} · {formatCount(workouts.length, "workout")}
          </span>
        )}
      </div>
      <DataState
        status={status === "ready" && entries.length === 0 ? "empty" : status}
        emptyText="Nothing logged yet today. Your first meal or workout will show here."
        errorText="We couldn't load today's activity."
        onRetry={onRetry}
      >
        <ul className="goal-entries">
          {entries.map(({ key, Icon, title, detail, time, value, unit }) => (
            <li key={key}>
              <span className="goal-entry-icon"><Icon size={18} aria-hidden="true" /></span>
              <span className="goal-entry-text"><strong>{title}</strong><small>{detail} · {String(time).slice(0, 5)}</small></span>
              <span className="goal-entry-value"><strong>{value}</strong><small>{unit}</small></span>
            </li>
          ))}
        </ul>
      </DataState>
      {status === "ready" && burnTarget > 0 && (
        <p className="goal-help">
          {burned >= burnTarget
            ? `Workout target reached: ${formatNumber(burned)} of ${formatNumber(burnTarget)} kcal burned.`
            : `${formatNumber(burned)} of ${formatNumber(burnTarget)} kcal burned towards today's workout target.`}
        </p>
      )}
    </Card>
  );
}

function WeightCard({ plan, weights, onRetry }) {
  const stats = getWeightStats({ weights: weights.data?.history, plan, journey: weights.data?.journey });
  const entries = stats.chartData;
  const change = stats.weightChange;

  return (
    <Card>
      <div className="goal-card-heading">
        <h2>Weight trend</h2>
        <Link className="goal-link" to="/weight-track">View weight</Link>
      </div>
      <DataState
        status={weights.status === "ready" && entries.length === 0 ? "empty" : weights.status}
        emptyText="Add your weight to see your trend."
        errorText="We couldn't load your weight entries."
        onRetry={onRetry}
      >
        <div className="goal-weight">
          <p className="goal-weight-now">
            <strong>{formatMeasurement(stats.latestWeight)}</strong> kg
            <span>
              {Math.abs(change) < 0.005 ? "No change" : `${change > 0 ? "+" : "−"}${formatMeasurement(Math.abs(change))} kg`} this journey
            </span>
          </p>
          <WeightLineChart
            entries={entries}
            compact
            sampleWhenEmpty={false}
            lineColor="#a3ec82"
            markerColor="#a3ec82"
            glowColor="#a3ec82"
          />
          {entries.length > 0 && (
            <p className="goal-weight-range">
              <span>{formatShortDate(entries[0].logged_date)}</span>
              {plan.goal !== "maintain" && <span>Target {formatMeasurement(stats.targetWeight)} kg</span>}
              {entries[0].logged_date !== entries.at(-1).logged_date && <span>{formatShortDate(entries.at(-1).logged_date)}</span>}
            </p>
          )}
        </div>
      </DataState>
    </Card>
  );
}

function WeekCard({ plan, activity, today, onRetry }) {
  const days = activity.data || [];
  const streak = calculateStreak(days, today);
  const week = getWeekSummary(days, today, plan);

  return (
    <Card>
      <div className="goal-card-heading">
        <h2>This week</h2>
        {activity.status === "ready" && <span className="goal-pill">{streak}-day streak</span>}
      </div>
      <DataState status={activity.status} errorText="We couldn't load your week." onRetry={onRetry}>
        <ol className="goal-week">
          {week.days.map((day) => (
            <li key={day.date} className={day.isActive ? "is-logged" : ""} aria-current={day.date === today ? "date" : undefined}>
              <span aria-hidden="true">{day.isActive && <Check size={16} />}</span>
              <span aria-hidden="true">{day.label}</span>
              <span className="goal-sr-only">
                {formatDate(day.date, { weekday: "long" })}: {day.isActive ? "logged" : "nothing logged"}
              </span>
            </li>
          ))}
        </ol>
        <p>{getStreakMessage(streak, days, today)}</p>
        {week.averageEaten !== null && (
          <p className="goal-help">
            You ate {formatNumber(Math.round(week.averageEaten))} kcal a day on average ({formatCount(week.foodDayCount, "day")} with food logged)
            {week.averageBalance !== null && `, about ${formatNumber(Math.round(Math.abs(week.averageBalance)))} kcal ${week.averageBalance < 0 ? "below" : "above"} what you burned`}.
          </p>
        )}
      </DataState>
    </Card>
  );
}

function Companion({ foods, exercises }) {
  if (!foods || !exercises) {
    return null;
  }

  const message =
    foods.length > 0 && exercises.length > 0
      ? "You've logged food and a workout today."
      : foods.length > 0
        ? "You've logged food today."
        : exercises.length > 0
          ? "You've logged a workout today."
          : "Log one thing today to get going.";

  return (
    <div className="goal-companion">
      <img src={dashboardMascot} alt="" width="80" height="80" />
      <p><strong>Small steps add up.</strong><span>{message}</span></p>
    </div>
  );
}

// Loads one block of the page: { status: "loading" | "ready" | "error", data, reload }.
function useServerData(load, userId, today) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ key: "", data: null });
  const key = `${userId}-${today}-${attempt}`;

  useEffect(() => {
    if (!userId) {
      return;
    }

    let isCurrent = true;

    load(userId, today).then(
      (data) => isCurrent && setResult({ key, data }),
      () => isCurrent && setResult({ key, data: null })
    );

    return () => {
      isCurrent = false;
    };
  }, [load, userId, today, key]);

  const reload = useCallback(() => setAttempt((value) => value + 1), []);

  if (result.key !== key) {
    return { status: "loading", data: null, reload };
  }

  return { status: result.data ? "ready" : "error", data: result.data, reload };
}

async function loadPlan(userId) {
  const response = await fetchLatestPlan(userId);

  if (!response) {
    throw new Error("Could not load the plan.");
  }

  cachePlan(userId, response.plan || null);
  return { plan: response.plan, isMissing: Boolean(response.missing) };
}

async function loadFoods(userId, today) {
  return (await fetchJson(`/api/foods/${userId}?date=${today}`)).foods;
}

async function loadExercises(userId, today) {
  return (await fetchJson(`/api/exercises/${userId}?date=${today}`)).exercises;
}

async function loadWeights(userId) {
  return fetchJson(`/api/weights/history/${userId}`);
}

async function loadActivity(userId, today) {
  // A year of history is enough to count any realistic streak.
  return fetchDailyActivity(userId, addDays(today, -365), today);
}

async function loadProgress(userId) {
  return (await fetchJson(`/api/progress/${userId}`)).progress;
}

async function fetchJson(url) {
  const response = await apiFetch(url);
  const data = await response.json();

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "Could not load your data.");
  }

  return data;
}

function combineStatus(...sources) {
  return ["error", "loading"].find((status) => sources.some((source) => source.status === status)) || "ready";
}

function getGreeting() {
  const hour = new Date().getHours();

  if (hour < 12) {
    return "Good morning";
  }

  return hour < 18 ? "Good afternoon" : "Good evening";
}

function getPlanLine(plan) {
  const parts = [getGoalLabel(plan.goal)];

  if (plan.goal === "maintain") {
    parts.push("ongoing");
  } else {
    if (plan.goal !== "bulk") {
      parts.push(`${formatLabel(plan.strategy)} strategy`);
    }

    parts.push(`about ${formatCount(Number(plan.recommended_timeline_weeks), "week")}`);
  }

  return parts.join(" · ");
}

function getWeekSummary(activityDays, today, plan) {
  const byDate = new Map(activityDays.map((day) => [day.date, day]));
  const labels = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const days = getWeekDates(today).map((date, index) => ({
    date,
    label: labels[index],
    isActive: byDate.has(date),
  }));
  const foodDays = days
    .map((day) => byDate.get(day.date))
    .filter((day) => day && day.food_entries > 0 && day.date <= today);
  const maintenance = Number(plan.maintenance_calories);

  if (foodDays.length === 0) {
    return { days, averageEaten: null };
  }

  const average = (values) => values.reduce((total, value) => total + value, 0) / values.length;

  return {
    days,
    foodDayCount: foodDays.length,
    averageEaten: average(foodDays.map((day) => day.calories_eaten)),
    averageBalance: maintenance
      ? average(foodDays.map((day) => day.calories_eaten - maintenance - day.calories_burned))
      : null,
  };
}

function getStreakMessage(streak, activityDays, today) {
  const loggedToday = activityDays.some((day) => day.date === today);

  if (streak === 0) {
    return "Log a meal, workout or weight today to start a streak.";
  }

  return loggedToday ? "Today is logged. Keep it going tomorrow." : "Log something today to keep your streak alive.";
}

function sumBy(items, field) {
  return (items || []).reduce((total, item) => total + Number(item[field] || 0), 0);
}

function formatCount(count, noun) {
  return `${formatNumber(count)} ${count === 1 ? noun : `${noun}s`}`;
}

function formatDate(dateString, options) {
  return new Date(`${dateString}T00:00:00`).toLocaleDateString(undefined, options);
}

function formatShortDate(dateString) {
  return formatDate(dateString, { day: "numeric", month: "short" });
}

function formatLabel(value) {
  return value ? value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ") : "-";
}

function formatNumber(value) {
  return value === null || value === undefined || value === ""
    ? "-"
    : Number(value).toLocaleString(undefined, { maximumFractionDigits: 1 });
}

export default Dashboard;
