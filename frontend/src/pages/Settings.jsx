import { useEffect, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import Card from "../components/ui/Card";
import PageHeader from "../components/ui/PageHeader";
import StatusBanner from "../components/ui/StatusBanner";
import { usePreferences } from "../utils/preferences";
import "../styles/settings.css";

function Settings() {
  const savedUser = localStorage.getItem("user");
  const user = savedUser ? JSON.parse(savedUser) : null;
  const [attempt, setAttempt] = useState(0);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <main className="settings-page">
      <PageHeader title="Settings" />

      <Card>
        <h2>Food log</h2>
        {/* A new key loads the preferences again. */}
        <MacroSetting key={attempt} userId={user.id} onRetry={() => setAttempt((value) => value + 1)} />
      </Card>

      <Card>
        <h2>Install CutSmart</h2>
        <p>Add CutSmart to your home screen to open it like an app. You still need a connection to see and log your data.</p>
        <h3>iPhone (Safari)</h3>
        <ol>
          <li>Open CutSmart in Safari.</li>
          <li>Tap Share.</li>
          <li>Tap Add to Home Screen.</li>
        </ol>
        <h3>Android (Chrome)</h3>
        <ol>
          <li>Open CutSmart in Chrome.</li>
          <li>Open the menu (⋮).</li>
          <li>Tap Install app.</li>
        </ol>
      </Card>
    </main>
  );
}

function MacroSetting({ userId, onRetry }) {
  const { preferences, isLoading, error, setTrackMacros } = usePreferences(userId);
  const [saveState, setSaveState] = useState("idle");
  const inputRef = useRef(null);
  const isSaving = saveState === "saving";
  const saveFailed = saveState === "failed";
  // When loading failed we don't know the real setting, so don't let the switch overwrite it.
  const loadFailed = Boolean(error) && saveState === "idle";

  useEffect(() => {
    // The switch loses focus while it is disabled for saving.
    if (saveState === "saved" || saveState === "failed") {
      inputRef.current?.focus();
    }
  }, [saveState]);

  async function handleChange(event) {
    const { checked } = event.target;
    setSaveState("saving");
    setSaveState((await setTrackMacros(checked)) ? "saved" : "failed");
  }

  return (
    <>
      <label className="settings-switch">
        <span>
          <strong>Track macros</strong>
          <small>Show protein, carbs and fat when you log food. Calories are always tracked.</small>
        </span>
        <input
          ref={inputRef}
          type="checkbox"
          role="switch"
          checked={preferences.track_macros}
          disabled={isLoading || isSaving || loadFailed}
          onChange={handleChange}
        />
      </label>
      <p className="settings-status" role="status">
        {isLoading ? "Loading…" : isSaving ? "Saving…" : saveState === "saved" ? "Saved" : ""}
      </p>
      {loadFailed && <StatusBanner tone="error" title={error} onRetry={onRetry} />}
      {saveFailed && <StatusBanner tone="error" title={error || "Your preference could not be saved."} />}
    </>
  );
}

export default Settings;
