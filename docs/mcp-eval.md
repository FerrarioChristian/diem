# MCP Agent Eval Harness (`eval/`)

This guide documents the isolated evaluation harness in `eval/` used to benchmark local and cloud LLMs on TimeTrack's Streamable HTTP MCP server (`mcp/http.ts`).

---

## 1. Design Principles & Isolation Invariants

1. **Zero coupling with production dependencies**: `eval/` owns its own `eval/package.json` and `eval/bun.lock` (`ai`, `@ai-sdk/mcp`, `@ai-sdk/openai-compatible`). Never add eval-only SDKs to the root `package.json`.
2. **Ephemeral isolated database (`*_eval` guard)**: Eval runs against a dedicated RAM-backed (`tmpfs`) PostgreSQL 17 container (`eval/compose.eval.yaml`, port `127.0.0.1:5439`, DB `timetrack_eval`). `eval/scripts/setup-eval-db.ts` refuses to reset any database whose name does not end in `_eval`, protecting the dev database (`5433`).
3. **Dedicated MCP HTTP instance**: `eval/scripts/start-eval-mcp.ts` launches `mcp/http.ts` on `127.0.0.1:3002/mcp` against `timetrack_eval`. It never shares state with the dev MCP instance (`3001`).
4. **Scope-accurate tool visibility**: `db:reset` provisions three `@demo` Personal Access Tokens (`EVAL_TOKEN_READ`, `EVAL_TOKEN_TIMER`, `EVAL_TOKEN_FULL`) written to `eval/.env.eval` (gitignored). Because `createTimeTrackMcpServer` registers tools by token scope, each profile sees only the exact tool subset allowed by its scope (4, 6, or 8 tools), with optional client-side whitelisting via `allowedTools`.
5. **Deterministic grading & anti-hallucination telemetry**:
   - Before running cases, `eval/src/mcp-helpers.ts` snapshots real `@demo` entity UUIDs via MCP (`fetchDemoWorldSnapshot`).
   - `detectHallucinatedUuids` flags any UUID passed into write tools (`start_timer`, `stop_timer`, `plan_tomorrow_item`, `reschedule_item`) that did not appear in a prior read tool result.
   - `cleanupActiveTimers` resets active sessions/routines between cases so timer tests never leak state.

---

## 2. Architecture & File Map

```text
eval/
├── compose.eval.yaml             # Ephemeral Postgres 17 (tmpfs) on 127.0.0.1:5439
├── package.json                  # Isolated AI SDK + MCP client dependencies
├── .env.eval.example             # Template for DB, MCP, LLM URL, and scoped tokens
├── scripts/
│   ├── setup-eval-db.ts          # Drops/migrates/seeds timetrack_eval + mints 3 @demo PATs
│   └── start-eval-mcp.ts         # Runs mcp/http.ts on :3002 against timetrack_eval
└── src/
    ├── env.ts                    # Typed loader for eval/.env.eval + process.env overrides
    ├── profiles.ts               # Agent profiles (scope, systemPrompt, temperature, enableThinking)
    ├── cases.ts                  # Deterministic @demo eval cases (read, timer, plan, safety)
    ├── mcp-helpers.ts            # Streamable HTTP client, world snapshot, UUID hallucination check
    ├── report.ts                 # Terminal matrix summary + JSON & standalone HTML dashboard
    ├── run.ts                    # CLI matrix runner (Models x Profiles x Cases)
    └── chat.ts                   # Interactive CLI REPL for manual profile debugging
```

Generated reports are written to `eval/results/<timestamp>.{json,html}` (gitignored in `.gitignore` and `.prettierignore`).

---

## 3. Essential Commands (run from `eval/`)

```bash
bun run db:up                     # Start ephemeral Postgres 17 on 127.0.0.1:5439
bun run db:reset                  # Wipe *_eval DB, migrate, seed @demo, mint 3 scoped tokens
bun run mcp:start                 # Start isolated Streamable HTTP MCP on 127.0.0.1:3002/mcp
bun run eval                      # Run default matrix (full-concise,full-strict)
bun run eval -- --models qwen3-8b,qwen3-4b --profiles full-fast,full-strict
bun run eval -- --tag timer,safety --thinking on
bun run chat -- --profile timer-concise --model qwen3-8b
bun run db:down                   # Tear down eval Postgres container
```

---

## 4. Inference Backends & Known Pitfalls

- **OpenAI-compatible transport**: `eval/src/run.ts` and `eval/src/chat.ts` use `@ai-sdk/openai-compatible`, supporting LAN `llama-server` / `llama-swap` (e.g. `http://192.168.0.3:8080/v1`), Ollama, LM Studio, or Gemini's OpenAI-compatible endpoint via `LLM_BASE_URL` and `LLM_API_KEY`.
- **Qwen3 thinking mode**: `llama-server --jinja` enables Qwen3 thinking (`reasoning_content`) by default. Pass `--thinking off` (or set `enableThinking: false` on a profile, e.g. `full-fast`) to inject `chat_template_kwargs: { enable_thinking: false }` via `transformRequestBody`. Empirically, disabling thinking reduces latency significantly but increases placeholder UUID hallucinations (`00000000-...`) on multi-step write tasks — always benchmark both modes when calibrating `System 1 -> System 2` routing.
- **Models without standard `tool_calls` parsers**: Checkpoints such as `functiongemma-270m-it` emit custom control tokens (`<start_function_call>`) that `llama.cpp --jinja` does not currently parse into OpenAI `tool_calls`; verify `/v1/chat/completions` returns structured `tool_calls` before adding a model to the matrix.
- **Composite planner IDs vs raw UUIDs**: `tomorrow.service.ts` prefixes planner item IDs (`todo:<uuid>`). `fetchDemoWorldSnapshot` strips these prefixes when indexing expected UUIDs so graders always compare against raw UUIDs expected by `reschedule_item`.
