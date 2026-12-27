# Domain Logic & Testing Guide

All non-trivial algorithms are isolated as **pure TypeScript functions** with zero database or HTTP dependencies so they execute in milliseconds under `bun test`.

---

## 1. Pure Domain Modules & Layer Boundaries

- **Pure Domain (`src/lib/domain/`)** — 100% pure TypeScript (zero DB, zero Paraglide, zero Svelte):
  - `focus.ts` — 3-tier `FocusLevel` (`LOW`/`MEDIUM`/`HIGH`), `TimeSlot`, `checkFocusCompatibility()` soft-conflict matrix.
  - `category.ts` — Canonical color and icon keys.
  - `timer.ts` — Unified stopwatch/countdown elapsed & remaining math (`computeElapsedSeconds`).
  - `day-cycle.ts` — Overnight active-day resolution (`resolveActiveDay`, `getDayCycleOffsetMinutes`, `isAfterMidnightInDayCycle`).
  - `budget.ts` — Real-time Today pacing (`Awake time left`, `Scheduled done`, `Upcoming load`, `Free time left`, pace status).
  - `planner.ts` & `schedule-reorder.ts` — Tomorrow capacity budget (`computePlannedDayBudget`), overlap detection, cascade/pack/reflow/swap scheduling.
  - `recurrence.ts` & `projection.ts` — Routine evaluation (`DAYS_INTERVAL`, `WEEKLY_DAYS`, `postponedUntil`, `skippedUntil`, `pulledToDate`) and calendar/tomorrow range projection.
  - `intervals.ts`, `stats.ts`, `heatmap.ts` — Midnight session splitting (`splitSessionByDay`), interval merging (`computeWallClockSecondsInRange`), goals, activity stats, and consistency heatmap/streaks.
  - `ai/` — Pure URL SSRF guard, Form Assist spec/gating, and Intent Router gating.
- **Generic Utilities (`src/lib/utils/`)**:
  - `date.ts` — Timezone-safe `'YYYY-MM-DD'` helpers backed by `@internationalized/date`.
  - `duration.ts` — `formatDuration`, `formatMinutes`, `formatClock` (no 24h wrap), `formatMinSec`, `formatDeltaSeconds`.
  - `i18n.ts` — Locale-aware `Intl.DateTimeFormat` / `formatRange` formatters.
- **UI Presentation Tokens (`src/lib/ui/`)**: Paraglide-localized labels, Tailwind badges, and icon maps (`focus.ts`, `colors.ts`, `category-icons.ts`).

---

## 2. Critical Domain Semantics

### Overnight Day-Cycle vs. Calendar Stats

- If a user's `bedTime` wraps past midnight (e.g. `13:00 -> 04:00`), **Today**, **Tomorrow**, the sidebar badge, Calendar "today" highlight, and Todo detail pages resolve the active day via `resolveActiveDay()` until `bedTime + 2h` rollover (`day-cycle.ts`), ordering post-midnight scheduled items after `23:59` (`After midnight` badge).
- **Analytics (`/stats`) and historical Calendar bars** always use **true local calendar days** (`00:00–23:59` via `splitSessionByDay`) so historical charts never shift across days.

### Routine Recurrence & Atomic Undo

- `DAYS_INTERVAL` is floating (`lastCompletedDate + frequencyDays`); `WEEKLY_DAYS` is anchored to ISO weekdays `1..7`.
- Completing a routine linked to an `activityId` creates an `activity_session` linked via `routine_completions.linked_activity_session_id`, enabling atomic 1-click Undo (`undoLastRoutineCompletion()`).

---

## 3. Quality Gate & Testing Commands

```bash
bun test                 # Fast zero-DB unit tests in tests/domain/*.test.ts
bun run test:services    # Isolated Postgres integration tests (tests/integration/*.test.ts -> eval DB :5439)
bun run test:integration # MCP HTTP & tool integration tests (tests/mcp/*.test.ts)
bun run check            # Paraglide compile + svelte-kit sync + svelte-check (strict TS)
bun run lint             # Prettier check + ESLint (Svelte 5 + TypeScript)
bun run build            # Full production SSR + Client bundle verification
```

- `tests/integration/services.test.ts` automatically connects to `TEST_DATABASE_URL` (defaulting to the ephemeral `tmpfs` eval DB on `127.0.0.1:5439`), applies pending Drizzle migrations, creates ephemeral users, and deletes them in `afterAll` — never touching the development database.
- When fixing a bug in any domain calculation, schema, or security invariant, **add a regression test first**, then apply the fix.
