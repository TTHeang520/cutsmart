# CutSmart Frontend User Flow and Design Direction

## Purpose

This document describes what each CutSmart screen does and the design rules behind it.
Last updated for v1.1.0 (2026-12-26). The backend decides every number; the screens only
collect answers, show results and give early hints.

## Navigation

- **Computers and tablets in landscape (1024 px and wider):** a sidebar with Home, My plan,
  Food, Workout, Weight, Calendar, Journey history and Settings. Under the links it shows
  the current goal and a "Plan details" link.
- **Phones and narrow windows:** a bottom bar with Home, Plan, Food, Workout and Weight.
  Calendar, Journey history and Settings are in the dashboard's account menu; the Food
  page also links to Settings.
- A "Skip to content" link appears first for keyboard users.

## Getting started

1. **Register / log in.** Logged-in users skip straight to the dashboard. "Keep me logged in"
   (ticked by default) keeps the login for 30 days and renews it while the app is used; untick it on a
   shared computer (8 hours, ends when the browser closes).
2. **Welcome page** (users without a plan) lists four steps: choose to lose weight,
   maintain or build muscle; calculate a daily calorie target; log food, workouts and
   weight; track progress. "Create My Plan" opens the plan wizard.

## Plan wizard

Five short steps, then a review. A progress bar shows "Step N of 5".

| Step | Questions |
| --- | --- |
| 1. Goal | Lose weight / Maintain & recomp / Build muscle, and an "I lift weights" check box (guided plans then include more protein) |
| 2. About you | Age, sex, height, optional body fat % |
| 3. Weight | Current weight; target weight for lose and build. The step shows the lowest healthy target for the user's height (BMI 18.5) |
| 4. Approach | How active a normal day is, without workouts (4 levels). For weight loss: diet focused, balanced or exercise focused. For lose and build: an optional timeline in weeks (empty = steady pace) |
| 5. Nutrition | Guided (CutSmart sets protein, carbs and fat) or Custom (own protein in g per kg and fat in % of calories; carbs get the rest; calories stay the same) |

The goal captions are:

- **Lose weight:** "Eat a little less than you burn, at a safe pace."
- **Maintain & recomp:** "Keep your weight steady. With strength training, you can slowly
  swap fat for muscle."
- **Build muscle:** "Eat a little more than you burn for a slow, lean gain."

Each field shows a hint and blocks Continue when a value is out of range. The limits match
the backend (`PLAN_LIMITS` in `frontend/src/utils/planRules.js` ↔ `backend/app.py`):

| Field | Range |
| --- | --- |
| Age | 18-100 years |
| Height | 100-250 cm |
| Current and target weight | 30-350 kg |
| Timeline | 1-520 weeks |
| Body fat | 3-60 % |
| Custom protein | 0.5-4 g per kg |
| Custom fat | 10-70 % of calories |

**Review** lists every answer with an Edit link per step. "See my plan" asks the backend
to calculate (`POST /api/plan`); **nothing is saved yet**.

### Result screen

- A title and caption that fit the plan (per strategy for weight loss, one each for
  maintain and build, from `frontend/src/data/planThemes.js`).
- The daily calorie target, the deficit or surplus ("Eat at maintenance" for maintain),
  timeline ("Ongoing" for maintain), weights, expected weekly change, the food/workout
  split for weight loss, protein/carbs/fat, and "How we calculated this".
- Yellow warnings from the backend's `checks` list (for example very high protein or a
  fast bulk). They inform; they don't block.
- **Pace:** when the requested timeline is too fast, a banner explains it and the user can
  pick Steady or "Faster, within app limits". The faster choice only appears then.
- "Save plan" saves (`POST /api/plans/save`); "Back to my answers" returns to the review.

## My plan page

With a saved plan, `/plan` shows the plan summary and "Change your plan":

- **Edit current plan:** reopens the wizard with the saved answers and saves a new plan in
  the same journey. Logs and the starting weight are kept.
- **Start new journey:** after a confirmation, archives the current journey and starts a
  new one with a new starting weight. Old journeys stay readable.
- Changing the **goal** while editing is not allowed in the same journey: the wizard
  offers to start a new journey instead, and asks for today's weight again.

## Dashboard

- Greeting with an account menu (Settings, Log out).
- **Today's intake** (the day summary card, shared with the calendar): calories
  remaining, or "X kcal over your target"; eaten vs target; workout burn vs the workout
  target (weight loss with a workout share); the day's balance; daily target and
  deficit/surplus.
- **Day's balance** (once a meal is logged): about `maintenance + burned − eaten`, labelled
  "so far" today, as a deficit (lose), surplus (build) or balance against maintenance
  (maintain), with the sum shown as an estimate. Today it also says where the day ends if
  the rest of the food target is eaten. The food target never changes with workouts: extra
  workouts add to the deficit, and a missed workout shows a tip suggesting activity, never
  eating less.
- **Macro bars** (only when macro tracking is on). Meals logged without macros are counted
  and flagged, because they make the totals too low.
- **Quick buttons:** Add meal, Workout, Weight. They open those pages with the first field
  focused (`?add=1`).
- Today's activity list (meals and workouts in time order).
- Weight trend card with a chart and "View weight".
- This week: a 7-day strip and the logging streak.
- **Progress check:** after at least two weight entries spanning two weeks (within the last
  28 days), a banner says whether the weight trend fits the goal: lose up to 1 % a week,
  maintain within 0.5 % a week, build up to 0.5 % a week.

## Food page

- Summary: remaining, eaten and target calories for the chosen day.
- **Search:** recent foods appear while typing; "Search food database" (or Enter) asks
  USDA FoodData Central (up to 20 foods). Results are estimates per 100 g and carry a
  credit line. If USDA doesn't answer, a warning says so and the form still works. An
  uncached search takes about a second; repeated searches are cached for 7 days.
  Limit: 20 searches per 5 minutes.
- **Meal form:** name, calories, meal type, date and time. Database foods add
  "Amount (g)", which rescales calories and macros. "More details" holds macros (only
  when macro tracking is on), notes and a photo.
- Entries can be edited or deleted (with a confirmation dialog).
- Typing a meal by hand always works.

## Workout and Weight pages

- **Workout:** summary (burned, active time, workouts, burn target), then the form: name,
  duration, calories burned, category, date and time; notes are folded away.
- **Weight:** a "Whole journey" card (current, change, start, goal, progress), then the
  form: weight, date, optional note. A second entry on the same date replaces the first.
  The trend has 7 days / 30 days / 6 months / 1 year / All; the chart spaces points by
  date and its figures name the period. Every entry, including the starting weight, can
  be edited.

## Calendar

A month grid starting on Monday. Dots mark days with food, workouts or weight; a Today
button jumps back. Choosing a day shows the day summary card (as on the dashboard, using
the plan in force that day; past days say whether the deficit/surplus was on track,
short or, for building, above plan, never in red) and then its entries. Days before the
first journey say no plan was active; days after tomorrow say the day hasn't happened yet.

## Journey History and Journey Overview

History lists the active and archived journeys with their goal, weights and progress
(maintain shows "Ongoing"). Overview shows one journey's plans and logs, archived ones
included. These two pages keep their older look for now.

## Settings

- **Track macros:** on shows macro fields and bars; off logs calories only. Existing
  macros on old meals are kept when they are edited.
- **Install CutSmart:** steps for adding the site to a phone's home screen.

## Errors, outages and offline use

- A section that fails to load shows an error with **Retry**, never zeros.
- A saved entry stays on screen even if the list fails to reload, next to a
  "couldn't refresh" message with Retry. If a save's reply is lost, the page says it
  can't confirm the save and reloads.
- Only an expired session (401) logs the user out. Any other server problem keeps the
  user on the page with the typed entry.
- The installed app opens without a connection (the service worker keeps the app shell),
  but data always comes from the server and is never cached offline.

## Design direction

CutSmart should feel like a friendly, modern wellness app, not a strict calorie
calculator: encouraging, calm while filling in forms, clear about what to do next.

Rules used since v1.1.0:

- **Tokens:** colours, type, spacing and radii come from `--cs-*` variables in
  `frontend/src/styles/tokens.css`.
- **Shared components** in `frontend/src/components/ui/`: Card, Button, ProgressBar,
  StatusBanner, DataState, Dialog, PageHeader. New screens use these instead of new
  one-off styles.
- **One CSS file per feature** in `frontend/src/styles/` (shell, goals, food-search,
  trackers, calendar, settings). `App.css` holds older rules still used by older pages.
- **Icons:** Lucide icons, not emoji.
- **Layout:** phone first; the main entry form starts in the first screen on phones; no
  sideways scrolling from 320 to 1440 px; one main action per screen.
- **Accessibility:** visible focus, dialogs that trap focus and close with Escape,
  messages announced to screen readers, and reduced motion respected.
- **Copy:** short, plain sentences; numbers are called estimates, never medical advice.

## Future features

- Gym workout logger with sets and reps, a calorie target that adapts as weight changes,
  and body measurements (planned next phase).
- Restyle Journey History, Journey Overview and the Welcome page.
- Pick the meal type from the time of day (it always starts as Lunch).
- Password reset, account deletion, reports and profile pages.
