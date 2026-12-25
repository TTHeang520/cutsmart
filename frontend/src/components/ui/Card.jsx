import "./ui.css";

export default function Card({ as: Element = "section", tone = "default", children }) {
  return <Element className={`cs-card cs-card--${tone}`}>{children}</Element>;
}
