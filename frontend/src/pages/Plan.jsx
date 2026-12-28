import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { LogOut } from "lucide-react";
import ConfirmStartJourneyModal from "../components/ConfirmStartJourneyModal";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import DataState from "../components/ui/DataState";
import PageHeader from "../components/ui/PageHeader";
import StatusBanner from "../components/ui/StatusBanner";
import { getEnergySummary, getPlanTheme } from "../data/planThemes";
import { apiFetch, clearLocalAccountData } from "../utils/api";
import { getToday } from "../utils/dateUtils";
import { formatMeasurement } from "../utils/weightUtils";
import { cachePlan, fetchLatestPlan, readCachedPlan } from "../utils/latestPlan";
import {
  getGoalLabel,
  getGuidedProteinPerKg,
  getWeeklyChangeKg,
  GOALS,
  GUIDED_FAT_PERCENT,
  macrosExceedTarget,
  MIN_TARGET_BMI,
  PLAN_LIMITS,
  previewYellowChecks,
  YELLOW_MESSAGES,
} from "../utils/planRules";
import "../styles/goals.css";

const steps = ["Goal", "About you", "Weight", "Approach", "Nutrition", "Review"];
const WEIGHT_STEP = steps.indexOf("Weight");
const REVIEW_STEP = steps.length - 1;

const startingForm = {
  goal: "lose",
  lifts_weights: false,
  age: "",
  gender: "male",
  height_cm: "",
  body_fat_percent: "",
  current_weight_kg: "",
  target_weight_kg: "",
  daily_activity_level: "light_daily_movement",
  strategy: "balanced",
  desired_timeline_weeks: "",
  nutrition_mode: "guided",
  custom_protein_g_per_kg: "",
  custom_fat_percent: "",
};

const sexOptions = [
  { value: "male", title: "Male" },
  { value: "female", title: "Female" },
];

const dailyActivityOptions = [
  {
    value: "mostly_sitting",
    title: "Mostly sitting",
    caption: "Most of your day is seated, with only basic movement.",
  },
  {
    value: "light_daily_movement",
    title: "Light daily movement",
    caption: "Mostly seated, with commuting, walking, or regular chores.",
  },
  {
    value: "on_feet_often",
    title: "On your feet often",
    caption: "You spend several hours standing or walking most days.",
  },
  {
    value: "physical_daily_routine",
    title: "Physical daily routine",
    caption: "Your work or routine regularly involves walking, lifting, or carrying.",
  },
];

const strategyOptions = [
  { value: "diet", title: "Diet focused", caption: "Let food choices do most of the work." },
  { value: "balanced", title: "Balanced", caption: "A steady mix of nutrition and movement." },
  {
    value: "exercise",
    title: "Exercise focused",
    caption: "Lean more on activity while still eating smart.",
  },
];

const nutritionOptions = [
  { value: "guided", title: "Guided", caption: "CutSmart sets protein, carbs and fat for your goal." },
  { value: "custom", title: "Custom", caption: "Set your own protein and fat. Your calories stay the same." },
];

const connectionMessage = "Can't reach CutSmart right now. Your entry is kept — try again.";

function Plan() {
  const navigate = useNavigate();
  const user = JSON.parse(localStorage.getItem("user") || "null");
  const userId = user?.id;
  const [savedPlan, setSavedPlan] = useState(() => readCachedPlan(userId));
  const [loadStatus, setLoadStatus] = useState(savedPlan ? "ready" : "loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  // "home" shows the saved plan, or the wizard when there is none yet.
  const [view, setView] = useState("home");
  // "update" keeps the active journey, "new" archives it when the plan is saved.
  const [saveMode, setSaveMode] = useState("new");
  const [formData, setFormData] = useState(startingForm);
  const [currentStep, setCurrentStep] = useState(0);
  // A calculated plan that is not saved yet, with the request that produced it.
  const [result, setResult] = useState(null);
  const [wantsFaster, setWantsFaster] = useState(false);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  // True after a save whose reply was lost, until we know whether the server stored it.
  const isSaveUnconfirmedRef = useRef(false);
  const headingRef = useRef(null);
  const screen = view === "home" ? (savedPlan ? "summary" : "wizard") : view;
  const screenKey = `${screen}-${currentStep}`;
  const shownScreenRef = useRef(null);

  useEffect(() => {
    if (!userId) {
      return;
    }

    let isCurrent = true;

    fetchLatestPlan(userId).then((response) => {
      if (!isCurrent) {
        return;
      }

      if (response) {
        const plan = response.plan || null;
        cachePlan(userId, plan);
        setSavedPlan(plan);
        setLoadStatus("ready");
      } else {
        // Without an answer we cannot tell a new user from an outage. Offering the wizard here
        // could archive an existing journey, so only a cached plan lets the page continue.
        setLoadStatus(readCachedPlan(userId) ? "ready" : "error");
      }
    });

    return () => {
      isCurrent = false;
    };
  }, [userId, loadAttempt]);

  // Move focus to the new heading, so keyboard and screen-reader users start at the top.
  useEffect(() => {
    if (loadStatus !== "ready") {
      return;
    }

    if (shownScreenRef.current && shownScreenRef.current !== screenKey) {
      headingRef.current?.focus();
    }

    shownScreenRef.current = screenKey;
  }, [screenKey, loadStatus]);

  function changeForm(changes) {
    setFormData((previous) => ({ ...previous, ...changes }));
  }

  function goToStep(step) {
    setError(null);
    setNotice("");
    setCurrentStep(step);
    setView("wizard");
  }

  function startEditing() {
    setFormData(getFormFromPlan(savedPlan));
    setWantsFaster(savedPlan.timeline_status === "fastest_safe");
    setSaveMode("update");
    goToStep(0);
  }

  function startNewJourney() {
    setIsConfirming(false);
    setSaveMode("new");

    // From the summary, only reuse facts that rarely change.
    if (screen === "summary") {
      const { age, gender, height_cm, daily_activity_level } = getFormFromPlan(savedPlan);
      setFormData({ ...startingForm, age, gender, height_cm, daily_activity_level });
      setWantsFaster(false);
      goToStep(0);
      return;
    }

    // From an edit, keep what was typed. Weights that still come from the old plan are asked
    // again, because the current weight becomes the starting point of the new journey.
    const nextForm = clearSavedWeights(formData, savedPlan);
    setFormData(nextForm);
    setError(null);

    // A calculated plan still contains the old weights, so it must not be saved.
    if (screen === "result" && getStepProblem(WEIGHT_STEP, nextForm)) {
      goToStep(WEIGHT_STEP);
    }
  }

  function returnToSummary() {
    setError(null);
    setResult(null);
    setCurrentStep(0);
    setView("home");
  }

  async function handleLogout() {
    try {
      const response = await apiFetch("/api/logout", { method: "POST" });
      if (!response.ok) throw new Error("Logout failed");
    } catch {
      setError({ message: "Could not log out. Check your connection and try again." });
      return;
    }
    clearLocalAccountData();
    navigate("/login");
  }

  // Calculates only. Nothing is stored until the user presses Save plan.
  async function handleCalculate(request, isFaster) {
    setIsBusy(true);
    setError(null);

    try {
      let plan = await calculatePlan(request, "steady");

      if (isFaster && plan.alternative_plan) {
        plan = await calculatePlan(request, "fastest_safe");
      }

      setWantsFaster(isFaster);
      setResult({ plan, request });
      setView("result");
    } catch (requestError) {
      setError({ message: getErrorText(requestError) });
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSave() {
    setIsBusy(true);
    setError(null);

    try {
      // Sending a save twice in "new" mode would archive the journey the first one created.
      const stored = isSaveUnconfirmedRef.current ? await findNewerPlan(userId, savedPlan) : null;
      finishSaving(stored || (await savePlan(userId, saveMode, result)));
    } catch (requestError) {
      if (requestError.isUnconfirmed) {
        isSaveUnconfirmedRef.current = true;
        const stored = await findNewerPlan(userId, savedPlan);

        if (stored) {
          finishSaving(stored);
          return;
        }
      }

      setError({
        message: getErrorText(requestError),
        needsNewJourney: Boolean(requestError.needsNewJourney),
      });
    } finally {
      setIsBusy(false);
    }
  }

  function finishSaving(plan) {
    isSaveUnconfirmedRef.current = false;
    cachePlan(userId, plan);
    setSavedPlan(plan);
    returnToSummary();
    setNotice("Your plan is saved.");
    // A navigation makes the sidebar read the goal of the plan that was just cached.
    navigate("/plan", { replace: true });
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <main className="goal-page">
      <PageHeader
        eyebrow={screen === "summary" || !savedPlan ? "CutSmart" : saveMode === "new" ? "New journey" : "Current journey"}
        title={getPageTitle(screen, savedPlan, saveMode)}
        action={
          savedPlan ? (
            screen !== "summary" && <Button variant="ghost" disabled={isBusy} onClick={returnToSummary}>Cancel</Button>
          ) : (
            <Button variant="ghost" icon={<LogOut />} onClick={handleLogout}>Log out</Button>
          )
        }
      />

      <DataState
        status={loadStatus}
        errorText="We couldn't load your plan."
        onRetry={() => {
          setLoadStatus("loading");
          setLoadAttempt(loadAttempt + 1);
        }}
      >
        {notice && screen === "summary" && (
          <StatusBanner tone="info" title={notice} onDismiss={() => setNotice("")}>
            <Link to="/dashboard">Go to your dashboard</Link>
          </StatusBanner>
        )}

        {screen === "summary" && (
          <PlanSummary
            headingRef={headingRef}
            plan={savedPlan}
            onEdit={startEditing}
            onStartNew={() => setIsConfirming(true)}
          />
        )}

        {screen === "wizard" && (
          <Wizard
            key={currentStep}
            headingRef={headingRef}
            currentStep={currentStep}
            formData={formData}
            activeGoal={savedPlan && saveMode === "update" ? savedPlan.goal || "lose" : null}
            isBusy={isBusy}
            error={error}
            onChange={changeForm}
            onStep={goToStep}
            onCalculate={() => handleCalculate(buildPlanRequest(formData), wantsFaster)}
            onStartNew={() => setIsConfirming(true)}
          />
        )}

        {screen === "result" && (
          <PlanResult
            headingRef={headingRef}
            plan={result.plan}
            isReplacing={Boolean(savedPlan) && saveMode === "new"}
            isBusy={isBusy}
            error={error}
            onPace={(isFaster) => handleCalculate(result.request, isFaster)}
            onBack={() => goToStep(REVIEW_STEP)}
            onSave={handleSave}
            onStartNew={() => setIsConfirming(true)}
          />
        )}
      </DataState>

      {isConfirming && (
        <ConfirmStartJourneyModal onCancel={() => setIsConfirming(false)} onConfirm={startNewJourney} />
      )}
    </main>
  );
}

function Wizard({
  headingRef,
  currentStep,
  formData,
  activeGoal,
  isBusy,
  error,
  onChange,
  onStep,
  onCalculate,
  onStartNew,
}) {
  // Kept with the request it belongs to, so an answer for older values is never used.
  const [storedEstimate, setStoredEstimate] = useState(null);
  const [hasTried, setHasTried] = useState(false);
  const isReview = currentStep === REVIEW_STEP;
  const estimateKey = JSON.stringify(buildPlanRequest({ ...formData, nutrition_mode: "guided" }));
  const estimate = storedEstimate?.key === estimateKey ? storedEstimate : null;
  const problem = getStepProblem(currentStep, formData, estimate?.plan);
  const needsNewJourney = Boolean(activeGoal) && formData.goal !== activeGoal;

  // Macros never change the calories, so one guided calculation supports all hints on this step.
  useEffect(() => {
    if (currentStep !== steps.indexOf("Nutrition")) {
      return;
    }

    let isCurrent = true;

    calculatePlan(JSON.parse(estimateKey), "steady").then(
      (plan) => isCurrent && setStoredEstimate({ key: estimateKey, plan }),
      (requestError) =>
        isCurrent && setStoredEstimate({ key: estimateKey, plan: null, refusal: requestError.refusal })
    );

    return () => {
      isCurrent = false;
    };
  }, [currentStep, estimateKey]);

  function handleSubmit(event) {
    event.preventDefault();
    setHasTried(true);

    if (problem || needsNewJourney || isBusy) {
      return;
    }

    if (isReview) {
      onCalculate();
    } else {
      onStep(currentStep + 1);
    }
  }

  return (
    <Card>
      <form className="goal-form" noValidate onSubmit={handleSubmit}>
        <div>
          <p className="goal-step-count">
            {isReview ? "Last check" : `Step ${currentStep + 1} of ${REVIEW_STEP}`}
          </p>
          <div className="goal-step-track" aria-hidden="true">
            <span style={{ width: `${(Math.min(currentStep + 1, REVIEW_STEP) / REVIEW_STEP) * 100}%` }} />
          </div>
          <h2 ref={headingRef} tabIndex={-1}>{steps[currentStep]}</h2>
        </div>

        <StepContent
          currentStep={currentStep}
          formData={formData}
          estimate={estimate}
          onChange={onChange}
          onStep={onStep}
        />

        {needsNewJourney && (
          <StatusBanner tone="warning" title="Changing your goal starts a new journey.">
            <p>
              Your current journey is for &ldquo;{getGoalLabel(activeGoal)}&rdquo;. Start a new one, or
              pick that goal again to keep editing.
            </p>
            <Button variant="secondary" onClick={onStartNew}>Start new journey</Button>
          </StatusBanner>
        )}

        <p className="goal-problem" role="alert">
          {problem && (hasTried || !problem.isMissing) ? problem.text : ""}
        </p>
        {error && <StatusBanner tone="error" title={error.message} />}

        <div className="goal-actions">
          <Button type="submit" disabled={isBusy || needsNewJourney}>
            {isReview ? (isBusy ? "Calculating…" : "See my plan") : "Continue"}
          </Button>
          {currentStep > 0 && (
            <Button variant="secondary" disabled={isBusy} onClick={() => onStep(currentStep - 1)}>Back</Button>
          )}
        </div>
      </form>
    </Card>
  );
}

function StepContent({ currentStep, formData, estimate, onChange, onStep }) {
  const { goal } = formData;
  const step = steps[currentStep];
  const field = (name) => ({ name, formData, onChange });

  if (step === "Goal") {
    return (
      <>
        <ChoiceGroup legend="What do you want to do?" options={GOALS} {...field("goal")} />
        <label className="goal-check">
          <input
            type="checkbox"
            checked={formData.lifts_weights}
            onChange={(event) => onChange({ lifts_weights: event.target.checked })}
          />
          <span><strong>I lift weights</strong><small>Guided plans then include more protein.</small></span>
        </label>
      </>
    );
  }

  if (step === "About you") {
    return (
      <>
        <p className="goal-help">These help estimate how much energy your body uses each day.</p>
        <div className="goal-fields">
          <NumberField {...field("age")} placeholder="e.g. 22" />
          <NumberField {...field("height_cm")} placeholder="e.g. 175" />
        </div>
        <ChoiceGroup legend="Sex" isCompact options={sexOptions} {...field("gender")} />
        <NumberField
          {...field("body_fat_percent")}
          label="Body fat (optional)"
          help="Skip this if you don't know. It makes the estimate more accurate."
        />
      </>
    );
  }

  if (step === "Weight") {
    const lowestTarget = goal === "lose" ? getMinHealthyTarget(formData.height_cm) : null;
    const notes = previewYellowChecks(formData, null).filter((code) =>
      ["target_bmi_high", "underweight"].includes(code)
    );

    return (
      <>
        <p className="goal-help">
          {goal === "maintain"
            ? "Your plan keeps you around this weight, so there is no target to set."
            : "This is simply the starting point for your plan."}
        </p>
        <div className="goal-fields">
          <NumberField {...field("current_weight_kg")} placeholder="e.g. 80" />
          {goal !== "maintain" && (
            <NumberField
              {...field("target_weight_kg")}
              help={
                goal === "bulk"
                  ? "Choose a weight above your current weight."
                  : lowestTarget
                    ? `For ${formatMeasurement(formData.height_cm)} cm, the lowest healthy target is ${formatMeasurement(lowestTarget)} kg.`
                    : ""
              }
            />
          )}
        </div>
        {isPresentAndValid("target_weight_kg", formData) && !getTargetProblem(formData) && <CheckNotes codes={notes} />}
      </>
    );
  }

  if (step === "Approach") {
    return (
      <>
        <ChoiceGroup
          legend="How active is a normal day, without workouts?"
          options={dailyActivityOptions}
          {...field("daily_activity_level")}
        />
        {goal === "lose" && (
          <ChoiceGroup legend="How do you want to get there?" options={strategyOptions} {...field("strategy")} />
        )}
        {goal !== "maintain" && (
          <NumberField
            {...field("desired_timeline_weeks")}
            label="Timeline (optional)"
            help="Leave this empty for a steady pace. We check that your timeline is realistic."
          />
        )}
      </>
    );
  }

  if (step === "Nutrition") {
    return <NutritionStep formData={formData} estimate={estimate} onChange={onChange} />;
  }

  return (
    <>
      <p className="goal-help">Check your answers. Nothing is saved until you press Save plan on the next screen.</p>
      <ReviewGroup title="Goal" onEdit={() => onStep(0)} items={[
        ["Goal", getGoalLabel(goal)],
        ["I lift weights", formData.lifts_weights ? "Yes" : "No"],
      ]} />
      <ReviewGroup title="About you" onEdit={() => onStep(1)} items={[
        ["Age", `${formData.age} years`],
        ["Sex", formatLabel(formData.gender)],
        ["Height", `${formData.height_cm} cm`],
        ["Body fat", formData.body_fat_percent === "" ? "Not given" : `${formData.body_fat_percent} %`],
      ]} />
      <ReviewGroup title="Weight" onEdit={() => onStep(2)} items={[
        ["Current weight", `${formData.current_weight_kg} kg`],
        goal !== "maintain" && ["Target weight", `${formData.target_weight_kg} kg`],
      ]} />
      <ReviewGroup title="Approach" onEdit={() => onStep(3)} items={[
        ["Daily activity", getOptionTitle(dailyActivityOptions, formData.daily_activity_level)],
        goal === "lose" && ["Strategy", getOptionTitle(strategyOptions, formData.strategy)],
        goal !== "maintain" && [
          "Timeline",
          formData.desired_timeline_weeks === "" ? "Steady pace" : formatWeeks(formData.desired_timeline_weeks),
        ],
      ]} />
      <ReviewGroup title="Nutrition" onEdit={() => onStep(4)} items={[
        ["Mode", getOptionTitle(nutritionOptions, formData.nutrition_mode)],
        formData.nutrition_mode === "custom" && ["Protein", `${formData.custom_protein_g_per_kg} g per kg`],
        formData.nutrition_mode === "custom" && ["Fat", `${formData.custom_fat_percent} % of calories`],
      ]} />
    </>
  );
}

function NutritionStep({ formData, estimate, onChange }) {
  const guidedProtein = getGuidedProteinPerKg(formData.goal, formData.lifts_weights);
  const isCustom = formData.nutrition_mode === "custom";
  const plan = estimate?.plan;
  const codes = previewYellowChecks(formData, plan).filter((code) => /^(protein|fat|carbs)_/.test(code));
  const isFilled = ["custom_protein_g_per_kg", "custom_fat_percent"].every((name) =>
    isPresentAndValid(name, formData)
  );

  function handleMode(changes) {
    // Start custom values from the preset, so the user adjusts instead of guessing.
    if (changes.nutrition_mode === "custom") {
      onChange({
        ...changes,
        custom_protein_g_per_kg: formData.custom_protein_g_per_kg || String(guidedProtein),
        custom_fat_percent: formData.custom_fat_percent || String(GUIDED_FAT_PERCENT),
      });
    } else {
      onChange(changes);
    }
  }

  return (
    <>
      <ChoiceGroup
        legend="How do you want to set your macros?"
        options={nutritionOptions}
        name="nutrition_mode"
        formData={formData}
        onChange={handleMode}
      />

      {isCustom ? (
        <>
          <div className="goal-fields">
            <NumberField name="custom_protein_g_per_kg" step="0.1" formData={formData} onChange={onChange} />
            <NumberField name="custom_fat_percent" formData={formData} onChange={onChange} />
          </div>
          <p className="goal-help">Carbs get the calories that are left.</p>
          {isFilled && !macrosExceedTarget(formData, plan) && (
            <CheckNotes codes={codes} okText="Protein and fat are within the usual range." />
          )}
        </>
      ) : (
        <div className="goal-preset">
          <strong>Your guided preset</strong>
          <p>
            Protein {guidedProtein} g per kg, fat {GUIDED_FAT_PERCENT} % of calories, and carbs for the rest.
          </p>
          {plan && (
            <p>
              That is about {formatNumber(plan.protein_g)} g protein, {formatNumber(plan.carbs_g)} g carbs and{" "}
              {formatNumber(plan.fat_g)} g fat a day.
            </p>
          )}
        </div>
      )}

      {estimate?.refusal && <StatusBanner tone="warning" title={estimate.refusal} />}
    </>
  );
}

function NumberField({ name, label = PLAN_LIMITS[name].label, help, placeholder, step = "any", formData, onChange }) {
  const { min, max, unit } = PLAN_LIMITS[name];
  const helpId = `${name}-help`;

  return (
    <div className="goal-field">
      <label htmlFor={name}>{label} <span>({unit})</span></label>
      <input
        id={name}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={formData[name]}
        placeholder={placeholder}
        aria-describedby={help ? helpId : undefined}
        aria-invalid={Boolean(getRangeText(name, formData[name]))}
        onChange={(event) => onChange({ [name]: event.target.value })}
      />
      {help && <small id={helpId}>{help}</small>}
    </div>
  );
}

function ChoiceGroup({ legend, options, name, formData, onChange, isCompact = false }) {
  return (
    <fieldset className={isCompact ? "goal-choices goal-choices--compact" : "goal-choices"}>
      <legend>{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className="goal-choice">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={formData[name] === option.value}
            onChange={() => onChange({ [name]: option.value })}
          />
          <span><strong>{option.title}</strong>{option.caption && <small>{option.caption}</small>}</span>
        </label>
      ))}
    </fieldset>
  );
}

function ReviewGroup({ title, items, onEdit }) {
  return (
    <section className="goal-review">
      <div>
        <h3>{title}</h3>
        <button type="button" className="goal-text-button" aria-label={`Edit ${title}`} onClick={onEdit}>Edit</button>
      </div>
      <Facts items={items} />
    </section>
  );
}

// Live hints while typing. The saved plan shows the server's own checks.
function CheckNotes({ codes, okText }) {
  return (
    <div role="status">
      {codes.length > 0
        ? <CheckList checks={codes.map((code) => ({ code, message: YELLOW_MESSAGES[code] }))} />
        : okText && <p className="goal-ok">{okText}</p>}
    </div>
  );
}

function CheckList({ checks }) {
  return (
    <div className="goal-checks">
      <strong>Good to know</strong>
      <ul>{checks.map((check) => <li key={check.code}>{check.message}</li>)}</ul>
    </div>
  );
}

function PlanResult({ headingRef, plan, isReplacing, isBusy, error, onPace, onBack, onSave, onStartNew }) {
  const theme = getPlanTheme(plan);

  return (
    <>
      <Card tone="raised">
        <h2 ref={headingRef} tabIndex={-1}>{theme.title}</h2>
        <p className="goal-help">{theme.caption}</p>
        <PlanNumbers plan={plan} />
        {plan.alternative_plan && <PaceChoice plan={plan} isBusy={isBusy} onPace={onPace} />}
      </Card>
      <PlanNotes plan={plan} />
      <CalculationDetails plan={plan} />
      <div className="goal-save">
        <p className="goal-help">
          {isReplacing
            ? "This plan is not saved yet. Saving it archives your current journey and starts a new one."
            : "This plan is not saved yet."}
        </p>
        {error && (
          <StatusBanner tone="error" title={error.message}>
            {error.needsNewJourney && (
              <Button variant="secondary" onClick={onStartNew}>Start new journey</Button>
            )}
          </StatusBanner>
        )}
        <div className="goal-actions">
          <Button disabled={isBusy} onClick={onSave}>{isBusy ? "Please wait…" : "Save plan"}</Button>
          <Button variant="secondary" disabled={isBusy} onClick={onBack}>Back to my answers</Button>
        </div>
      </div>
    </>
  );
}

function PlanSummary({ headingRef, plan, onEdit, onStartNew }) {
  return (
    <>
      <Card tone="raised">
        <h2 ref={headingRef} tabIndex={-1}>{getGoalLabel(plan.goal)}</h2>
        <PlanNumbers plan={plan} />
      </Card>
      <PlanNotes plan={plan} />
      <CalculationDetails plan={plan} />
      <Card>
        <h2>Change your plan</h2>
        <div className="goal-change">
          <div>
            <Button onClick={onEdit}>Edit current plan</Button>
            <p>Updates your targets. This journey and its logs continue.</p>
          </div>
          <div>
            <Button variant="secondary" onClick={onStartNew}>Start new journey</Button>
            <p>Archives this journey and starts again from a new starting weight.</p>
          </div>
        </div>
      </Card>
    </>
  );
}

function PlanNumbers({ plan }) {
  const goal = plan.goal || "lose";
  const energy = getEnergySummary(plan);
  const weeklyChange = getWeeklyChangeKg(plan);

  return (
    <>
      <p className="goal-hero"><strong>{formatNumber(plan.target_calories)}</strong> kcal a day</p>
      <Facts items={[
        [energy.label, energy.value],
        ["Timeline", goal === "maintain" ? "Ongoing" : `About ${formatWeeks(plan.recommended_timeline_weeks)}`],
        goal !== "maintain" && ["Weight", `${formatMeasurement(plan.current_weight_kg)} → ${formatMeasurement(plan.target_weight_kg)} kg`],
        goal !== "maintain" && [
          "Expected change",
          `${weeklyChange > 0 ? "+" : weeklyChange < 0 ? "−" : ""}${formatNumber(Math.abs(weeklyChange), 2)} kg a week`,
        ],
        goal === "lose" && ["Strategy", getOptionTitle(strategyOptions, plan.strategy)],
        goal === "lose" && ["From food", `${formatNumber(plan.diet_deficit)} kcal`],
        goal === "lose" && ["From workouts", `${formatNumber(plan.exercise_deficit)} kcal`],
      ]} />
      <Facts isRow items={[
        ["Protein", `${formatNumber(plan.protein_g)} g`],
        ["Carbs", `${formatNumber(plan.carbs_g)} g`],
        ["Fat", `${formatNumber(plan.fat_g)} g`],
      ]} />
    </>
  );
}

function PaceChoice({ plan, isBusy, onPace }) {
  const isFaster = plan.timeline_status === "fastest_safe";
  const { daily_deficit, daily_surplus, recommended_timeline_weeks: weeks } = plan.alternative_plan;
  const change = plan.goal === "bulk" ? `${formatNumber(daily_surplus)} kcal surplus` : `${formatNumber(daily_deficit)} kcal deficit`;

  return (
    <fieldset className="goal-choices" disabled={isBusy}>
      <legend>Pace</legend>
      <label className="goal-choice">
        <input type="radio" name="pace" checked={!isFaster} onChange={() => onPace(false)} />
        <span><strong>Steady</strong><small>Easier to keep up.</small></span>
      </label>
      <label className="goal-choice">
        <input type="radio" name="pace" checked={isFaster} onChange={() => onPace(true)} />
        <span><strong>Faster, within app limits</strong><small>{change} a day for about {formatWeeks(weeks)}.</small></span>
      </label>
    </fieldset>
  );
}

function PlanNotes({ plan }) {
  return (
    <>
      {plan.warning && <StatusBanner tone="warning" title="About your timeline">{plan.warning}</StatusBanner>}
      {plan.checks?.length > 0 && <CheckList checks={plan.checks} />}
    </>
  );
}

function CalculationDetails({ plan }) {
  const isKatch = plan.bmr_formula === "katch_mcardle";
  const referenceWeight = plan.protein_reference_weight_kg;

  return (
    <Card>
      <details className="goal-details">
        <summary>How we calculated this</summary>
        <Facts items={[
          ["Resting energy (BMR)", `${formatNumber(plan.bmr)} kcal`],
          ["Formula", isKatch ? "Katch-McArdle (body fat)" : "Mifflin-St Jeor"],
          ["Daily activity", `× ${formatNumber(plan.activity_multiplier)}`],
          ["Maintenance", `${formatNumber(plan.maintenance_calories)} kcal`],
          ["Current BMI", `${formatNumber(plan.current_bmi)} (${plan.current_bmi_category})`],
          plan.goal !== "maintain" && ["Target BMI", `${formatNumber(plan.target_bmi)} (${plan.target_bmi_category})`],
          ["Macros", plan.nutrition_mode === "custom" ? "Custom" : "Guided"],
          plan.desired_timeline_weeks && ["Timeline you asked for", formatWeeks(plan.desired_timeline_weeks)],
        ]} />
        {referenceWeight && referenceWeight !== plan.current_weight_kg && (
          <p className="goal-help">
            Protein is based on {formatMeasurement(referenceWeight)} kg, a reference weight for your height.
          </p>
        )}
        <p className="goal-help">These numbers are estimates, not medical advice.</p>
      </details>
    </Card>
  );
}

function Facts({ items, isRow = false }) {
  return (
    <dl className={isRow ? "goal-facts goal-facts--row" : "goal-facts"}>
      {items.filter(Boolean).map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}

async function sendPlanRequest(url, body, isSaving) {
  const response = await apiFetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch((error) => {
    // apiFetch explains problems before sending; a TypeError means the reply to this request was lost.
    error.isUnconfirmed = isSaving && error instanceof TypeError;
    throw error;
  });
  const data = await response.json().catch(() => null);

  if (!response.ok || !data?.plan) {
    const isRefusal = response.status < 500 && Boolean(data?.message);
    const error = new Error(isRefusal ? data.message : connectionMessage);
    error.refusal = isRefusal ? data.message : "";
    error.isUnconfirmed = isSaving && !isRefusal;
    error.needsNewJourney = isRefusal && data.message.startsWith("Changing your goal");
    throw error;
  }

  return data;
}

async function calculatePlan(request, planOption) {
  const data = await sendPlanRequest("/api/plan", { ...request, plan_option: planOption }, false);
  // The calculation does not repeat the weights; a maintenance plan targets the current weight.
  return {
    ...data.plan,
    current_weight_kg: request.current_weight_kg,
    target_weight_kg: request.target_weight_kg ?? request.current_weight_kg,
    height_cm: request.height_cm,
  };
}

async function savePlan(userId, mode, { plan, request }) {
  const data = await sendPlanRequest("/api/plans/save", {
    user_id: userId,
    mode,
    input_data: request,
    plan_result: plan,
    plan_option: plan.timeline_status === "fastest_safe" ? "fastest_safe" : "steady",
    // The baseline weight belongs to the user's local calendar day, not the server's UTC day.
    start_date: getToday(),
  }, true);

  // The server recalculates the plan itself; show exactly what it stored.
  return { ...data.plan, id: data.plan_id, journey_id: data.journey_id };
}

// The server's latest plan if it is not the one we already knew, or null.
async function findNewerPlan(userId, knownPlan) {
  const plan = (await fetchLatestPlan(userId))?.plan;
  return plan && plan.id !== (knownPlan?.id ?? knownPlan?.plan_id) ? plan : null;
}

function getErrorText(error) {
  return error instanceof TypeError ? connectionMessage : error.message;
}

function buildPlanRequest(formData) {
  const optionalNumber = (value) => (value === "" ? null : Number(value));
  const request = {
    goal: formData.goal,
    lifts_weights: formData.lifts_weights,
    age: Number(formData.age),
    gender: formData.gender,
    height_cm: Number(formData.height_cm),
    body_fat_percent: optionalNumber(formData.body_fat_percent),
    current_weight_kg: Number(formData.current_weight_kg),
    daily_activity_level: formData.daily_activity_level,
    nutrition_mode: formData.nutrition_mode,
  };

  if (formData.goal !== "maintain") {
    request.target_weight_kg = Number(formData.target_weight_kg);
    request.desired_timeline_weeks = optionalNumber(formData.desired_timeline_weeks);
  }

  if (formData.goal === "lose") {
    request.strategy = formData.strategy;
  }

  if (formData.nutrition_mode === "custom") {
    request.custom_protein_g_per_kg = Number(formData.custom_protein_g_per_kg);
    request.custom_fat_percent = Number(formData.custom_fat_percent);
  }

  return request;
}

function getFormFromPlan(plan) {
  return Object.fromEntries(
    Object.entries(startingForm).map(([name, fallback]) => [name, plan[name] ?? fallback])
  );
}

function clearSavedWeights(formData, plan) {
  const keepIfChanged = (name) => (Number(formData[name]) === Number(plan[name]) ? "" : formData[name]);

  return {
    ...formData,
    current_weight_kg: keepIfChanged("current_weight_kg"),
    target_weight_kg: keepIfChanged("target_weight_kg"),
  };
}

function isPresentAndValid(name, formData) {
  return formData[name] !== "" && !getRangeText(name, formData[name]);
}

function getRangeText(name, value) {
  const { min, max, label, unit } = PLAN_LIMITS[name];
  return value === "" || (Number(value) >= min && Number(value) <= max)
    ? ""
    : `${label} must be between ${min} and ${max} ${unit}.`;
}

// Rounded up so the suggestion is always accepted; validity uses the exact BMI, like the backend.
function getMinHealthyTarget(heightCm) {
  return heightCm === "" || getRangeText("height_cm", heightCm)
    ? null
    : Math.ceil(MIN_TARGET_BMI * (Number(heightCm) / 100) ** 2 * 10) / 10;
}

function getTargetProblem(formData) {
  const target = Number(formData.target_weight_kg);
  const current = Number(formData.current_weight_kg);

  if (formData.goal === "bulk") {
    return target <= current ? `Your target must be higher than your current weight (${formatMeasurement(current)} kg).` : "";
  }

  if (target >= current) {
    return `Your target must be lower than your current weight (${formatMeasurement(current)} kg).`;
  }

  return target / (Number(formData.height_cm) / 100) ** 2 < MIN_TARGET_BMI
    ? "That target would be underweight for your height."
    : "";
}

// The first problem on a step as { text, isMissing }, or null. Review checks every step.
function getStepProblem(step, formData, estimate) {
  const isMaintain = formData.goal === "maintain";
  const isCustom = formData.nutrition_mode === "custom";
  const fields = {
    "About you": { required: ["age", "height_cm"], optional: ["body_fat_percent"] },
    Weight: { required: isMaintain ? ["current_weight_kg"] : ["current_weight_kg", "target_weight_kg"] },
    Approach: { optional: isMaintain ? [] : ["desired_timeline_weeks"] },
    Nutrition: { required: isCustom ? ["custom_protein_g_per_kg", "custom_fat_percent"] : [] },
  }[steps[step]];

  if (step === REVIEW_STEP) {
    return steps.slice(0, REVIEW_STEP)
      .map((_, index) => getStepProblem(index, formData, estimate))
      .find(Boolean) || null;
  }

  if (!fields) {
    return null;
  }

  const { required = [], optional = [] } = fields;
  const rangeText = [...required, ...optional].map((name) => getRangeText(name, formData[name])).find(Boolean);

  if (rangeText) {
    return { text: rangeText };
  }

  const missing = required.find((name) => formData[name] === "");

  if (missing) {
    return { text: `Enter your ${PLAN_LIMITS[missing].label.toLowerCase()}.`, isMissing: true };
  }

  if (steps[step] === "Weight" && !isMaintain && getTargetProblem(formData)) {
    return { text: getTargetProblem(formData) };
  }

  if (steps[step] === "Nutrition" && macrosExceedTarget(formData, estimate)) {
    return { text: "Protein and fat add up to more than your daily calorie target. Lower one of them." };
  }

  return null;
}

function getPageTitle(screen, savedPlan, saveMode) {
  if (screen === "summary") return "My plan";
  if (screen === "result") return "Your new plan";
  if (!savedPlan) return "Build your plan";
  return saveMode === "new" ? "Start a new journey" : "Edit your plan";
}

function getOptionTitle(options, value) {
  return options.find((option) => option.value === value)?.title || formatLabel(value);
}

function formatLabel(value) {
  return value ? value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ") : "-";
}

function formatWeeks(value) {
  return `${formatNumber(value)} ${Number(value) === 1 ? "week" : "weeks"}`;
}

function formatNumber(value, maximumFractionDigits = 1) {
  return value === null || value === undefined || value === ""
    ? "-"
    : Number(value).toLocaleString(undefined, { maximumFractionDigits });
}

export default Plan;
