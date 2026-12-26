import { NavLink } from "react-router-dom";
import { House, ClipboardList, Utensils, Dumbbell, Scale, CalendarDays, History, Settings, Sprout } from "lucide-react";
import "../styles/shell.css";

export default function SideNav({ goalLabel }) {
  const items = [
    ["/dashboard", "Home", House], ["/plan", "My plan", ClipboardList],
    ["/food-log", "Food", Utensils], ["/exercise-log", "Workout", Dumbbell],
    ["/weight-track", "Weight", Scale], ["/calendar", "Calendar", CalendarDays],
    ["/journey-history", "Journey history", History], ["/settings", "Settings", Settings],
  ];
  return <aside className="cs-side-nav">
    <NavLink to="/dashboard" className="cs-brand"><Sprout aria-hidden="true" size={28} />CutSmart</NavLink>
    <nav aria-label="Primary navigation">
      {items.map(([to, label, Icon]) => <NavLink key={to} to={to}><Icon size={20} aria-hidden="true" /><span>{label}</span></NavLink>)}
    </nav>
    <div className="cs-current-goal">
      {goalLabel && <><span>Current goal</span><strong>{goalLabel}</strong></>}
      <NavLink to="/plan">Plan details</NavLink>
    </div>
  </aside>;
}
