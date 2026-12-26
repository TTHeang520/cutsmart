import { useEffect, useState } from "react";
import { apiFetch } from "./api";

const DEFAULT_PREFERENCES = { track_macros: false };

// Kept in memory only, per user, so moving between pages does not flash the default value.
const cache = new Map();
// Counts saves per user, so a slow read that started before a save cannot undo it.
const saveCounts = new Map();

function getSaveCount(userId) {
  return saveCounts.get(userId) || 0;
}

async function requestPreferences(userId, options, fallbackMessage) {
  let response;

  try {
    response = await apiFetch(`/api/users/${userId}/preferences`, options);
  } catch {
    // No connection: the browser's own text ("Failed to fetch") does not help the user.
    throw new Error(fallbackMessage);
  }

  const data = await response.json().catch(() => null);

  if (!response.ok || typeof data?.preferences?.track_macros !== "boolean") {
    throw new Error(data?.message || fallbackMessage);
  }

  return { track_macros: data.preferences.track_macros };
}

// Reads the preferences from the server. Rejects when they cannot be loaded.
export async function fetchPreferences(userId) {
  const saveCount = getSaveCount(userId);
  const preferences = await requestPreferences(
    userId,
    undefined,
    "Your preferences could not be loaded.",
  );

  if (saveCount !== getSaveCount(userId) && cache.has(userId)) {
    return cache.get(userId);
  }

  cache.set(userId, preferences);
  return preferences;
}

// Saves the setting and returns the stored preferences. Rejects when it could not be saved.
export async function saveTrackMacros(userId, value) {
  const preferences = await requestPreferences(
    userId,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: userId, track_macros: value }),
    },
    "Your preference could not be saved.",
  );

  saveCounts.set(userId, getSaveCount(userId) + 1);
  cache.set(userId, preferences);
  return preferences;
}

function initialState(userId) {
  return {
    userId,
    preferences: cache.get(userId) || DEFAULT_PREFERENCES,
    isLoading: Boolean(userId) && !cache.has(userId),
    error: null,
  };
}

// { preferences, isLoading, error, setTrackMacros }
// - preferences is always usable: the last known values, or macros off when nothing could be loaded.
// - error is a message for the user, or null.
// - setTrackMacros(value) resolves to true when saved and false when not (then see error).
export function usePreferences(userId) {
  const [stored, setStored] = useState(() => initialState(userId));
  // After the user changes, ignore the previous user's values until the new ones arrive.
  const state = stored.userId === userId ? stored : initialState(userId);

  useEffect(() => {
    if (!userId) {
      return;
    }

    let isCurrent = true;

    fetchPreferences(userId)
      .then((preferences) => {
        if (isCurrent) {
          setStored({ userId, preferences, isLoading: false, error: null });
        }
      })
      .catch((error) => {
        if (isCurrent) {
          setStored({ ...initialState(userId), isLoading: false, error: error.message });
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [userId]);

  async function setTrackMacros(value) {
    try {
      const preferences = await saveTrackMacros(userId, value);
      setStored({ userId, preferences, isLoading: false, error: null });
      return true;
    } catch (error) {
      setStored({ ...initialState(userId), isLoading: false, error: error.message });
      return false;
    }
  }

  return {
    preferences: state.preferences,
    isLoading: state.isLoading,
    error: state.error,
    setTrackMacros,
  };
}
