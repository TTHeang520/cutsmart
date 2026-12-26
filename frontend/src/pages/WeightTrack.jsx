import { useEffect, useRef, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { Plus, Save, Trash2 } from "lucide-react";
import WeightLineChart from "../components/WeightLineChart";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import DataState from "../components/ui/DataState";
import Dialog from "../components/ui/Dialog";
import PageHeader from "../components/ui/PageHeader";
import ProgressBar from "../components/ui/ProgressBar";
import StatusBanner from "../components/ui/StatusBanner";
import { apiFetch, API_BASE_URL } from "../utils/api";
import { getToday } from "../utils/dateUtils";
import { useLatestPlan } from "../utils/latestPlan";
import { getRangeStats, getWeightStats } from "../utils/weightUtils";
import "../styles/trackers.css";

const CHART_RANGES = [
  { label: "7 days", scope: "Last 7 days", days: 7 },
  { label: "30 days", scope: "Last 30 days", days: 30 },
  { label: "6 mo", scope: "Last 6 months", days: 182 },
  { label: "1 yr", scope: "Last year", days: 365 },
  { label: "All", scope: "Whole journey", days: null },
];

function WeightTrack() {
  const savedUser = localStorage.getItem("user");
  const user = savedUser ? JSON.parse(savedUser) : null;
  const { plan: latestPlan } = useLatestPlan(user?.id);
  const [searchParams] = useSearchParams();
  const today = getToday();
  const [weight, setWeight] = useState("");
  const [loggedDate, setLoggedDate] = useState(today);
  const [note, setNote] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const [activeRange, setActiveRange] = useState(CHART_RANGES[4]);
  const [editingEntry, setEditingEntry] = useState(null);
  const [deletingEntry, setDeletingEntry] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [notice, setNotice] = useState(null);
  const weightRef = useRef(null);
  const noticeRef = useRef(null);
  const log = useServerData(fetchWeightHistory, user?.id, "history");

  useEffect(() => {
    if (searchParams.get("add") === "1") {
      weightRef.current?.focus();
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

  const weights = log.data?.history || [];
  // The journey holds the real starting weight; the plan's current weight changes when the plan is modified.
  const stats = getWeightStats({ weights, plan: latestPlan, journey: log.data?.journey });
  const rangeStats = getRangeStats(weights, activeRange.days, today);
  const goalDistance = Math.abs(stats.startWeight - stats.targetWeight);
  const newestFirst = [...stats.chartData].reverse();
  // Saving a new entry on a date that already has one replaces it.
  const replacedEntry = editingEntry
    ? null
    : weights.find((entry) => !entry.is_initial && entry.logged_date === loggedDate);

  async function handleSubmit(event) {
    event.preventDefault();
    setIsSaving(true);
    setFormError("");
    setNotice(null);

    try {
      const saved = editingEntry
        ? await updateWeightEntry(editingEntry.id, user.id, Number(weight), loggedDate, note)
        : await saveWeightEntry(user.id, Number(weight), loggedDate, note);

      // The save is done here. The reload below reports its own errors, so nobody saves twice.
      log.change((current) => ({
        ...current,
        // The journey keeps its own copy of the starting weight, which the summary uses.
        journey: saved.is_initial && current.journey
          ? { ...current.journey, initial_weight_kg: saved.weight_kg }
          : current.journey,
        history: [...current.history.filter((entry) => entry.id !== saved.id), saved],
      }));
      setNotice({ title: editingEntry ? "Changes saved" : "Weight saved" });
      resetForm();
      log.reload();
    } catch (requestError) {
      setFormError(
        requestError instanceof TypeError
          ? "We couldn't confirm the save. Check your connection and the history before trying again."
          : getErrorText(requestError)
      );
      // The server may have saved it even though the reply was lost, so show what it really holds.
      log.reload();
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete() {
    setIsDeleting(true);
    setDeleteError("");

    try {
      await deleteWeightEntry(deletingEntry.id, user.id);

      if (editingEntry?.id === deletingEntry.id) {
        resetForm();
      }

      log.change((current) => ({
        ...current,
        history: current.history.filter((entry) => entry.id !== deletingEntry.id),
      }));
      setNotice({ title: "Weight entry deleted" });
      setDeletingEntry(null);
      log.reload();
    } catch (requestError) {
      setDeleteError(getErrorText(requestError));
    } finally {
      setIsDeleting(false);
    }
  }

  function handleEdit(entry) {
    setFormError("");
    setNotice(null);
    setEditingEntry(entry);
    setLoggedDate(entry.logged_date);
    setWeight(String(entry.weight_kg));
    setNote(entry.note || "");
    setShowDetails(Boolean(entry.note));
    weightRef.current?.focus();
  }

  function resetForm() {
    setEditingEntry(null);
    setLoggedDate(getToday());
    setWeight("");
    setNote("");
    setShowDetails(false);
    setFormError("");
  }

  return (
    <main className="cs-tracker">
      <PageHeader title="Weight" />

      <Card>
        <h2>Whole journey</h2>
        <dl className="cs-stats">
          <Stat label="Current" value={log.data ? formatWeight(stats.latestWeight) : "--"} />
          <Stat label="Change" value={log.data ? formatChange(stats.weightChange) : "--"} />
          <Stat label="Start" value={log.data ? formatWeight(stats.startWeight) : "--"} />
          <Stat label="Goal" value={log.data ? formatWeight(stats.targetWeight) : "--"} />
        </dl>
        {log.data && stats.startWeight !== null && stats.targetWeight !== null && (
          <ProgressBar
            value={(stats.progressPercent / 100) * goalDistance}
            target={goalDistance}
            label="Progress to goal · kg"
          />
        )}
      </Card>

      <div ref={noticeRef} tabIndex={-1} className="cs-notice">
        {notice && <StatusBanner title={notice.title} onDismiss={() => setNotice(null)} />}
      </div>

      <div className="cs-tracker-grid">
        <Card>
          <h2>{editingEntry ? "Edit weight" : "Add weight"}</h2>
          <form className="cs-form" onSubmit={handleSubmit}>
            <div className="cs-form-row">
              <label>
                Weight (kg)
                <input
                  ref={weightRef}
                  type="number"
                  inputMode="decimal"
                  min="20"
                  max="500"
                  step="0.01"
                  value={weight}
                  onChange={(event) => setWeight(event.target.value)}
                  placeholder="77.9"
                  required
                />
              </label>
              <label>
                Date
                <input
                  type="date"
                  value={loggedDate}
                  onChange={(event) => setLoggedDate(event.target.value)}
                  // The journey's starting weight keeps its date; only its value and note can change.
                  disabled={Boolean(editingEntry?.is_initial)}
                  required
                />
              </label>
            </div>
            {editingEntry?.is_initial ? <p className="cs-hint">The starting weight's date can't be changed.</p> : null}
            {replacedEntry && (
              <p className="cs-hint">
                You already logged {formatWeight(replacedEntry.weight_kg)} on this date. Saving replaces it.
              </p>
            )}
            <details open={showDetails} onToggle={(event) => setShowDetails(event.currentTarget.open)}>
              <summary>Note (optional)</summary>
              <div className="cs-form">
                <label>
                  Note
                  <input type="text" value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} />
                </label>
              </div>
            </details>
            {formError && <StatusBanner tone="error" title={formError} />}
            <div className="cs-actions">
              <Button type="submit" icon={editingEntry ? <Save /> : <Plus />} disabled={isSaving}>
                {isSaving ? "Saving…" : editingEntry ? "Save changes" : "Add weight"}
              </Button>
              {editingEntry && (
                <Button variant="secondary" onClick={resetForm} disabled={isSaving}>Cancel</Button>
              )}
            </div>
          </form>
        </Card>

        <Card>
          <h2>Trend</h2>
          <DataState
            status={log.status === "ready" && weights.length === 0 ? "empty" : log.status}
            emptyText="Add your first weight to see your trend."
            errorText={log.error}
            onRetry={log.reload}
          >
            <div className="cs-range" role="group" aria-label="Trend period">
              {CHART_RANGES.map((range) => (
                <button
                  type="button"
                  key={range.label}
                  aria-label={range.scope}
                  aria-pressed={activeRange === range}
                  onClick={() => setActiveRange(range)}
                >
                  {range.label}
                </button>
              ))}
            </div>
            <WeightLineChart
              entries={rangeStats.entries}
              sampleWhenEmpty={false}
              emptyText="No weight entries in this period."
              lineColor="#a3ec82"
              markerColor="#a3ec82"
              glowColor="#a3ec82"
            />
            <h3>{activeRange.scope}</h3>
            <dl className="cs-stats">
              <Stat label="Average" value={formatWeight(rangeStats.average)} />
              <Stat label="Change" value={formatChange(rangeStats.change)} />
              <Stat label="Lowest" value={formatWeight(rangeStats.lowest?.weight_kg)} />
              <Stat label="Highest" value={formatWeight(rangeStats.highest?.weight_kg)} />
            </dl>
          </DataState>
        </Card>
      </div>

      <Card>
        <h2>Weight history</h2>
        {log.data && log.error && (
          <StatusBanner tone="warning" title="Couldn't refresh your weights" onRetry={log.reload}>
            {log.error} The figures on this page may be out of date.
          </StatusBanner>
        )}
        <DataState
          status={log.status === "ready" && weights.length === 0 ? "empty" : log.status}
          emptyText="No weight entries yet."
          errorText="Your weight history isn't available right now."
          onRetry={log.reload}
        >
          <ul className="cs-entry-list">
            {newestFirst.map((entry, index) => (
              <WeightEntry
                key={entry.id}
                entry={entry}
                previousEntry={newestFirst[index + 1]}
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

      <Dialog open={Boolean(deletingEntry)} title="Delete this weight?" onClose={() => setDeletingEntry(null)}>
        <p>{deletingEntry && `${formatWeight(deletingEntry.weight_kg)} on ${formatLongDate(deletingEntry.logged_date)}`} will be removed for good.</p>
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

function WeightEntry({ entry, previousEntry, isEditing, onEdit, onDelete }) {
  const date = formatLongDate(entry.logged_date);
  const hiddenDate = <span className="cs-visually-hidden"> weight for {date}</span>;

  return (
    <li className={isEditing ? "is-editing" : ""}>
      <div className="cs-entry-text">
        <strong>{date}</strong>
        <small>
          {entry.is_initial
            ? "Starting weight"
            : previousEntry && `${formatChange(entry.weight_kg - previousEntry.weight_kg)} since previous entry`}
        </small>
        {entry.note && <small>{entry.note}</small>}
      </div>
      <span className="cs-entry-value">{formatWeight(entry.weight_kg)}</span>
      <div className="cs-entry-actions">
        <Button variant="ghost" onClick={onEdit}>Edit{hiddenDate}</Button>
        {/* The journey's starting weight can't be deleted. */}
        {!entry.is_initial && <Button variant="ghost" onClick={onDelete}>Delete{hiddenDate}</Button>}
      </div>
    </li>
  );
}

function formatWeight(value) {
  return value === null || value === undefined ? "--" : `${formatNumber(value)} kg`;
}

function formatChange(value) {
  if (value === null || value === undefined) {
    return "--";
  }

  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${formatNumber(Math.abs(value))} kg`;
}

function formatLongDate(dateString) {
  return new Date(`${dateString}T00:00:00`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).replace(",", "");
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

function formatNumber(value) {
  return Number(value || 0).toLocaleString(undefined, {
    maximumFractionDigits: 1,
  });
}

async function fetchWeightHistory(userId) {
  const response = await apiFetch(`${API_BASE_URL}/api/weights/history/${userId}`);
  const data = await response.json().catch(() => ({
    success: false,
    message: `Your weights are not available right now (error ${response.status}).`,
  }));

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "Could not load your weight history.");
  }

  return {
    history: Array.isArray(data.history) ? data.history : [],
    journey: data.journey || null,
  };
}

async function updateWeightEntry(weightId, userId, weightKg, loggedDate, note) {
  const response = await apiFetch(`${API_BASE_URL}/api/weights/${weightId}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      user_id: userId,
      weight_kg: weightKg,
      logged_date: loggedDate,
      note,
    }),
  });

  const data = await response.json().catch(() => ({
    success: false,
    message: `We couldn't confirm your changes (error ${response.status}). Check the history before trying again.`,
  }));

  if (!response.ok || data.success === false) {
    // The backend's message is user-facing, e.g. 409 when another entry already uses that date.
    throw new Error(data.message || "Could not update your weight entry.");
  }

  return data.weight;
}

async function saveWeightEntry(userId, weightKg, loggedDate, note) {
  const response = await apiFetch(`${API_BASE_URL}/api/weights`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      user_id: userId,
      weight_kg: weightKg,
      logged_date: loggedDate,
      note,
    }),
  });

  const data = await response.json().catch(() => ({
    success: false,
    message: `We couldn't confirm the save (error ${response.status}). Check the history before trying again.`,
  }));

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "Could not save your weight entry.");
  }

  return data.weight;
}

async function deleteWeightEntry(weightId, userId) {
  const response = await apiFetch(`${API_BASE_URL}/api/weights/${weightId}`, {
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
    throw new Error(data.message || "Could not delete this weight entry.");
  }
}

export default WeightTrack;
