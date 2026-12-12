---
title: Core Concepts
description: The unified four-entity data model, Focus Levels, Goals, and the Overnight Day Cycle.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
	import DocFigure from '#lib/components/docs/DocFigure.svelte';
	import DayCycleDiagram from '#lib/components/docs/DayCycleDiagram.svelte';
</script>

Most productivity tools split your day across disconnected apps: a timer here, a habit tracker there, a separate todo list, and a static calendar. Diem replaces those silos with **four unified entities** so **Today**, **Tomorrow**, **Calendar**, and **Statistics** share one mental model.

## The Four Core Entities

### 1. Activities

An **Activity** is a continuous project, craft, or life area (for example *Diem Core*, *Portfolio*, *Reading*, or *Groceries*).

- Activities have no due date of their own — they persist across weeks and months.
- Live timer sessions and Pomodoro blocks are always tracked against an Activity.
- Each Activity belongs to an optional **Category** (icon + 8-color non-warning stats palette), carries a default **Focus Level** (`HIGH`, `MEDIUM`, or `LOW`), supports `#context` tags (`#studio`, `#train`, `#outside`), and can be pinned to **Quick Start** favorites or archived without losing historical sessions.

### 2. Activity Todos

An **Activity Todo** is a concrete, completable deliverable owned by an Activity (for example *"Implement wrap-up checkbox"*).

- Tracks explicit lifecycle state: `OPEN`, `IN_PROGRESS`, or `DONE`.
- Supports duration estimates (`estimatedMinutes`), optional `plannedDate`, `preferredTime`, `timeSlot` (`MORNING`, `AFTERNOON`, `EVENING`, `FLEXIBLE`), and a per-todo `focusLevelOverride`.
- When you stop a timer linked to a todo, the **Session Wrap-Up Dialog** lets you mark the todo done in one keypress while recording the exact tracked session.

### 3. Routines & Routine Groups

A **Routine** models recurring habits that auto-project onto future days without manual copying.

- **Two recurrence schedules**:
  - `DAYS_INTERVAL` — floating cadence (`lastCompletedDate + frequencyDays`, e.g. *Every 3 days*). Missing a day shifts the next cycle cleanly from when you actually complete it.
  - `WEEKLY_DAYS` — fixed ISO weekday anchors (`1..7`, e.g. *Mon, Wed, Fri*).
- **Composable checklists & auto-logging**: Routines can hold ordered checklist steps and optionally link to an `activityId` so completing a routine automatically logs an `activity_session` with atomic 1-click Undo (`undoLastRoutineCompletion`).
- **Routine Groups**: Playlist-like groupings (for example *Morning Ramp* or *Evening Shutdown*) with optional default time slots and batch execution. A routine can belong to zero, one, or multiple groups.
- **Dual-Mode Session Runner**: Launching a Routine Group opens `SessionRunnerDialog` with two distinct execution modes:
  - **Calibration Mode (Manual)**: Runs an open count-up stopwatch per step, displays a live human-readable variance delta (`+3m 05s` or `-1m 20s` against your estimate), allows skipping individual routines, and surfaces a 1-click **Set estimate** button in the summary table so future plans reflect real durations instead of guesses.
  - **Flow Mode (Auto-Advance)**: Runs step-by-step countdowns that transition smoothly from one routine to the next with a `+1 min` extend shortcut for zero-friction focus.
- **Activity Auto-Logging & Atomic Undo**: Link any routine to an `activityId` so completing it (either via quick-complete, single routine timer, or the Session Runner) automatically inserts a matched `activity_session` referenced by `routine_completions.linked_activity_session_id`. Triggering global Undo (`U`) or clicking Undo in the toast removes both the completion and its linked session atomically (`undoLastRoutineCompletion`).
- **Consistency Heatmap**: A 26-week+ GitHub-style activity grid filterable globally or per routine, backed by timezone-safe `'YYYY-MM-DD'` completion dates and live streak calculation with today-grace logic.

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
	If a planned work block needs a specific task title and completion artifact, create an <strong>Activity Todo</strong> instead. Keeping Activity Blocks title-less eliminates duplicate naming clutter across Today, Tomorrow, and Calendar.
</Callout>

## Focus Levels & Conflict Matrix

Diem models cognitive load explicitly with three focus tiers. Color dots in immediate views (`Today` and `Tomorrow`) are reserved exclusively for Focus Levels and warnings so categories never compete visually.

| Level | Label | Indicator | Concurrent Tracking Rule |
| :--- | :--- | :--- | :--- |
| `HIGH` | Deep Focus | Rose (`#f43f5e`) | Conflicts with **any** other running session |
| `MEDIUM` | Medium Focus | Amber (`#f59e0b`) | Conflicts with another `MEDIUM` or `HIGH`; compatible with `LOW` |
| `LOW` | No Brain | Emerald (`#10b981`) | Compatible with `LOW` or `MEDIUM` sessions |

PostgreSQL enforces a partial unique index on `activity_sessions` (`WHERE end_at IS NULL`) preventing two simultaneous sessions on the *same* Activity while allowing concurrent sessions on *different* Activities. Whenever a new timer triggers a soft focus conflict, `FocusConflictDialog` asks whether to pause/stop the conflicting session or run in parallel.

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

Each goal can be scoped at three granularities:

1. **Global** — across all tracked time.
2. **Category** — aggregated across every Activity in that Category.
3. **Activity** — scoped strictly to a single Activity.

## Manual Sessions & Midnight Splitting

Not every focused session starts with a live stopwatch click. Diem supports full **Manual Session CRUD** (`/api/sessions/manual` and the activity detail view) so you can backfill offline work, adjust forgotten stop times, or attach retrospective notes without corrupting analytics:

- **Midnight Splitting (`splitSessionByDay`)**: Any session spanning `00:00` (whether live or manually logged) is sliced cleanly at the local timezone midnight boundary when computing daily totals in `/stats` and `/calendar`.
- **Wall-Clock vs. Attributed Time**: Concurrent sessions across different Activities are merged via interval union (`computeWallClockSecondsInRange`) for true wall-clock hours, while raw per-activity time is shown separately as **Attributed Activity Time** alongside the exact `+Xm` multitasked overlap bonus.
- **Non-Destructive Archiving**: Archiving or deleting a Category or Activity never deletes historical sessions (`ON DELETE SET NULL`), preserving long-term trend integrity.

## The Overnight Day Cycle

Standard midnight rollovers break late-night workflows: if your waking schedule is `10:00 → 02:30`, finishing a task at `01:15` should still belong to your active day — not tomorrow's empty agenda.

Diem separates **execution days** from **historical calendar days**:

<DayCycleDiagram />

1. **Today & Tomorrow (`day-cycle.ts`)**: When `bedTime` wraps past `00:00`, the active execution day stays open until `bedTime + 2h` rollover. Post-midnight scheduled blocks sort chronologically *after* `23:59` with an explicit **After midnight** indicator, and Tomorrow always resolves to `addDays(activeDateStr, 1)`.
2. **Calendar & Statistics (`splitSessionByDay`)**: Retrospective charts and calendar grids strictly use real local calendar days (`00:00–23:59`). Sessions crossing midnight are split accurately at the local boundary so analytics never drift or double-count.
