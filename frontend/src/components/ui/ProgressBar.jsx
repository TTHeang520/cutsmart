import { useId } from "react";
import "./ui.css";

// showOver={false}: going past the target is fine (e.g. a workout), so no "over" warning.
export default function ProgressBar({ value, target, label, tone = "accent", showOver = true }) {
  const labelId = useId();
  if (!Number.isFinite(target) || target <= 0 || !Number.isFinite(value)) return null;
  const amount = Math.max(0, value);
  const percent = Math.min(amount / target, 1) * 100;
  const format = (number) => number.toLocaleString(undefined, { maximumFractionDigits: 2 });
  const over = showOver && amount > target ? `${format(amount - target)} over` : null;
  return (
    <div className={`cs-progress cs-progress--${tone}`}>
      <div className="cs-progress-label"><span id={labelId}>{label}</span><span>{format(amount)} / {format(target)}</span></div>
      <div className="cs-progress-track" role="progressbar" aria-labelledby={labelId}
        aria-valuemin={0} aria-valuemax={target} aria-valuenow={Math.min(amount, target)}
        aria-valuetext={`${format(amount)} of ${format(target)}${over ? `, ${over}` : ""}`}>
        <span style={{ width: `${percent}%` }} />
      </div>
      {over && <p className="cs-progress-over">{over}</p>}
    </div>
  );
}
