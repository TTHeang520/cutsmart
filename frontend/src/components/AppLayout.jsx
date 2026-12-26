import { Outlet, useLocation } from "react-router-dom";
import BottomNav from "./BottomNav";
import SideNav from "./SideNav";
import { readCachedPlan, useLatestPlan } from "../utils/latestPlan";
import { getGoalLabel } from "../utils/planRules";
import "../styles/shell.css";

function AppLayout() {
  // Read the cached plan on every navigation: this layout stays mounted while pages save new plans.
  useLocation();
  const userId = JSON.parse(localStorage.getItem("user") || "null")?.id;
  useLatestPlan(userId);
  const plan = readCachedPlan(userId);

  return (
    <div className="app-layout">
      <a className="cs-skip-link" href="#app-content">Skip to content</a>
      <SideNav goalLabel={plan ? getGoalLabel(plan.goal) : undefined} />
      <div className="app-content" id="app-content" tabIndex={-1}>
        <Outlet />
      </div>
      <BottomNav />
    </div>
  );
}

export default AppLayout;
