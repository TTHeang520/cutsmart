# CutSmart API Contract

This document describes the backend API routes that the frontend should call.

## Version 1.1.0: Goals, Nutrition, Preferences, Progress and Food Lookup

Every new request field is optional, and its default gives the v1.0.0 behaviour, so
the v1.0.0 frontend keeps working. Existing response fields keep their names and
meaning. All routes below use the authentication rules in **Authentication**, and
errors keep the shape `{ "success": false, "message": "..." }`. The reasons behind the
numbers are in `docs/Calorie_Deficit_Planner_Reference.md`.

One result changed on purpose: at a current BMI of 30 or more, guided protein is based
on the weight at BMI 25 (`protein_reference_weight_kg`), so protein is lower and
carbohydrate higher than in v1.0.0. Calories are the same.

### Generate Plan and Save Plan: new input fields

Send these in the body of `POST /api/plan`, or inside `input_data` for
`POST /api/plans/save`. A field that is missing or `null` gets its default.

| Field | Type | Default | Rule (otherwise 400 with this message) |
| --- | --- | --- | --- |
| `goal` | `"lose"`, `"maintain"` or `"bulk"` | `"lose"` | `"Invalid goal"` |
| `lifts_weights` | boolean | `false` | `"Lifts weights must be true or false"` |
| `body_fat_percent` | number | `null` | 3-60: `"Body fat must be between 3 and 60 %"` |
| `nutrition_mode` | `"guided"` or `"custom"` | `"guided"` | `"Invalid nutrition mode"` |
| `custom_protein_g_per_kg` | number | none | required for `custom`, 0.5-4: `"Protein must be between 0.5 and 4 g per kg"` |
| `custom_fat_percent` | number | none | required for `custom`, 10-70: `"Fat must be between 10 and 70 % of calories"` |

In `guided` mode the two `custom_` fields are ignored and returned as `null`.

Rules per goal:

| | `lose` | `maintain` | `bulk` |
| --- | --- | --- | --- |
| `target_weight_kg` | required, below current weight, BMI at least 18.5 | ignored; returned as the current weight | required, above current weight |
| `strategy` | required | ignored; returned as `"balanced"` | ignored; returned as `"balanced"` |
| `desired_timeline_weeks` | optional | ignored; returned as `null` | optional |
| `plan_option` | `steady`, or `fastest_safe` when offered | `steady` only | `steady`, or `fastest_safe` when offered |

New 400 messages:

- Bulk target not above current weight:
  `"Target weight must be higher than current weight for a bulking plan"`
- Custom macros that do not fit:
  `"Protein and fat add up to more than your daily calorie target. Lower one of them."`
- Maintain or bulk calories below the 1200 / 1500 kcal floor:
  `"Your estimated daily energy use is below CutSmart's minimum safe intake, so it cannot create this plan for you. Try a more active daily activity level, or speak to a health professional for advice."`
- Missing required fields for `maintain`:
  `"Age, gender, height, current weight, and daily activity level are required"`
- Missing required fields for `bulk`:
  `"Age, gender, height, current weight, target weight, and daily activity level are required"`

### Generate Plan and Save Plan: new response fields

Both routes add these fields to `plan`:

| Field | Meaning |
| --- | --- |
| `goal`, `lifts_weights`, `body_fat_percent`, `nutrition_mode`, `custom_protein_g_per_kg`, `custom_fat_percent` | the validated input |
| `bmr_formula` | `"mifflin_st_jeor"`, or `"katch_mcardle"` when body fat was given |
| `daily_surplus` | kcal per day above maintenance; 0 unless bulking |
| `estimated_weight_change_kg_per_week` | signed: negative for lose, 0 for maintain, positive for bulk |
| `protein_reference_weight_kg` | the weight used for g/kg protein |
| `checks` | list of warnings; `[]` when nothing stands out |

For `maintain` and `bulk`, `daily_deficit`, `diet_deficit`, `exercise_deficit` and
`estimated_weight_loss_kg_per_week` are 0. For `maintain`, `timeline_status` is
`"not_applicable"` and `recommended_timeline_weeks` is 0 (show "Ongoing").

A bulk timeline that is too fast returns the steady plan with this alternative (note
`daily_surplus` instead of `daily_deficit`):

```json
{
  "timeline_status": "adjusted",
  "daily_surplus": 198,
  "alternative_plan": {
    "plan_type": "fastest_safe",
    "daily_surplus": 396,
    "recommended_timeline_weeks": 14
  }
}
```

Checks never block a plan:

```json
{
  "checks": [
    {
      "level": "yellow",
      "code": "protein_high",
      "message": "Protein is above 2.5 g per kg. That is more than most people need."
    }
  ]
}
```

Codes: `protein_low`, `protein_high`, `fat_low`, `fat_high`, `carbs_very_low`,
`bulk_rate_fast`, `target_bmi_high`, `underweight`, `fast_loss`. Show `message` as it is.

### Save Plan: changing goal

A goal belongs to a journey. `mode: "update"` with a goal other than the active
journey's returns 400:
`"Changing your goal starts a new journey. Choose Start new journey instead."`
`mode: "new"` stores the goal on the new journey. The server still recalculates
everything from `input_data`.

### Latest plan, journey plans and journey history

- `GET /api/plans/latest/<user_id>` and
  `GET /api/users/<user_id>/journeys/<journey_id>/plans` return all the new plan
  fields, with `lifts_weights` as a boolean and `checks` as a list.
- Plans saved before v1.1.0 return `goal: "lose"`, `checks: []` and
  `estimated_weight_change_kg_per_week: 0`. For those, use
  `estimated_weight_loss_kg_per_week`, which is still correct.
- `GET /api/journeys/history/<user_id>` journeys include `goal`.

### Preferences

```text
GET /api/users/<user_id>/preferences
PUT /api/users/<user_id>/preferences
```

PUT body: `{ "user_id": 1, "track_macros": true }`. Both routes return:

```json
{
  "success": true,
  "preferences": { "track_macros": true }
}
```

`track_macros` starts as `false`. A value that is not a boolean returns 400
`"Track macros must be true or false"`.

### Progress check

```text
GET /api/progress/<user_id>
```

Compares the active journey's weights from the last 28 days (starting weight included)
with its goal.

```json
{
  "success": true,
  "progress": {
    "status": "too_fast",
    "goal": "bulk",
    "weekly_change_kg": 0.5,
    "weekly_change_percent": 0.7,
    "message": "Your weight is going up by more than 0.5 % a week. Eating a little less can keep the gain leaner."
  }
}
```

`status` is `on_track`, `too_fast`, `off_track` or `not_enough_data`. With fewer than two
entries, or less than 14 days between the first and last, it is `not_enough_data` and
both `weekly_` values are `null`. No active journey returns 404 `"No active journey"`.

### Recent foods

```text
GET /api/foods/recent/<user_id>?q=<optional text>
```

```json
{
  "success": true,
  "foods": [
    {
      "food_name": "Chicken rice",
      "calories": 600,
      "protein_g": 30,
      "carbs_g": 75,
      "fat_g": 18,
      "last_logged_date": "2026-12-20"
    }
  ]
}
```

Up to 20 foods from all of the user's journeys, newest first. Names that differ only in
capitals or outer spaces count as one food, with the values of its most recent entry.
`q` keeps names containing that text (capitals ignored); more than 80 characters returns
400 `"Search text is too long"`.

### Food database search

```text
GET /api/food-search?q=<text>
```

```json
{
  "success": true,
  "results": [
    {
      "name": "Rolled oats",
      "brand": null,
      "serving_label": "100 g",
      "calories": 379,
      "protein_g": 13.2,
      "carbs_g": 67.7,
      "fat_g": 6.5,
      "source": "usda",
      "source_ref": "173904"
    }
  ],
  "sources_failed": [],
  "cached": false
}
```

- `q` is trimmed and must be 2-80 characters, otherwise 400
  `"Search text must be 2 to 80 characters"`.
- All values are per 100 g and are estimates, so keep them editable. `brand` and each
  macro may be `null`; results without calories are left out.
- `source` is `usda` (USDA FoodData Central: Foundation, SR Legacy and Survey foods). Up to
  20 results. Until 2026-12-26 Open Food Facts results (`open_food_facts`) came first;
  that database was dropped because its name search was unreliable.
- If USDA fails or times out, `sources_failed` is `["usda"]`, `results` is empty, and the
  request still returns 200.
- Results are cached for 7 days (`cached: true`). Failed results are not cached.
- Limit: 20 searches per user per 5 minutes, cached ones included. Over it: 429 with
  `Retry-After` and `"Too many food searches. Try again in a few minutes."`

## Pre-launch Changes (2026-11-05)

Summary for the frontend; details are in each route's section below.

- **Plan input limits** (`POST /api/plan` and `POST /api/plans/save`): age 18-100,
  height 100-250 cm, current and target weight 30-350 kg, desired timeline 1-520
  weeks, target lower than current weight, and target BMI at least 18.5. Failures
  return 400 with a message that can be shown to the user as-is. Booleans, NaN and
  infinity are rejected as non-numbers.
- **Save Plan recalculates the plan on the server.** `plan_result` is now optional
  and its numbers are ignored; only `plan_result.timeline_status == "fastest_safe"`
  (or an explicit top-level `plan_option`) selects the faster pace. The response
  includes `plan`, the stored input and calculated values. Use it instead of the
  client copy.
- **New `PUT /api/weights/<weight_id>`** edits a weight entry, including the
  journey's starting weight (value and note only).
- `POST /api/weights` now returns the saved row, including its `id` and `is_initial`.
- `GET /api/weights/history/<user_id>` also returns `journey`. Use
  `journey.initial_weight_kg` as the start weight, not the latest plan's
  `current_weight_kg`, which changes whenever the plan is modified.
- `GET /api/users/<user_id>/journeys/<journey_id>/plans` returns 404 for a journey
  the user does not own and now also returns `journey`.
- `PUT /api/foods/<food_id>` returns the full stored row, including `photo_path`.
- **Log field limits:** food and exercise names are required text of 100 characters
  or fewer (trimmed); notes are optional text of 500 or fewer; exercise category is
  optional text of 40 or fewer; weight note 200 or fewer. Food calories 1-10,000,
  macros 0-1,000 g, exercise duration up to 1,440 minutes, calories burned up to
  10,000, logged weight 20-500 kg.
- Every JSON route returns a 400 JSON error when the body is not a JSON object.
- Photo uploads are measured on the file itself (5 MB); the request may be slightly
  larger to allow for form overhead.
- Uploaded photos are re-encoded: resized to at most 1280 px, saved as WebP
  (`food_photos/<id>.webp`) and stripped of metadata such as GPS location.

## Date Rules (2026-11-13)

- Food, exercise and weight `logged_date` (create and edit) and Save Plan's
  `start_date` cannot be later than tomorrow's UTC date. One day of slack covers
  users whose local day is ahead of the server (UTC). Otherwise 400:
  `"You can't log entries for a future date"` (`"Start date cannot be in the future"` for plans).
- Weight entries (create and edit) cannot be dated before the active journey's
  starting weight date. 400: `"Weight entries can't be dated before this journey started (YYYY-MM-DD)"`.
  Food and exercise may still be backdated.
- The underweight-target message now rounds its suggested minimum **up** to 0.1 kg,
  so the suggested value is always accepted.

## Authentication (2026-10-18)

Login and registration are rate limited per client IP: 10 login requests and
5 registration requests per 15 minutes. All attempts count. HTTP 429 returns a
JSON message and Retry-After seconds. See DEPLOYMENT.md for trusted proxy setup.

All API routes except login, register and the health check require the
`cutsmart_session` HttpOnly cookie. Login now returns `csrf_token` and sets this
cookie. How long a session lasts depends on the login's `remember` field
(see "Staying logged in" below). Every write request requires
`X-CutSmart-Request: 1`; authenticated writes also require `X-CSRF-Token`.
Existing user_id fields must match the authenticated account (otherwise 403).
Missing or expired sessions return 401. Photos require authenticated ownership.

### Staying logged in (2026-12-28)

`POST /api/login` accepts an optional boolean `remember` (default `true`; any
other type returns 400 "remember must be true or false").

| `remember` | Server session | Cookie |
| --- | --- | --- |
| `true` (default, "Keep me logged in" ticked) | 30 days, renewed to 30 days by a request that passes every check, at most once a day | `Max-Age=2592000`, sent again on renewal |
| `false` (shared computer) | 8 hours, never renewed | no `Max-Age`/`Expires`: ends when the browser closes |

A renewal never happens on logout, on a rejected request (bad CSRF token, other
user's id) or for sessions created before this change (they keep 8 hours).

`GET /api/session` returns success, user_id and csrf_token.
`POST /api/logout` revokes the session and clears its cookie.
Old curl examples below now require these headers and a cookie jar.

React uses same-origin /api URLs through Vite's proxy. Production must proxy
/api under the website origin over HTTPS and set CUTSMART_ENV=production for
Secure cookies. Broad CORS was removed.

## Base URL

Local backend URL:

```text
http://127.0.0.1:5000
```

Example full routes:

```text
http://127.0.0.1:5000/api/register
http://127.0.0.1:5000/api/login
http://127.0.0.1:5000/api/plan
```

## Register

Route:

```text
POST /api/register
```

### Request

Frontend should send JSON with these exact key names:

```json
{
  "username": "wj",
  "email": "wj@example.com",
  "password": "123456"
}
```

### Validation

- `email` is trimmed and lowercased. It must look like `name@domain.tld` with at least two letters after the last dot. Addresses that look like a misspelling of Gmail (`gmail.co`, `gmial.com`, ...) are rejected with a "Did you mean ...@gmail.com?" message.
- `password` must be at least 8 characters. This applies to new registrations only; login does not re-check length.
- `username` is trimmed and must be 30 characters or fewer.

### For Success Response

```json
{
  "success": true,
  "message": "Registered successfully"
}
```

### For Error Responses

Missing field:

```json
{
  "success": false,
  "message": "Username, email, and password are required"
}
```

Duplicate email:

```json
{
  "success": false,
  "message": "Email already registered"
}
```

## Login

Route:

```text
POST /api/login
```

### Request

Frontend should send JSON with these exact key names:

```json
{
  "email": "wj@example.com",
  "password": "123456",
  "remember": true
}
```

`remember` is optional (default `true`); see "Staying logged in".

### For Success Response

```json
{
  "success": true,
  "message": "Login successful",
  "user": {
    "id": 1,
    "username": "wj",
    "email": "wj@example.com"
  }
}
```

### For Error Responses

Missing field:

```json
{
  "success": false,
  "message": "Email and password are required"
}
```

Wrong email or password:

```json
{
  "success": false,
  "message": "Invalid email or password"
}
```

## Generate Plan

Route:

```text
POST /api/plan
```

This route is for the first version of the CutSmart calorie-deficit planner.

The user may send an optional desired timeline. If the user does not send a timeline, the backend should calculate a recommended timeline. If the user sends a timeline, the backend should check whether it is realistic and safe before accepting it.

### Request

Frontend should send JSON with these exact key names:

```json
{
  "age": 22,
  "gender": "male",
  "height_cm": 175,
  "current_weight_kg": 80,
  "target_weight_kg": 72,
  "daily_activity_level": "light_daily_movement",
  "strategy": "balanced",
  "desired_timeline_weeks": 16
}
```

### Request Field Notes

`age` should be a number.

`gender` should be one of:

```text
male
female
```

`height_cm`, `current_weight_kg`, and `target_weight_kg` should be numbers.

`daily_activity_level` describes the user's normal movement outside planned workouts.

Allowed daily activity level values:

```text
mostly_sitting
light_daily_movement
on_feet_often
physical_daily_routine
```

`strategy` should be one of:

```text
diet
exercise
balanced
```

`desired_timeline_weeks` is optional. If it is not sent, the backend calculates `recommended_timeline_weeks` using the default plan.

`timeline_status` in the response should be one of:

```text
not_provided
accepted
adjusted
fastest_safe
not_applicable
```

### For Success Response

Example response shape:

```json
{
  "success": true,
  "message": "Plan generated successfully",
  "plan": {
    "current_bmi": 26.1,
    "current_bmi_category": "overweight",
    "target_bmi": 23.5,
    "target_bmi_category": "normal",
    "bmr": 1755,
    "activity_multiplier": 1.3,
    "maintenance_calories": 2325,
    "target_calories": 1995,
    "daily_deficit": 550,
    "diet_deficit": 330,
    "exercise_deficit": 220,
    "estimated_weight_loss_kg_per_week": 0.5,
    "desired_timeline_weeks": 16,
    "recommended_timeline_weeks": 16,
    "timeline_status": "accepted",
    "protein_g": 96,
    "carbs_g": 278,
    "fat_g": 55,
    "strategy": "balanced",
    "daily_activity_level": "light_daily_movement",
    "alternative_plan": null,
    "warning": null
  }
}
```

### For Error Responses

Missing field:

```json
{
  "success": false,
  "message": "Age, gender, height, current weight, target weight, exercise habit, and strategy are required"
}
```

Invalid exercise habit:

```json
{
  "success": false,
  "message": "Invalid exercise habit"
}
```

Invalid strategy:

```json
{
  "success": false,
  "message": "Invalid strategy"
}
```

Invalid weight goal:

```json
{
  "success": false,
  "message": "Target weight must be lower than current weight for a weight-loss plan"
}
```

Invalid desired timeline:

```json
{
  "success": false,
  "message": "Desired timeline must be a positive number"
}
```

### Planner Notes

- Version 1.1.0 adds the `maintain` and `bulk` goals and custom macros. See **Version 1.1.0** at the top of this document.
- The backend returns BMI together with the calorie plan.
- The activity multiplier represents normal daily movement outside planned workouts. Planned exercise is returned separately as `exercise_deficit` to avoid double counting.
- The backend returns BMR and activity multiplier so the frontend can explain how maintenance calories were estimated.
- Version 1 macro guidance returns estimated `protein_g`, `carbs_g`, and `fat_g`.
- `desired_timeline_weeks` is optional. The backend should accept it only if the required daily deficit is not too aggressive and target calories do not fall below the safety floor.
- If the desired timeline is accepted, `recommended_timeline_weeks` can match `desired_timeline_weeks` and `timeline_status` should be `accepted`.
- `timeline_status` should explain whether the timeline was not provided, accepted, adjusted for being too fast, adjusted for low calories, or accepted as a slow plan.
- If the desired timeline is not accepted for safety reasons, the backend should still return a safer plan with `success: true`, `recommended_timeline_weeks`, `timeline_status`, and a warning message.
- If the desired timeline is too fast but there is a faster safe option than the default plan, the backend may also return `alternative_plan`. The frontend can show this as an optional faster plan later.
- Full formulas and references are recorded in `docs/Calorie_Deficit_Planner_Reference.md`.
- The planner gives estimated guidance only. It should not claim to replace medical or professional health advice.

## Some Notes For Frontend

- Register and login must use `POST` to get users data.
- Generate plan must use `POST`.
- Save plan must use `POST`.
- Save plan should send `mode: "update"` or `mode: "new"`.
- Fetch latest saved plan must use `GET`.
- Fetch journey history and plans from a journey must use `GET`.
- Send request data as JSON.
- Use the exact key names shown in this document.
- `id` is not needed from frontend. The backend creates and returns it.
- The backend wont return the password or password hash.

## Save Plan

Route:

```text
POST /api/plans/save
```

This route saves a generated plan for a logged-in user.

The frontend should call this after `POST /api/plan` returns a successful generated plan.

### Request

Frontend should send JSON with these exact top-level key names:

```json
{
  "user_id": 1,
  "mode": "update",
  "input_data": {
    "age": 22,
    "gender": "male",
    "height_cm": 175,
    "current_weight_kg": 80,
    "target_weight_kg": 72,
    "daily_activity_level": "light_daily_movement",
    "strategy": "balanced",
    "desired_timeline_weeks": 16
  },
  "plan_result": {
    "current_bmi": 26.1,
    "current_bmi_category": "overweight",
    "target_bmi": 23.5,
    "target_bmi_category": "normal",
    "bmr": 1755,
    "activity_multiplier": 1.3,
    "maintenance_calories": 2325,
    "target_calories": 1995,
    "daily_deficit": 550,
    "diet_deficit": 330,
    "exercise_deficit": 220,
    "estimated_weight_loss_kg_per_week": 0.5,
    "desired_timeline_weeks": 16,
    "recommended_timeline_weeks": 16,
    "timeline_status": "accepted",
    "protein_g": 96,
    "carbs_g": 278,
    "fat_g": 55,
    "strategy": "balanced",
    "daily_activity_level": "light_daily_movement",
    "alternative_plan": null,
    "warning": null
  }
}
```

### Request Field Notes

`start_date` is optional (`YYYY-MM-DD`). When a new journey is started, it dates the initial weight record using the user's local day. If omitted, the server's UTC date is used.

`user_id` should be the logged-in user's `id` from the login response.

`mode` controls how the saved plan is grouped:

```text
update
new
```

Use `update` to add a new plan version to the user's current active journey. Existing weight, food, and exercise logs remain in that journey.

Use `new` to archive the current journey and create a new active journey. The backend saves the new journey's first plan and creates its initial weight log. Food and exercise logs begin empty for the new journey.

If `mode` is omitted, the backend uses `update`. If the user does not have an active journey yet, the backend creates a new journey even when `mode` is omitted.

There is no separate start-journey API route. Starting a journey always happens through `POST /api/plans/save`, ensuring that a journey cannot be created without its first plan.

For `mode: "update"`, the backend:

```text
Finds the active journey
Keeps the same journey_id
Inserts a new plan version with a new plan_id
Keeps the existing logs
```

The previous plan row is not overwritten.

For `mode: "new"`, the backend performs these steps as one database transaction:

```text
Archives the previous active journey and sets ended_at
Creates a new active journey and journey_id
Inserts the journey's first plan
Creates the journey's initial weight log
Commits all changes together
```

If one of these steps fails, the backend rolls back the transaction instead of leaving a partially created journey.

`input_data` should contain the original form data used to generate the plan.

`plan_result` should contain the generated plan returned by `POST /api/plan`.

The backend requires these `input_data` fields:

```text
age
gender
height_cm
current_weight_kg
target_weight_kg
daily_activity_level
strategy
```

The backend requires these `plan_result` fields:

```text
current_bmi
current_bmi_category
target_bmi
target_bmi_category
bmr
activity_multiplier
maintenance_calories
target_calories
daily_deficit
diet_deficit
exercise_deficit
estimated_weight_loss_kg_per_week
recommended_timeline_weeks
timeline_status
protein_g
carbs_g
fat_g
```

`desired_timeline_weeks`, `alternative_plan`, and `warning` may be empty depending on the generated plan.

`input_data` is validated with the same rules and limits as `POST /api/plan`.

`plan_result` is optional. The server recalculates the plan from `input_data` and
never stores numbers supplied by the browser. To save the faster pace, either send
`plan_result` with `timeline_status` set to `fastest_safe` (as returned by
`POST /api/plan` with `plan_option: "fastest_safe"`) or send a top-level
`"plan_option": "fastest_safe"`.

### For Success Response

```json
{
  "success": true,
  "message": "Plan saved successfully",
  "mode": "update",
  "journey_id": 3,
  "plan_id": 8,
  "plan": {
    "age": 22.0,
    "gender": "male",
    "target_calories": 1820,
    "...": "every input and calculated plan field"
  }
}
```

`journey_id` identifies the journey containing the saved plan. `plan_id` identifies the newly inserted plan version. `plan` is the server-calculated plan that was stored; display this rather than the client's copy.

### For Error Responses

Missing JSON body:

```json
{
  "success": false,
  "message": "Request body must be JSON"
}
```

Missing top-level data:

```json
{
  "success": false,
  "message": "User id, input data, and plan result are required"
}
```

Missing input fields:

```json
{
  "success": false,
  "message": "Input data is missing required fields"
}
```

Missing plan result fields:

```json
{
  "success": false,
  "message": "Plan result is missing required fields"
}
```

Invalid mode:

```json
{
  "success": false,
  "message": "Mode must be update or new"
}
```

User not found:

```json
{
  "success": false,
  "message": "User not found"
}
```

## Fetch Latest Saved Plan

Route:

```text
GET /api/plans/latest/<user_id>
```

Example full route:

```text
http://127.0.0.1:5000/api/plans/latest/1
```

This route returns the newest saved plan for one user.

The backend uses the saved plan's `created_at` value to sort newest first.

### For Success Response

```json
{
  "success": true,
  "message": "Latest plan fetched successfully",
  "plan": {
    "id": 1,
    "user_id": 1,
    "journey_id": 3,
    "age": 22,
    "gender": "male",
    "height_cm": 175,
    "current_weight_kg": 80,
    "target_weight_kg": 72,
    "daily_activity_level": "light_daily_movement",
    "strategy": "balanced",
    "desired_timeline_weeks": 16,
    "current_bmi": 26.1,
    "current_bmi_category": "overweight",
    "target_bmi": 23.5,
    "target_bmi_category": "normal",
    "bmr": 1755,
    "activity_multiplier": 1.3,
    "maintenance_calories": 2325,
    "target_calories": 1995,
    "daily_deficit": 550,
    "diet_deficit": 330,
    "exercise_deficit": 220,
    "estimated_weight_loss_kg_per_week": 0.5,
    "recommended_timeline_weeks": 16,
    "timeline_status": "accepted",
    "protein_g": 96,
    "carbs_g": 278,
    "fat_g": 55,
    "alternative_plan": null,
    "warning": null,
    "created_at": "2026-06-24 17:48:30"
  }
}
```

If there is no alternative plan, `alternative_plan` returns `null`.

### For Error Responses

No saved plan:

```json
{
  "success": false,
  "message": "No saved plan found"
}
```

## Fetch Journey History

Route:

```text
GET /api/journeys/history/<user_id>
```

Example full route:

```text
http://127.0.0.1:5000/api/journeys/history/1
```

This route returns every journey belonging to one user. The active journey and archived journeys are returned newest first.

### For Success Response

```json
{
  "success": true,
  "message": "Journey history fetched successfully",
  "journeys": [
    {
      "id": 3,
      "user_id": 1,
      "initial_weight_kg": 76,
      "target_weight_kg": 68,
      "status": "active",
      "started_at": "2026-07-04 10:30:00",
      "ended_at": null
    },
    {
      "id": 2,
      "user_id": 1,
      "initial_weight_kg": 80,
      "target_weight_kg": 72,
      "status": "archived",
      "started_at": "2026-06-24 17:48:30",
      "ended_at": "2026-07-04 10:30:00"
    }
  ]
}
```

If the user has no journeys, the route returns `success: true` with an empty `journeys` array.

## Fetch Plans From One Journey

Route:

```text
GET /api/users/<user_id>/journeys/<journey_id>/plans
```

Example full route:

```text
http://127.0.0.1:5000/api/users/1/journeys/3/plans
```

This route returns every saved plan version from one journey, newest first. Both `user_id` and `journey_id` are required so the query only returns plans when the journey belongs to that user.

### For Success Response

```json
{
  "success": true,
  "message": "Journey plans fetched successfully",
  "plans": [
    {
      "id": 8,
      "user_id": 1,
      "journey_id": 3,
      "current_weight_kg": 76,
      "target_weight_kg": 68,
      "target_calories": 1950,
      "daily_deficit": 500,
      "alternative_plan": null,
      "created_at": "2026-07-04 10:30:00"
    }
  ]
}
```

Each plan object also contains the other plan fields documented in **Fetch Latest Saved Plan**.

If the journey has no matching plans or does not belong to the supplied user, the route returns `success: true` with an empty `plans` array.

## Fetch Logs From One Journey

These read-only routes return logs from one selected journey. They work with both active and archived journeys.

The frontend supplies both `user_id` and `journey_id`. Before returning logs, the backend verifies that the journey exists and belongs to that user.

These routes do not update or delete archived data.

### Journey Weight History

Route:

```text
GET /api/users/<user_id>/journeys/<journey_id>/weights
```

Example full route:

```text
http://127.0.0.1:5000/api/users/1/journeys/2/weights
```

Success response:

```json
{
  "success": true,
  "message": "Journey weight history fetched successfully",
  "journey": {
    "id": 2,
    "user_id": 1,
    "initial_weight_kg": 80,
    "target_weight_kg": 72,
    "status": "archived",
    "started_at": "2026-06-24 17:48:30",
    "ended_at": "2026-07-04 10:30:00"
  },
  "weights": [
    {
      "id": 5,
      "user_id": 1,
      "journey_id": 2,
      "weight_kg": 77.9,
      "logged_date": "2026-06-30",
      "created_at": "2026-06-30 09:00:00",
      "updated_at": "2026-06-30 09:00:00"
    }
  ]
}
```

### Journey Food History

Route:

```text
GET /api/users/<user_id>/journeys/<journey_id>/foods
```

Example full route:

```text
http://127.0.0.1:5000/api/users/1/journeys/2/foods
```

Success response:

```json
{
  "success": true,
  "message": "Journey food history fetched successfully",
  "journey": {
    "id": 2,
    "user_id": 1,
    "initial_weight_kg": 80,
    "target_weight_kg": 72,
    "status": "archived",
    "started_at": "2026-06-24 17:48:30",
    "ended_at": "2026-07-04 10:30:00"
  },
  "foods": [
    {
      "id": 12,
      "user_id": 1,
      "journey_id": 2,
      "food_name": "Chicken rice",
      "calories": 650,
      "meal_type": "lunch",
      "logged_date": "2026-07-02",
      "logged_time": "12:30",
      "notes": "Less rice",
      "photo_path": null
    }
  ]
}
```

Food objects also contain the optional macro fields and timestamps documented in the Food Log section.

### Journey Exercise History

Route:

```text
GET /api/users/<user_id>/journeys/<journey_id>/exercises
```

Example full route:

```text
http://127.0.0.1:5000/api/users/1/journeys/2/exercises
```

Success response:

```json
{
  "success": true,
  "message": "Journey exercise history fetched successfully",
  "journey": {
    "id": 2,
    "user_id": 1,
    "initial_weight_kg": 80,
    "target_weight_kg": 72,
    "status": "archived",
    "started_at": "2026-06-24 17:48:30",
    "ended_at": "2026-07-04 10:30:00"
  },
  "exercises": [
    {
      "id": 7,
      "user_id": 1,
      "journey_id": 2,
      "exercise_name": "Running",
      "category": "cardio",
      "duration_minutes": 30,
      "calories_burned": 300,
      "logged_date": "2026-07-02",
      "logged_time": "18:00",
      "notes": "Slow pace run"
    }
  ]
}
```

Exercise objects also contain the timestamps documented in the Exercise Log section.

### Empty Log History

When the journey exists but has no records of the requested type, the route returns `success: true` with an empty array:

```json
{
  "success": true,
  "message": "Journey food history fetched successfully",
  "journey": {
    "id": 2,
    "user_id": 1,
    "initial_weight_kg": 80,
    "target_weight_kg": 72,
    "status": "archived",
    "started_at": "2026-06-24 17:48:30",
    "ended_at": "2026-07-04 10:30:00"
  },
  "foods": []
}
```

### Journey Not Found

If the journey does not exist or belongs to another user, the route returns:

```json
{
  "success": false,
  "message": "Journey not found"
}
```

## Daily Activity

Route:

```text
GET /api/activity/<user_id>?start=<YYYY-MM-DD>&end=<YYYY-MM-DD>
```

Per-day totals across every journey, used for the dashboard streak and week overviews.
Only days with at least one log are returned. The automatic initial (baseline) weight of
a journey is not counted. The range may be at most 400 days.

### For Success Response

```json
{
  "success": true,
  "message": "Daily activity fetched successfully",
  "days": [
    {
      "date": "2026-10-16",
      "calories_eaten": 800,
      "calories_burned": 250,
      "active_minutes": 30,
      "food_entries": 2,
      "exercise_entries": 1,
      "weight_logged": false
    }
  ]
}
```

A streak is counted on the frontend as consecutive days with any log, ending today
(today does not break the streak until it is over).

## Day Summary (2026-12-28)

Route:

```text
GET /api/days/<user_id>?date=<YYYY-MM-DD>
```

One day's totals across every journey, with the plan that was in force that day. Used by
the calendar's day view. `date` is required and may be at most tomorrow (UTC), like log
dates; otherwise 400. Another user's id returns 403.

**Plan in force:** the newest journey whose first day (its starting weight's date) is on or
before `date`; inside it, the latest plan saved on or before `date`, or the journey's first
plan when the journey was back-dated. `null` before the first journey. Save times are UTC,
so an update saved early in the morning in UTC+8 counts from the previous day.

### For Success Response

```json
{
  "success": true,
  "message": "Day summary fetched successfully",
  "date": "2026-10-05",
  "plan": {
    "goal": "lose",
    "target_calories": 1798,
    "maintenance_calories": 2098,
    "daily_deficit": 500,
    "exercise_deficit": 200,
    "daily_surplus": 0,
    "protein_g": 96,
    "carbs_g": 241,
    "fat_g": 50
  },
  "eaten": {
    "calories": 850.5,
    "protein_g": 35,
    "carbs_g": 50,
    "fat_g": 10,
    "entries": 3,
    "entries_without_macros": 2
  },
  "burned": { "calories": 300, "minutes": 40, "entries": 1 },
  "weight_kg": 79.35,
  "track_macros": false
}
```

- `entries_without_macros`: meals missing at least one of protein, carbs or fat (their
  macro totals are too low).
- `weight_kg`: that day's weight (the in-force journey's entry first, an ordinary entry
  before the starting weight), or `null`.
- The frontend shows only eaten vs the food target, macros and burned vs the workout target;
  it shows no deficit or verdict, because forgotten logs would make a day look better than
  it was. Workouts never change the food target. If this route answers 404 (an older
  backend), the calendar shows an error with Retry.

## Weight Log

Weight Log allows a registered user to record body weight by date inside the user's active journey.

A user can have one weight record per date in each journey. Sending another weight for the same date in the active journey updates that journey's existing record.

Weight create, history, latest, and date routes operate on the active journey automatically. The frontend does not send `journey_id`.

## Create Or Update Weight

Route:

```text
POST /api/weights
```

### Request

```json
{
  "user_id": 1,
  "weight_kg": 77.9,
  "logged_date": "2026-06-30",
  "note": "After morning run"
}
```

### Request Field Notes

`user_id` must be the logged-in user's ID.

`weight_kg` must be a positive number.

`logged_date` must be a real date using `YYYY-MM-DD` format.

`note` is optional text (trimmed, up to 200 characters). Empty or missing means no note.

If the user already has a weight record for that date, the backend updates its `weight_kg`, `note` and `updated_at` values.

The journey's initial (baseline) weight is a separate `is_initial` record and is never changed by this route, even on the start date. Use `PUT /api/weights/<weight_id>` to correct it.

`weight_kg` must be between 20 and 500. `note` is optional text of 200 characters or fewer.

### For Success Response

```json
{
  "success": true,
  "message": "Weight recorded successfully",
  "weight": {
    "id": 12,
    "user_id": 1,
    "journey_id": 3,
    "weight_kg": 77.9,
    "logged_date": "2026-06-30",
    "is_initial": 0,
    "note": "After morning run",
    "created_at": "2026-06-30 01:12:00",
    "updated_at": "2026-06-30 01:12:00"
  }
}
```

### For Error Responses

Missing fields:

```json
{
  "success": false,
  "message": "User id, weight, and logged date are required"
}
```

Invalid number:

```json
{
  "success": false,
  "message": "User id and weight must be numbers"
}
```

Invalid positive value:

```json
{
  "success": false,
  "message": "User id and weight must be positive"
}
```

Invalid or nonexistent date:

```json
{
  "success": false,
  "message": "Logged date must be a real date in YYYY-MM-DD format"
}
```

Incorrect date formatting:

```json
{
  "success": false,
  "message": "Logged date must use YYYY-MM-DD format"
}
```

User not found:

```json
{
  "success": false,
  "message": "User not found"
}
```

No active journey:

```json
{
  "success": false,
  "message": "Active journey not found. Create a plan first"
}
```

## Edit Weight

Route:

```text
PUT /api/weights/<weight_id>
```

Edits one weight entry in the active journey.

### Request

```json
{
  "user_id": 1,
  "weight_kg": 77.6,
  "logged_date": "2026-06-30",
  "note": "Corrected"
}
```

All of `weight_kg`, `logged_date` and `note` are sent; they replace the stored
values. Limits match `POST /api/weights`.

For the starting weight (`is_initial: 1`), only `weight_kg` and `note` may change:
send its existing `logged_date`. Changing its value also updates the journey's
`initial_weight_kg`, so progress figures use the corrected baseline.

### For Success Response

```json
{
  "success": true,
  "message": "Weight entry updated successfully",
  "weight": {
    "id": 12,
    "weight_kg": 77.6,
    "logged_date": "2026-06-30",
    "is_initial": 0,
    "note": "Corrected"
  }
}
```

### For Error Responses

| Status | When |
| --- | --- |
| 400 | Invalid weight/date/note, or the starting weight's date was changed |
| 404 | No active journey, or the entry is not in the user's active journey |
| 409 | Another regular entry already exists on the new date |

## Delete Weight

Route:

```text
DELETE /api/weights/<weight_id>
```

### Request

```json
{
  "user_id": 1
}
```

Only entries in the active journey can be deleted. The journey's initial (baseline)
weight is protected and returns 400; an unknown ID returns 404.

### For Success Response

```json
{
  "success": true,
  "message": "Weight entry deleted successfully"
}
```

## Fetch Weight History

Route:

```text
GET /api/weights/history/<user_id>
```

Example full route:

```text
http://127.0.0.1:5000/api/weights/history/1
```

This route returns all weight records belonging to one user, ordered by `logged_date` from newest to oldest.

### For Success Response

```json
{
  "success": true,
  "message": "Weight history fetched successfully",
  "history": [
    {
      "id": 11,
      "user_id": 1,
      "weight_kg": 77.9,
      "logged_date": "2026-06-30",
      "created_at": "2026-07-01 13:19:50",
      "updated_at": "2026-07-01 13:24:22"
    }
  ]
}
```

If there are no records, the request still succeeds and returns an empty list:

```json
{
  "success": true,
  "message": "Weight history fetched successfully",
  "history": []
}
```

## Fetch Latest Weight

Route:

```text
GET /api/weights/latest/<user_id>
```

Example full route:

```text
http://127.0.0.1:5000/api/weights/latest/1
```

This route returns the user's newest weight record according to `logged_date`.

### For Success Response

```json
{
  "success": true,
  "message": "Latest weight fetched successfully",
  "latest": {
    "id": 11,
    "user_id": 1,
    "weight_kg": 77.9,
    "logged_date": "2026-06-30",
    "created_at": "2026-07-01 13:19:50",
    "updated_at": "2026-07-01 13:24:22"
  }
}
```

### For Error Responses

No weight record found:

```json
{
  "success": false,
  "message": "No weight found"
}
```

## Fetch Weight By Date

Route:

```text
GET /api/weights/<user_id>?date=<YYYY-MM-DD>
```

Optional `all_journeys=1` searches every journey instead of only the active one (used by the calendar). Without it, a missing active journey returns 404.


Example full route:

```text
http://127.0.0.1:5000/api/weights/1?date=2026-06-30
```

`user_id` is a path parameter. `date` is a query parameter.

### For Success Response

```json
{
  "success": true,
  "message": "Weight fetched successfully",
  "date": "2026-06-30",
  "weight": {
    "id": 11,
    "user_id": 1,
    "weight_kg": 77.9,
    "logged_date": "2026-06-30",
    "created_at": "2026-07-01 13:19:50",
    "updated_at": "2026-07-01 13:24:22"
  }
}
```

### For Error Responses

Missing date query parameter:

```json
{
  "success": false,
  "message": "Date query parameter is required"
}
```

No weight for that date:

```json
{
  "success": false,
  "message": "No weight found for this date"
}
```

## Food Log

Food Log allows users to record individual foods and calories as dated diary entries inside the active journey.

Food create, history, date, update, and delete routes operate on the active journey automatically. The frontend does not send `journey_id`.

Required fields are `user_id`, `food_name`, `calories`, `meal_type`, `logged_date`, and `logged_time`.

Optional fields are `protein_g`, `carbs_g`, `fat_g`, and `notes`. Unknown optional values return `null`.

`photo_path` is optional. New food entries initially return `null`. After the food entry is created, the frontend may upload one JPG, JPEG, PNG, or WebP photo for that food entry using the separate photo-upload route.

Each food entry supports one photo. Uploading another photo replaces the database path and deletes the previous physical image.

Allowed meal types:

```text
breakfast
lunch
dinner
snack
```

## Create Food Entry

Route:

```text
POST /api/foods
```

### Request

```json
{
  "user_id": 1,
  "food_name": "Chicken rice",
  "calories": 650,
  "meal_type": "lunch",
  "logged_date": "2026-07-02",
  "logged_time": "12:30",
  "protein_g": 32,
  "carbs_g": 75,
  "fat_g": 20,
  "notes": "Less rice"
}
```

`logged_date` must use `YYYY-MM-DD`. `logged_time` must use zero-padded 24-hour `HH:MM` format.

Macros and notes may be omitted:

```json
{
  "user_id": 1,
  "food_name": "Banana",
  "calories": 105,
  "meal_type": "snack",
  "logged_date": "2026-07-02",
  "logged_time": "15:05"
}
```

### For Success Response

```json
{
  "success": true,
  "message": "Food recorded successfully",
  "food": {
    "user_id": 1,
    "journey_id": 3,
    "food_name": "Chicken rice",
    "calories": 650.0,
    "meal_type": "lunch",
    "logged_date": "2026-07-02",
    "logged_time": "12:30",
    "protein_g": 32.0,
    "carbs_g": 75.0,
    "fat_g": 20.0,
    "notes": "Less rice",
    "photo_path": null
  }
}
```

### For Error Responses

Common errors include:

```json
{
  "success": false,
  "message": "Active journey not found. Create a plan first"
}
```

```json
{
  "success": false,
  "message": "User id, food name, calories, meal type, date, and time are required"
}
```

```json
{
  "success": false,
  "message": "Invalid meal type"
}
```

```json
{
  "success": false,
  "message": "Logged time must use HH:MM format"
}
```

```json
{
  "success": false,
  "message": "Macro values cannot be negative"
}
```

```json
{
  "success": false,
  "message": "User not found"
}
```

## Upload Or Replace Food Photo

Route:

```text
POST /api/foods/<food_id>/photo
```

Example full route:

```text
http://127.0.0.1:5000/api/foods/4/photo
```

The food entry must belong to the user and the user's active journey.

This request must use `multipart/form-data`, not JSON. It must contain:

```text
user_id â†’ text form field
photo   â†’ uploaded image file
```

Example frontend request:

```javascript
const formData = new FormData();
formData.append("user_id", user.id);
formData.append("photo", selectedFile);

fetch(`/api/foods/${foodId}/photo`, {
  method: "POST",
  body: formData
});
```

Do not manually set the `Content-Type` header when using `FormData`; the browser adds the required multipart boundary.

Allowed image formats:

```text
JPG
JPEG
PNG
WebP
```

The maximum request size is 5 MB. The backend validates both the filename extension and the actual image contents.

The backend generates a unique filename, saves the physical file under `backend/uploads/food_photos`, and stores a portable relative path in `food_logs.photo_path`.

### For Success Response

```json
{
  "success": true,
  "message": "Food photo uploaded successfully",
  "photo_path": "food_photos/49f1961230fd4e27af90572e95d5efd4.webp",
  "photo_url": "/api/uploads/food_photos/49f1961230fd4e27af90572e95d5efd4.webp"
}
```

If the food entry already has a photo, a successful upload replaces `photo_path` and removes the previous physical file.

### For Error Responses

Missing user ID:

```json
{
  "success": false,
  "message": "User id is required"
}
```

Invalid user ID:

```json
{
  "success": false,
  "message": "User id must be a number"
}
```

Missing photo:

```json
{
  "success": false,
  "message": "Photo is required"
}
```

Unsupported filename extension:

```json
{
  "success": false,
  "message": "Photo must be a JPG, JPEG, PNG, or WebP image"
}
```

Invalid or fake image contents:

```json
{
  "success": false,
  "message": "Uploaded file is not a valid JPG, PNG, or WebP image"
}
```

Oversized request:

```json
{
  "success": false,
  "message": "Photo must not exceed 5 MB"
}
```

No active journey:

```json
{
  "success": false,
  "message": "Active journey not found. Create a plan first"
}
```

Food entry not found or does not belong to the active journey:

```json
{
  "success": false,
  "message": "Food entry not found"
}
```

## Display Uploaded Food Photo

Route:

```text
GET /api/uploads/<photo_path>
```

Example full route:

```text
http://127.0.0.1:5000/api/uploads/food_photos/49f1961230fd4e27af90572e95d5efd4.webp
```

This route returns the actual image bytes from the upload directory. The frontend can use the URL as an image source:

```jsx
<img src={`${backendBaseUrl}${photoUrl}`} alt="Food" />
```

If the physical file does not exist, Flask returns `404`.

## Delete Food Photo

Route:

```text
DELETE /api/foods/<food_id>/photo
```

Example full route:

```text
http://127.0.0.1:5000/api/foods/4/photo
```

This request uses JSON:

```json
{
  "user_id": 1
}
```

The backend verifies the active journey and food ownership, changes `photo_path` to `NULL`, and deletes the physical image file.

### For Success Response

```json
{
  "success": true,
  "message": "Food photo deleted successfully"
}
```

### For Error Responses

Missing JSON body:

```json
{
  "success": false,
  "message": "Request body must be JSON"
}
```

Photo already missing:

```json
{
  "success": false,
  "message": "Food photo not found"
}
```

The delete route may also return the user ID, active journey, and food-entry errors documented for the upload route.

## Fetch Food History

Route:

```text
GET /api/foods/history/<user_id>
```

Example full route:

```text
http://127.0.0.1:5000/api/foods/history/1
```

This route returns all food entries for one user, ordered by newest date and time first.

### For Success Response

```json
{
  "success": true,
  "message": "Food history fetched successfully",
  "history": [
    {
      "id": 5,
      "user_id": 1,
      "food_name": "Banana",
      "calories": 105.0,
      "meal_type": "snack",
      "logged_date": "2026-07-02",
      "logged_time": "15:05",
      "protein_g": null,
      "carbs_g": null,
      "fat_g": null,
      "notes": null,
      "photo_path": null,
      "created_at": "2026-07-02 07:05:00",
      "updated_at": "2026-07-02 07:05:00"
    }
  ]
}
```

If there are no records, `history` returns an empty list.

## Fetch Foods By Date

Route:

```text
GET /api/foods/<user_id>?date=<YYYY-MM-DD>
```

Optional `all_journeys=1` searches every journey instead of only the active one (used by the calendar). Without it, a missing active journey returns 404.


Example full route:

```text
http://127.0.0.1:5000/api/foods/1?date=2026-07-02
```

`user_id` is a path parameter. `date` is a query parameter.

Food entries are ordered by `logged_time` from earliest to latest. The response also includes the number of entries and total calories for that date.

### For Success Response

```json
{
  "success": true,
  "message": "Food logs fetched successfully",
  "date": "2026-07-02",
  "foods": [
    {
      "id": 4,
      "user_id": 1,
      "food_name": "Chicken rice",
      "calories": 650.0,
      "meal_type": "lunch",
      "logged_date": "2026-07-02",
      "logged_time": "12:30",
      "protein_g": 32.0,
      "carbs_g": 75.0,
      "fat_g": 20.0,
      "notes": "Less rice",
      "photo_path": null,
      "created_at": "2026-07-02 04:30:00",
      "updated_at": "2026-07-02 04:30:00"
    }
  ],
  "summary": {
    "entry_count": 1,
    "total_calories": 650.0
  }
}
```

An empty date returns `foods: []`, `entry_count: 0`, and `total_calories: 0`.

## Update Food Entry

Route:

```text
PUT /api/foods/<food_id>
```

Example full route:

```text
http://127.0.0.1:5000/api/foods/4
```

The request must contain the full edited food entry. Both `food_id` and `user_id` must match the stored record.

### Request

```json
{
  "user_id": 1,
  "food_name": "Large chicken rice",
  "calories": 720,
  "meal_type": "lunch",
  "logged_date": "2026-07-02",
  "logged_time": "12:45",
  "protein_g": 35,
  "notes": "Larger portion"
}
```

### For Success Response

```json
{
  "success": true,
  "message": "Food entry updated successfully",
  "food": {
    "id": 4,
    "user_id": 1,
    "food_name": "Large chicken rice",
    "calories": 720.0,
    "meal_type": "lunch",
    "logged_date": "2026-07-02",
    "logged_time": "12:45",
    "protein_g": 35.0,
    "carbs_g": null,
    "fat_g": null,
    "notes": "Larger portion"
  }
}
```

If the food entry does not exist or does not belong to `user_id`:

```json
{
  "success": false,
  "message": "Food entry not found"
}
```

## Delete Food Entry

Route:

```text
DELETE /api/foods/<food_id>
```

### Request

```json
{
  "user_id": 1
}
```

Both `food_id` and `user_id` must match before the entry is deleted.

### For Success Response

```json
{
  "success": true,
  "message": "Food entry deleted successfully"
}
```

If the food entry does not exist or belongs to another user:

```json
{
  "success": false,
  "message": "Food entry not found"
}
```

## Exercise Log

Exercise Log allows users to record individual exercises and calories burned as dated diary entries inside the active journey.

Exercise create, history, date, update, and delete routes operate on the active journey automatically. The frontend does not send `journey_id`.

Required fields are `user_id`, `exercise_name`, `duration_minutes`, `calories_burned`, `logged_date`, `logged_time`.

Optional fields are `category` and `notes`.

## Create Exercise Entry

Route:

```text
POST /api/exercises
```

### Request

```json
{
  "user_id": 1,
  "exercise_name": "Running",
  "category": "cardio",
  "duration_minutes": 30,
  "calories_burned": 300,
  "logged_date": "2026-07-02",
  "logged_time": "12:30",
  "notes": "Slow pace run"
}
```

`duration_minutes` and `calories_burned` must be positive numbers.

`logged_date` must use `YYYY-MM-DD`.

`logged_time` must use zero-padded 24-hour `HH:MM` format.

`category` is optional. Suggested values are `cardio`, `strength`, `cycling`, `flexibility`, `sports`, `recovery`, or `other`.

`notes` is optional. If omitted, it returns `null`.

```json
{
  "user_id": 1,
  "exercise_name": "Running",
  "category": "cardio",
  "duration_minutes": 30,
  "calories_burned": 300,
  "logged_date": "2026-07-02",
  "logged_time": "12:30"
}
```

### For Success Response

```json
{
   "success": true,
   "message": "Exercise recorded successfully",
   "exercise": {
      "user_id": 1,
      "journey_id": 3,
      "exercise_name": "Running",
      "category": "cardio",
      "duration_minutes": 30,
      "calories_burned": 300,
      "logged_date": "2026-07-02",
      "logged_time": "12:30",
      "notes": "Slow pace run"
   }
}
```

### For Error Responses

Common errors include:

```json
{
  "success": false,
  "message": "Active journey not found. Create a plan first"
}
```

```json
{
  "success": false,
  "message": "Request body must be JSON"
}
```

```json
{
   "success": false,
   "message": "User id, exercise name, duration, calories burned, date, and time are required"
}
```

```json
{
  "success": false,
  "message": "User id, duration, and calories burned must be numbers"
}
```

```json
{
   "success": false,
   "message": "User id, duration, and calories burned must be positive"
}
```

```json
{
  "success": false,
  "message": "Logged date must be a real date in YYYY-MM-DD format"
}
```

```json
{
   "success": false,
   "message": "Logged date must use YYYY-MM-DD format"
}
```

```json
{
  "success": false,
  "message": "Logged time must be a real time in HH:MM format"
}
```

```json
{
  "success": false,
  "message": "Logged time must use HH:MM format"
}
```

```json
{
  "success": false,
  "message": "User not found"
}
```

## Fetch Exercise History

Route:

```text
GET /api/exercises/history/<user_id>
```

Example full route:

```text
http://127.0.0.1:5000/api/exercises/history/1
```

This route returns all exercise entries for one user, ordered by newest date and time first.

### For Success Response

```json
{
  "success": true,
  "message": "Exercise history fetched successfully",
  "history": [
    {
      "id": 3,
      "user_id": 1,
      "exercise_name": "Running",
      "category": "cardio",
      "duration_minutes": 30.0,
      "calories_burned": 300.0,
      "logged_date": "2026-07-02",
      "logged_time": "12:30",
      "notes": "Slow pace run",
      "created_at": "2026-07-03 00:52:42",
      "updated_at": "2026-07-03 00:52:42"
    }
  ]
}
```

If the user has no exercise records, the route still succeeds with an empty list:

```json
{
  "success": true,
  "message": "Exercise history fetched successfully",
  "history": []
}
```

## Fetch Exercises By Date

Route:

```text
GET /api/exercises/<user_id>?date=<YYYY-MM-DD>
```

Optional `all_journeys=1` searches every journey instead of only the active one (used by the calendar). Without it, a missing active journey returns 404.


Example full route:

```text
http://127.0.0.1:5000/api/exercises/1?date=2026-07-02
```

`user_id` is a path parameter. `date` is a query parameter.

Exercise entries are ordered by `logged_time` from earliest to latest. The response includes total entries, exercise duration, and calories burned for the selected date.

### For Success Response

```json
{
  "success": true,
  "message": "Exercise logs fetched successfully",
  "date": "2026-07-02",
  "exercises": [
    {
      "id": 3,
      "user_id": 1,
      "exercise_name": "Running",
      "category": "cardio",
      "duration_minutes": 30.0,
      "calories_burned": 300.0,
      "logged_date": "2026-07-02",
      "logged_time": "12:30",
      "notes": "Slow pace run",
      "created_at": "2026-07-03 00:52:42",
      "updated_at": "2026-07-03 00:52:42"
    }
  ],
  "summary": {
    "entry_count": 1,
    "total_duration_minutes": 30.0,
    "total_calories_burned": 300.0
  }
}
```

An empty date returns:

```json
{
  "success": true,
  "message": "Exercise logs fetched successfully",
  "date": "2026-01-01",
  "exercises": [],
  "summary": {
    "entry_count": 0,
    "total_duration_minutes": 0,
    "total_calories_burned": 0
  }
}
```

### For Error Responses

Missing date query parameter:

```json
{
  "success": false,
  "message": "Date query parameter is required"
}
```

Invalid date:

```json
{
  "success": false,
  "message": "Date must be a real date in YYYY-MM-DD format"
}
```

## Update Exercise Entry

Route:

```text
PUT /api/exercises/<exercise_id>
```

Example full route:

```text
http://127.0.0.1:5000/api/exercises/3
```

The request must contain the full edited exercise entry. Both `exercise_id` and `user_id` must match the stored record.

### Request

```json
{
  "user_id": 1,
  "exercise_name": "Cycling",
  "category": "cycling",
  "duration_minutes": 40,
  "calories_burned": 240,
  "logged_date": "2026-07-02",
  "logged_time": "13:15",
  "notes": "Updated workout"
}
```

The update route applies the same required-field, number, date, and time validation as the create route.

### For Success Response

```json
{
  "success": true,
  "message": "Exercise entry updated successfully",
  "exercise": {
    "id": 3,
    "user_id": 1,
    "exercise_name": "Cycling",
    "category": "cycling",
    "duration_minutes": 40.0,
    "calories_burned": 240.0,
    "logged_date": "2026-07-02",
    "logged_time": "13:15",
    "notes": "Updated workout"
  }
}
```

If the entry does not exist or does not belong to `user_id`:

```json
{
  "success": false,
  "message": "Exercise entry not found"
}
```

## Delete Exercise Entry

Route:

```text
DELETE /api/exercises/<exercise_id>
```

Example full route:

```text
http://127.0.0.1:5000/api/exercises/3
```

### Request

```json
{
  "user_id": 1
}
```

Both `exercise_id` and `user_id` must match before the entry is deleted.

### For Success Response

```json
{
  "success": true,
  "message": "Exercise entry deleted successfully"
}
```

### For Error Responses

Missing user ID:

```json
{
  "success": false,
  "message": "User id is required"
}
```

If the entry does not exist or belongs to another user:

```json
{
  "success": false,
  "message": "Exercise entry not found"
}
```
# Plan Pace Selection (Local Update, 2026-10-18)

`POST /api/plan` accepts an optional `plan_option` alongside existing inputs:

- `steady` (default): preserves the existing generation behaviour, including
  accepting a requested timeline when it meets existing limits.
- `fastest_safe`: selects the faster alternative only when the same inputs would
  produce `alternative_plan`. Unknown or unavailable choices return HTTP 400.

The faster response contains a complete recalculated plan, including calories,
diet/exercise allocation, macros and timeline, with `timeline_status: fastest_safe`.
The alternative metadata remains available for switching back. This option uses
existing application limits; it is not an individual medical safety guarantee.

To persist a selected pace, pass the generated response through the existing
`POST /api/plans/save` request with `mode: update`, original `input_data` and
the returned `plan_result`. This creates a plan revision under the active journey;
it does not reset the baseline or logs. Existing saved rows need no migration.
