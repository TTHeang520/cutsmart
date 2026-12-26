import { useEffect, useState } from "react";

// Loads server data for one key. A failed reload keeps the last good data and reports the error next to it.
// Used by the Food, Workout, Weight and Calendar pages.
export function useServerData(load, userId, key) {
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

// Plain message for a failed request; a TypeError means the request never reached the server.
export function getErrorText(error) {
  return error instanceof TypeError
    ? "Can't reach CutSmart. Check your connection."
    : error.message || "Something went wrong.";
}
