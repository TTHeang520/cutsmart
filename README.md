# CutSmart

[![Release checks](https://github.com/TTHeang520/cutsmart/actions/workflows/checks.yml/badge.svg)](https://github.com/TTHeang520/cutsmart/actions/workflows/checks.yml)

[Live website](https://cutsmart.pythonanywhere.com) · [Latest release](https://github.com/TTHeang520/cutsmart/releases/latest) · [Report an issue](https://github.com/TTHeang520/cutsmart/issues)

CutSmart helps you reach a healthy weight goal in a balanced way: lose weight, keep it
steady while you get stronger, or build muscle. Instead of handing out a fixed workout,
it works out a safe **daily calorie target** for your body and goal and helps you track
how it goes.

## Features

- **Three goals:** lose weight, maintain & recomp, or build muscle, with an "I lift
  weights" option for gym-goers.
- **Personal plan:** enter age, gender, height, weight, daily activity and, for weight
  loss, a preferred strategy (diet-focused, exercise-focused or balanced). CutSmart
  calculates BMI, maintenance calories, a daily calorie target, protein/carbs/fat targets
  and an estimated timeline. Weight loss uses a deficit split between food and exercise;
  building muscle uses a small surplus. If your timeline is too fast, it offers a steady
  plan and a faster option that stays within safe limits.
- **Guided or custom macros:** use CutSmart's targets, or set your own protein and fat.
  Unusual choices get a warning; unsafe plans are refused.
- **Journeys:** update your plan without losing your history, or start a new journey
  (for example a new goal); old journeys stay readable in Journey History.
- **Food log:** search your recent foods, Open Food Facts and USDA FoodData Central, or
  type a meal by hand. Calories are required; macros, notes and a photo are optional.
- **Exercise log:** workouts with category, duration and calories burned.
- **Weight tracking:** entries with notes, a trend chart, and progress toward your goal.
- **Dashboard and calendar:** today's calories eaten and burned, macro progress, a
  progress check on your weight trend, logging streak, and any day's entries at a glance.
- **Settings:** turn macro tracking on or off.
- **Installable:** add CutSmart to your phone's home screen like an app.

## Privacy and safety

- Each account can only see its own data. Passwords are stored hashed.
- Food photos are resized and stripped of hidden metadata (such as GPS location).
- Plans keep to minimum daily intakes (1,200 kcal for women, 1,500 for men), never
  cut more than 1,000 kcal a day, and refuse underweight weight-loss targets (BMI below
  18.5). CutSmart gives general estimates, **not medical advice**.
- Food searches send only the food name to the food databases, never your account details.

## Using the website

Open the link above, register, create your plan, and start logging. It works in any
modern browser on phones and computers. Your data is stored on the CutSmart server,
so you can log in from any device. To install it on a phone, see Settings → Install CutSmart.

## Running it locally (for developers)

Requires Python 3.12+ and Node.js 22.12+. From the repository root in PowerShell:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe backend/app.py
```

In a second terminal:

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open the URL Vite prints (normally http://localhost:5173). Food search works without
setup using USDA's shared `DEMO_KEY`, which runs out quickly; set `USDA_API_KEY` for
regular use (see `.env.example`). Your local database
(`backend/cutsmart_database`) and photos (`backend/uploads/`) are separate from the
website's data and are never committed to Git.

### Checks

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s backend -p "test_*.py"
cd frontend
npm.cmd run lint
npm.cmd run build
```

The same checks run on GitHub for every push and pull request.

## Tech stack

| Part | Technology |
| --- | --- |
| Frontend | React 19, Vite, React Router |
| Backend | Python, Flask, Waitress |
| Database | SQLite |
| Photos | Pillow (validation, resizing, WebP) |
| Hosting | PythonAnywhere |

## Documentation

| Document | What it covers |
| --- | --- |
| [docs/PYTHONANYWHERE.md](docs/PYTHONANYWHERE.md) | Hosting: setup, updating the site, monthly renewal, backups |
| [docs/API_Contract.md](docs/API_Contract.md) | Every API route, request and response |
| [docs/Calorie_Deficit_Planner_Reference.md](docs/Calorie_Deficit_Planner_Reference.md) | How the plan is calculated |
| [docs/Frontend_User_Flow.md](docs/Frontend_User_Flow.md) | What each screen does, the plan wizard and design direction |
| [docs/RELEASE_NOTES.md](docs/RELEASE_NOTES.md) | What changed in each release |
| [PROJECT_HANDOFF.md](PROJECT_HANDOFF.md) | Architecture, decisions and history for new developers |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [docs/HOSTING_SETUP.md](docs/HOSTING_SETUP.md) | Other ways to run the server (Waitress, Docker, paid hosting) |
| [docs/LOCAL_APP.md](docs/LOCAL_APP.md) | Packaging CutSmart as a Windows app |
| [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md) | Safe merge, deployment and release checklist |
| [CONTRIBUTING.md](CONTRIBUTING.md) | How to prepare and submit a change |

## Known limitations

- No password reset or self-service account deletion yet; contact the team.
- Hosted on a free plan: storage is limited and the site is renewed monthly.
- No Windows download; the website (or the installed web app) is the way to use CutSmart.
- Reports and profile pages are not built yet.
- Food database values are estimates; check the label when you can.

## Why we built it

Many people exercise but still eat more than they burn, or cut food too aggressively
without considering activity or health. CutSmart shows a clear calorie target,
explains the deficit, and adjusts recommendations to each person's preferences.

Ideas for later include a gym workout logger, a calorie target that adapts as your
weight changes, body measurements, progress reports, and friend or coach features.

## Team

- Ng Wei Jien
- Tan Teck Heang

Both work across the frontend and backend.
