# TimeTrack TS — Agent & Developer Guide

> **Start here.** This file is the compact entrypoint for AI coding agents and developers.
> Follow the **Documentation Map** below to read only the guide(s) relevant to your task.

## Project Summary

TimeTrack is a multi-user personal productivity web app unifying live time tracking, Pomodoro blocks, weekly/monthly goals, cyclic routines (with dual-mode Session Runner & GitHub-style Consistency Heatmap), a real-time Today command center, an evening Tomorrow planner (with overnight day-cycle support), and a Month/Week calendar.

- **Runtime & Package Manager**: Bun (`bun`, `bunx`, `bun test`)
- **Framework**: SvelteKit 3 + Svelte 5 (**Runes mode enforced** via `vite.config.ts`)
- **Imports**: Node subpath alias `#lib/*` -> `./src/lib/*` (configured in `package.json`, **not** `$lib/*`)
- **Styling & UI**: Tailwind CSS v4 (CSS-first in `src/routes/layout.css`) + `shadcn-svelte` v1 (`src/lib/components/ui/`) + `@lucide/svelte` + `layerchart`
- **Database**: PostgreSQL 17 + Drizzle ORM (`src/lib/server/db/schema.ts`)
- **i18n**: Paraglide JS (`messages/en.json` -> compiled into `src/lib/paraglide/`)
- **Validation**: Zod (`src/lib/schemas/`)

## Essential Commands

```bash
bun run check        # Compile Paraglide i18n + svelte-kit sync + svelte-check (strict TS)
bun run lint         # Prettier format check + ESLint (Svelte 5 + TypeScript)
bun run format       # Auto-format all project files with Prettier
bun test             # Run unit test suite (tests/domain/*.test.ts)
bun run build        # Full production build (SSR + Client + @sveltejs/adapter-node)
bun run db:generate  # Generate Drizzle SQL migration from schema.ts
bun run db:migrate   # Apply pending SQL migrations
bun run db:seed      # Seed idempotent demo workspace (demo / demo1234)
```

## Non-Negotiable Invariants

1. **Multi-tenant ownership everywhere**: Every query and mutation in `src/lib/server/services/` MUST scope by `userId` (`eq(table.userId, userId)`) and verify ownership of any referenced foreign key (`categoryId`, `activityId`).
2. **Server/client boundary**: Never import runtime values from `#lib/server/*` inside `.svelte` or client modules (Vite's `server_only_import` guard will fail the build). Shared pure domain code belongs in `src/lib/domain/` or `src/lib/utils/`.
3. **Svelte 5 Runes only**: Use `$state`, `$derived` (including writable `$derived` over `$state` + `$effect`), `$props`, `$effect`, and `{#snippet}`. Avoid legacy Svelte 4 syntax (`export let`, `$:`, slots).
4. **No monolithic pages & single source of truth**: Keep `+page.svelte` files as thin orchestrators delegating UI sections and dialogs to focused components under `src/lib/components/<feature>/`. Avoid duplicating concepts across views or menus (e.g., always share row actions between `DropdownMenu` and `ContextMenu` via `ActionMenuItems.svelte`, and reuse `src/lib/server/http/api.ts` / `src/lib/server/db/ownership.ts` in API routes and services).
5. **shadcn-svelte defaults first (`--preset b27GcrRo`)**: Keep `shadcn-svelte` components and `src/routes/layout.css` as close to the official preset defaults (`rhea`, `neutral`, `menuAccent: "subtle"`) as possible. Always use installed primitives and their built-in variants/sizes (`Select`, `Tabs`, `Progress`, `Button` `size="xs"`/`icon-sm`, `AlertDialog.Action` `variant="destructive"`) instead of raw HTML controls or arbitrary overrides (`text-[10px]`/`text-[11px]`, custom heights, shadows, radii, or active menu colors). Customize only when genuinely required for functionality. Add new primitives with `bunx shadcn-svelte@latest add <component>` and do not hand-format `src/lib/components/ui/`.
6. **i18n discipline**: Put all user-facing strings in `messages/en.json` and import via `import * as m from '#lib/paraglide/messages.js'`. Never hardcode untranslated strings in new features.
7. **Timezone-safe calendar dates**: Represent calendar days as `'YYYY-MM-DD'` strings (`src/lib/utils/date.ts`) and instant timestamps as PostgreSQL `timestamptz`. Never use `date.toISOString().slice(0, 10)` on local dates.
8. **Quality gate before finishing**: Run `bun test && bun run check && bun run lint` (and `bun run build` after structural/import changes).
9. **Keep `docs/` in sync (principles, not inventories)**: Whenever you change product flows, entity semantics, UI conventions, or architecture, update the corresponding `docs/*.md` file following [docs/llm.md](docs/llm.md). Document **design rationale, mental models, domain glossary, and reusable patterns** — do **not** bloat `docs/` with raw DB column dumps, migration lists, or inventories easily read from `schema.ts` or code.

## Documentation Map (`docs/`)

Read the relevant topic guide before editing that area:

| Topic                      | File                                                         | When to read                                                                                                |
| -------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| **Architecture & Auth**    | [docs/architecture.md](docs/architecture.md)                 | Adding routes, API endpoints, services, auth/hooks, or understanding `#lib/*` & layer rules                 |
| **Database & Docker**      | [docs/database.md](docs/database.md)                         | Editing Drizzle schema, constraints, migrations, Demo Seeder, or Docker self-hosting                        |
| **UI, Theme & Charts**     | [docs/ui.md](docs/ui.md)                                     | Adding `shadcn-svelte` primitives, `rhea` preset defaults, Sidebar, global timers, or LayerChart            |
| **Internationalization**   | [docs/internationalization.md](docs/internationalization.md) | Adding/editing UI messages in Paraglide JS or adding a new locale (e.g. `it`)                               |
| **Domain Logic & Testing** | [docs/domain-and-testing.md](docs/domain-and-testing.md)     | Modifying recurrence rules, day-cycle, planner, calendar projections, heatmap, midnight splitting, or tests |
| **Keyboard Shortcuts**     | [docs/shortcuts.md](docs/shortcuts.md)                       | Linear-style & Vim keyboard shortcuts, `Mod+K` command palette, modal keymaps, and registry philosophy      |
| **AI & Decision Models**   | [docs/ai-integration.md](docs/ai-integration.md)             | In-app System 1 Form Assist (`DecisionProvider` Port/Adapter), System 2 MCP Assistant, and BYOK settings    |
| **MCP Eval Harness**       | [docs/mcp-eval.md](docs/mcp-eval.md)                         | Benchmarking local/cloud LLMs on TimeTrack MCP tools (`eval/`), isolated eval DB, profiles, and cases       |
| **LLM Wiki Guide**         | [docs/llm.md](docs/llm.md)                                   | Understanding how this wiki works, how LLMs navigate it, and how to keep docs in sync with code             |
