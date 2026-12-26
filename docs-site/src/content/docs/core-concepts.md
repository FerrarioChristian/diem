---
title: Core Concepts
description: The unified four-entity data model, first-class Todos, monthly Routines & archiving, 3-mode timers, duration calibration, Focus Levels, and the Overnight Day Cycle.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
	import DocFigure from '#lib/components/docs/DocFigure.svelte';
	import DayCycleDiagram from '#lib/components/docs/DayCycleDiagram.svelte';
</script>

Most productivity tools split your day across disconnected apps: a timer here, a habit tracker there, a separate todo list, and a static calendar. Diem replaces those silos with **four unified entities** so **Today**, **Tomorrow**, **Calendar**, and **Statistics** share one clean mental model.

## The Four Core Entities

### 1. Activities

An **Activity** is a continuous project, craft, or life area (for example *Diem Core*, *Portfolio*, *Reading*, or *Groceries*).

- Activities have no due date of their own — they persist across weeks and months.
- Live timer sessions, countdowns, and Pomodoro blocks are always tracked against an Activity.
- Each Activity belongs to an optional **Category** (icon + 8-color non-warning stats palette), carries a default **Focus Level** (`HIGH`, `MEDIUM`, or `LOW`), supports `#context` tags (`#studio`, `#train`, `#outside`), and can be pinned to **Quick Start** favorites or archived without losing historical sessions.
- Activity detail pages (`/activities/[id]`) paginate historical sessions 30 rows at a time and surface **90-day duration calibration hints** so your default estimates reflect real behavior.

### 2. Activity Todos (First-Class Tasks)

An **Activity Todo** is a concrete, completable deliverable owned by an Activity (for example *"Implement wrap-up checkbox"*).

- **Lifecycle & Priority**: Tracks `OPEN`, `IN_PROGRESS`, or `DONE` status alongside a 3-level **Priority** (`LOW`, `NORMAL`, `HIGH` — with `NORMAL` rendered silently to keep agendas calm and `HIGH` flagged clearly).
- **Separate Deadline vs. Work Date**: Distinguishes `due_date` (when it is *due*) from `plannedDate` (when you *plan to work on it*), plus optional `preferredTime`, `timeSlot` (`MORNING`, `AFTERNOON`, `EVENING`, `FLEXIBLE`), duration estimate, and `focusLevelOverride`.
- **Interactive Micro-Checklists**: Every Todo can hold an ordered sub-checklist (`activity_todo_checklist_items`) that you can check off inline directly from **Today** or the Todo detail view.
- **Automatic Due-Soon Surfacing**: Unscheduled Todos with overdue or approaching `due_date` deadlines surface automatically in Today's **Due Soon** sidebar (with 1-click **Plan today** + Undo) and float to the top of Tomorrow's backlog.
- **Wrap-Up Completion**: Stopping a timer linked to a Todo opens the **Session Wrap-Up Dialog**, letting you mark the Todo done, rate focus quality, and save notes in one step.

### 3. Routines & Routine Groups

A **Routine** models recurring habits that auto-project onto future days without manual copying.

- **Three Recurrence Schedules**:
  - `DAYS_INTERVAL` — floating cadence (`lastCompletedDate + frequencyDays`, e.g. *Every 3 days*). Missing a day shifts the next cycle cleanly from when you actually complete it.
  - `WEEKLY_DAYS` — fixed ISO weekday anchors (`1..7`, e.g. *Mon, Wed, Fri*).
  - `MONTHLY_DATE` — fixed day of the month (`targetDayOfMonth` `1..31`), automatically clamped to shorter months (e.g. `31` resolves cleanly to Feb 28/29 and Apr 30).
- **Interactive Micro-Checklists**: Routines hold ordered checklist steps that stay synced live between Today's inline agenda row and any running routine timer.
- **Non-Destructive Archiving**: Archiving a Routine (`POST /api/routines/[id]/archive`) stops any active timer and removes it from future agendas while preserving 100% of its past completions in the **Consistency Heatmap** and `/stats`.
- **Routine Groups**: Playlist-like groupings (for example *Morning Ramp* or *Evening Shutdown*) with optional default time slots and batch execution. A routine can belong to zero, one, or multiple groups.
- **Dual-Mode Session Runner**: Launching a Routine Group opens `SessionRunnerDialog` with two execution modes:
  - **Calibration Mode (Manual)**: Runs an open count-up stopwatch per step, displays a live variance delta (`+3m 05s` or `-1m 20s` against your estimate), allows skipping individual routines, and offers a 1-click **Set estimate** button in the summary table.
  - **Flow Mode (Auto-Advance)**: Runs step-by-step countdowns that transition smoothly from one routine to the next with a `+1 min` extend shortcut for zero-friction focus.
- **Activity Auto-Logging & Atomic Undo**: Link any routine to an `activityId` so completing it automatically inserts a matched `activity_session` (`routine_completions.linked_activity_session_id`). Pressing <kbd>U</kbd> or clicking **Undo** removes both the completion and its linked session atomically.
- **Consistency Heatmap & Paginated History**: A 26-week+ GitHub-style activity grid filterable globally or per routine, backed by timezone-safe `'YYYY-MM-DD'` completion dates, SQL-aggregated all-time KPIs, and paginated per-routine completion logs (30 rows per page).

<DocFigure
	src="/screenshots/diem-routines.png"
	alt="Diem Routines statistics view displaying the 26-week Consistency Heatmap, streaks, and on-time rate"
	caption="Routines Statistics: 26-week Consistency Heatmap, active streak calculation, and weekly execution metrics."
/>

### 4. Daily Plan Items (Activity Blocks & Events)

Lightweight day-specific commitments live in `daily_plan_items` in two clean forms:

| Type | Internal Kind | Purpose | Separate Title? |
| :--- | :--- | :--- | :--- |
| **Activity Block** | `WORK_TARGET` | Dedicate `X` minutes to an Activity on a specific day without creating a formal Todo | No — displays the Activity name directly |
| **Event** | `EVENT` | External commitment or appointment not tied to an Activity (e.g. *Dentist 15:00*) | Yes — custom title, optional start time and duration |

<Callout variant="note" title="Design Rule — Activity Block vs. Activity Todo">
	If a planned work block needs a specific task title, deadline, or micro-checklist, create an <strong>Activity Todo</strong> instead. Keeping Activity Blocks title-less eliminates duplicate naming clutter across Today, Tomorrow, and Calendar.
</Callout>

## Unified 3-Mode Timer & Forgotten-Timer Protection

Activities, Activity Todos, Plan Items, and Routines all share a single **3-Mode `TimerDialog`** backed by PostgreSQL's unified `active_timers` table with segment-based Pause / Resume:

| Mode | Behavior | Best For |
| :--- | :--- | :--- |
| **Stopwatch** | Open-ended count-up with instant Pause / Resume | Exploratory work, meetings, unestimated tasks |
| **Countdown** | Single timed block pre-filled with the item's estimated duration (with `+5m` extend) | Time-boxed blocks and routines with a clear finish line |
| **Pomodoro** | Rhythm presets (`25/5m` &amp; `50/10m`), single configurable break duration, and cycle count automatically derived from the task's estimate | Deep focus blocks with structured recovery breaks |

### Key Timer Guarantees

- **Continuous Pomodoro Session Logging**: In Pomodoro mode, pressing **Pause** starts the inter-cycle break directly while keeping the underlying `activity_session` open continuously. Your full focus block is logged as one coherent session (short breaks included), and resuming launches a fresh focus cycle cleanly.
- **Lossless Mode Switching**: Switching between **Stopwatch** and **Countdown** while a timer is running preserves `target_seconds` without resetting or shifting your elapsed progress.
- **Audio Chimes, Notifications & Tab Title**: Gentle Web Audio API chimes (enabled by default) and opt-in browser notifications alert you when a countdown or Pomodoro phase finishes — toggleable both in Settings and directly inside `TimerDialog`. While any timer runs, `DocumentTitleSync` mirrors the live readout straight into your browser tab title.
- **Forgotten-Timer Safeguard (`≥ 8h`)**: Left a timer running overnight? Once an active timer crosses 8 hours, Diem surfaces an amber warning in `ActiveSessionsStrip` and `SessionWrapUpDialog`, letting you either **clamp the stop time** to when you actually finished (`overrideEndAt`) or **discard** the open segment cleanly without polluting `/stats`.

## Automatic Duration Calibration

Humans consistently underestimate how long recurring work takes. Diem computes a **90-day historical duration calibration** across your completed sessions and routine runs (automatically excluding `< 60s` accidental clicks and `> 12h` outliers):

- Surfaces inline calibration hints (`DurationCalibrationHint`) in **Activity** details, **Routine** details, and the unified **Quick Add / PlanItemDialog**.
- Shows how your current estimate compares to real tracked history with a **1-click apply** button so future daily budgets become sharper over time.

## Focus Levels, Conflict Matrix & Focus Quality

Diem models cognitive load both *before* you start (Focus Levels) and *after* you finish (Session Focus Quality).

### Focus Levels & Concurrent Tracking

Color dots in immediate views (`Today` and `Tomorrow`) are reserved exclusively for Focus Levels and warnings so categories never compete visually:

| Level | Label | Indicator | Concurrent Tracking Rule |
| :--- | :--- | :--- | :--- |
| `HIGH` | Deep Focus | Rose (`#f43f5e`) | Conflicts with **any** other running session |
| `MEDIUM` | Medium Focus | Amber (`#f59e0b`) | Conflicts with another `MEDIUM` or `HIGH`; compatible with `LOW` |
| `LOW` | No Brain | Emerald (`#10b981`) | Compatible with `LOW` or `MEDIUM` sessions |

PostgreSQL enforces a partial unique index on `activity_sessions` (`WHERE end_at IS NULL`) preventing two simultaneous sessions on the *same* Activity while allowing concurrent sessions on *different* Activities. Whenever a new timer triggers a soft focus conflict, `FocusConflictDialog` asks whether to pause/stop the conflicting session or run in parallel.

### Session Focus Quality (`1–3`)

When stopping a session in `SessionWrapUpDialog`, you can optionally record a quick 1-click **Focus Quality** micro-rating:

1. **Distracted (`1`)** — frequent context switches or interruptions
2. **Steady (`2`)** — solid, consistent progress
3. **Deep Focus (`3`)** — absorbed, uninterrupted flow

Ratings are aggregated **duration-weighted** in `/stats` (`SessionQualityCard` and per-activity averages) so you can see not just *how long* you worked, but *how focused* those hours really were.

## Categories, Visual Hierarchy & Context Tags

To eliminate color noise across execution views, Diem enforces a strict visual hierarchy between **Focus Levels** and **Categories**:

- **Focus Dots in Immediate Views (`/` and `/tomorrow`)**: Rose, amber, and emerald dots are reserved exclusively for Focus Levels and schedule warnings. Categories render as monochrome `<CategoryIcon>` glyphs plus muted labels so they never compete visually with focus priority.
- **8-Color Non-Warning Palette in Analytics (`/stats` and `/categories`)**: Categories use an intentional 8-color palette (`blue`, `indigo`, `violet`, `cyan`, `teal`, `emerald`, `sky`, `slate`) — omitting red, orange, and yellow so chart bars never look like error or warning states.
- **Context Tags (`#studio`, `#train`, `#outside`)**: Lightweight cross-cutting labels attachable to both Activities and Routines for filtering agendas by location, tooling, or energy context.

## Goals

**Goals** define weekly or monthly time commitments (configured in hours + minutes) in two polarities:

| Polarity | Code | Purpose | Example |
| :--- | :--- | :--- | :--- |
| **Minimum Target** | `TARGET` | Guarantee at least `Xh Ym` of tracked effort in the period | At least `10h / week` on *Diem Core* |
| **Maximum Limit** | `LIMIT` | Cap time spent so maintenance never crowds out deep work | Max `4h / week` on *House & Admin* |

Each goal can be scoped at three granularities: **Global**, **Category**, or **Activity** (automatically inheriting the Activity's category color in progress indicators).

## Manual Sessions & Midnight Splitting

Not every focused session starts with a live stopwatch click. Diem supports full **Manual Session CRUD** (`/api/sessions/manual` and the Activity detail view) so you can backfill offline work, adjust forgotten stop times, or attach retrospective notes without corrupting analytics:

- **Midnight Splitting (`splitSessionByDay`)**: Any session spanning `00:00` (whether live or manually logged) is sliced cleanly at the local timezone midnight boundary when computing daily totals in `/stats` and `/calendar`.
- **Wall-Clock vs. Attributed Time**: Concurrent sessions across different Activities are merged via interval union (`computeWallClockSecondsInRange`) for true wall-clock hours, while raw per-activity time is shown separately as **Attributed Activity Time** alongside the exact `+Xm` multitasked overlap bonus.
- **Non-Destructive Archiving**: Archiving or deleting a Category, Activity, or Routine never deletes historical sessions or completions (`ON DELETE SET NULL`), preserving long-term trend integrity.

## The Overnight Day Cycle

Standard midnight rollovers break late-night workflows: if your waking schedule is `10:00 → 02:30`, finishing a task at `01:15` should still belong to your active day — not tomorrow's empty agenda.

Diem separates **execution days** from **historical calendar days**:

<DayCycleDiagram />

1. **Today & Tomorrow (`day-cycle.ts`)**: When `bedTime` wraps past `00:00`, the active execution day stays open until `bedTime + 2h` rollover. Post-midnight scheduled blocks sort chronologically *after* `23:59` with an explicit **After midnight** indicator, and Tomorrow always resolves to `addDays(activeDateStr, 1)`.
2. **Calendar & Statistics (`splitSessionByDay`)**: Retrospective charts and calendar grids strictly use real local calendar days (`00:00–23:59`). Sessions crossing midnight are split accurately at the local boundary so analytics never drift or double-count.
