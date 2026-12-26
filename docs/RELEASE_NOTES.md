# v1.1.1 - Reliable food search

Prepared on 2026-12-26.

- **Food search uses USDA FoodData Central only.** Open Food Facts results were often
  unrelated products in other languages, and asking two databases made every search slower.
  A search now takes about a second.
- **"USDA didn't answer" fixed.** USDA's server refused many search requests in the form we
  sent; CutSmart now sends them in the form it accepts.
- **Raw foods now appear,** such as "Chicken, breast, boneless, skinless, raw". USDA's
  newest entries store calories differently, and CutSmart used to skip them.
- Up to 20 results per search, and failed searches are now written to the server's error log.

# v1.1.0 - Goals, food search and an installable app

Prepared on 2026-12-26. The release date is the day it goes live on
https://cutsmart.pythonanywhere.com.

## What's new

- **Three goals:** lose weight, maintain & recomp, or build muscle. Building muscle
  uses a small calorie surplus (10 % of maintenance, or 20 % on the faster pace, never
  more than 500 kcal a day). Maintaining eats at maintenance, with no timeline.
- **"I lift weights":** guided plans then include more protein.
- **Guided or custom macros:** guided mode sets protein, carbs and fat for your goal.
  Custom mode lets you set your own protein (g per kg) and fat (% of calories); your
  calories stay the same.
- **Optional body fat %:** when given, maintenance calories use the Katch-McArdle formula.
- **Warnings for unusual plans:** very high or low protein or fat, very low carbs, a fast
  bulk or a fast loss show a warning you can accept. The existing hard limits still refuse
  a plan (adults 18-100, at least 1,200 kcal for women and 1,500 for men, a deficit of at
  most 1,000 kcal a day, no underweight weight-loss target).
- **Progress check:** after two weeks of weight entries, the dashboard says whether your
  weight is moving at a healthy pace for your goal.
- **Food search:** search your recent foods and two free food databases, Open Food Facts
  and USDA FoodData Central. Values are estimates per 100 g and change with the amount
  you enter. You can still type a meal by hand.
- **Optional macros:** a new Settings page turns macro tracking on or off. With it off,
  you log calories only.
- **Install CutSmart on your phone:** the website can be added to your home screen and
  opens without a connection (your data still needs a connection).

## Improvements

- **New look and navigation:** a sidebar on computers, a bottom bar on phones, and shared
  cards, buttons and dialogs across the app.
- **Plan wizard:** five short steps (Goal, About you, Weight, Approach, Nutrition), then a
  review. "See my plan" only calculates; nothing is saved until you press "Save plan".
  Changing your goal starts a new journey, so each journey keeps one goal.
- **Dashboard:** real macro progress, "X kcal over your target" when you go over, quick
  buttons to add a meal, workout or weight, and a Retry button instead of zeros when
  something fails to load.
- **Food, Workout and Weight pages:** the entry form comes first; extra details are
  folded away. A saved entry stays on screen even if the list fails to reload.
- **Weight trend:** points are spaced by date, and the figures say which period they cover.
- **Calendar:** weeks start on Monday, dots mark days with food, workouts or weight, and a
  Today button jumps back.
- **Server problems no longer log you out:** if the server can't be reached while you save,
  you stay on the page and your typed entry is kept.
- Mobile layout and alert fixes from the mobile usability update (live since 2026-12-25)
  are included and carried into the new pages.

## Changes for existing users

- Old plans and journeys keep working and stay readable.
- For people with a BMI of 30 or more, guided protein is now based on the weight at a
  BMI of 25 for their height, so new plans show a lower protein target than before.

## Verification

- 178 backend tests pass; frontend lint and production build pass.
- A full run in the browser on a fresh account: register, plans for all three goals, food
  search, workout, weight, dashboard, Settings, calendar and journeys. No sideways
  scrolling at phone width (390 px).
- Not yet checked: installing on a real iPhone and Android phone, and food search with
  the production USDA key on PythonAnywhere.

## Known limitations

- No password reset or self-service account deletion yet.
- Free hosting: limited storage, renewed monthly.
- Journey History and Journey Overview keep their older look.

CutSmart gives general estimates, not medical advice.

---

# v1.0.0 - First Public Launch

Released on 2026-11-13. Live at https://cutsmart.pythonanywhere.com

## What you can do
- Register and get a personal calorie-deficit plan: BMI, maintenance calories, daily
  target, diet/exercise split by strategy, macros and timeline, with a faster option
  that stays within safe limits.
- Keep updating your plan in the same journey, or start a new journey; past journeys
  stay readable in Journey History.
- Log meals (with photos and macros), workouts (with categories) and weight (with
  notes, a trend chart and editing, including the starting weight).
- See today's progress, a weekly overview, your logging streak and a calendar of past days.

## Changes since the preview
- **Security:** server sessions, CSRF protection and per-account access checks on every
  route; login and registration rate limits per visitor.
- **Plans:** recalculated on the server, never trusted from the browser; input limits
  (adults 18-100, realistic heights and weights); underweight targets refused with a
  suggested healthy minimum.
- **Logs:** weight entries can be edited; no future dates; weights can't predate the
  journey start; text and number limits on every field.
- **Photos:** resized to at most 1280 px, saved as WebP, location metadata removed.
- **Frontend:** plan wizard hints, confirmation before archiving a journey, plan always
  loaded from the server (works on any device), cached data cleared on logout, dead
  links removed, new title and icon.
- **Hosting:** PythonAnywhere setup, frontend packaging script, backup and update guide.
- **Tests:** 79 backend tests; lint and build checks on every pull request.

## Known limitations
- No password reset or self-service account deletion yet.
- Free hosting: limited storage, renewed monthly.
- No Windows download for this release.
- Planned improvements: error messages shown where you are (#6), shorter pages (#7).

CutSmart gives general estimates, not medical advice.

---

# v0.1.0-preview - Local Prototype

Prepared on 2026-10-18.

## Included

- React frontend and Flask backend with persistent SQLite storage.
- Registration, password hashing, and prototype login UI.
- Calorie plans with plan snapshots grouped into journeys.
- Plan updates preserve the journey; new journeys archive the previous one.
- Initial and daily weight records, food logs/photos, exercise logs/categories.
- Calendar data loaded from the backend and archived journey history views.
- Repeatable journey regression test using a temporary database.
- Setup instructions and project handoff documentation.

## Intended Use

Run locally with both development servers. A GitHub source release requires
Python and Node.js installation; it is not a desktop executable or hosted app.
No dataset is needed to use manual logging.

## Before Public Hosting

The API trusts user IDs from requests. Ownership filters alone do not authenticate
the caller. Add server-verified login sessions and authorization on every private
route, including image retrieval, before accepting public user data.

Also configure API origins, production serving with debug disabled, secret
management, persistent storage and backups, and exercise the complete UI flow.
Hosted PostgreSQL and object storage are possible choices; SQLite can also run on
a properly provisioned persistent server, but current hosting has not been set up.
Profile and activity-history screens remain deferred placeholders.

## Regression Scope

The automated test checks account creation/login, plan generation/save, preservation
of weight history across plan updates, separation of new journeys, archived weight
access, mismatched-user filtering, and repeatable database initialization. It is
not a complete security, medical-calculation, browser, or photo regression suite.
