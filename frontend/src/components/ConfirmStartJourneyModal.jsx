import { useRef } from "react";
import Button from "./ui/Button";
import Dialog from "./ui/Dialog";
import "../styles/goals.css";

// Shown before the user starts a plan that will archive the current journey.
function ConfirmStartJourneyModal({ onCancel, onConfirm }) {
  const copyRef = useRef(null);

  return (
    <Dialog open title="Start a new journey?" onClose={onCancel} initialFocusRef={copyRef}>
      <p ref={copyRef} tabIndex={-1} className="goal-dialog-copy">
        When you save the new plan, your current journey is archived and a new one starts. Archived
        journeys stay in Journey history, and your calendar and streak keep your past logs.
      </p>
      <div className="goal-actions">
        <Button onClick={onConfirm}>Start new journey</Button>
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
    </Dialog>
  );
}

export default ConfirmStartJourneyModal;
