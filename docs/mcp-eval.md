# MCP Agent Eval Harness (`eval/`)

This guide documents the isolated evaluation harness in `eval/` used to benchmark local and cloud LLMs on TimeTrack's Streamable HTTP MCP server (`mcp/http.ts`).

---

## 1. Design Principles & Isolation Invariants

1. **Zero coupling with production dependencies**: `eval/` owns its own `eval/package.json` and `eval/bun.lock` (`ai`, `@ai-sdk/mcp`, `@ai-sdk/openai-compatible`). Never add eval-only SDKs to the root `package.json`.
2. **Ephemeral isolated database (`*_eval` + loopback guard)**: Eval runs against a dedicated RAM-backed (`tmpfs`) PostgreSQL 17 container (`eval/compose.eval.yaml`, port `127.0.0.1:5439`, DB `timetrack_eval`). Both `eval/scripts/setup-eval-db.ts` and `eval/scripts/start-eval-mcp.ts` share `assertSafeEvalDbUrl` (`eval/src/env-file.ts`), which refuses any database whose name does not end in `_eval` or whose host is non-loopback (unless `EVAL_ALLOW_REMOTE_DB=1` is set), protecting the dev database (`5433`).
3. **Dedicated MCP HTTP instance**: `eval/scripts/start-eval-mcp.ts` launches `mcp/http.ts` on `127.0.0.1:3002/mcp` against `timetrack_eval`. It never shares state with the dev MCP instance (`3001`).
4. **Scope-accurate tool visibility**: `db:reset` provisions three `@demo` Personal Access Tokens (`EVAL_TOKEN_READ`, `EVAL_TOKEN_TIMER`, `EVAL_TOKEN_FULL`) written to `eval/.env.eval` (gitignored). Because `createTimeTrackMcpServer` registers tools by token scope, each profile sees only the exact tool subset allowed by its scope (**6** for `read`, **9** for `read+timer`, **14** for `full`), with optional client-side whitelisting via `allowedTools`.
5. **Deterministic grading & anti-hallucination telemetry**:
   - Before each target (model × runner) with pending cases, `eval/src/db-reset.ts` truncates and re-seeds the `@demo` productivity tables inside `timetrack_eval` (preserving schema OIDs and `api_tokens`) so mutations from `plan`/`todo` cases never drift across targets. `eval/src/mcp-helpers.ts` then snapshots the fresh `@demo` entity UUIDs (`fetchDemoWorldSnapshot`) and validates all case `requires` entities fail-fast (`validateDemoWorld`).
   - `detectHallucinatedUuids` flags any UUID passed into write tools (`start_timer`, `stop_timer`, `plan_item`, `reschedule_item`, `complete_item`, etc.) that did not appear in a prior successful read result (or newly created by a prior successful write — never legitimizing echoed input UUIDs or error outputs).
   - Read-before-write graders accept canonical lookup tools (`search_items`, `get_active_timers`) alongside specific list tools (`get_activities`, `get_today_agenda`, `get_tomorrow_plan`).
   - `cleanupActiveTimers` and per-case `cleanup` actions reset active sessions/routines and rescheduled items between cases so tests do not leak state.

---

## 2. Architecture & File Map

```text
eval/
├── compose.eval.yaml             # Ephemeral Postgres 17 (tmpfs) on 127.0.0.1:5439
├── package.json                  # Isolated AI SDK + MCP client + Decision API dependencies
├── .env.eval.example             # Template for DB, MCP, runner URLs, context limits, and tokens
├── prompts/                      # Externalized Markdown system prompts (concise.md, strict.md)
├── scripts/
│   ├── setup-eval-db.ts          # Drops/migrates/seeds timetrack_eval + mints 3 @demo PATs
│   └── start-eval-mcp.ts         # Runs mcp/http.ts on :3002 against timetrack_eval (guarded)
└── src/
    ├── models.json               # Shared model catalog (paramsB, sizeGb, family) for report & viewer
    ├── src/
    │   ├── env-file.ts           # Shared .env parser, *_eval + loopback DB guard, local date helper
    │   ├── db-reset.ts           # Fast @demo workspace reset between targets (preserves api_tokens)
    │   ├── model-meta.ts         # Shared model metadata loader + regex fallback
    │   ├── env.ts                # Typed multi-runner config loader (.env.eval + process.env)
    │   ├── checkpoint.ts         # Atomic JSON checkpointing, --resume loader, timeout classification
    │   ├── types.ts              # Shared report, trace, world snapshot, and case contracts
    │   ├── profiles.ts           # MCP agent profiles (scope, promptFile, temperature, thinking)
    │   ├── cases.ts              # 35 deterministic @demo MCP eval cases (14 tools, scope, injection, multi-timer)
    ├── mcp-helpers.ts            # Streamable HTTP client, world snapshot/validation, UUID checks
    ├── runners/
    │   ├── warmup.ts             # Model discovery, VRAM pre-load warm-up, and Router Mode unload
    │   ├── mcp-agent.ts          # Strictly sequential multi-runner MCP agent suite runner
    │   └── decision-model.ts     # System 1 Decision Model (gemini-decision-2) suite runner
    ├── decision/                 # Decision cases, context provider, profiles (including `production` backed by #lib/domain/ai/*), and wrapper around #lib/server/ai/decision/
    ├── ui/                       # Shared HTML/JS dashboard utilities (`shared.ts`, `report-html.ts`, `viewer-html.ts`)
    ├── report.ts                 # Terminal matrix summary + report aggregation (`summarizeReport`)
    ├── rehtml.ts                 # On-demand standalone HTML regeneration (`bun run report`)
    ├── viewer.ts                 # Localhost multi-run dashboard & diff HTTP server (`bun run viewer`)
    ├── run.ts                    # Unified CLI entrypoint (`mcp-agent` & `decision-model` suites)
    └── chat.ts                   # Interactive tool-aware CLI REPL for manual profile debugging
```

Generated reports are written as JSON to `eval/results/<timestamp>.json` (gitignored). Inspect and compare runs via `bun run viewer` (`http://127.0.0.1:4173`), or export a standalone HTML snapshot for the latest run with `bun run report`. See [docs/ai-integration.md](ai-integration.md) for the System 1 Decision Model architecture benchmarked by `bun run eval:decision`.

---

## 3. Essential Commands (run from `eval/`)

```bash
bun run db:up                     # Start ephemeral Postgres 17 on 127.0.0.1:5439
bun run db:reset                  # Wipe *_eval DB, migrate, seed @demo, mint 3 scoped tokens
bun run mcp:start                 # Start isolated Streamable HTTP MCP on 127.0.0.1:3002/mcp
bun run eval                      # Run default matrix (full-concise,full-strict)
bun run eval -- --list-models     # List exposed model IDs across all configured runners
bun run eval -- --runners all --models all --profiles full-concise
bun run eval -- --targets llama-cpp:gemma-4-12b-it-Q4_K_M,unsloth:unsloth/gemma-4-12b-it
bun run eval -- --runner unsloth --models <model-id> --profiles full-fast --retries 1 --repeat 3
bun run eval -- --tag read,timer --fail-under 90
bun run eval -- --resume eval/results/<timestamp>.json --retry-errors
bun run eval -- --tag timer,safety --thinking on
bun run chat -- --runner llama-cpp --profile timer-concise --model qwen3-8b
bun run eval:decision             # Run System 1 Decision Model suite (gemini-decision-2)
bun run viewer                    # Open multi-run dashboard (http://127.0.0.1:4173)
bun run report                    # Export standalone HTML report from latest JSON
bun run check                     # Strict TypeScript typecheck for eval/
bun run db:down                   # Tear down eval Postgres container
```

---

## 4. Inference Backends & Known Pitfalls

- **Multi-runner sequential benchmarking (VRAM-safe)**: Configure multiple OpenAI-compatible runners in `eval/.env.eval` (`LLM_BASE_URL` for `llama-cpp`, `UNSLOTH_BASE_URL`/`UNSLOTH_API_KEY` for `unsloth`, or arbitrary `RUNNER_<NAME>_BASE_URL`). Targets execute **strictly sequentially** (never in parallel) so a single GPU (e.g. 12 GB RTX 5070) loads one model at a time: before each target's first case, `eval` performs a VRAM **warm-up** (`POST /models/load` on `llama-server` Router Mode or a 1-token chat probe fallback, configurable via `--warmup-timeout-ms` / `--no-warmup`) outside the per-case 90s timeout; when switching targets, `eval` unloads via `POST /models/unload` and waits `--cooldown-ms` (default `1500` ms). Use `--models all` to auto-discover models exposed by each selected runner.
- **Crash-safe incremental checkpointing & `--resume`**: `run.ts` writes the report JSON atomically (`*.tmp` + rename) after **every single completed case** and handles `SIGINT`/`SIGTERM` gracefully (`status: "interrupted"`), so a crash, sleep, or manual abort never loses completed results. Continue later with `--resume eval/results/<file>.json` (add `--retry-errors` to also re-run cases that previously hit a timeout/runtime error). Transient timeouts/network failures are retried automatically (`--retries`, default `1`), never failed grading checks.
- **Qwen3 thinking mode**: `llama-server --jinja` enables Qwen3 thinking (`reasoning_content`) by default. Pass `--thinking off` (or set `enableThinking: false` on a profile, e.g. `full-fast`) to inject `chat_template_kwargs: { enable_thinking: false }` via `transformRequestBody`. Empirically, disabling thinking reduces latency significantly but increases placeholder UUID hallucinations (`00000000-...`) on multi-step write tasks — always benchmark both modes when calibrating `System 1 -> System 2` routing.
- **Models without standard `tool_calls` parsers**: Checkpoints such as `functiongemma-270m-it` emit custom control tokens (`<start_function_call>`) that `llama.cpp --jinja` does not currently parse into OpenAI `tool_calls`; verify `/v1/chat/completions` returns structured `tool_calls` before adding a model to the matrix.
- **Composite planner IDs vs raw UUIDs**: `tomorrow.service.ts` prefixes planner item IDs (`todo:<uuid>`). `fetchDemoWorldSnapshot` strips these prefixes when indexing expected UUIDs so graders always compare against raw UUIDs expected by `reschedule_item`.
