import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Dashboard from "./pages/Dashboard";
import Plan from "./pages/Plan";
import Welcome from "./pages/Welcome";
import FoodLog from "./pages/FoodLog";
import ExerciseLog from "./pages/ExerciseLog";
import WeightTrack from "./pages/WeightTrack";
import Calendar from "./pages/Calendar";
import AppLayout from "./components/AppLayout";
import AuthLayout from "./components/AuthLayout";
import Reports from "./pages/Reports";
import Settings from "./pages/Settings";
import JourneyHistory from "./pages/JourneyHistory";
import JourneyOverview from "./pages/JourneyOverview";
import SimplePlaceholder from "./pages/SimplePlaceholder";
import "./App.css";

const UiPreview = import.meta.env.DEV ? lazy(() => import("./pages/UiPreview")) : null;


function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to={localStorage.getItem("user") ? "/dashboard" : "/login"} replace />} />
      <Route element={<AuthLayout />}>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
      </Route>
      <Route element={<AppLayout />}>
        {import.meta.env.DEV && <Route path="/ui-preview" element={<Suspense fallback={<p>Loading preview…</p>}><UiPreview /></Suspense>} />}
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/plan" element={<Plan />} />
        <Route path="/food-log" element={<FoodLog />} />
        <Route path="/exercise-log" element={<ExerciseLog />} />
        <Route path="/weight-track" element={<WeightTrack />} />
        <Route path="/calendar" element={<Calendar />} />
        <Route path="/reports" element={<Reports />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/journey-history" element={<JourneyHistory />} />
        <Route path="/journeys/:journeyId" element={<JourneyOverview />} />
        <Route
          path="/profile"
          element={
            <SimplePlaceholder
              title="Profile Coming Soon"
              subtitle="Your profile settings will live here."
            />
          }
        />
        <Route
          path="/activity-history"
          element={
            <SimplePlaceholder
              title="Activity History Coming Soon"
              subtitle="Your food, workout, and weight activity timeline will live here."
            />
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
