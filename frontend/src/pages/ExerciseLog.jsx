import { useEffect, useRef, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import {
  Activity,
  Bike,
  Dumbbell,
  Footprints,
  Leaf,
  Plus,
  Save,
  StretchHorizontal,
  Trash2,
  Volleyball,
} from "lucide-react";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import DataState from "../components/ui/DataState";
import Dialog from "../components/ui/Dialog";
import PageHeader from "../components/ui/PageHeader";
import ProgressBar from "../components/ui/ProgressBar";
import StatusBanner from "../components/ui/StatusBanner";
import { fetchDailyActivity } from "../utils/activityUtils";
import { apiFetch, API_BASE_URL } from "../utils/api";
import { getCurrentTime, getToday, getWeekDates } from "../utils/dateUtils";
import { useLatestPlan } from "../utils/latestPlan";
import "../styles/trackers.css";

const WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const exerciseCategories = {
  cardio: { label: "Cardio", icon: <Footprints size={20} /> },
  strength: { label: "Strength", icon: <Dumbbell size={20} /> },
  cycling: { label: "Cycling", icon: <Bike size={20} /> },
  flexibility: { label: "Flexibility", icon: <StretchHorizontal size={20} /> },
  sports: { label: "Sports", icon: <Volleyball size={20} /> },
  recovery: { label: "Recovery", icon: <Leaf size={20} /> },
  other: { label: "Other", icon: <Activity size={20} /> },
};

function ExerciseLog() {
  const savedUser = localStorage.getItem("user");
  const user = savedUser ? JSON.parse(savedUser) : null;
  const { plan: latestPlan } = useLatestPlan(user?.id);
  const [searchParams] = useSearchParams();
  const today = getToday();
  const [exerciseName, setExerciseName] = useState("");
  const [duration, setDuration] = useState("");
  const [caloriesBurned, setCaloriesBurned] = useState("");
  const [category, setCategory] = useState("cardio");
  const [loggedDate, setLoggedDate] = useState(today);
  // The day on show. It keeps its last valid value while the date field is being typed in.
  const [viewDate, setViewDate] = useState(today);
  const [loggedTime, setLoggedTime] = useState(getCurrentTime());
  const [notes, setNotes] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const [editingEntry, setEditingEntry] = useState(null);
  const [deletingEntry, setDeletingEntry] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [notice, setNotice] = useState(null);
  const nameRef = useRef(null);
  const noticeRef = useRef(null);

  const weekDates = getWeekDates(viewDate);
  const day = useServerData(fetchExercisesByDate, user?.id, viewDate);
  const week = useServerData(fetchWeekActivity, user?.id, weekDates[0]);

  useEffect(() => {
    if (searchParams.get("add") === "1") {
      nameRef.current?.focus();
    }
  }, [searchParams]);

  useEffect(() => {
    if (notice) {
      noticeRef.current?.focus();
    }
  }, [notice]);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const entries = day.data || [];
  const totalBurned = sumOf(entries, "calories_burned");
  const exerciseTarget = Number(latestPlan?.exercise_deficit) || 0;

  function reload() {
    day.reload();
    week.reload();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setIsSaving(true);
    setFormError("");
    setNotice(null);

    const exerciseData = {
      exercise_name: exerciseName.trim(),
      duration_minutes: Number(duration),
      calories_burned: Number(caloriesBurned),
      logged_date: loggedDate,
      logged_time: loggedTime || getCurrentTime(),
      category,
      notes: notes.trim() || null,
    };

    try {
      const saved = editingEntry
        ? await updateExerciseEntry(editingEntry.id, user.id, exerciseData)
        : await createExerciseEntry(user.id, exerciseData);

      // The save is done here. The reload below reports its own errors, so nobody saves twice.
      day.change((current, date) => [
        ...current.filter((entry) => entry.id !== saved.id),
        ...(saved.logged_date === date ? [saved] : []),
      ]);
      setNotice({ title: editingEntry ? "Changes saved" : "Workout saved" });
      resetForm();
      reload();
    } catch (requestError) {
      setFormError(
        requestError instanceof TypeError
          ? "We couldn't confirm the save. Check your connection and the list before trying again."
          : getErrorText(requestError)
      );
      // The server may have saved it even though the reply was lost, so show what it really holds.
      reload();
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete() {
    setIsDeleting(true);
    setDeleteError("");

    try {
      await deleteExerciseEntry(deletingEntry.id, user.id);

      if (editingEntry?.id === deletingEntry.id) {
        resetForm();
      }

      day.change((current) => current.filter((entry) => entry.id !== deletingEntry.id));
      setNotice({ title: "Workout deleted" });
      setDeletingEntry(null);
      reload();
    } catch (requestError) {
      setDeleteError(getErrorText(requestError));
    } finally {
      setIsDeleting(false);
    }
  }

  function handleEdit(entry) {
    const entryNotes = stripCategoryFromNotes(entry.notes);
    setFormError("");
    setNotice(null);
    setEditingEntry(entry);
    setExerciseName(entry.exercise_name || "");
    setDuration(String(entry.duration_minutes ?? ""));
    setCaloriesBurned(String(entry.calories_burned ?? ""));
    setCategory(getExerciseCategory(entry));
    changeDate(entry.logged_date);
    setLoggedTime(entry.logged_time || getCurrentTime());
    setNotes(entryNotes);
    setShowDetails(Boolean(entryNotes));
    nameRef.current?.focus();
  }

  function changeDate(value) {
    setLoggedDate(value);

    if (value) {
      setViewDate(value);
    }
  }

  function resetForm() {
    setExerciseName("");
    setDuration("");
    setCaloriesBurned("");
    setCategory("cardio");
    setLoggedTime(getCurrentTime());
    setNotes("");
    setShowDetails(false);
    setEditingEntry(null);
    setFormError("");
  }

  return (
    <main className="cs-tracker">
      <PageHeader eyebrow={formatLongDate(viewDate)} title="Workout" />

      <Card>
        <dl className="cs-stats cs-stats--three">
          <Stat label="Burned" value={day.data ? `${formatNumber(totalBurned)} kcal` : "--"} />
          <Stat label="Active time" value={day.data ? `${formatNumber(sumOf(entries, "duration_minutes"))} min` : "--"} />
          <Stat label="Workouts" value={day.data ? entries.length : "--"} />
        </dl>
        {day.data && <BurnProgress burned={totalBurned} target={exerciseTarget} label="Daily burn target" />}
      </Card>

      <div ref={noticeRef} tabIndex={-1} className="cs-notice">
        {notice && <StatusBanner title={notice.title} onDismiss={() => setNotice(null)} />}
      </div>

      <div className="cs-tracker-grid">
        <Card>
          <h2>{editingEntry ? "Edit workout" : "Add workout"}</h2>
          <form className="cs-form" onSubmit={handleSubmit}>
            <label>
              Workout name
              <input
                ref={nameRef}
                type="text"
                value={exerciseName}
                maxLength={100}
                onChange={(event) => setExerciseName(event.target.value)}
                placeholder="e.g. Running, push-ups, cycling"
                required
              />
            </label>
            <div className="cs-form-row">
              <label>
                Duration (min)
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="1440"
                  value={duration}
                  onChange={(event) => setDuration(event.target.value)}
                  placeholder="30"
                  required
                />
              </label>
              <label>
                Burned (kcal)
                <input
                  type="number"
                  inputMode="numeric"
                  min="1"
                  max="10000"
                  value={caloriesBurned}
                  onChange={(event) => setCaloriesBurned(event.target.value)}
                  placeholder="180"
                  required
                />
              </label>
            </div>
            <div className="cs-form-row">
              <label>
                Category
                <select value={category} onChange={(event) => setCategory(event.target.value)}>
                  {Object.entries(exerciseCategories).map(([key, option]) => (
                    <option key={key} value={key}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Date
                <input type="date" value={loggedDate} onChange={(event) => changeDate(event.target.value)} required />
              </label>
            </div>
            <details open={showDetails} onToggle={(event) => setShowDetails(event.currentTarget.open)}>
              <summary>Time and notes (optional)</summary>
              <div className="cs-form">
                <label>
                  Time
                  <input type="time" value={loggedTime} onChange={(event) => setLoggedTime(event.target.value)} />
                </label>
                <label>
                  Notes
                  <input
                    type="text"
                    value={notes}
                    maxLength={500}
                    onChange={(event) => setNotes(event.target.value)}
                  />
                </label>
              </div>
            </details>
            {formError && <StatusBanner tone="error" title={formError} />}
            <div className="cs-actions">
              <Button type="submit" icon={editingEntry ? <Save /> : <Plus />} disabled={isSaving}>
                {isSaving ? "Saving…" : editingEntry ? "Save changes" : "Add workout"}
              </Button>
              {editingEntry && (
                <Button variant="secondary" onClick={resetForm} disabled={isSaving}>Cancel</Button>
              )}
            </div>
          </form>
        </Card>

        <Card>
          <h2>Workouts on {formatLongDate(viewDate)}</h2>
          {day.data && day.error && (
            <StatusBanner tone="warning" title="Couldn't refresh this list" onRetry={reload}>
              {day.error} The list may be out of date.
            </StatusBanner>
          )}
          <DataState
            status={day.status === "ready" && entries.length === 0 ? "empty" : day.status}
            emptyText="No workouts logged for this date."
            errorText={day.error}
            onRetry={day.reload}
          >
            <ul className="cs-entry-list">
              {entries.map((entry) => (
                <WorkoutEntry
                  key={entry.id}
                  entry={entry}
                  isEditing={entry.id === editingEntry?.id}
                  onEdit={() => handleEdit(entry)}
                  onDelete={() => {
                    setDeleteError("");
                    setDeletingEntry(entry);
                  }}
                />
              ))}
            </ul>
          </DataState>
        </Card>
      </div>

      <Card>
        <h2>{weekDates.includes(today) ? "This week" : `Week of ${formatLongDate(weekDates[0])}`}</h2>
        <DataState
          status={week.error ? "error" : week.status}
          errorText="Your weekly summary isn't available right now."
          onRetry={week.reload}
        >
          <WeeklyOverview weekDates={weekDates} activity={week.data || []} today={today} exerciseTarget={exerciseTarget} />
        </DataState>
      </Card>

      <Dialog open={Boolean(deletingEntry)} title="Delete this workout?" onClose={() => setDeletingEntry(null)}>
        <p>{deletingEntry?.exercise_name} on {deletingEntry && formatLongDate(deletingEntry.logged_date)} will be removed for good.</p>
        {deleteError && <StatusBanner tone="error" title={deleteError} />}
        <div className="cs-actions">
          <Button icon={<Trash2 />} onClick={handleDelete} disabled={isDeleting}>{isDeleting ? "Deleting…" : "Delete"}</Button>
          <Button variant="secondary" onClick={() => setDeletingEntry(null)}>Keep it</Button>
        </div>
      </Dialog>
    </main>
  );
}

function Stat({ label, value }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

// ProgressBar marks anything over target as a warning, but burning more than planned isn't a problem.
function BurnProgress({ burned, target, label }) {
  if (target > 0 && burned >= target) {
    return <p className="cs-hint cs-target-reached">{label} reached: {formatNumber(burned)} of {formatNumber(target)} kcal</p>;
  }

  return <ProgressBar value={burned} target={target} label={`${label} · kcal`} />;
}

function WorkoutEntry({ entry, isEditing, onEdit, onDelete }) {
  const category = exerciseCategories[getExerciseCategory(entry)];
  const notes = stripCategoryFromNotes(entry.notes);
  const hiddenName = <span className="cs-visually-hidden"> {entry.exercise_name}</span>;

  return (
    <li className={isEditing ? "is-editing" : ""}>
      <span className="cs-entry-icon" aria-hidden="true">{category.icon}</span>
      <div className="cs-entry-text">
        <strong>{entry.exercise_name}</strong>
        <small>{formatNumber(entry.duration_minutes)} min · {entry.logged_time} · {category.label}</small>
        {notes && <small>{notes}</small>}
      </div>
      <span className="cs-entry-value">{formatNumber(entry.calories_burned)} kcal</span>
      <div className="cs-entry-actions">
        <Button variant="ghost" onClick={onEdit}>Edit{hiddenName}</Button>
        <Button variant="ghost" onClick={onDelete}>Delete{hiddenName}</Button>
      </div>
    </li>
  );
}

function WeeklyOverview({ weekDates, activity, today, exerciseTarget }) {
  const workoutDates = new Set(activity.filter((day) => day.exercise_entries > 0).map((day) => day.date));
  const totalBurned = sumOf(activity, "calories_burned");

  return (
    <>
      <ul className="cs-week">
        {weekDates.map((date, index) => (
          <li
            key={date}
            className={workoutDates.has(date) ? "has-workout" : ""}
            aria-current={date === today ? "date" : undefined}
          >
            {WEEKDAY_LABELS[index]}
            <span className="cs-visually-hidden">{workoutDates.has(date) ? ": workout logged" : ": no workout"}</span>
          </li>
        ))}
      </ul>
      <dl className="cs-stats cs-stats--three">
        <Stat label="Burned" value={`${formatNumber(totalBurned)} kcal`} />
        <Stat label="Active time" value={`${formatNumber(sumOf(activity, "active_minutes"))} min`} />
        <Stat label="Workout days" value={workoutDates.size} />
      </dl>
      <BurnProgress burned={totalBurned} target={exerciseTarget * 7} label="Weekly burn target" />
    </>
  );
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

function stripCategoryFromNotes(notes) {
  // Notes are null when none were entered; default parameters only cover undefined.
  return (notes || "").replace(/^\[category:[^\]]+\]\s*/, "");
}

function getExerciseCategory(entry) {
  if (entry.category && exerciseCategories[entry.category]) {
    return entry.category;
  }
  const categoryMatch = entry.notes?.match(/^\[category:([^\]]+)\]/);

  if (categoryMatch?.[1] && exerciseCategories[categoryMatch[1]]) {
    return categoryMatch[1];
  }

  const name = entry.exercise_name?.toLowerCase() || "";

  if (name.includes("cycle") || name.includes("bike")) return "cycling";
  if (name.includes("stretch") || name.includes("yoga")) return "flexibility";
  if (name.includes("push") || name.includes("lift") || name.includes("strength")) return "strength";
  if (name.includes("ball") || name.includes("tennis") || name.includes("sport")) return "sports";
  if (name.includes("walk") || name.includes("run") || name.includes("jog")) return "cardio";
  if (name.includes("rest") || name.includes("recover")) return "recovery";

  return "other";
}

function sumOf(items, field) {
  return items.reduce((total, item) => total + Number(item[field] || 0), 0);
}

function formatLongDate(dateString) {
  return new Date(`${dateString}T00:00:00`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).replace(",", "");
}

function fetchWeekActivity(userId, monday) {
  return fetchDailyActivity(userId, monday, getWeekDates(monday)[6]);
}

async function fetchExercisesByDate(userId, loggedDate) {
  const response = await apiFetch(`${API_BASE_URL}/api/exercises/${userId}?date=${loggedDate}`);
  const data = await response.json().catch(() => ({
    success: false,
    message: `Your workouts are not available right now (error ${response.status}).`,
  }));

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "Could not load your workouts.");
  }

  return Array.isArray(data.exercises) ? data.exercises : [];
}

async function updateExerciseEntry(exerciseId, userId, exerciseData) {
  const response = await apiFetch(`${API_BASE_URL}/api/exercises/${exerciseId}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      user_id: userId,
      ...exerciseData,
    }),
  });
  const data = await response.json().catch(() => ({
    success: false,
    message: `We couldn't confirm your changes (error ${response.status}). Check the list before trying again.`,
  }));

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "Could not update your workout.");
  }

  return data.exercise;
}

async function createExerciseEntry(userId, exerciseData) {
  const response = await apiFetch(`${API_BASE_URL}/api/exercises`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      user_id: userId,
      ...exerciseData,
    }),
  });
  const data = await response.json().catch(() => ({
    success: false,
    message: `We couldn't confirm the save (error ${response.status}). Check the list before trying again.`,
  }));

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "Could not save your workout.");
  }

  return data.exercise;
}

async function deleteExerciseEntry(exerciseId, userId) {
  const response = await apiFetch(`${API_BASE_URL}/api/exercises/${exerciseId}`, {
    method: "DELETE",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ user_id: userId }),
  });
  const data = await response.json().catch(() => ({
    success: false,
    message: `We couldn't confirm the delete (error ${response.status}).`,
  }));

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "Could not delete this workout.");
  }

  return data;
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString(undefined, {
    maximumFractionDigits: 1,
  });
}

export default ExerciseLog;
