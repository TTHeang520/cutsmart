import "./ui.css";

export default function Button({ variant = "primary", icon, type = "button", disabled = false, onClick, children }) {
  return (
    <button className={`cs-button cs-button--${variant}`} type={type} disabled={disabled} onClick={onClick}>
      {icon && <span className="cs-button-icon" aria-hidden="true">{icon}</span>}
      {children}
    </button>
  );
}
