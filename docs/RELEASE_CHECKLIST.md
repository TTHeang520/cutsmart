# Release Checklist

Use this checklist for every public CutSmart update. The live database and food
photos are stored outside the Git repository and must be backed up separately.

## 1. Prepare and review

- [ ] Confirm the pull request targets `main` and contains only intended files.
- [ ] Confirm GitHub Actions passes.
- [ ] Review layouts at 320, 390, 768, 1024 and 1440 px with no horizontal scrolling.
- [ ] If plan limits or warnings changed, `frontend/src/utils/planRules.js` matches
      `backend/app.py`, `backend/planner.py` and `backend/nutrition_rules.py`.
- [ ] Confirm no database, upload, backup, `.env` or credential was committed.
- [ ] Update `docs/RELEASE_NOTES.md` and remove resolved known limitations.

## 2. Verify locally

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s backend -p "test_*.py" -v
cd frontend
npm.cmd ci
npm.cmd run lint
npm.cmd run build
```

Serve the production build with Flask (`backend/serve.py` or `backend/app.py` after
`npm.cmd run build`) on a throwaway database, then smoke-test:

- [ ] Register, log in, and create a plan for each goal (lose, maintain, build muscle).
      Save only happens on "Save plan".
- [ ] Edit the plan (same journey) and start a new journey (old one archived).
- [ ] Food: search a food, change the amount, save; type a meal by hand; add a photo.
- [ ] Settings: macros off, then edit an old meal with macros (they are kept); macros on
      shows the fields and dashboard bars.
- [ ] Workout, weight, calendar dots, journey history, logout.
- [ ] Stop the backend while a form is filled and press Save: you stay logged in and the
      entry is kept. Start it again and save once: only one entry appears.
- [ ] Repeat the main logging flow at phone width (390 px).

## 3. Protect live data

- [ ] Follow the backup commands in `docs/PYTHONANYWHERE.md`. A new backend version can
      add database columns when it starts, so always back up before `git pull`.
- [ ] Download the database and photo backup to private storage.
- [ ] Confirm the backup files are not inside the Git repository.

## 4. Deploy after merge

Deploy the **backend first**, then the frontend. The backend accepts requests from the
old frontend, but a new frontend needs the new routes, and the backend serves the
installable-app files (`sw.js`, manifest, icons) from the frontend build.

1. Merge the reviewed pull request into `main`.
2. In the PythonAnywhere Bash console, run `cd ~/cutsmart && git pull`.
3. Install requirements in `cutsmart-venv` if backend dependencies changed.
4. If new settings are needed (for v1.1.0: `USDA_API_KEY` in the WSGI file), add them
   and run the food-search connection check in `docs/PYTHONANYWHERE.md`.
5. Reload the web app from the PythonAnywhere Web tab, then confirm an existing account's
   plan and logs still load with the old frontend.
6. If frontend files changed, build and upload the frontend zip using the exact
   commands in `docs/PYTHONANYWHERE.md`, then Reload again.

## 5. Verify production

- [ ] Open `/api/test` and confirm the backend health response.
- [ ] Open the website in a private window and on a phone.
- [ ] Verify login, one read flow and one create/edit/delete flow.
- [ ] Confirm existing data and private food photos still work after reload.
- [ ] Food search returns results; note if one database is listed as failed.
- [ ] On a real Android phone (Chrome) and iPhone (Safari): add CutSmart to the home
      screen, open it, then open it again in airplane mode (the app opens; data needs
      a connection).
- [ ] After a frontend deploy, an already-open or installed app shows the new version
      after a reload.
- [ ] Check the newest PythonAnywhere error-log lines.

## 6. Publish the release

- [ ] Create a version tag only after production verification.
- [ ] Create GitHub release notes from `docs/RELEASE_NOTES.md`.
- [ ] Close resolved issues and record any remaining limitation.
- [ ] Confirm the monthly PythonAnywhere renewal reminder is active.
