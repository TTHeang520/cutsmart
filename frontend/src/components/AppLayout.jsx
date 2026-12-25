import { Outlet } from "react-router-dom";
import BottomNav from "./BottomNav";
import SideNav from "./SideNav";
import "../styles/shell.css";

function AppLayout() {
  return (
    <div className="app-layout">
      <a className="cs-skip-link" href="#app-content">Skip to content</a>
      <SideNav />
      <div className="app-content" id="app-content" tabIndex={-1}>
        <Outlet />
      </div>
      <BottomNav />
    </div>
  );
}

export default AppLayout;
