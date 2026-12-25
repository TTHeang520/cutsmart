import { NavLink } from "react-router-dom";
import { House, ClipboardList, Utensils, Dumbbell, Scale } from "lucide-react";
import "../styles/shell.css";

const navItems = [
  { to: "/dashboard", label: "Home", icon: House },
  { to: "/plan", label: "Plan", icon: ClipboardList },
  { to: "/food-log", label: "Food", icon: Utensils },
  { to: "/exercise-log", label: "Workout", icon: Dumbbell },
  { to: "/weight-track", label: "Weight", icon: Scale },
];

function BottomNav() {
  return (
    <nav className="app-bottom-nav" aria-label="Primary navigation">
      {navItems.map((item) => (
        <NavLink key={item.to} to={item.to}>
          <item.icon size={22} aria-hidden="true" />
          <span>{item.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export default BottomNav;
