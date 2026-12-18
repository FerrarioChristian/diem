# LLM-Friendly Documentation System (`llm.md`)

This document explains **why** TimeTrack's documentation is structured the way it is, **how** both humans and AI coding agents use it, and **how to maintain it** over time without letting it rot.

---

## 1. Design Philosophy: Hub-and-Spoke (Progressive Disclosure)

Modern AI coding agents (Antigravity, Claude Code, Codex, Cursor, Gemini CLI) work best when context is **high-signal, structured, and loaded on demand** rather than dumped into one giant 2,000-line file.

We follow the **Hub-and-Spoke** pattern:

```text
AGENTS.md                  <-- The Hub (auto-read by agents, <100 lines)
└── docs/                  <-- The Spokes (loaded on demand by topic)
    ├── architecture.md    <-- Layers, routes, auth, security invariants
    ├── database.md        <-- Drizzle schema, constraints, migrations, Docker
    ├── ui.md              <-- shadcn-svelte, Svelte 5 Runes, Tailwind v4, LayerChart
    ├── internationalization.md <-- Paraglide JS workflow & adding locales
    ├── domain-and-testing.md <-- Pure domain algorithms, timezones, bun test
    ├── ai-integration.md  <-- In-app System 1 Decision Models (Form Assist), System 2 Assistant, BYOK settings
    ├── mcp-eval.md        <-- Isolated MCP agent eval harness (`eval/`), profiles, local LLM runner
    └── llm.md             <-- This meta-guide
```

### Why this works well for LLMs

1. **Automatic discovery (`AGENTS.md`)**: Most coding agents automatically read `AGENTS.md` at repository root on session start. Keeping it concise ensures it fits comfortably in context without crowding out code.
2. **Task-based routing**: The Documentation Map table in `AGENTS.md` tells an agent _exactly_ which `docs/*.md` file to read before touching a subsystem (e.g. read `docs/database.md` before editing `schema.ts`).
3. **Invariants over prose**: LLMs make fewer mistakes when given explicit **rules, file paths, exact CLI commands, and known pitfalls** (e.g. "`#lib/*` instead of `$lib/*`", "lazy DB init for Docker builds") rather than long narrative explanations.
4. **Zero stale code duplication**: Docs describe _where_ things live, _why_ they are designed that way, and _what contracts must hold_ — instead of pasting large code blocks that silently drift out of sync.

---

## 2. How to Use This Wiki

### For Humans

- Start with `README.md` for quick installation and Docker self-hosting.
- Open `docs/<topic>.md` whenever you return to the project after a few weeks and want to remember how a subsystem works (e.g. how to add a new language in `docs/internationalization.md` or how to run a migration in `docs/database.md`).

### For AI Agents

1. Read `AGENTS.md` first (usually automatic).
2. Identify the subsystem(s) touched by the user's request and read the matching `docs/*.md` file(s).
3. Follow the invariants and verification commands (`bun test`, `bun run check`, `bun run lint`, `bun run build`).
4. Before concluding a task that changes architecture, schema, tooling, or conventions, update the corresponding `docs/*.md` file (see Section 3).

---

## 3. Maintenance Protocol (Preventing Doc Drift)

Documentation loses value the moment it disagrees with the codebase. Follow this **Change -> Doc Update** mapping:

| When you change...                                                                   | Update...                                         |
| ------------------------------------------------------------------------------------ | ------------------------------------------------- |
| Drizzle tables, enums, indexes, `compose.yaml`, `Dockerfile`, or `seed.ts`           | `docs/database.md`                                |
| Route groups, hooks, auth cookies/hashing, or service layer conventions              | `docs/architecture.md`                            |
| `shadcn-svelte` components, Tailwind tokens, Sidebar, global stores, or charts       | `docs/ui.md`                                      |
| Paraglide settings, new locale (`messages/it.json`), or message conventions          | `docs/internationalization.md`                    |
| Recurrence rules, calendar projection, heatmap, midnight-splitting, or test commands | `docs/domain-and-testing.md`                      |
| In-app AI Assistant, Decision Model Port/Adapter, Form Assist, or AI BYOK settings   | `docs/ai-integration.md`                          |
| `eval/` harness, eval profiles/cases, isolated eval DB, or local LLM runner setup    | `docs/mcp-eval.md`                                |
| New npm/bun scripts, global invariants, or adding a brand-new `docs/*.md` file       | `AGENTS.md` (and `docs/llm.md` if adding a spoke) |

### Rules for Writing / Editing Docs

- **Keep each doc focused and scannable** (ideally 80–200 lines): use headings, bullet lists, and compact tables.
- **Reference real, exact file paths** (e.g. `src/lib/server/db/schema.ts`, not "the schema file").
- **Document "why" and "gotchas"**: if a bug or framework quirk bit you once (like `server_only_import` or Vite build needing lazy DB init), record a 2-line pitfall note so no human or agent hits it again.
- **Verify commands actually exist** in `package.json` before documenting them.
- **Keep docs in English**: matches the codebase identifiers and maximizes compatibility across all LLM providers and tools.
