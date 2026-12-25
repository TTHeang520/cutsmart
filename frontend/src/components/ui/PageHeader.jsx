import "./ui.css";

export default function PageHeader({ eyebrow, title, action }) {
  return <header className="cs-page-header"><div>{eyebrow && <p className="cs-eyebrow">{eyebrow}</p>}<h1>{title}</h1></div>{action && <div className="cs-header-action">{action}</div>}</header>;
}
