import { useRef, useState } from "react";
import { Plus, Check } from "lucide-react";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import ProgressBar from "../components/ui/ProgressBar";
import StatusBanner from "../components/ui/StatusBanner";
import DataState from "../components/ui/DataState";
import Dialog from "../components/ui/Dialog";
import PageHeader from "../components/ui/PageHeader";

export default function UiPreview() {
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [retried, setRetried] = useState(false);
  const [message, setMessage] = useState("");
  const initialFocusRef = useRef(null);
  return <main className="cs-preview">
    <PageHeader eyebrow="CutSmart · Development preview" title="Design foundation"
      action={<Button variant="secondary" onClick={() => setOpen(true)}>Open dialog</Button>} />
    <p className="cs-preview-note">Sample states for visual and keyboard review. No account data is used or saved.</p>
    <div className="cs-preview-grid">
      <Card><h2>Daily progress</h2><div className="cs-preview-stack">
        <ProgressBar value={0} target={100} label="Not started · kcal" />
        <ProgressBar value={60} target={100} label="Intake · kcal" />
        <ProgressBar value={100} target={100} label="Target reached · kcal" tone="carbs" />
        <ProgressBar value={130} target={100} label="Above target · kcal" tone="fat" />
        <ProgressBar value={12} target={0} label="Zero target" />
        <p className="cs-preview-note">A target of zero renders no progress indicator.</p>
      </div></Card>
      <Card tone="raised"><h2>Actions</h2><div className="cs-preview-stack">
        <div className="cs-preview-actions">
          <Button icon={<Plus />} onClick={() => setMessage("Sample action selected.")}>Add meal</Button>
          <Button variant="secondary" onClick={() => setOpen(true)}>Review plan</Button>
          <Button variant="ghost" onClick={() => setMessage("Sample action cancelled.")}>Cancel</Button>
          <Button disabled>Saving…</Button>
        </div>
        <p role="status">{message}</p>
        <p className="cs-preview-note">Controls have visible keyboard focus and a minimum height of 44 pixels.</p>
      </div></Card>
      <Card><h2>Feedback</h2><div className="cs-preview-stack">
        {!dismissed ? <StatusBanner tone="info" title="Plan saved" onDismiss={() => setDismissed(true)}>Your current journey continues.</StatusBanner> : <Button variant="ghost" onClick={() => setDismissed(false)}>Restore message</Button>}
        <StatusBanner tone="warning" title="Check your target">Review the estimate before saving.</StatusBanner>
        <StatusBanner tone="error" title="Could not load activity" onRetry={() => setMessage("Retry selected in the preview.")}>Check your connection and retry.</StatusBanner>
      </div></Card>
      <Card><h2>Data states</h2><div className="cs-preview-stack">
        <DataState status="loading" />
        <DataState status="empty" emptyText="No meals logged today." />
        <DataState status={retried ? "ready" : "error"} errorText="Could not load meals." onRetry={() => setRetried(true)}>
          <p role="status">Sample meals loaded after retry.</p>
        </DataState>
        <DataState status="ready"><p><Check size={16} aria-hidden="true" /> Ready content is visible.</p></DataState>
      </div></Card>
    </div>
    <Dialog open={open} title="Review your plan" onClose={() => setOpen(false)} initialFocusRef={initialFocusRef}>
      <label htmlFor="preview-plan-name">Plan name</label>
      <input id="preview-plan-name" ref={initialFocusRef} defaultValue="Balanced strategy" />
      <p className="cs-preview-note">Tab stays inside this dialog. Escape closes it and returns focus to the button that opened it.</p>
      <Button onClick={() => setOpen(false)}>Done</Button>
    </Dialog>
  </main>;
}
