import { Info, TriangleAlert, CircleAlert, X } from "lucide-react";
import Button from "./Button";
import "./ui.css";

export default function StatusBanner({ tone = "info", title, children, onRetry, onDismiss }) {
  const Icon = tone === "error" ? CircleAlert : tone === "warning" ? TriangleAlert : Info;
  return (
    <div className={`cs-banner cs-banner--${tone}`} role={tone === "error" ? "alert" : "status"}>
      <Icon size={20} aria-hidden="true" />
      <div className="cs-banner-body"><strong>{title}</strong>{children && <div>{children}</div>}
        {onRetry && <Button variant="secondary" onClick={onRetry}>Retry</Button>}
      </div>
      {onDismiss && <button type="button" className="cs-icon-button" aria-label={`Dismiss ${title}`} onClick={onDismiss}><X size={20} aria-hidden="true" /></button>}
    </div>
  );
}
