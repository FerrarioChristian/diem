---
title: Daily Workflow
description: How Today, Tomorrow Planner, Calendar, and Statistics form a closed daily execution loop.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
	import DocFigure from '#lib/components/docs/DocFigure.svelte';
	import WorkflowLoopDiagram from '#lib/components/docs/WorkflowLoopDiagram.svelte';
</script>

Each top-level page in Diem has **one primary responsibility**. Planning never clutters execution, and historical analytics never compete with live timers.

<WorkflowLoopDiagram />

## 1. Plan in Tomorrow (`/tomorrow`)

`/tomorrow` is designed for calm evening planning of `addDays(activeDateStr, 1)` (respecting your overnight day cycle). There are no start-timer buttons here — the entire surface is dedicated to building a realistic schedule before the day starts.

### Capacity & Focus Budget (`PlanningBudgetStrip`)

At the top of the page, Diem evaluates total planned minutes against your `wakeTime → bedTime` window and classifies the day into four capacity states:

- **Light** — generous unscheduled margin
- **Balanced** — sustainable planned workload with free buffer
- **Heavy** — high utilization, tight transition margin
- **Overbooked** — planned commitments exceed waking capacity

A segmented timeline bar visualizes **Work & Projects**, **Routines**, **Events**, and **Free buffer** side by side, paired with an inline **Focus Mix** breakdown (`Deep Focus` / `Medium Focus` / `No Brain`) and automatic **time-block overlap detection**.

### Schedule Reorder, Reflow & Parallel Tasks

Plans shift constantly. Diem provides five targeted rescheduling tools on both `/tomorrow` and `/` so you never have to hand-edit ten timestamps one by one:

| Action | Trigger | Scope & Behavior |
| :--- | :--- | :--- |
| **Snap after previous** | <kbd>A</kbd> (Tomorrow) or context menu | Anchors only the selected block right after the preceding block's estimated end time — fixed appointments later in the day stay untouched. |
| **Adjacent Move** | <kbd>Shift</kbd> + <kbd>J</kbd> / <kbd>K</kbd> | Reorders adjacent scheduled items (exchanging order cleanly) or prioritizes flexible items in *Anytime*. |
| **Inline Swap** | <kbd>W</kbd> then click target row | Exchanges start times between any two scheduled items in one atomic transaction (`/api/planner/batch-reschedule`). |
| **Cascade Reschedule & Day Reflow** | **Reflow** toolbar action (`ReflowDayDialog`) | Shifts a chain of subsequent non-fixed blocks forward or packs remaining blocks cleanly from a chosen anchor time (for example after an unexpected delay). |
| **Parallel / Overlapping Tasks** | Context menu → *Allow parallel overlap* (`/api/planner/allow-overlap`) | Marks a block as intentionally concurrent (`allowOverlap`), rendering a parallel badge and suppressing false overlap warnings (for example pairing a `LOW` focus routine with an audio learning block). |

<Callout variant="tip" title="When to use Snap vs. Reflow">
	Use <strong>Snap after previous (A)</strong> for local 1-block adjustments so fixed Events stay locked in place. Use <strong>Day Reflow</strong> when your morning slips by 45 minutes and you want the rest of your flexible work blocks packed sequentially from now.
</Callout>

### Planning Inbox (Right Sidebar)

The Planning Inbox surfaces everything worth triaging into tomorrow without auto-polluting your schedule:

1. **Unfinished Today** — explicitly **Move** or **Skip** leftover items from today's agenda.
2. **Todo Backlog** — open Activity Todos ready to be pulled into tomorrow.
3. **Upcoming Routines (`+2..4d`)** — routines due in the next few days with 1-click **Pull** if tomorrow has spare capacity.
4. **Tomorrow's Routine Groups** — batch view of projected routine playlists.

<DocFigure
	src="/screenshots/diem-tomorrow.png"
	alt="Diem Tomorrow planner showing Balanced capacity strip, focus mix, scheduled blocks, and Planning Inbox"
	caption="Tomorrow Planner (/tomorrow): balanced waking capacity bar, focus mix breakdown, and evening Planning Inbox triage."
/>

## 2. Execute in Today (`/`)

Today is your live execution command center.

### Real-Time Pacing (`DailyBudgetCard`)

Four `tabular-nums` KPI columns update live against your waking schedule:

| Metric | Meaning |
| :--- | :--- |
| **Awake time left** | Remaining waking window until `bedTime`, plus elapsed day percentage |
| **Scheduled done** | Completion percentage, item count, wall-clock tracked hours, and multitasked bonus (`+Xm`) |
| **Upcoming load** | Total estimated minutes remaining on today's agenda as a share of remaining awake time |
| **Free time left** | Unscheduled buffer remaining before `bedTime` (or over-bedtime warning when negative) |

A live pace badge (`Idle`, `Ahead`, `On track`, `Behind`, `Overbooked`, or `All done`) sits alongside a 3-segment waking timeline bar (**Elapsed** | **Upcoming tasks** | **Free remaining**) and an optional sleep chip showing last night's logged sleep duration.

### Sleep Tracking & Waking Budget Calibration

Your planned schedule starts with default `wakeTime` and `bedTime` settings, but real wake-up times fluctuate. Logging last night's sleep on Today (`/api/sleep` — via the sleep prompt banner or the top-right sleep chip) immediately calibrates two parts of Diem:

1. **Dynamic `effectiveWakeTime` on Today**: Replaces your default `wakeTime` for the active day so `Awake time left`, `Elapsed %`, and `Pace status` reflect when you *actually* started the day rather than an idealized schedule.
2. **Sleep Trend in Statistics (`/stats`)**: Aggregates your 7-day rolling sleep average against your personal sleep target (for example `Target 8h`) alongside daily output so you can spot fatigue before burnout hits.

### Unified Agenda, Timers & Pomodoro

- **Deduplicated Agenda**: Combines scheduled Activity Blocks, Activity Todos, Events, and due Routines into a chronological **Scheduled** stream followed by **Anytime Today**.
- **Global Persistent Active-Timer Pill**: Active timers stay visible in the top header across every route, displaying live elapsed time (`HH:MM:SS`) or Pomodoro countdown progress.
- **Unified Timer Flow**: Regular timers (`S`) and Pomodoro blocks (`C`, defaulting to `25m`) share `StartSessionDialog`, `FocusConflictDialog`, and `SessionWrapUpDialog` — letting you attach notes and check off the underlying Todo, Activity Block, or Event on stop.
- **Manual Session Backfill**: Forgot to start a timer? Log or edit completed sessions manually from any Activity detail page (`/api/sessions/manual`) with exact start/end timestamps and notes.
- **Right Sidebar**: Pin high-frequency Activities in **Quick Start** for 1-click timer starts, and launch or filter by **Routine Groups** using the Dual-Mode Session Runner.

<DocFigure
	src="/screenshots/diem-today.png"
	alt="Diem Today command center showing DailyBudgetCard, live tracking timer pill, scheduled agenda, and Quick Start sidebar"
	caption="Today Command Center (/): real-time waking budget, active tracking pill in header, Scheduled & Anytime agenda, and Quick Start."
/>

## 3. Overview in Calendar (`/calendar`)

Calendar defaults to a **Week** hourly time-grid spanning `wakeTime` to `bedTime` so free slots jump out immediately, with a single-key toggle to **Month** view (`W` / `M`).

- Uses the exact same 3 plan item types (**Activity Block**, **Activity Todo**, **Event**) and unified field labels (`Duration (min)`, `Start time (optional)`) as Tomorrow.
- Strictly reserved for planning and overview — no completion checkboxes cluttering the grid.
- Right-click any block, empty hour slot, or day header to open a context menu for instant creation or rescheduling, or open `DayAgendaSheet` for a full single-day breakdown.

## 4. Review in Statistics (`/stats`)

Statistics provides retrospective clarity across custom date ranges (`DateRangePicker`) using true local calendar days (`00:00–23:59`):

- **Wall-Clock vs. Multitasked Raw Time**: Overlapping concurrent sessions are merged with interval union (`computeWallClockSecondsInRange`) so total wall-clock time never exceeds 24 hours per day, while multitasked bonus minutes are reported separately.
- **Category Breakdown**: Interactive `LayerChart` bar views using the 8-color non-warning palette.
- **Focus Distribution**: Breakdown of Deep, Medium, and Low focus hours across the selected period.
- **Sleep Trend & Consistency Heatmap**: Correlate sleep duration trends with daily output and routine streaks.

<DocFigure
	src="/screenshots/diem-stats.png"
	alt="Diem Statistics showing wall-clock tracked time, multitasked bonus, category breakdown bar chart, and Focus Level distribution"
	caption="Statistics (/stats): interval-merged wall-clock time, multitasked overlap bonus, category bar chart, and Focus Level split."
/>
