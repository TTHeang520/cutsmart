import StatusBanner from "./StatusBanner";
import "./ui.css";

export default function DataState({ status, emptyText, errorText, onRetry, children }) {
  if (status === "ready") return children;
  if (status === "error") return <StatusBanner tone="error" title={errorText || "Could not load your data."} onRetry={onRetry} />;
  if (status === "empty") return <p className="cs-data-state" role="status">{emptyText || "No entries yet."}</p>;
  return <div className="cs-data-state" role="status"><span className="cs-skeleton" aria-hidden="true" />Loading…</div>;
}
