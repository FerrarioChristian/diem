---
title: Daily Workflow
description: How Today, Tomorrow Planner, Calendar (with drag-and-drop), Statistics (with focus quality), and Settings form a closed daily loop.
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

### Capacity, Focus Mix & Duration Calibration

At the top of the page, `PlanningBudgetStrip` evaluates total planned minutes against your `wakeTime → bedTime` window and classifies the day into four capacity states:

- **Light** — generous unscheduled margin
- **Balanced** — sustainable planned workload with free buffer
- **Heavy** — high utilization, tight transition margin
- **Overbooked** — planned commitments exceed waking capacity

A segmented timeline bar visualizes **Work & Projects**, **Routines**, **Events**, and **Free buffer** side by side, paired with an inline **Focus Mix** breakdown (`Deep Focus` / `Medium Focus` / `No Brain`) and automatic **time-block overlap detection**. Whenever you add or edit an item in `PlanItemDialog`, Diem checks your 90-day tracking history and surfaces a **Duration Calibration Hint** when your estimate diverges from past averages.

### Calm 2-Level Rows & Schedule Reflow

Planned rows keep **Line 1** uncluttered — showing only the focus dot, title, high-priority flag, and urgent/status badges — while **Line 2** groups parent context (Activity, Routine Group, or type), category icon, duration estimate, due date, checklist progress, and `#tags`.

Because plans shift constantly, Diem provides five targeted rescheduling tools shared cleanly across `/tomorrow` and `/`:

| Action | Trigger | Scope & Behavior |
| :--- | :--- | :--- |
| **Snap after previous** | <kbd>A</kbd> (Tomorrow) or context menu | Anchors only the selected block right after the preceding block's estimated end time — fixed appointments later in the day stay untouched. |
| **Adjacent Move** | <kbd>Shift</kbd> + <kbd>J</kbd> / <kbd>K</kbd> | Reorders adjacent scheduled items cleanly or prioritizes flexible items in *Anytime*. |
| **Inline Swap** | <kbd>W</kbd> then click target row | Exchanges start times between any two scheduled items in one atomic transaction (`/api/planner/batch-reschedule`). |
| **Cascade Reschedule & Day Reflow** | **Reflow** toolbar action (`ReflowDayDialog`) | Shifts a chain of subsequent non-fixed blocks forward or packs remaining blocks cleanly from a chosen anchor time (for example after an unexpected delay). |
| **Parallel / Overlapping Tasks** | Context menu → *Allow parallel overlap* | Marks a block as intentionally concurrent (`allowOverlap`), rendering a parallel badge and suppressing false overlap warnings (for example pairing a `LOW` focus routine with passive audio learning). |

<Callout variant="tip" title="When to use Snap vs. Reflow">
	Use <strong>Snap after previous (A)</strong> for local 1-block adjustments so fixed Events stay locked in place. Use <strong>Day Reflow</strong> when your morning slips by 45 minutes and you want the rest of your flexible work blocks packed sequentially from now.
</Callout>

### Planning Inbox (Right Sidebar)

The Planning Inbox surfaces everything worth triaging into tomorrow without auto-polluting your schedule:

1. **Unfinished Today** — explicitly **Move** or **Skip** leftover items from today's agenda.
2. **Todo Backlog** — open Activity Todos with **overdue and approaching `due_date` deadlines automatically floated to the top**, searchable via fuzzy filter.
3. **Upcoming Routines (`+2..4d`)** — routines due in the next few days with 1-click **Pull** if tomorrow has spare capacity.
4. **Tomorrow's Routine Groups** — batch view of projected routine playlists.

<DocFigure
	src="/screenshots/diem-tomorrow.png"
	alt="Diem Tomorrow planner showing Balanced capacity strip, focus mix, scheduled blocks, and Planning Inbox"
	caption="Tomorrow Planner (/tomorrow): balanced waking capacity bar, focus mix breakdown, and evening Planning Inbox triage."
/>

## 2. Execute in Today (`/`)

Today is your live execution command center. Returning to a background browser tab automatically refreshes stale data via `visibilitychange` so your budget and timers are always current.

### Live Minute-by-Minute Budget (`DailyBudgetCard`)

Four `tabular-nums` KPI columns update automatically on wall-clock minute boundaries (`liveClock.minuteMs`) without unnecessary 1 Hz churn when no timer is running:

| Metric | Meaning |
| :--- | :--- |
| **Awake time left** | Remaining waking window until `bedTime`, plus elapsed day percentage |
| **Scheduled done** | Completion percentage, item count, wall-clock tracked hours, and multitasked bonus (`+Xm`) |
| **Upcoming load** | Total estimated minutes remaining on today's agenda as a share of remaining awake time |
| **Free time left** | Unscheduled buffer remaining before `bedTime` (or over-bedtime warning when negative) |

A live pace badge (`Idle`, `Ahead`, `On track`, `Behind`, `Overbooked`, or `All done`) sits alongside a 3-segment waking timeline bar (**Elapsed** | **Upcoming tasks** | **Free remaining**), an **"Up Next"** highlight for your imminent block, and an optional sleep chip showing last night's logged sleep duration.

### Sleep Tracking & Waking Budget Calibration

Logging last night's sleep on Today (`/api/sleep` — via the sleep prompt banner or the top-right sleep chip) immediately calibrates two parts of Diem:

1. **Dynamic `effectiveWakeTime` on Today**: Replaces your default `wakeTime` for the active day so `Awake time left`, `Elapsed %`, and `Pace status` reflect when you *actually* started the day.
2. **Sleep Trend in Statistics (`/stats`)**: Aggregates your rolling sleep average against your personal sleep target alongside daily output so you can spot fatigue early.

### Quick Add (`C`), Inline Checklists & Due-Soon Todos

- **Quick Add (`C`)**: Press <kbd>C</kbd> directly on Today to open the unified `PlanItemDialog` and add an Activity Block, Activity Todo, or Event without leaving execution.
- **2-Level Decluttered Agenda**: Combines scheduled Activity Blocks, Activity Todos, Events, and due Routines into a chronological **Scheduled** stream followed by **Anytime Today**, keeping Line 1 focused on title + priority/focus cues and Line 2 on compact metadata.
- **Interactive Inline Micro-Checklists**: Check off individual **Routine** steps (synced live with any active routine timer) and **Todo** micro-checklist items right inside Today's agenda rows — no extra navigation needed.
- **Due-Soon Todos Sidebar (`TodayDueTodosSidebar`)**: Unscheduled Todos with overdue or approaching `due_date` deadlines surface automatically in Today's sidebar with **1-click Plan today** (and global Undo via <kbd>U</kbd>).
- **Quick Start & Routine Groups**: Pin high-frequency Activities in **Quick Start** for 1-click timer starts, and launch or filter by **Routine Groups** using the Dual-Mode Session Runner.

### Unified 3-Mode Timers, Alerts & Wrap-Up

- **Neutral Persistent Active Timers**: `ActiveTimerPill` (top header across every route) and `ActiveSessionsStrip` (with a 2px bottom progress bar) show one clean timer readout — elapsed time for Stopwatch or remaining time for Countdown / Pomodoro / Break — and mirror it into your **browser tab title**.
- **3-Mode `TimerDialog` (<kbd>S</kbd> or <kbd>Space</kbd>)**: Run **Stopwatch**, **Countdown** (pre-filled from task estimate), or **Pomodoro** (`25/5m` & `50/10m` presets, configurable single break, continuous session logging across cycles) with Web Audio chimes and opt-in browser notifications.
- **Forgotten-Timer Guard (`≥ 8h`)**: Any session left running past 8 hours triggers an amber warning allowing you to clamp the end time or discard the open segment cleanly.
- **Session Wrap-Up Dialog**: On stop, attach notes, optionally select a **1–3 Focus Quality** rating (*Distracted / Steady / Deep focus*), and mark the underlying Todo, Activity Block, or Event done in a single step.
- **Manual Session Backfill**: Forgot to start a timer? Log or edit completed sessions manually from any Activity detail page (`/api/sessions/manual`).

<DocFigure
	src="/screenshots/diem-today.png"
	alt="Diem Today command center showing DailyBudgetCard, live tracking timer pill, scheduled agenda, and Quick Start sidebar"
	caption="Today Command Center (/): real-time waking budget, active tracking pill in header, Scheduled & Anytime agenda, and Quick Start."
/>

## 3. Visual Scheduling in Calendar (`/calendar`)

Calendar defaults to an interactive **Week** hourly time-grid spanning `wakeTime` to `bedTime` (automatically expanding hour bounds when blocks fall outside your usual window), with single-key switching to **Month** view (<kbd>W</kbd> / <kbd>M</kbd>).

- **Drag & Drop Across Days and Hours**: Grab any scheduled block — or drag an **Anytime** chip straight onto the grid — to reschedule it across days and 15-minute snapped hour slots with live visual preview.
- **Bottom-Edge Duration Resize**: Drag the bottom handle of any timed block to extend or shorten its duration in 15-minute increments. Every drag or resize emits a reversible toast so <kbd>U</kbd> undoes accidental moves immediately.
- **Context Menus & `DayAgendaSheet`**: Right-click any block, empty hour slot, or day header for quick creation/rescheduling, or click a day to inspect its complete breakdown in `DayAgendaSheet`.

## 4. Review in Statistics (`/stats`)

Statistics provides retrospective clarity across custom date ranges (`DateRangePicker`) using true local calendar days (`00:00–23:59`):

- **Wall-Clock vs. Multitasked Raw Time**: Overlapping concurrent sessions are merged with interval union (`computeWallClockSecondsInRange`) so total wall-clock time never exceeds 24 hours per day, while multitasked bonus minutes are reported separately.
- **Session Focus Quality (`1–3`)**: `SessionQualityCard` aggregates your optional wrap-up ratings **duration-weighted** across the selected period and breaks down average focus quality per Activity.
- **Category Breakdown**: Interactive `LayerChart` bar views using the 8-color non-warning palette.
- **Focus Distribution**: Breakdown of Deep, Medium, and Low focus hours across the selected period.
- **Sleep Trend & Consistency Heatmap**: Correlate rolling sleep averages with daily output and routine streaks (including archived routines so historical consistency never vanishes).

<DocFigure
	src="/screenshots/diem-stats.png"
	alt="Diem Statistics showing wall-clock tracked time, multitasked bonus, category breakdown bar chart, and Focus Level distribution"
	caption="Statistics (/stats): interval-merged wall-clock time, multitasked overlap bonus, category bar chart, and Focus Level split."
/>

## 5. Unified Fuzzy Search & Filtered Empty States

Every search box in Diem — Today, Tomorrow & backlog, Calendar, Activities, Routines, `Mod+K` Command Palette, `Combobox`, `TagPicker`, and the `?` shortcuts cheatsheet — shares a unified **`fuse.js` fuzzy search engine**:

- **Accent-insensitive & typo-tolerant**: Unicode NFD diacritic folding plus multi-word `AND` matching with a tuned `0.32` threshold (forgiving typos on 4+ character words without noisy false positives).
- **Context-aware ordering**: Chronological agendas keep their time-slot order while catalogs and pickers rank results by match relevance.
- **Clear filtered empty states**: When a filter matches zero items, Diem clearly distinguishes a zero-match search (with a 1-click **Clear filters** button) from a genuinely empty or all-archived catalog.

## 6. Settings & Account Preferences (`/settings`)

Manage personal workspace defaults from **Settings**:

- **Schedule & Timezone**: Configure your IANA timezone, default `wakeTime`, `bedTime` (supports overnight schedules), and daily sleep target (`PATCH /api/user/schedule`).
- **Timer & Pomodoro Alerts**: Toggle Web Audio chimes and opt-in browser notifications.
- **Language**: Switch between English (`en`), Italian (`it`), French (`fr`), German (`de`), and Spanish (`es`).
- **Security**: Update your password (`POST /api/user/password`), automatically revoking all other active browser sessions.
- **AI & MCP Tokens**: Manage encrypted BYOK keys, Decision Model settings, and scoped Personal Access Tokens.
