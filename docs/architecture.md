# Architecture, Product Flows & Security Guide

## 1. Layered Architecture

TimeTrack follows a strict unidirectional dependency flow to keep business logic testable, routes thin, and UI components reusable:

```text
Routes (+page.svelte / +page.server.ts / +server.ts)
   │
   ├──► Feature & Shared Components (src/lib/components/<feature>/*, shared/*)
   │       └──► shadcn-svelte Primitives (src/lib/components/ui/*)
   │
   ├──► Zod Schemas (src/lib/schemas/*)
   │
   └──► Server Services (src/lib/server/services/*)  [transactional, userId-scoped]
           ├──► Pure Domain Logic (src/lib/domain/*)
           └──► Drizzle DB Client (src/lib/server/db/*)
```

- **Path aliases (SvelteKit 3)**: `#lib/*` maps to `./src/lib/*` (always use `.js` extensions in TypeScript imports). Framework config lives in `vite.config.ts` (enforced Svelte 5 Runes mode + `@sveltejs/adapter-node`).
- **Server / Client boundary**: Never import runtime values from `#lib/server/*` inside `.svelte` or client modules (`import type` only). Shared pure logic belongs in `src/lib/domain/` or `src/lib/utils/`.
- **Form Actions vs. `/api/*` endpoints (single source of truth)**: Use SvelteKit Form Actions (`+page.server.ts`) ONLY for page-local HTML `<form>` submissions (login/register, entity create/edit dialogs). Any mutation callable from multiple pages, context menus, shortcuts, or stores MUST live in a single REST endpoint under `src/routes/api/` using `src/lib/server/http/api.ts` (never duplicate form actions across routes or use hidden `<form>` + `queueMicrotask`).

---

## 2. Product Flows & Page Design Intent

Each main page has one clear primary job so features never compete for attention:

1. **Today (`/`) — Execution & Live Tracking Command Center**:
   - **Purpose**: Start/stop timers, see real-time day pacing (`DailyBudgetCard`: awake time left, scheduled done, upcoming load, free time left), and work through a deduplicated **Scheduled** + **Anytime Today** agenda (`TodayAgendaRow`).
   - **Right sidebar**: `Quick Start` (favorite activities for 1-click timer start) and `Routine Groups` (batch session launchers + agenda filter).
   - **Unified Timer & Pomodoro (`timerFlow` + `PomodoroStore`)**: Both regular timers and Pomodoro blocks share `StartSessionDialog`, `FocusConflictDialog`, and `SessionWrapUpDialog` (which supports marking `Activity Todo`, `Activity Block`, and `Event` items done on stop via `markTodoDone` / `markPlanItemDone`).

2. **Tomorrow (`/tomorrow`) — Next-Day Builder & Capacity Balancer**:
   - **Purpose**: Evening planning of `tomorrowStr = addDays(activeDateStr, 1)` (respecting overnight `day-cycle`), focused on balancing workload (`PlanningBudgetStrip`: Work vs Routines vs Events, Free buffer, Focus mix, and time-block overlap detection) rather than starting timers.
   - **Left column**: `Scheduled` (day-cycle ordered, click time/duration to edit, local `Start after previous` action in context/actions menu to snap one block without shifting fixed commitments) and `Anytime Tomorrow` (`↑`/`↓` priority reorder + 1-click `Time` anchor).
   - **Right sidebar (`Planning Inbox`)**: `Unfinished Today` (evening triage: Move or Skip so unfinished items don't auto-pollute Tomorrow), `Todo Backlog`, `Upcoming Routines (+2..4d)` with 1-click `Pull`, and `Tomorrow's Routine Groups`.

3. **Calendar (`/calendar`) — Multi-Week / Month Overview**:
   - Month & Week grids + `DayAgendaSheet` using the exact same 3 plan item types (`Activity Block`, `Activity Todo`, `Event`) and unified terminology (`Duration (min)`, `Start time (opt.)`) as Tomorrow.

4. **Statistics (`/stats`) — Retrospective Analytics**:
   - Uses real local calendar days (never overnight day-cycle) with `DateRangePicker`, wall-clock vs multitasked raw time, category breakdown, focus distribution, sleep trend, and consistency heatmap.

5. **Management & Detail Subpages**:
   - `/activities`, `/activities/[id]`, `/activities/[id]/todos/[todoId]`
   - `/routines`, `/routines/[id]`
   - `/goals`, `/categories` (Categories with icon + stats color; Context Tags with editable colors).

---

## 3. Authentication & Multi-Tenant Security

- **Passwords (`src/lib/server/auth/password.ts`)**: Salted `node:crypto` `scrypt` verified with constant-time `timingSafeEqual`.
- **Sessions (`src/lib/server/auth/session.ts`)**: Stateful PostgreSQL sessions (`tt_session` `HttpOnly`, `SameSite=Lax` cookie; SHA-256 hash stored in DB; 30-day sliding expiry).
- **Central guard (`src/hooks.server.ts`)**: `sequence(handleParaglide, handleAuth)` protects `(app)` routes (`303` -> `/login`) and `/api/*` (`401 JSON`).
- **Anti-IDOR Invariant**: Every service function takes `userId: string` first, scopes all `SELECT`/`UPDATE`/`DELETE` queries by `eq(table.userId, userId)`, and verifies ownership of every referenced foreign key (`categoryId`, `activityId`, `planItemId`, `todoId`). Never trust client-supplied `userId` or `Referer`.

---

## 4. Adding a New Feature Module (Checklist)

1. Define Zod input schemas in `src/lib/schemas/<feature>.ts`.
2. Put pure calculations in `src/lib/domain/` and add unit tests in `tests/domain/`.
3. Implement `userId`-scoped Drizzle queries/mutations in `src/lib/server/services/<feature>.service.ts`.
4. Add UI strings to `messages/en.json` and run `bun run i18n:compile`.
5. Build reusable components in `src/lib/components/<feature>/` (or `shared/` if reused across 2+ pages) and wire them in a thin `+page.svelte` + `+page.server.ts`.
6. Register navigation in `AppSidebar.svelte` and breadcrumbs in `TopHeader.svelte`.
