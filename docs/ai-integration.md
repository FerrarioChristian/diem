# In-App AI Architecture (System 1 & System 2)

This guide documents the architecture, invariants, and extension patterns for TimeTrack's in-app AI features: **System 1 Decision Models** (fast, single-pass structured classification) and **System 2 Generative Assistant** (multi-step tool calling over MCP).

---

## 1. Core Mental Model: Right-Sized Intelligence

TimeTrack separates AI features into two distinct tiers so slow generative models are never invoked for simple classification tasks:

| Tier                    | Engine                                                                         | Latency     | Output                                       | Use Cases                                                                                                    |
| :---------------------- | :----------------------------------------------------------------------------- | :---------- | :------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| **System 1 (Decision)** | `gemini-decision-2` via `@google/genai` (`ai.decisions.create`)                | ~150–350 ms | Calibrated probabilities (`0 output tokens`) | Form Assist (category, focus level, estimated duration); `Cmd+K` Intent Router (`start_timer`, `stop_timer`) |
| **System 2 (Agent)**    | OpenAI-compatible LLM (local `llama.cpp` or hosted BYOK) + Streamable HTTP MCP | ~2–4 s      | Streaming text + multi-step MCP tool calls   | Open-ended questions, multi-step planning, rescheduling, ambiguous commands                                  |

---

## 2. System 1 — Form Assist (Port & Adapter Architecture)

Form Assist pre-fills structured fields (`categoryId`, `focusLevel`, `estimatedMinutes`) in creation dialogs on explicit user click (**never** auto-triggered on keystroke/blur to protect usage-billed BYOK keys).

### Package & Layer Separation (Single Responsibility)

All AI modules follow a symmetrical package layout across domain, client, and server infrastructure:

```text
src/lib/
├─ domain/ai/                       # Pure domain logic (zero DB/network, 100% unit-tested)
│   ├─ decision-types.ts            # Shared vendor-agnostic Decision Model primitives
│   ├─ form-assist.ts               # Form Assist question builder & mapper
│   ├─ intent-router.ts             # Intent Router builder, duration parser & safety gates
│   └─ url-guard.ts                 # SSRF / endpoint URL validation
├─ client/ai/                       # Browser API clients & command executor
│   ├─ form-assist.ts               # POST /api/ai/suggest-fields
│   ├─ intent-router.ts             # POST /api/ai/route-command (fail-open timeout)
│   └─ execute-command.ts           # Maps routed actions to native timerFlow / routine API
└─ server/
    ├─ ai/
    │   ├─ decision/
    │   │   ├─ config.ts            # Credential resolution (BYOK -> optional server default)
    │   │   ├─ provider.ts          # Vendor-agnostic Port (`DecisionProvider`) + Factory
    │   │   └─ gemini.adapter.ts    # Only file in `src/` importing `@google/genai`
    │   ├─ telemetry/
    │   │   ├─ types.ts             # Unified AiTraceEvent union (W3C traceId/spanId) + AiTraceSink Port
    │   │   ├─ format.ts            # Human-readable label resolution & console formatter
    │   │   ├─ console.sink.ts      # Concise server terminal trace output
    │   │   ├─ jsonl.sink.ts        # Append-only .logs/ai-traces.jsonl writer
    │   │   ├─ otel.sink.ts         # OpenTelemetry OTLP/HTTP JSON sink (Arize Phoenix / Jaeger)
    │   │   └─ index.ts             # Fail-safe dispatcher & env sink resolver
    │   └─ sanitize-error.ts        # Upstream secret redaction
    └─ services/
        ├─ form-assist.service.ts   # System 1 Form Assist orchestrator
        ├─ intent-router.service.ts # System 1 Intent Router orchestrator (stateless)
        ├─ ai-agent.service.ts      # System 2 streaming LLM + HTTP MCP
        └─ ai-settings.service.ts   # Encrypted DB settings CRUD
```

### Design Rationale & Conventions

1. **Vendor isolation (Port & Adapter)**: Application services depend only on `DecisionProvider` (`src/lib/server/ai/decision/provider.ts`) and shared config resolution (`src/lib/server/ai/decision/config.ts`). Swapping or adding another decision backend requires implementing one new adapter and registering it in `createDecisionProvider`.
2. **Dynamic closed-set options (no MCP loop needed)**: Instead of giving a Decision Model autonomous tools, System 1 services query the user's real entities (`eq(table.userId, userId)`) beforehand and inject them as `choice` criteria — making hallucinated IDs structurally impossible.
3. **Question types**:
   - `category` / `intent` / `target_entity`: `choice` over closed sets plus an explicit `none` / `escalate_to_llm` fallback (required because `choice` probabilities always sum to `1.0`).
   - `focus_level` & `estimated_minutes`: ordered `score` rubrics (`LOW/MEDIUM/HIGH` and target-specific duration buckets) rather than unordered `choice`, preserving ordinal distance between adjacent levels.
   - `is_ambiguous` (Intent Router only): `noul` binary safety gate preventing unwanted actions on vague or multi-step prompts.
4. **Always pick top-scoring option on mandatory form fields**: For form creation dialogs, the user must choose values anyway; omitting a strict abstention gate keeps `form-assist.ts` simple and saves clicks whenever the suggestion is right without adding clicks when overridden.
5. **Extending Form Assist to a new form**:
   1. Add the new `FormAssistTarget` and duration rubric in `src/lib/domain/ai/form-assist.ts` and `aiSuggestFieldsRequestSchema` in `src/lib/schemas/ai.ts`.
   2. Drop `<FormAssistButton target="..." title={...} onApply={...} />` (`src/lib/components/shared/FormAssistButton.svelte`) into the dialog and map the returned fields to local `$state`.

---

## 3. System 1 → System 2 Confidence-Gated Intent Router (`Cmd+K`)

Natural-language commands submitted from `Cmd+K` (`CommandPalette.svelte` → `aiAssistant.submitCommandFromPalette`) pass through a fast System 1 router (`POST /api/ai/route-command`) before invoking the streaming System 2 LLM.

### Core Architectural Pattern: Server Decides, Client Executes

- **Pure classification on the server**: `intent-router.service.ts` loads a lightweight `userId`-scoped workspace snapshot (active activities, routines, today's uncompleted plan items, running timers), evaluates 4 parallel Decision Model questions (`intent`, `target_entity`, `timer_mode`, `is_ambiguous`), applies the pure confidence + ambiguity gate (`src/lib/domain/ai/intent-router.ts`), and returns `{ outcome: 'execute', action }` or `{ outcome: 'escalate', reason }` with **zero DB mutations**.
- **Native execution on the client**: `src/lib/client/ai/execute-command.ts` executes validated actions through TimeTrack's existing UI flows (`timerFlow` and `/api/routine-timers/[routineId]`):
  - **`start_timer`** automatically honors the **Focus Matrix** (`FocusConflictDialog`) and supports deterministic Pomodoro duration parsing (e.g., `"30 minuti"`, `"1h 15m"`) and routine countdown mode.
  - **`stop_timer`** opens the native `StopSessionWrapUpDialog` for activities/plan items, pauses running routine timers non-destructively, and supports disambiguating multiple concurrent timers when the user names one explicitly.
  - **Zero MCP/PAT dependency**: System 1 commands work even when the standalone MCP server is offline or no PAT is configured.
  - **One-click recovery**: Every System 1 toast includes an **"Ask System 2"** action button to re-run the exact prompt on System 2 if needed.
- **Fail-open escalation**: If no Decision Model API key is configured, if `P(is_ambiguous) >= 0.55`, if calibrated confidence is below `0.75`, if the target is missing/already active, or if the upstream provider times out/errors, the router transparently hands off to `aiAssistant.submitPrompt()` (System 2) without blocking the user. Inside `AiAssistantSheet`, follow-up chat messages always go directly to System 2.

---

## 4. System 2 — In-App AI Assistant (`Cmd+K` + Sheet + HTTP MCP)

The generative assistant reuses TimeTrack's standalone Streamable HTTP MCP server (`mcp/http.ts`) rather than duplicating tool handlers inside SvelteKit routes.

- **Client State**: `src/lib/stores/ai-assistant.svelte.ts` manages `AiAssistantSheet` open state, streaming NDJSON events (`tool-call`, `tool-result`, `text-delta`, `done`, `error`), and a hydrated **non-sensitive** view (`UserAiSettingsView`) loaded from PostgreSQL in `(app)/+layout.server.ts`. No API keys or MCP tokens are ever stored in `localStorage` or returned to the browser.
- **Mutation Refresh**: When `done.mutated === true` (any tool in `AI_WRITE_TOOLS` ran), the store calls `invalidateAll()` so Today, Tomorrow, and Active Timer UI stay in sync immediately.
- **Endpoints**:
  - `GET / PATCH /api/ai/settings` (`src/routes/api/ai/settings/+server.ts`): reads the masked settings view and saves per-section updates (`llm`, `mcp`, `decision`) to `user_ai_settings`.
  - `POST /api/ai/chat` (`src/routes/api/ai/chat/+server.ts`): streams NDJSON from `src/lib/server/services/ai-agent.service.ts` using the authenticated user's persisted DB settings.
  - `POST /api/ai/health` (`src/routes/api/ai/health/+server.ts`): checks LLM and/or MCP connectivity (supports unsaved Settings form overrides) and lists scoped tools.
  - `POST /api/ai/decision-health` (`src/routes/api/ai/decision-health/+server.ts`): lightweight 1-question `noul` ping verifying the Decision Model API key and latency.

---

## 5. Settings UI, Encrypted Persistence & Security Model

All AI and MCP configuration lives in **Settings → AI & MCP Tokens** (`src/routes/(app)/settings/+page.svelte`) split into three independent cards:

1. **AI Assistant (LLM)** — `src/lib/components/settings/AiAssistantSettingsCard.svelte` (server default vs custom OpenAI-compatible BYOK toggle).
2. **Decision Model (System 1)** — `src/lib/components/settings/DecisionModelSettingsCard.svelte` (BYOK first; predisposed for an optional server default via `GEMINI_API_KEY`, left empty by default until a hosted/rate-limited tier exists).
3. **MCP Server & API Tokens** — `src/lib/components/settings/McpConnectionPanel.svelte` + PAT generation/revocation/deletion and connection guide dialog.

### Security Invariants

- **Encrypted at rest (AES-256-GCM)**: `user_ai_settings` stores `llm_api_key_enc`, `mcp_token_enc`, and `decision_api_key_enc` encrypted via `src/lib/server/crypto/secrets.ts` (unique 96-bit random IV + 128-bit auth tag, keyed by `AI_SETTINGS_ENCRYPTION_KEY`, which **fails closed** in `NODE_ENV=production`).
- **Write-only secrets**: After saving, the API returns only boolean indicators (`hasApiKey`, `hasToken`) and a non-sensitive `mcpTokenPrefix` — never raw credentials. Execution endpoints (`/api/ai/chat`, `/api/ai/suggest-fields`) load credentials strictly server-side by `locals.user.id`.
- **No server-secret exfiltration**: `resolveAiConfig()` never forwards server-level `AI_API_KEY` or `AI_MCP_TOKEN` to a user-supplied custom URL.
- **SSRF & URL validation**: `src/lib/domain/ai/url-guard.ts` (`validateAiEndpointUrl`) enforces `http:`/`https:`, rejects embedded URL credentials (`user:pass@host`), and blocks cloud metadata / link-local endpoints (`169.254.0.0/16`, `metadata.google.internal`, `fe80::/10`, `0.0.0.0`) while permitting `localhost` and private LAN hosts for self-hosted `llama.cpp` / local MCP.
- **Upstream error sanitization**: `src/lib/server/ai/sanitize-error.ts` redacts Bearer tokens, PATs, and API keys before returning upstream errors to the client.

---

## 6. Server-Side AI Observability (`src/lib/server/ai/telemetry/`)

Every System 1 (`decision.intent_router`, `decision.form_assist`) and System 2 (`llm.chat`) call emits a structured `AiTraceEvent` through the `AiTraceSink` Port (`recordAiTrace`):

- **Zero DB bloat & fail-safe**: Traces stay strictly server-side (never returned to the browser or stored in PostgreSQL) and sink failures are isolated so logging can never break user requests. Secrets (API keys, PATs) are never included; errors pass through `sanitizeUpstreamError`.
- **Full Decision probability visibility**: `GeminiDecisionAdapter` preserves the full calibrated `scores` distribution per question, and `buildAnswerTraces` resolves opaque entity IDs (`activity:<uuid>`, category UUIDs) to real workspace names for immediate escalation analysis.
- **End-to-end W3C Distributed Tracing (`System 1 → System 2 → MCP Tools`)**: `route-command` generates W3C 32-hex `traceId` + 16-hex `spanId` and returns them to the client; on escalation, `aiAssistant.submitPrompt()` forwards both into `POST /api/ai/chat`, linking `system1.intent_router`, `system2.llm_chat`, and every nested `mcp.tool.*` child span into a single waterfall trace.
- **Built-in Sinks (`console`, `file`, `otel`)**: Controlled via `AI_TRACE_SINKS` (`console,file` by default in dev, automatically adding `otel` when `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` is set; `off` in production unless opted in). `OtelTraceSink` exports standard **OTLP/HTTP JSON** with OpenInference/GenAI semantic attributes directly to **Arize Phoenix** (`bun run telemetry:start` → `http://127.0.0.1:6006`, defined in `compose.telemetry.yaml`) or any OTLP collector (Jaeger, Grafana Tempo, Datadog).
- **CLI Inspector**: Run `bun run ai:traces` (flags: `--last N`, `--kind router|form|chat`, `--only escalations|errors`, `--full`) to inspect recent System 1 probability distributions and System 2 MCP tool chains directly in the terminal.

---

## 7. Standalone MCP Server & Production Deployment

The standalone MCP server (`mcp/server.ts` for stdio, `mcp/http.ts` for Streamable HTTP) is packaged into the production `Dockerfile` image and exposed as an optional `mcp` profile in `compose.prod.yaml` (`docker compose -f compose.prod.yaml --profile mcp up -d`).

### Configuration Reference

| Variable                 | Default                     | Purpose                                                                                                                                                    |
| :----------------------- | :-------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TIMETRACK_TOKEN`        | —                           | Personal Access Token for stdio mode (`bun run mcp`). Generate via Settings or `bun mcp/scripts/create-demo-token.ts --expires-days 90`.                   |
| `MCP_HOST` / `MCP_PORT`  | `127.0.0.1` / `3001`        | Bind address and port for Streamable HTTP (`bun run mcp:http`).                                                                                            |
| `MCP_ALLOWED_HOSTS`      | `localhost,127.0.0.1,[::1]` | DNS-rebinding `Host` header allowlist (comma-separated).                                                                                                   |
| `MCP_ALLOWED_ORIGINS`    | Localhost origins           | `Origin` header allowlist (comma-separated).                                                                                                               |
| `MCP_RATE_LIMIT_RPM`     | `180`                       | Per-token requests/minute token bucket (`0` disables, used automatically by `eval`).                                                                       |
| `MCP_REQUEST_TIMEOUT_MS` | `30000`                     | Per-request execution timeout before returning `504 Gateway Timeout`.                                                                                      |
| `MCP_AUDIT_LOG`          | `.logs/mcp-audit.jsonl`     | Append-only JSONL audit log for `/mcp` calls (`off` to disable; records only method, tool name, arg keys, and SHA-256 digest — never raw notes or tokens). |

### Reverse Proxy & TLS Pattern

Never expose `MCP_HOST=0.0.0.0` directly to the internet (PATs travel in `Authorization: Bearer` headers). Keep the container port bound to loopback (`127.0.0.1:3001:3001`) behind a TLS reverse proxy (Caddy/Traefik) that forwards the public `Host` header and configure `MCP_ALLOWED_HOSTS=mcp.example.com` and `MCP_ALLOWED_ORIGINS=https://mcp.example.com`:

```caddyfile
mcp.example.com {
    reverse_proxy 127.0.0.1:3001
}
```

---

## 8. Known Pitfalls & Gotchas

- **`chat_template_kwargs.enable_thinking`**: Local `llama.cpp` endpoints accept `enable_thinking: false`, whereas hosted OpenAI-compatible APIs reject unknown top-level keys. Always guard with `shouldSendThinkingKwargs(baseUrl)` (`src/lib/schemas/ai.ts`), which only enables it for `localhost` and private LAN hosts.
- **Decisions API `apiVersion`**: `@google/genai` requires `httpOptions: { apiVersion: 'v1beta' }` when calling `client.decisions.create(...)`.
- **Vite dev `.env` loading**: `vite.config.ts` calls Vite's `loadEnv(mode, process.cwd(), '')` into `process.env` so server services using `process.env` work identically under both `bun` and `node` in dev mode.
- **Password manager autofill**: API key inputs in Settings cards include `autocomplete="new-password"`, `data-1p-ignore="true"`, and `data-lpignore="true"` so browser password managers do not overwrite keys with login passwords.
