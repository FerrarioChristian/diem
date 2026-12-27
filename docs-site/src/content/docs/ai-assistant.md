---
title: AI Assistant & Form Assist
description: System 1 Form Assist and Mod+K Intent Router (gemini-decision-2), System 2 streaming assistant over HTTP MCP, W3C OTLP observability, and AES-256-GCM encrypted BYOK settings.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
</script>

Diem pairs fast, single-pass classification (**System 1**) with an on-demand tool-calling agent (**System 2**) so quick UI decisions and routine timer commands execute in milliseconds without waiting on a generative LLM.

## Two-Tier Intelligence Architecture

| Tier | Engine | Latency | Output | In-App Use Cases |
| :--- | :--- | :--- | :--- | :--- |
| **System 1 (Decision)** | `gemini-decision-2` via `@google/genai` (`ai.decisions.create`) | ~150–350 ms | Calibrated probabilities (`0` output tokens) | **Form Assist** (category, focus level, estimated duration) &amp; **`Mod+K` Intent Router** (instant `start_timer` / `stop_timer`) |
| **System 2 (Assistant)** | OpenAI-compatible LLM (local `llama.cpp` or hosted BYOK) + HTTP MCP | ~2–4 s | Streaming NDJSON text + multi-step MCP tool calls | Open-ended questions, multi-step planning, rescheduling, ambiguous or compound commands |

## System 1 — Form Assist

Inside the **New Activity** and **New Routine** dialogs, click **Suggest fields** once you have typed a title (and optional description). Diem sends a single parallel Decision Model pass that predicts:

1. **Category (`choice`)**: Selects strictly from your real PostgreSQL categories (enriched with sample activity names per category) plus an explicit `none` fallback — making hallucinated category names structurally impossible.
2. **Focus Level (`score`)**: Evaluates an ordered rubric (`LOW`, `MEDIUM`, `HIGH`) so ordinal distance between adjacent focus levels is preserved.
3. **Estimated Duration (`score`)**: Predicts target-appropriate duration buckets (`defaultEstimatedMinutes` for Activities, `estimatedMinutes` for Routines).

<Callout variant="tip" title="Explicit Click Only (Zero Surprise Calls)">
	Form Assist never fires on keystroke or input blur. It runs only when you explicitly click <strong>Suggest fields</strong>, protecting usage-billed BYOK API keys from unintended requests.
</Callout>

### Vendor-Agnostic Architecture

Application services depend solely on a narrow `DecisionProvider` port (`src/lib/server/ai/decision/provider.ts`), while `gemini.adapter.ts` is the only module in `src/` importing `@google/genai`. Pure question-spec generation and answer mapping live in `src/lib/domain/ai/form-assist.ts` with fast unit tests under `bun test`.

## System 1 → System 2 Confidence-Gated Intent Router (`Mod+K`)

When you type a natural-language command in the `Mod+K` Command Palette (for example *"Start a 30m Pomodoro on Diem Core"* or *"Stop my current timer"*), Diem routes it through a fast **System 1 Intent Router** (`POST /api/ai/route-command`) before invoking the streaming System 2 LLM.

### Server Decides, Client Executes

- **Pure classification on the server**: `intent-router.service.ts` loads a lightweight `userId`-scoped workspace snapshot (active activities, routines, today's uncompleted plan items, running timers), evaluates 4 parallel Decision Model questions (`intent`, `target_entity`, `timer_mode`, `is_ambiguous`), applies pure confidence + ambiguity gates (`src/lib/domain/ai/intent-router.ts`), and performs **zero DB mutations**.
- **Native execution on the client**: High-confidence `start_timer` / `stop_timer` commands execute through Diem's native UI flows (`execute-command.ts`):
  - Honors the **Focus Matrix** (`FocusConflictDialog`) automatically and parses explicit durations deterministically (e.g. `"30 minuti"`, `"1h 15m"`).
  - Opens the native `SessionWrapUpDialog` on stop (supporting disambiguation across multiple concurrent timers) and pauses running routine timers non-destructively.
  - **Zero MCP/PAT dependency**: System 1 quick commands work even when the standalone MCP server is offline.
  - **1-Click Recovery**: Every System 1 toast includes an **"Ask System 2"** button to re-run the exact prompt on the generative assistant if needed.
- **Fail-open escalation**: If no Decision Model key is configured, if `P(is_ambiguous) >= 0.55`, if calibrated confidence drops below `0.75`, if the target is missing/already active, or if the provider times out, Diem seamlessly hands off to **System 2** without blocking you. Follow-up messages inside `AiAssistantSheet` always go directly to System 2.

## System 2 — In-App AI Assistant

Complex questions, multi-step planning, or follow-up chat run inside the right-hand **AI Assistant Sheet** (`AiAssistantStore`, scoped cleanly via Svelte context with a 64 KB conversation payload cap):

- **Reuses the standalone MCP Server**: `POST /api/ai/chat` connects to Diem's Streamable HTTP MCP server (`bun run mcp:http`) using your linked Personal Access Token (`Authorization: Bearer tt_pat_...`), giving the assistant access to all **14 scoped tools** without duplicating tool handlers in SvelteKit routes.
- **Live tool transparency**: Each tool call and summarized result streams in real time as collapsible chips inside the assistant sheet.
- **Automatic workspace sync**: Write tools are derived dynamically from MCP `annotations.readOnlyHint`; whenever a mutating tool succeeds, the client runs `invalidateAll()` so Today, Tomorrow, Calendar, and Active Timers refresh immediately.
- **Local `llama.cpp` optimization**: Toggle **Enable model thinking** off in Settings for ~3x faster tool-calling latency on local models like `gemma-4-12b-it-Q4_K_M`. Diem restricts `chat_template_kwargs.enable_thinking` to `localhost` and private LAN hosts so hosted OpenAI-compatible APIs never reject unknown fields.

## Server-Side AI Observability (W3C Traces &amp; OTLP)

Every System 1 (`decision.intent_router`, `decision.form_assist`) and System 2 (`llm.chat`) invocation emits a structured `AiTraceEvent` strictly on the server (never sent to the browser or stored in PostgreSQL; secrets are never logged):

- **End-to-End W3C Distributed Tracing**: `route-command` generates W3C 32-hex `traceId` + 16-hex `spanId` and forwards them on escalation into `/api/ai/chat`, linking `system1.intent_router`, `system2.llm_chat`, and every nested `mcp.tool.*` child span into one waterfall trace.
- **Full Decision Score Visibility**: Preserves calibrated probability distributions per question and resolves opaque entity UUIDs back to readable workspace names for fast debugging.
- **Pluggable Sinks (`console`, `file`, `otel`)**: Configured via `AI_TRACE_SINKS` (`console,file` by default in dev, auto-adding `otel` when `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` is set; `off` in production unless opted in). The `otel` sink exports standard **OTLP/HTTP Protobuf** with OpenInference/GenAI attributes to **Arize Phoenix** (`bun run telemetry:start` → `http://127.0.0.1:6006`), Jaeger, or Grafana Tempo.

## Settings, Encrypted Storage &amp; Security

All AI and MCP settings live under **Settings → AI &amp; MCP Tokens** (`/settings?tab=tokens`), saved atomically per section across three independent cards:

1. **AI Assistant (LLM)**: Toggle between the optional server default (`AI_BASE_URL` / `AI_MODEL`) and your own OpenAI-compatible provider (BYOK), with a built-in **Test LLM connection** probe.
2. **Decision Model (System 1)**: Bring your own Google AI Studio API key (`gemini-decision-2`) with a lightweight 1-question **Test Decision Model** ping.
3. **MCP Server &amp; Personal Access Tokens**: Generate, copy, link, revoke, or permanently delete scoped PATs (`read`, `timer`, `plan`), open the **MCP Setup Guide**, and verify live MCP connectivity.

### Security Invariants

- **Encrypted at rest (`AES-256-GCM`)**: All user credentials (`llm_api_key_enc`, `mcp_token_enc`, `decision_api_key_enc`) are stored in `user_ai_settings` with a unique 96-bit random IV and 128-bit authentication tag (`src/lib/server/crypto/secrets.ts`), failing closed in `NODE_ENV=production` if `AI_SETTINGS_ENCRYPTION_KEY` is missing.
- **Write-only secrets**: Raw keys and tokens are never returned to the browser or written to `localStorage`; execution endpoints resolve credentials strictly server-side by `locals.user.id`.
- **No server-secret exfiltration**: Server-level `AI_API_KEY` and `AI_MCP_TOKEN` are never forwarded to a user-supplied custom URL.
- **Hardened SSRF &amp; URL guard**: `src/lib/domain/ai/url-guard.ts` enforces `http:`/`https:`, rejects embedded URL credentials, blocks trailing-dot FQDN tricks, redirects, and cloud metadata / link-local ranges (`169.254.0.0/16`, `metadata.google.internal`, `fe80::/10`, `0.0.0.0`), while allowing `localhost` and private LAN hosts for self-hosted `llama.cpp` and local MCP.
- **Upstream error sanitization**: Provider errors are scrubbed (`src/lib/server/ai/sanitize-error.ts`) to redact `Bearer` tokens, PATs, and API keys before reaching the client.

## Environment Variables

```bash
# Required in production to encrypt user AI credentials in PostgreSQL (openssl rand -hex 32)
AI_SETTINGS_ENCRYPTION_KEY=

# Optional System 2 (LLM + MCP) server defaults
AI_BASE_URL=http://192.168.0.3:8080/v1
AI_MODEL=gemma-4-12b-it-Q4_K_M
AI_API_KEY=
AI_MCP_URL=http://127.0.0.1:3001/mcp
AI_MCP_TOKEN=
AI_ENABLE_THINKING=false

# Optional System 1 (Decision Model) server default — leave empty to require user BYOK keys
GEMINI_API_KEY=
DECISION_MODEL=gemini-decision-2

# Optional server-side AI observability (Arize Phoenix / Jaeger / OTLP)
AI_TRACE_SINKS=console,file,otel
AI_TRACE_FILE=.logs/ai-traces.jsonl
OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://127.0.0.1:6006/v1/traces
OTEL_SERVICE_NAME=timetrack-ai
```

## Next

- Connect external IDEs or run multi-runner benchmarks in the [MCP Server &amp; Eval Harness](/docs/mcp-server) guide.
- Explore upcoming intelligence phases in the [AI Roadmap](/docs/roadmap).
