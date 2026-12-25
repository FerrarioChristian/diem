# UI, Design System & Components Guide

## 1. Visual Language & `shadcn-svelte` Defaults First (`--preset b27GcrRo`)

- **Styling**: Tailwind CSS v4 CSS-first in `src/routes/layout.css`, initialized with `bunx shadcn-svelte@latest init --preset b27GcrRo` (`style: rhea`, `baseColor: neutral`, `menuAccent: subtle`, `iconLibrary: lucide`).
- **Dark / Light Mode**: `mode-watcher` (`<ModeWatcher />`) using the untouched preset OKLCH tokens.

> **Strict UI Rule — Defaults First, Reuse Always**:
>
> 1. **Stay as close to `shadcn-svelte`'s default styles, tokens, and component props as possible.** Only add custom styling when strictly necessary for a real functional or layout need.
> 2. **Always use installed primitives instead of raw HTML controls**, and **extract shared components** whenever a pattern appears on 2+ pages (e.g., `FilterBar`, `Combobox`, `DatePicker`, `TimePicker`, `DateRangePicker`, `TagPicker`, `CategoryIcon`).

### Component & Control Conventions

- **Installed primitives**: Use `Select`, `Combobox`, `DatePicker`, `TimePicker`, `DateRangePicker`, `TagPicker`, `ContextMenu`, `DropdownMenu`, `Dialog`, `AlertDialog`, `Sheet`, `Popover`, `Tooltip`, `Checkbox`, `Switch`, `Alert`, `Badge`, `Button`, `Table`, and `Card` — never raw `<select>`, native `<input type="date">`/`<input type="time">`, or hand-rolled modals.
- **Select vs. Combobox**: Use `Select` for small fixed enums (`<= 4` static options, or multi-select like Focus Levels); use searchable `Combobox` for any dynamic or user-growing list (Categories, Activities, Routine Groups, Routines, Todos).
- **ContextMenu on table rows**: Wrap `<Table.Row {...props}>` inside `<ContextMenu.Trigger>{#snippet child({ props })}...{/snippet}</ContextMenu.Trigger>` so no invalid `<div>` is placed inside `<tbody>`.
- **Built-in variants & typography**: Use `Button` sizes (`default`, `sm`, `xs`, `lg`, `icon`, `icon-sm`, `icon-xs`) and `AlertDialog.Action` `variant="destructive"` rather than overriding heights/colors via `class`. Avoid arbitrary micro-sizes (`text-[10px]`, `text-[11px]`), custom shadows, or custom active sidebar colors.
- **Avoid over-cardification**: Prefer flat `<section>` blocks with crisp headings, `border-y`/`border-t`, and `divide-y` rows; reserve `Card` for genuinely grouped containers (such as Routine Session Groups or chart cards).
- **Consistent terminology**: Across Tomorrow, Calendar, and Today dialogs, always use **Activity Block**, **Activity Todo**, **Event**, **Duration (min)**, and **Start time (optional)** (avoid _Work Target_, _Work Block_, _Personal Task_, _Planned Hours_, or _Estimated time_).
- **Sonner toasts with Undo**: Use neutral `<Toaster />` (no `richColors`) and `toastWithUndo()` (`src/lib/client/toast.ts`) for reversible user actions.

---

## 2. Focus vs. Category Visual Hierarchy

To prevent visual clutter and color collisions:

- **Focus dots** (`src/lib/ui/focus.ts`): Green / Amber / Red dots are reserved exclusively for **Focus Levels** (_Deep Focus_, _Medium Focus_, _No Brain_) and **warnings/overlaps**.
- **Category icons in immediate views**: In **Today**, **Tomorrow**, and their right sidebars (`Quick Start`, `Routine Groups`), categories render with **`<CategoryIcon>` + muted text** — **not** colored chips or colored dots — so they never compete with focus dots.
- **Category colors in stats & charts**: The 8-color non-warning palette (`blue`, `indigo`, `violet`, `cyan`, `teal`, `emerald`, `sky`, `slate` in `src/lib/ui/colors.ts`, intentionally excluding red/orange/yellow) is used for `/stats` charts, `/categories`, and `TagPicker` badges (with legacy fallback for older DB rows).
- **Dashboard & Planner typography**: Use regular sans font with `tabular-nums` on `DailyBudgetCard`, `ActiveSessionsStrip`, and `PlanningBudgetStrip` (avoid `font-mono` on budget cards). On scheduled rows, display **start time** on top and **smaller muted estimated end time** below (`addMinutesToHm`).
- **Calendar (`/calendar`)**: Default to **Week** view rendered as an hourly time-grid (`wakeTime`–`bedTime`) so free slots are immediately visible, with compact timed blocks (start/end time + title + focus dot, no category/duration clutter). Keep Calendar strictly for **planning and overview** — no completion checkboxes and no drag-and-drop; use **ContextMenu** on blocks, empty hour slots, and day headers for quick creation/rescheduling, and **Today** (`/`) for execution.
- **Icons**: Use `@lucide/svelte` deep imports (`@lucide/svelte/icons/<name>`). **Never use emojis in UI copy.**

---

## 3. Svelte 5 Runes & Modularity

- Runes mode is **strictly enforced** in `vite.config.ts` (`$state`, `$derived`, writable `$derived`, `$props`, `$effect`, `{#snippet}`).
- Keep `+page.svelte` files thin: delegate sections, rows, and dialogs to focused components under `src/lib/components/<feature>/` and shared primitives under `src/lib/components/shared/`.
- **Single source of truth for row menus**: Never duplicate item lists between `DropdownMenu.Content` and `ContextMenu.Content` — always render shared entries via `src/lib/components/shared/ActionMenuItems.svelte`.
- Remember Svelte 5 `{@const}` must be an immediate child of `{#if}`, `{#each}`, `{#snippet}`, or a component (not a plain HTML element).
- In `layerchart`'s `BarChart`, bind `c="category"` + `cRange={colorRange}` rather than passing raw hex strings, and always provide an empty state.

---

## 4. Global Timers, Pomodoro Alerts & Live Today

- **Shared reactive clock (`src/lib/stores/clock.svelte.ts`)**: `liveClock.nowMs` ticks at 1 Hz only while at least one active timer observes it; `liveClock.minuteMs` ticks aligned to wall-clock minute boundaries for Today's live `DailyBudgetCard` and "Up Next" highlighting without 1 Hz churn when idle.
- **Unified Timer Dialog (`TimerDialog.svelte` + `src/lib/stores/timer-dialog.svelte.ts`)**:
  - Activities, Todos, Plan Items, and Routines all share a single `TimerDialog` with identical **Stopwatch** and **Countdown** tabs (plus optional **Pomodoro breaks** toggle in Countdown mode), replacing the separate `PomodoroOverlay`, `RoutineTimerDialog`, and `StartSessionDialog`.
  - Entity-specific context appears cleanly inside the same dialog: an inline Todo selector when starting an Activity with open todos, or an interactive checklist for Routines.
  - Client-side Short/Long Breaks (`5m`/`15m` configurable) and daily cycle tracking live in `timer-dialog.svelte.ts` (never polluting `activity_sessions`), with break triggers available both on block completion and mid-block ("End & break"), never while idle.
  - Audio chimes (Web Audio API `AudioContext`, enabled by default) and opt-in Web Notifications live in `src/lib/client/timer-alerts.svelte.ts` and are configurable both in Settings (`PomodoroPreferencesCard`) and directly in `TimerDialog`.
  - `DocumentTitleSync.svelte` (mounted in `(app)/+layout.svelte`) mirrors the active Pomodoro, break, routine, or stopwatch timer into `document.title` and restores the route title when idle.
- **Forgotten timer protection**: Timers running ≥8 hours (`FORGOTTEN_TIMER_THRESHOLD_SECONDS` in `src/lib/domain/timer.ts`) surface an amber warning in `ActiveSessionsStrip` and `SessionWrapUpDialog`, allowing users to clamp/override the stop duration (`overrideEndAt`) or discard the open segment (`discard: true`) cleanly.
- **Unified Quick Add (`PlanItemDialog`)**: Today (`C`), Tomorrow, and Calendar all share `PlanItemDialog` backed by single-source-of-truth REST endpoints (`POST /api/plan-items`, `PATCH /api/plan-items/[id]`, `POST /api/todos`).
