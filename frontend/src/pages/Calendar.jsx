import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import DataState from "../components/ui/DataState";
import PageHeader from "../components/ui/PageHeader";
import StatusBanner from "../components/ui/StatusBanner";
import { fetchDailyActivity } from "../utils/activityUtils";
import { apiFetch, API_BASE_URL } from "../utils/api";
import { addDays, getToday, getWeekDates, toDateString } from "../utils/dateUtils";
import "../styles/calendar.css";

// Monday first, like the dashboard's weekly summary.
const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const GRID_DAYS = 42;

function Calendar() {
  const savedUser = localStorage.getItem("user");
  const user = savedUser ? JSON.parse(savedUser) : null;
  const today = getToday();
  const [visibleMonth, setVisibleMonth] = useState(today.slice(0, 7));
  const [selectedDate, setSelectedDate] = useState(today);
  const gridStart = getWeekDates(`${visibleMonth}-01`)[0];
  const activity = useServerData(fetchGridActivity, user?.id, gridStart);
  const details = useServerData(fetchEntriesForDate, user?.id, selectedDate);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const activityByDate = new Map((activity.data || []).map((day) => [day.date, day]));
  const gridDates = Array.from({ length: GRID_DAYS }, (_, index) => addDays(gridStart, index));

  function moveMonth(direction) {
    const [year, month] = visibleMonth.split("-").map(Number);
    setVisibleMonth(toDateString(new Date(year, month - 1 + direction, 1)).slice(0, 7));
  }

  function showToday() {
    setVisibleMonth(today.slice(0, 7));
    setSelectedDate(today);
  }

  return (
    <main className="cs-calendar">
      <PageHeader title="Calendar" action={<Button variant="secondary" onClick={showToday}>Today</Button>} />

      <div className="cs-calendar-layout">
        <Card>
          <div className="cs-calendar-toolbar">
            <Button variant="secondary" icon={<ChevronLeft />} onClick={() => moveMonth(-1)}>
              <span className="cs-visually-hidden">Previous month</span>
            </Button>
            <h2 aria-live="polite">{formatDate(`${visibleMonth}-01`, { month: "long", year: "numeric" })}</h2>
            <Button variant="secondary" icon={<ChevronRight />} onClick={() => moveMonth(1)}>
              <span className="cs-visually-hidden">Next month</span>
            </Button>
          </div>

          {activity.error && (
            <StatusBanner tone="error" title="Couldn't load the activity dots" onRetry={activity.reload} />
          )}

          <div className="cs-calendar-grid">
            {WEEKDAY_LABELS.map((label) => (
              <span className="cs-calendar-weekday" key={label} aria-hidden="true">{label}</span>
            ))}
            {gridDates.map((date) => {
              const logged = getLoggedTypes(activityByDate.get(date));

              return (
                <button
                  type="button"
                  key={date}
                  className={date.startsWith(visibleMonth) ? "" : "is-outside"}
                  aria-label={[formatLongDate(date), ...logged.map((type) => `${type} logged`)].join(", ")}
                  aria-pressed={date === selectedDate}
                  aria-current={date === today ? "date" : undefined}
                  onClick={() => setSelectedDate(date)}
                >
                  {Number(date.slice(8))}
                  <span className="cs-calendar-dots" aria-hidden="true">
                    {logged.map((type) => <i key={type} className={`is-${type}`} />)}
                  </span>
                </button>
              );
            })}
          </div>

          <ul className="cs-calendar-legend" aria-label="Dot colours">
            <li><i className="is-food" aria-hidden="true" />Food</li>
            <li><i className="is-workout" aria-hidden="true" />Workout</li>
            <li><i className="is-weight" aria-hidden="true" />Weight</li>
          </ul>
        </Card>

        <Card>
          <p className="cs-eyebrow">Selected date</p>
          <h2>{formatLongDate(selectedDate)}</h2>
          <DataState status={details.status} errorText={details.error} onRetry={details.reload}>
            <DayEntries title="Food" entries={details.data?.food} emptyText="No meals logged." />
            <DayEntries title="Workout" entries={details.data?.workout} emptyText="No workouts logged." />
            <DayEntries title="Weight" entries={details.data?.weight} emptyText="No weight logged." />
          </DataState>
        </Card>
      </div>
    </main>
  );
}

function DayEntries({ title, entries, emptyText }) {
  return (
    <section className="cs-day-entries">
      <h3>{title}</h3>
      {entries.length === 0 ? (
        <p>{emptyText}</p>
      ) : (
        <ul>
          {entries.map((entry) => (
            <li key={entry.id}>
              <strong>{entry.title}</strong>
              <span>{entry.value}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function getLoggedTypes(day) {
  return [
    day?.food_entries > 0 && "food",
    day?.exercise_entries > 0 && "workout",
    day?.weight_logged && "weight",
  ].filter(Boolean);
}

function formatDate(dateString, options) {
  return new Date(`${dateString}T00:00:00`).toLocaleDateString("en-GB", options);
}

function formatLongDate(dateString) {
  return formatDate(dateString, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).replace(",", "");
}

function fetchGridActivity(userId, gridStart) {
  return fetchDailyActivity(userId, gridStart, addDays(gridStart, GRID_DAYS - 1));
}

// Loads server data for one key. A failed reload keeps the last good data and reports the error next to it.
function useServerData(load, userId, key) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({ key: null, attempt: 0, data: null, error: "" });

  useEffect(() => {
    if (!userId || !key) {
      return;
    }

    let isCurrent = true;

    load(userId, key).then(
      (data) => {
        if (isCurrent) {
          setResult({ key, attempt, data, error: "" });
        }
      },
      (requestError) => {
        if (isCurrent) {
          setResult((previous) => ({
            key,
            attempt,
            data: previous.key === key ? previous.data : null,
            error: getErrorText(requestError),
          }));
        }
      }
    );

    return () => {
      isCurrent = false;
    };
  }, [load, userId, key, attempt]);

  const data = result.key === key ? result.data : null;
  const error = result.key === key && result.attempt === attempt ? result.error : "";

  return {
    data,
    error,
    status: data ? "ready" : error ? "error" : "loading",
    reload: () => setAttempt((value) => value + 1),
    change: (update) =>
      setResult((previous) =>
        previous.data ? { ...previous, data: update(previous.data, previous.key) } : previous
      ),
  };
}

// fetch() rejects with a TypeError when the server can't be reached.
function getErrorText(error) {
  return error instanceof TypeError
    ? "Can't reach CutSmart. Check your connection."
    : error.message || "Something went wrong.";
}

async function fetchEntriesForDate(userId, dateString) {
  const [foodData, exerciseData, weightData] = await Promise.all([
    fetchCalendarJson(`${API_BASE_URL}/api/foods/${userId}?date=${dateString}&all_journeys=1`),
    fetchCalendarJson(`${API_BASE_URL}/api/exercises/${userId}?date=${dateString}&all_journeys=1`),
    fetchCalendarJson(`${API_BASE_URL}/api/weights/${userId}?date=${dateString}&all_journeys=1`),
  ]);

  return {
    food: Array.isArray(foodData?.foods)
      ? foodData.foods.map((entry) => ({
          id: entry.id,
          title: entry.food_name,
          value: `${formatNumber(entry.calories)} kcal${entry.meal_type ? ` - ${entry.meal_type}` : ""}`,
        }))
      : [],
    workout: Array.isArray(exerciseData?.exercises)
      ? exerciseData.exercises.map((entry) => ({
          id: entry.id,
          title: entry.exercise_name,
          value: `${formatNumber(entry.calories_burned)} kcal - ${formatNumber(entry.duration_minutes)} min`,
        }))
      : [],
    weight: weightData?.weight
      ? [
          {
            id: weightData.weight.id,
            // The starting weight comes from the plan, so the activity dots leave it out.
            title: weightData.weight.is_initial ? "Starting weight" : "Weight",
            value: `${formatNumber(weightData.weight.weight_kg)} kg`,
          },
        ]
      : [],
  };
}

async function fetchCalendarJson(url) {
  const response = await apiFetch(url);
  const data = await response.json().catch(() => null);

  if (response.status === 404) {
    return null;
  }

  if (!response.ok) {
    throw new Error(data?.message || `This day is not available right now (error ${response.status}).`);
  }

  return data;
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString(undefined, {
    maximumFractionDigits: 1,
  });
}

export default Calendar;
