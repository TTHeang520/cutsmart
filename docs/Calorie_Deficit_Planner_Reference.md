# CutSmart Calorie-Deficit Planner Reference

## Purpose

This document records the calculation rules, assumptions, and references used by the CutSmart calorie-deficit planner.

The goal is to make sure the backend logic is not random. Every major calculation should have a clear reason and, where possible, a supporting reference.

CutSmart version 1 focuses on weight loss planning. Version 1.1 adds maintenance, bulking and custom macros (see **Version 1.1 Rules**). It gives estimated guidance only and should not be treated as medical advice.

## Version 1 Scope

Version 1 focuses on:

- Estimating the user's current BMI.
- Estimating the user's daily maintenance calories.
- Recommending a daily calorie target for weight loss.
- Calculating a recommended timeline, or checking an optional user-provided timeline.
- Splitting the calorie deficit between diet and exercise based on the user's chosen strategy.
- Giving basic macronutrient guidance for protein, carbohydrates, and fat.

Version 1 does not decide the exact sport or workout the user must do. It only suggests how many calories should come from exercise/activity.

## User Input Fields

The planner uses these user inputs:

- `age`
- `gender`
- `height_cm`
- `current_weight_kg`
- `target_weight_kg`
- `daily_activity_level`
- `strategy`
- `desired_timeline_weeks` (optional)

`desired_timeline_weeks` is optional. If the user does not provide it, CutSmart calculates a recommended timeline using the default daily deficit.

## BMI

BMI stands for Body Mass Index.

Formula:

```text
height_m = height_cm / 100
BMI = weight_kg / (height_m * height_m)
```

BMI categories for adults:

```text
BMI below 18.5      -> underweight
BMI 18.5 to 24.9    -> normal
BMI 25.0 to 29.9    -> overweight
BMI 30.0 and above  -> obese
```

CutSmart should calculate:

- current BMI
- current BMI category
- target BMI
- target BMI category

BMI is a screening estimate, not a full health diagnosis.

## BMR

BMR stands for Basal Metabolic Rate.

BMR means the estimated calories the body burns per day at rest. This includes basic body functions such as breathing, heartbeat, brain function, body temperature regulation, and organ function.

CutSmart version 1 uses the Mifflin-St Jeor equation.

Male:

```text
BMR = 10 * weight_kg + 6.25 * height_cm - 5 * age + 5
```

Female:

```text
BMR = 10 * weight_kg + 6.25 * height_cm - 5 * age - 161
```

## Maintenance Calories

Maintenance calories means the estimated number of calories a user needs per day to stay around the same weight.

Formula:

```text
maintenance_calories = BMR * activity_multiplier
```

For version 1, CutSmart maps `daily_activity_level` to a conservative activity multiplier:

```text
mostly_sitting         -> 1.20
light_daily_movement   -> 1.30
on_feet_often          -> 1.40
physical_daily_routine -> 1.50
```

These levels describe normal daily movement outside planned workouts. Examples include sitting for work or study, commuting, chores, standing, walking during work, and physical job tasks. Planned workouts must not be included when the user chooses this level.

The general idea is based on physical activity level: total daily energy needs can be estimated from BMR and an activity factor. The exact version 1 values are conservative app assumptions, not precise clinical measurements. They intentionally exclude planned exercise to avoid counting the same exercise twice.

CutSmart handles planned exercise separately through the user's strategy:

```text
diet_deficit = daily_deficit * diet_proportion
exercise_deficit = daily_deficit * exercise_proportion
target_calories = maintenance_calories - diet_deficit
```

Therefore, `exercise_deficit` is an exercise calorie target, not an amount already included in `maintenance_calories`.

A future version can improve this by adding daily exercise logging:

```text
daily_allowed_calories = base_target_calories + extra_exercise_calories_today
```

This would let users record different exercise on different days and compare it with the planned `exercise_deficit`.

## Daily Calorie Deficit

CutSmart version 1 starts with a default daily deficit:

```text
daily_deficit = 500 kcal
```

Reason:

A 500 kcal/day deficit is a common starting point for weight loss planning and roughly estimates around 0.45 kg / 1 lb weight loss per week.

However, this should not be forced if it makes the user's target calories too low.

## Minimum Calorie Safety Floor

CutSmart version 1 uses a simple safety floor:

```text
female -> 1200 kcal/day
male   -> 1500 kcal/day
```

If:

```text
maintenance_calories - 500 < safety_floor
```

then CutSmart should reduce the daily deficit:

```text
daily_deficit = maintenance_calories - safety_floor
target_calories = safety_floor
```

The backend should return a warning explaining that the deficit was reduced because the target calories would be too low.

## Target Calories

Formula:

```text
target_calories = maintenance_calories - diet_deficit
```

The remaining part of `daily_deficit` is assigned to planned exercise. Across food and exercise together, the intended total deficit is still `daily_deficit`.

## Recommended Timeline

CutSmart can calculate the timeline automatically from the default deficit plan, but version 1 may also accept an optional `desired_timeline_weeks` from the user.

If the user does not provide `desired_timeline_weeks`, CutSmart uses the default daily deficit to calculate `recommended_timeline_weeks`.

If the user provides `desired_timeline_weeks`, CutSmart checks whether the requested timeline is safe before accepting it.

Simplified estimate:

```text
1 kg body weight = about 7700 kcal
```

Formula:

```text
weight_to_lose_kg = current_weight_kg - target_weight_kg
total_deficit_needed = weight_to_lose_kg * 7700
recommended_timeline_days = total_deficit_needed / daily_deficit
recommended_timeline_weeks = recommended_timeline_days / 7
```

This is an estimate. Real progress can change due to water weight, adherence, metabolism changes, exercise changes, and other lifestyle factors.

### Optional Desired Timeline Check

If the user provides `desired_timeline_weeks`, CutSmart calculates the required daily deficit:

```text
desired_timeline_days = desired_timeline_weeks * 7
required_daily_deficit = total_deficit_needed / desired_timeline_days
requested_target_calories = maintenance_calories - required_daily_deficit
```

CutSmart accepts the desired timeline only if:

```text
required_daily_deficit <= 1000
requested_target_calories >= safety_floor
```

If the required daily deficit is above 1000 kcal/day, the timeline is considered too fast.

If the requested target calories fall below the safety floor, the timeline is not accepted even if the daily deficit is below 1000 kcal/day.

If the desired timeline is not accepted, CutSmart should return a safer `recommended_timeline_weeks` instead.

If the desired timeline is accepted, CutSmart can set:

```text
recommended_timeline_weeks = desired_timeline_weeks
timeline_status = accepted
```

## Strategy Split

The user chooses one strategy:

```text
diet
exercise
balanced
```

CutSmart splits the final daily deficit based on the chosen strategy:

```text
diet     -> 80% diet, 20% exercise
balanced -> 60% diet, 40% exercise
exercise -> 40% diet, 60% exercise
```

Example for 500 kcal/day deficit:

```text
diet:
  diet_deficit = 400
  exercise_deficit = 100

balanced:
  diet_deficit = 300
  exercise_deficit = 200

exercise:
  diet_deficit = 200
  exercise_deficit = 300
```

## Macronutrient Guidance

CutSmart should not only show calories. It should also give simple macro guidance so users do not think any food choice is fine as long as calories are low.

Version 1 macro rules:

```text
protein_g = current_weight_kg * 1.2
fat_g = (target_calories * 0.25) / 9
carbs_g = remaining_calories / 4
```

Supporting calorie conversions:

```text
protein = 4 kcal per gram
carbohydrate = 4 kcal per gram
fat = 9 kcal per gram
```

Calculation order:

```text
protein_calories = protein_g * 4
fat_calories = fat_g * 9
remaining_calories = target_calories - protein_calories - fat_calories
carbs_g = remaining_calories / 4
```

These are basic nutrition targets, not a strict meal plan.

## Validation And Warnings

CutSmart should reject or warn for unsafe or invalid inputs.

Invalid weight-loss goal:

```text
target_weight_kg >= current_weight_kg
```

Response should explain that version 1 only supports weight loss.

Underweight target (rejected since v1.0.0):

```text
target_bmi < 18.5
```

The request is rejected with a message suggesting the lowest healthy target,
`18.5 * height_m^2` rounded **up** to 0.1 kg so the suggestion is always accepted.

Input limits (v1.0.0): age 18-100, height 100-250 cm, current and target weight
30-350 kg, desired timeline 1-520 weeks. The formulas are for adults, and values
outside these ranges are almost always typing mistakes.

Faster option: when a requested timeline is too fast, the steady plan is returned
together with an `alternative_plan` that uses the largest safe deficit
(`min(1000, maintenance_calories - safety_floor)`). Sending `plan_option:
"fastest_safe"` returns that faster plan instead. The recommended timeline is never
shown as less than 1 week.

Low calorie warning:

```text
target_calories <= safety_floor
```

Response should explain that the plan has reached the minimum calorie safety floor.

Desired timeline too aggressive:

```text
required_daily_deficit > 1000
```

Response should warn that the requested timeline is too fast and return a safer recommended timeline.

Desired timeline below safety floor:

```text
requested_target_calories < safety_floor
```

Response should warn that the requested timeline would make daily calories too low and return a safer recommended timeline.

## Version 1.1 Rules

Version 1.1.0 adds two goals, custom macros and warnings. The Version 1 rules above still
describe the weight-loss goal, except that protein now uses the reference weight below.
The calculations are in `backend/planner.py`, the warnings in `backend/nutrition_rules.py`
and the progress check in `backend/progress.py`.

### Goals

| | lose | maintain | bulk |
| --- | --- | --- | --- |
| Target weight | below current | stays at current | above current |
| Calorie change | deficit (Version 1 rules) | none | surplus |
| Target calories | maintenance - diet_deficit | maintenance | maintenance + surplus |
| Diet / exercise split | by strategy | none | none |
| Timeline | estimated | ongoing | estimated |

New optional inputs: `goal`, `lifts_weights`, `body_fat_percent`, `nutrition_mode`,
`custom_protein_g_per_kg`, `custom_fat_percent`. Without them the plan is a guided
weight-loss plan, as in Version 1.

### BMR With Body Fat

When the user gives a body-fat percentage (accepted 3-60 %), CutSmart uses Katch-McArdle:

```text
BMR = 370 + 21.6 * weight_kg * (1 - body_fat_percent / 100)
```

It is based on lean mass, so it can suit people whose muscle or fat is far from average.
Without body fat, Mifflin-St Jeor is used. The limits only catch typing mistakes.

### Bulk Surplus

```text
steady_surplus  = min(500, 10 % of maintenance_calories)
fastest_surplus = min(500, 20 % of maintenance_calories)
```

Reason: about 10-20 % above maintenance is the range suggested for gaining muscle with
little fat (Iraki 2019). A share of maintenance suits small and large people better than a
fixed number: 500 kcal is about 28 % of an 1800 kcal maintenance. The 500 kcal cap is a
CutSmart safety choice.

If the user gives a timeline:

```text
required_surplus = gain_kg * 7700 / (desired_timeline_weeks * 7)
```

- `required_surplus <= fastest_surplus`: accepted, and that surplus is used (at least 1 kcal).
- Otherwise the steady surplus is used, and the fastest surplus is offered as the faster
  option when it is higher than the steady one.

The timeline is `gain_kg * 7700 / surplus / 7` weeks, never shown as less than 1.
The 7700 kcal per kg rule is a simplification and tends to overestimate long-term change,
because energy use adapts as weight changes (Hall & Chow 2013). Timelines are estimates.

### Protein Reference Weight

```text
current BMI below 30     -> current weight
current BMI 30 or above  -> 25 * height_m * height_m   (the weight at BMI 25)
```

Reason: multiplying g/kg by a high body weight gives unrealistic amounts (150 kg at
1.6 g/kg is 240 g a day). Evidence on the best reference weight is not settled, so this is a
cautious design choice. It applies to guided and custom protein, and to every goal.

### Guided Macros

Protein in g per kg of reference weight:

| Goal | Does not lift weights | Lifts weights |
| --- | --- | --- |
| lose | 1.2 | 1.6 |
| maintain | 1.2 | 1.6 |
| bulk | 1.6 | 1.8 |

Reasons: 1.2 is the lower end of the 1.2-1.6 g/kg studied for weight management (Leidy 2015).
Muscle gain from extra protein levels off around 1.6 g/kg (Morton 2018), and 1.4-2.0 g/kg is
recommended for people who train (ISSN 2017).

Fat is 25 % of target calories, inside the 20-35 % healthy range (AMDR, IOM 2005).
Carbohydrate is what remains, at 4 kcal per gram.

### Custom Macros

The user chooses protein (0.5-4.0 g per kg of reference weight) and fat (10-70 % of
calories); carbohydrate is what remains. These wide limits only catch typing mistakes, and
the checks below warn about unusual values. Custom macros never change the calorie target
and cannot bypass a hard limit. Protein and fat that add up to more than the calorie target
are refused, because no carbohydrate amount could make the plan add up.

### Hard Limits (Red)

CutSmart refuses these plans:

| Limit | Reason |
| --- | --- |
| Age below 18 | the formulas and BMI categories are for adults |
| Weight-loss target below BMI 18.5 | underweight range |
| Target calories below 1200 (female) or 1500 (male) | lower end of guideline diet prescriptions |
| Deficit above 1000 kcal a day | about 0.9 kg a week, the upper end of gradual weight loss |
| Surplus above 500 kcal a day | never produced, because the surplus is capped |

The calorie floor also applies to maintenance and bulking.

### Warnings (Yellow)

CutSmart saves these plans and shows a message. BMI and macro limits are compared using exact
values, so a BMI of 18.48 is below the 18.5 limit even though it is shown as 18.5:

| Code | When | Reason |
| --- | --- | --- |
| `protein_low` | protein below 0.8 g/kg | recommended daily allowance (IOM 2005) |
| `protein_high` | protein above 2.5 g/kg | design choice; there is no official upper limit, and higher intakes are studied only in trained people |
| `fat_low` | fat below 20 % of calories | lower end of the AMDR |
| `fat_high` | fat above 35 % of calories | upper end of the AMDR |
| `carbs_very_low` | carbohydrate below 10 % of calories | design choice; training may feel harder |
| `bulk_rate_fast` | gain above 0.5 % of body weight a week | about 0.25-0.5 % a week suits a lean bulk (Iraki 2019) |
| `target_bmi_high` | bulk target at BMI 30 or above | obese range |
| `underweight` | maintain or bulk target below BMI 18.5 | underweight range; allowed because staying level or gaining does not make it worse, but advice is sensible |
| `fast_loss` | loss above 1 % of body weight a week | 0.5-1 % a week helps keep muscle (Helms 2014) |

### Progress Check

CutSmart fits a straight line (least squares) through the journey's weights from the last
28 days and turns the slope into kg and % of the latest weight per week. A line uses every
entry, so one unusual day (water, a large meal) matters less than when comparing two days.
It needs at least two entries spanning at least 14 days; shorter periods are mostly daily
fluctuation.

| Goal | Too fast | Off track | On track |
| --- | --- | --- | --- |
| lose | loss above 1 % a week | any gain | otherwise |
| maintain | - | change above 0.5 % a week, either way | otherwise |
| bulk | gain above 0.5 % a week | any loss | otherwise |

The lose and bulk limits match the warnings above. The 28 days, 14 days and the 0.5 %
maintenance limit are design choices. The check only shows a message; it never changes a plan.

## References

### BMI

CDC Adult BMI Categories  
https://www.cdc.gov/bmi/adult-calculator/bmi-categories.html

Used for BMI category thresholds.

### BMR

Mifflin-St Jeor equation paper  
https://pubmed.ncbi.nlm.nih.gov/2305711/

Used for estimating resting energy expenditure / BMR from weight, height, age, and gender.

### Activity Multiplier

FAO/WHO/UNU Human Energy Requirements  
https://www.fao.org/4/y5686e/y5686e07.htm

Used to support the general idea that daily energy needs can be estimated using BMR and physical activity level. CutSmart's exact version 1 multipliers are simplified assumptions for a beginner MVP and should be improved in future versions if more detailed activity data is collected.

### 500 kcal Deficit

MedlinePlus: 10 ways to cut 500 calories a day  
https://medlineplus.gov/ency/patientinstructions/000892.htm

Used to support 500 kcal/day as a common starting point for weight loss planning.

### Desired Timeline Safety Limit

CDC: Steps for Losing Weight  
https://www.cdc.gov/healthy-weight-growth/losing-weight/index.html

Used to support gradual weight loss planning. CutSmart uses the common 1 to 2 lb/week guidance as the reason for treating a required deficit above about 1000 kcal/day as too aggressive for version 1.

NHLBI Practical Guide to the Identification, Evaluation, and Treatment of Overweight and Obesity in Adults  
https://www.nhlbi.nih.gov/files/docs/guidelines/prctgd_c.pdf

Used as additional clinical background for reduced-calorie diet planning in adults with overweight or obesity.

### Safety Floor

MedlinePlus: Diet for rapid weight loss  
https://medlineplus.gov/ency/patientinstructions/000885.htm

Used to support the basic low-calorie diet range of about 1200 to 1500 kcal/day for women and 1500 to 1800 kcal/day for men.

### Macronutrient Ranges

Dietary Guidelines for Americans / Acceptable Macronutrient Distribution Range  
https://www.dietaryguidelines.gov/

Used to support the idea that calorie plans should also consider carbohydrates, protein, and fat.

### Version 1.1 Sources

Checked on 2026-12-25 unless noted.

- **Protein for people who train (1.4-2.0 g/kg):** ISSN position stand, 2017.
  https://pubmed.ncbi.nlm.nih.gov/28642676/
- **Protein and muscle gain (levels off near 1.6 g/kg):** Morton et al., 2018.
  https://pubmed.ncbi.nlm.nih.gov/28698222/
- **Protein in weight management (1.2-1.6 g/kg):** Leidy et al., 2015.
  https://pubmed.ncbi.nlm.nih.gov/25926512/
- **Rate of loss that helps keep muscle (0.5-1 % a week):** Helms et al., 2014.
  https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4033492/
- **Bulking surplus and rate of gain:** Iraki et al., 2019.
  https://pubmed.ncbi.nlm.nih.gov/31247944/
- **Protein allowance (0.8 g/kg) and fat range (20-35 %):** Institute of Medicine, Dietary
  Reference Intakes, 2005. https://nap.edu/read/10490
- **Limits of the 7700 kcal per kg rule:** Hall & Chow, 2013.
  https://www.ncbi.nlm.nih.gov/pmc/articles/PMC3859816/
- **Calorie floor (1200-1500 kcal for women, 1500-1800 for men):** guideline table.
  https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5819889/
- **500-1000 kcal daily deficit:** NHLBI evidence report, 1998 (NCBI Bookshelf NBK2008;
  exact wording not re-checked). https://www.ncbi.nlm.nih.gov/books/NBK2008/

Mifflin-St Jeor and Katch-McArdle are standard predictive equations.

## Limitations

CutSmart gives estimated planning guidance only.

It does not replace advice from a doctor, dietitian, trainer, or other qualified professional.

The calculations are simplified and may not fit every user, especially users who are pregnant, under 18, elderly, highly athletic, have medical conditions, or have a history of eating disorders.
