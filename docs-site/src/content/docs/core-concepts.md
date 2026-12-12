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
- **Dual-Mode Session Runner**:
  - **Calibration Mode (Manual)** — counts up with a stopwatch, computes human-readable deltas (`+3m 05s`), supports skipping steps, and provides a 1-click **Set estimate** button to calibrate future plans.
  - **Flow Mode (Auto-Advance)** — runs step-by-step countdowns with `+1 min` extend support for distraction-free execution.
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

## Goals

**Goals** define weekly or monthly time commitments in two polarities:

- **Minimum Target (`TARGET`)** — ensure at least `Xh Ym` is invested (e.g. *10h/week on Deep Engineering*).
- **Maximum Limit (`LIMIT`)** — cap time spent (e.g. *max 4h/week on Admin*).

Goals can be scoped globally across all tracked work, to a specific Category, or to a single Activity.

## The Overnight Day Cycle

Standard midnight rollovers break late-night workflows: if your waking schedule is `10:00 → 02:30`, finishing a task at `01:15` should still belong to your active day — not tomorrow's empty agenda.

Diem separates **execution days** from **historical calendar days**:

<DayCycleDiagram />

1. **Today & Tomorrow (`day-cycle.ts`)**: When `bedTime` wraps past `00:00`, the active execution day stays open until `bedTime + 2h` rollover. Post-midnight scheduled blocks sort chronologically *after* `23:59` with an explicit **After midnight** indicator, and Tomorrow always resolves to `addDays(activeDateStr, 1)`.
2. **Calendar & Statistics (`splitSessionByDay`)**: Retrospective charts and calendar grids strictly use real local calendar days (`00:00–23:59`). Sessions crossing midnight are split accurately at the local boundary so analytics never drift or double-count.
