import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { Apple, Coffee, Plus, Save, Settings, Trash2, Utensils } from "lucide-react";
import FoodSearch from "../components/FoodSearch";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import DataState from "../components/ui/DataState";
import Dialog from "../components/ui/Dialog";
import PageHeader from "../components/ui/PageHeader";
import ProgressBar from "../components/ui/ProgressBar";
import StatusBanner from "../components/ui/StatusBanner";
import { apiFetch, API_BASE_URL } from "../utils/api";
import { getCurrentTime, getToday } from "../utils/dateUtils";
import { useLatestPlan } from "../utils/latestPlan";
import { usePreferences } from "../utils/preferences";
import "../styles/food-search.css";

const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const MACRO_FIELDS = ["protein_g", "carbs_g", "fat_g"];

function FoodLog() {
  const savedUser = localStorage.getItem("user");
  const user = savedUser ? JSON.parse(savedUser) : null;
  const { plan: latestPlan } = useLatestPlan(user?.id);
  const { preferences, error: preferencesError } = usePreferences(user?.id);
  const [searchParams] = useSearchParams();
  const today = getToday();
  const [mealName, setMealName] = useState("");
  const [calories, setCalories] = useState("");
  const [mealType, setMealType] = useState("lunch");
  const [loggedDate, setLoggedDate] = useState(today);
  // The day on show. It keeps its last valid value while the date field is being typed in.
  const [viewDate, setViewDate] = useState(today);
  const [loggedTime, setLoggedTime] = useState(getCurrentTime());
  const [protein, setProtein] = useState("");
  const [carbs, setCarbs] = useState("");
  const [fat, setFat] = useState("");
  const [notes, setNotes] = useState("");
  const [photo, setPhoto] = useState(null);
  const [photoInputKey, setPhotoInputKey] = useState(0);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  // The food last picked in the search. Database foods are per 100 g and scale with the amount.
  const [pickedFood, setPickedFood] = useState(null);
  const [amount, setAmount] = useState("100");
  const [editingEntry, setEditingEntry] = useState(null);
  const [deletingEntry, setDeletingEntry] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formError, setFormError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [notice, setNotice] = useState(null);
  const searchRef = useRef(null);
  const nameRef = useRef(null);
  const amountRef = useRef(null);
  const formRef = useRef(null);
  const detailsRef = useRef(null);
  const noticeRef = useRef(null);

  const day = useServerData(fetchFoodsByDate, user?.id, viewDate);

  useEffect(() => {
    if (searchParams.get("add") === "1") {
      searchRef.current?.focus();
    }
  }, [searchParams]);

  useEffect(() => {
    if (notice) {
      noticeRef.current?.focus();
    }
  }, [notice]);

  useEffect(() => {
    // The result list closes after a pick, so move the focus to the next step.
    if (pickedFood?.per100g) {
      amountRef.current?.focus();
      amountRef.current?.select();
    } else if (pickedFood) {
      formRef.current?.focus();
    }
  }, [pickedFood]);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const entries = day.data || [];
  const totalCalories = entries.reduce((total, entry) => total + Number(entry.calories || 0), 0);
  const targetCalories = Number(latestPlan?.target_calories) || 0;
  const remainingCalories = targetCalories - totalCalories;
  // An entry that already has macros keeps showing them, so editing it can't wipe them.
  const showMacros = preferences.track_macros || hasMacros(editingEntry);

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError("");
    setNotice(null);

    const photoError = getPhotoError(photo);

    if (photoError) {
      setFormError(photoError);
      return;
    }

    setIsSaving(true);
    const foodData = {
      food_name: mealName.trim(),
      calories: Number(calories),
      meal_type: mealType,
      logged_date: loggedDate,
      logged_time: loggedTime,
      // Never save values the user can't see.
      protein_g: showMacros ? protein : "",
      carbs_g: showMacros ? carbs : "",
      fat_g: showMacros ? fat : "",
      notes,
    };

    try {
      const savedFood = editingEntry
        ? await updateFoodEntry(editingEntry.id, user.id, foodData)
        : await createFoodEntry(user.id, foodData);
      const { photoPath, warning } = await savePhotoChange(savedFood);
      const saved = { ...savedFood, photo_path: photoPath };

      // The save is done here. The reload below reports its own errors, so nobody saves twice.
      day.change((current, date) => [
        ...current.filter((entry) => entry.id !== saved.id),
        ...(saved.logged_date === date ? [saved] : []),
      ]);
      setNotice({ title: editingEntry ? "Changes saved" : "Meal saved", warning });
      resetForm();
      day.reload();
    } catch (requestError) {
      setFormError(
        requestError instanceof TypeError
          ? "We couldn't confirm the save. Check your connection and the list before trying again."
          : getErrorText(requestError)
      );
      // The server may have saved it even though the reply was lost, so show what it really holds.
      day.reload();
    } finally {
      setIsSaving(false);
    }
  }

  // The meal is already saved here, so a photo problem is only a warning.
  async function savePhotoChange(savedFood) {
    const photoPath = savedFood.photo_path;

    try {
      if (photo) {
        const uploaded = await uploadFoodPhoto(savedFood.id, user.id, photo);
        return { photoPath: uploaded.photo_path };
      }

      if (removePhoto && photoPath) {
        await deleteFoodPhoto(savedFood.id, user.id);
        return { photoPath: null };
      }
    } catch (photoError) {
      return {
        photoPath,
        warning: `${photo ? "The photo was not added." : "The photo was not removed."} ${getErrorText(photoError)}`,
      };
    }

    return { photoPath };
  }

  async function handleDelete() {
    setIsDeleting(true);
    setDeleteError("");

    try {
      await deleteFoodEntry(deletingEntry.id, user.id);

      if (editingEntry?.id === deletingEntry.id) {
        resetForm();
      }

      day.change((current) => current.filter((entry) => entry.id !== deletingEntry.id));
      setNotice({ title: "Meal deleted" });
      setDeletingEntry(null);
      day.reload();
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
    setPickedFood(null);
    setMealName(entry.food_name || "");
    fillNutrition(entry);
    setMealType(entry.meal_type || "lunch");
    changeDate(entry.logged_date);
    setLoggedTime(entry.logged_time || getCurrentTime());
    setNotes(entry.notes || "");
    setPhoto(null);
    setRemovePhoto(false);
    setPhotoInputKey((key) => key + 1);
    setShowDetails(Boolean(hasMacros(entry) || entry.notes || entry.photo_path));
    nameRef.current?.focus();
  }

  function handlePick(food) {
    setFormError("");
    setNotice(null);
    setPickedFood(food);
    setAmount("100");
    setMealName(food.food_name);
    fillNutrition(food.per100g ? scaleNutrition(food, 100) : food);

    if (showMacros && hasMacros(food)) {
      setShowDetails(true);
    }
  }

  function handleAmountChange(value) {
    setAmount(value);

    if (Number(value) > 0) {
      fillNutrition(scaleNutrition(pickedFood, Number(value)));
    }
  }

  function fillNutrition(food) {
    setCalories(formatOptional(food.calories));
    setProtein(formatOptional(food.protein_g));
    setCarbs(formatOptional(food.carbs_g));
    setFat(formatOptional(food.fat_g));
  }

  function changeDate(value) {
    setLoggedDate(value);

    if (value) {
      setViewDate(value);
    }
  }

  function resetForm() {
    setMealName("");
    fillNutrition({});
    setMealType("lunch");
    setLoggedTime(getCurrentTime());
    setNotes("");
    setPhoto(null);
    setPhotoInputKey((key) => key + 1);
    setRemovePhoto(false);
    setShowDetails(false);
    setPickedFood(null);
    setEditingEntry(null);
    setFormError("");
  }

  // The browser can't point at a wrong value inside a closed section, so open it first.
  function revealInvalidField(event) {
    if (detailsRef.current?.contains(event.target)) {
      detailsRef.current.open = true;
    }
  }

  return (
    <main className="food-page">
      <PageHeader
        eyebrow={formatLongDate(viewDate)}
        title="Food"
        action={<Link className="food-page-link" to="/settings"><Settings size={18} aria-hidden="true" />Settings</Link>}
      />

      <Card>
        <dl className="food-stats">
          <Stat
            label={remainingCalories >= 0 ? "Remaining" : "Over target"}
            value={day.data && targetCalories ? `${formatNumber(Math.abs(remainingCalories))} kcal` : "--"}
          />
          <Stat label="Eaten" value={day.data ? `${formatNumber(totalCalories)} kcal` : "--"} />
          <Stat label="Target" value={targetCalories ? `${formatNumber(targetCalories)} kcal` : "--"} />
        </dl>
        {day.data && <ProgressBar value={totalCalories} target={targetCalories} label="Daily target · kcal" />}
      </Card>

      <div ref={noticeRef} tabIndex={-1} className="food-notice">
        {notice && (
          <StatusBanner
            tone={notice.warning ? "warning" : "info"}
            title={notice.title}
            onDismiss={() => setNotice(null)}
          >
            {notice.warning}
          </StatusBanner>
        )}
      </div>

      <div className="food-grid">
        <Card>
          <h2>{editingEntry ? "Edit meal" : "Add meal"}</h2>
          <FoodSearch userId={user.id} onPick={handlePick} inputRef={searchRef} />

          <form
            ref={formRef}
            tabIndex={-1}
            className="food-form"
            aria-label="Meal details"
            onSubmit={handleSubmit}
            onInvalidCapture={revealInvalidField}
          >
            <label>
              Meal name
              <input
                ref={nameRef}
                type="text"
                value={mealName}
                maxLength={100}
                onChange={(event) => setMealName(event.target.value)}
                placeholder="e.g. Chicken rice"
                required
              />
            </label>
            {pickedFood?.per100g && (
              <label>
                Amount (g)
                <input
                  ref={amountRef}
                  type="number"
                  inputMode="decimal"
                  min="1"
                  max="10000"
                  step="any"
                  value={amount}
                  onChange={(event) => handleAmountChange(event.target.value)}
                  required
                />
                <span className="food-hint">Changing the amount updates the values. Estimate — check the label.</span>
              </label>
            )}
            <div className="food-form-row">
              <label>
                Calories (kcal)
                <input
                  type="number"
                  inputMode="decimal"
                  min="1"
                  max="10000"
                  step="any"
                  value={calories}
                  onChange={(event) => setCalories(event.target.value)}
                  placeholder="520"
                  required
                />
              </label>
              <label>
                Meal type
                <select value={mealType} onChange={(event) => setMealType(event.target.value)}>
                  <option value="breakfast">Breakfast</option>
                  <option value="lunch">Lunch</option>
                  <option value="dinner">Dinner</option>
                  <option value="snack">Snack</option>
                </select>
              </label>
            </div>
            <div className="food-form-row">
              <label>
                Date
                <input type="date" value={loggedDate} onChange={(event) => changeDate(event.target.value)} required />
              </label>
              <label>
                Time
                <input type="time" value={loggedTime} onChange={(event) => setLoggedTime(event.target.value)} required />
              </label>
            </div>
            <details
              ref={detailsRef}
              open={showDetails}
              onToggle={(event) => setShowDetails(event.currentTarget.open)}
            >
              <summary>More details (optional)</summary>
              <div className="food-more-fields">
                {showMacros && (
                  <div className="food-form-row food-form-row--three">
                    <MacroInput label="Protein (g)" value={protein} onChange={setProtein} />
                    <MacroInput label="Carbs (g)" value={carbs} onChange={setCarbs} />
                    <MacroInput label="Fat (g)" value={fat} onChange={setFat} />
                  </div>
                )}
                {!showMacros && preferencesError && (
                  <p className="food-hint">{preferencesError} Protein, carbs and fat are hidden for now.</p>
                )}
                <label>
                  Notes
                  <input type="text" value={notes} maxLength={500} onChange={(event) => setNotes(event.target.value)} />
                </label>
                <label>
                  Food photo
                  <input
                    key={photoInputKey}
                    type="file"
                    accept={PHOTO_TYPES.join(",")}
                    onChange={(event) => setPhoto(event.target.files?.[0] || null)}
                  />
                  <span className="food-hint">
                    {editingEntry?.photo_path ? "A new photo replaces the current one." : "JPG, PNG or WebP, up to 5 MB."}
                  </span>
                </label>
                {editingEntry?.photo_path && !photo && (
                  <label className="food-checkbox">
                    <input
                      type="checkbox"
                      checked={removePhoto}
                      onChange={(event) => setRemovePhoto(event.target.checked)}
                    />
                    Remove current photo
                  </label>
                )}
              </div>
            </details>
            {formError && <StatusBanner tone="error" title={formError} />}
            <div className="food-actions">
              <Button type="submit" icon={editingEntry ? <Save /> : <Plus />} disabled={isSaving}>
                {isSaving ? "Saving…" : editingEntry ? "Save changes" : "Add meal"}
              </Button>
              {editingEntry && (
                <Button variant="secondary" onClick={resetForm} disabled={isSaving}>Cancel</Button>
              )}
            </div>
          </form>
        </Card>

        <Card>
          <h2>Meals on {formatLongDate(viewDate)}</h2>
          {day.data && day.error && (
            <StatusBanner tone="warning" title="Couldn't refresh this list" onRetry={day.reload}>
              {day.error} The list may be out of date.
            </StatusBanner>
          )}
          <DataState
            status={day.status === "ready" && entries.length === 0 ? "empty" : day.status}
            emptyText="No meals logged for this date."
            errorText={day.error}
            onRetry={day.reload}
          >
            <ul className="food-list">
              {entries.map((entry) => (
                <MealEntry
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

      <Dialog open={Boolean(deletingEntry)} title="Delete this meal?" onClose={() => setDeletingEntry(null)}>
        <p>{deletingEntry?.food_name} on {deletingEntry && formatLongDate(deletingEntry.logged_date)} will be removed for good.</p>
        {deleteError && <StatusBanner tone="error" title={deleteError} />}
        <div className="food-actions">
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

function MacroInput({ label, value, onChange }) {
  return (
    <label>
      {label}
      <input
        type="number"
        inputMode="decimal"
        min="0"
        max="1000"
        step="any"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function MealEntry({ entry, isEditing, onEdit, onDelete }) {
  const hiddenName = <span className="food-visually-hidden"> {entry.food_name}</span>;

  return (
    <li className={isEditing ? "is-editing" : ""}>
      {entry.photo_path ? (
        <img src={`${API_BASE_URL}/api/uploads/${entry.photo_path}`} alt="" />
      ) : (
        <span className="food-list-icon" aria-hidden="true">{getMealIcon(entry.food_name)}</span>
      )}
      <div className="food-list-text">
        <strong>{entry.food_name}</strong>
        <small>{formatMealMeta(entry)}</small>
        {entry.notes && <small>{entry.notes}</small>}
      </div>
      <span className="food-list-value">{formatNumber(entry.calories)} kcal</span>
      <div className="food-list-actions">
        <Button variant="ghost" onClick={onEdit}>Edit{hiddenName}</Button>
        <Button variant="ghost" onClick={onDelete}>Delete{hiddenName}</Button>
      </div>
    </li>
  );
}

// Loads server data for one key. A failed reload keeps the last good data and reports the error next to it.
// Same helper as in the Workout, Weight and Calendar pages.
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

function hasMacros(food) {
  return MACRO_FIELDS.some((field) => food?.[field] !== null && food?.[field] !== undefined);
}

// Turns values per 100 g into values for this amount. A value the database doesn't have stays empty.
function scaleNutrition(food, grams) {
  const scale = (value, decimals) =>
    value === null || value === undefined ? null : Number(((value * grams) / 100).toFixed(decimals));

  return {
    calories: scale(food.calories, 0),
    protein_g: scale(food.protein_g, 1),
    carbs_g: scale(food.carbs_g, 1),
    fat_g: scale(food.fat_g, 1),
  };
}

function formatLongDate(dateString) {
  return new Date(`${dateString}T00:00:00`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).replace(",", "");
}

function getMealIcon(mealName = "") {
  const name = mealName.toLowerCase();

  if (name.includes("coffee") || name.includes("tea") || name.includes("drink")) {
    return <Coffee size={24} />;
  }

  if (name.includes("fruit") || name.includes("banana") || name.includes("yogurt")) {
    return <Apple size={24} />;
  }

  return <Utensils size={24} />;
}

function formatMealMeta(entry) {
  const label = formatLabel(entry.meal_type);
  const time = entry.logged_time || "--:--";
  const macros = [
    entry.protein_g !== null && entry.protein_g !== undefined ? `${formatNumber(entry.protein_g)}g protein` : null,
    entry.carbs_g !== null && entry.carbs_g !== undefined ? `${formatNumber(entry.carbs_g)}g carbs` : null,
    entry.fat_g !== null && entry.fat_g !== undefined ? `${formatNumber(entry.fat_g)}g fat` : null,
  ].filter(Boolean);

  return [label, time, ...macros].join(" · ");
}

async function fetchFoodsByDate(userId, loggedDate) {
  const response = await apiFetch(`${API_BASE_URL}/api/foods/${userId}?date=${loggedDate}`);
  const data = await response.json().catch(() => ({
    success: false,
    message: `Your meals are not available right now (error ${response.status}).`,
  }));

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "Could not load your meals.");
  }

  return Array.isArray(data.foods) ? data.foods : [];
}

async function createFoodEntry(userId, foodData) {
  const response = await apiFetch(`${API_BASE_URL}/api/foods`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      user_id: userId,
      ...foodData,
    }),
  });
  const data = await response.json().catch(() => ({
    success: false,
    message: `We couldn't confirm the save (error ${response.status}). Check the list before trying again.`,
  }));

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "Could not save your meal.");
  }

  return data.food;
}

async function updateFoodEntry(foodId, userId, foodData) {
  const response = await apiFetch(`${API_BASE_URL}/api/foods/${foodId}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      user_id: userId,
      ...foodData,
    }),
  });
  const data = await response.json().catch(() => ({
    success: false,
    message: `We couldn't confirm your changes (error ${response.status}). Check the list before trying again.`,
  }));

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "Could not update your meal.");
  }

  return data.food;
}

async function deleteFoodPhoto(foodId, userId) {
  const response = await apiFetch(`${API_BASE_URL}/api/foods/${foodId}/photo`, {
    method: "DELETE",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ user_id: userId }),
  });
  const data = await response.json().catch(() => ({
    success: false,
    message: `The server answered with error ${response.status}.`,
  }));

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "Could not remove the food photo.");
  }
}

function formatOptional(value) {
  return value === null || value === undefined ? "" : String(value);
}

function getPhotoError(photo) {
  if (!photo) {
    return "";
  }

  if (!PHOTO_TYPES.includes(photo.type)) {
    return "Photo must be a JPG, PNG, or WebP image.";
  }

  if (photo.size > MAX_PHOTO_BYTES) {
    return "Photo must not exceed 5 MB.";
  }

  return "";
}

async function uploadFoodPhoto(foodId, userId, photo) {
  const formData = new FormData();
  formData.append("user_id", userId);
  formData.append("photo", photo);

  const response = await apiFetch(`${API_BASE_URL}/api/foods/${foodId}/photo`, {
    method: "POST",
    body: formData,
  });
  const data = await response.json().catch(() => ({
    success: false,
    message: `The server answered with error ${response.status}.`,
  }));

  if (!response.ok || data.success === false) {
    throw new Error(data.message || "Could not upload the food photo.");
  }

  return data;
}

async function deleteFoodEntry(foodId, userId) {
  const response = await apiFetch(`${API_BASE_URL}/api/foods/${foodId}`, {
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
    throw new Error(data.message || "Could not delete this meal.");
  }

  return data;
}

function formatLabel(value) {
  if (!value) {
    return "";
  }

  return value
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString(undefined, {
    maximumFractionDigits: 1,
  });
}

export default FoodLog;
