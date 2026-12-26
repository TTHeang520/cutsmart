# Contributing to CutSmart

CutSmart is a small personal project. Keep changes focused, protect real user data,
and use pull requests so another contributor can review the result before release.

## Development flow

1. Start from an up-to-date `main` and create a short-lived branch.
2. Make one focused change and include tests when backend behaviour changes.
3. Never commit local databases, uploads, backups, `.env` files or real account data.
4. Run the checks below before opening a pull request.
5. Describe the user-visible result, verification performed and any deployment step.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s backend -p "test_*.py" -v
cd frontend
npm.cmd ci
npm.cmd run lint
npm.cmd run build
```

Pull requests target `main`. Do not rewrite shared branch history after review has
started unless the team has agreed to it.

## Frontend conventions

- Build screens from the shared components in `frontend/src/components/ui/` and the
  `--cs-*` tokens in `frontend/src/styles/tokens.css`; put new styles in a feature CSS
  file under `frontend/src/styles/`, not in `App.css`.
- In development, `/ui-preview` shows every shared component (it is left out of
  production builds).
- Load server data with `useServerData()` from `frontend/src/utils/useServerData.js`
  and show failures with `DataState` or `StatusBanner`, never as zeros.
- Plan limits and warning texts live in both `backend/` and
  `frontend/src/utils/planRules.js`; change them together.
- There is no frontend test runner yet: check changes in the browser, at phone width
  (390 px) and on a computer, and describe what you checked in the pull request.

## Security and privacy

Use synthetic data in tests and screenshots. Do not post passwords, session cookies,
CSRF tokens, private backups, user emails, weights, food photos or hosting credentials
in commits, issues or pull requests. If a report contains private data, contact the
repository owner privately instead of opening a public issue.
