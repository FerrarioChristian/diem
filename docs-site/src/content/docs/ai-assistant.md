---
title: AI Assistant & Form Assist
description: Two-tier in-app AI combining System 1 Decision Models for instant form classification and a System 2 streaming assistant over Streamable HTTP MCP, backed by AES-256-GCM encrypted BYOK settings.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
</script>

Diem pairs fast, single-pass classification (**System 1**) with an on-demand tool-calling agent (**System 2**) so you get instant help without routing simple UI decisions through a slow generative model.

## Two-Tier Intelligence Architecture

| Tier | Engine | Latency | Output | In-App Use Cases |
| :--- | :--- | :--- | :--- | :--- |
| **System 1 (Decision)** | `gemini-decision-2` via `@google/genai` (`ai.decisions.create`) | ~150–350 ms | Calibrated probabilities (`0` output tokens) | Instant Form Assist for Activities &amp; Routines (category, focus level, estimated duration) |
| **System 2 (Assistant)** | OpenAI-compatible LLM (local `llama.cpp` or hosted BYOK) + HTTP MCP | ~2–4 s | Streaming NDJSON text + multi-step MCP tool calls | Natural-language queries via `Mod+K`, live timer control, tomorrow scheduling &amp; rescheduling |

## System 1 — Form Assist

Inside the **New Activity** and **New Routine** dialogs, click **Suggest fields** once you have typed a title (and optional description). Diem sends a single parallel Decision Model pass that predicts:

1. **Category (`choice`)**: Selects strictly from your real PostgreSQL categories (enriched with sample activity names per category) plus an explicit `none` fallback — making hallucinated category names structurally impossible.
2. **Focus Level (`score`)**: Evaluates an ordered rubric (`LOW`, `MEDIUM`, `HIGH`) so ordinal distance between adjacent focus levels is preserved.
3. **Estimated Duration (`score`)**: Predicts target-appropriate duration buckets (`defaultEstimatedMinutes` for Activities, `estimatedMinutes` for Routines).

<Callout variant="tip" title="Explicit Click Only (Zero Surprise Calls)">
	Form Assist never fires on keystroke or input blur. It runs only when you explicitly click <strong>Suggest fields</strong>, protecting usage-billed BYOK API keys from unintended requests.
</Callout>

### Vendor-Agnostic Architecture

Application services depend solely on a narrow `DecisionProvider` port (`src/lib/server/ai/decision/provider.ts`), while `gemini.adapter.ts` is the only module in `src/` importing `@google/genai`. Pure question-spec generation and answer mapping live in `src/lib/domain/form-assist.ts` with fast unit tests under `bun test`.

## System 2 — In-App AI Assistant

Press `Mod+K` from any page, type a natural-language request (for example *"What is left on today's agenda?"*, *"Start a 25m Pomodoro on Diem Core"*, or *"Schedule Dentist tomorrow at 16:00"*), and select **Ask AI** to open the right-hand **AI Assistant Sheet**.

- **Reuses the standalone MCP Server**: Instead of duplicating tool handlers inside SvelteKit routes, `POST /api/ai/chat` connects to Diem's Streamable HTTP MCP server (`bun run mcp:http`) using your linked Personal Access Token (`Authorization: Bearer tt_pat_...`).
- **Live tool transparency**: Each tool call and summarized result streams in real time as collapsible chips inside the assistant sheet.
- **Automatic workspace sync**: Whenever a write tool (`start_timer`, `stop_timer`, `plan_tomorrow_item`, `reschedule_item`) succeeds, the client triggers `invalidateAll()` so Today, Tomorrow, and Active Timers reflect the change immediately.
- **Local `llama.cpp` optimization**: Toggle **Enable model thinking** off in Settings for ~3x faster tool-calling latency on local models like `gemma-4-12b-it-Q4_K_M`. Diem automatically restricts `chat_template_kwargs.enable_thinking` to `localhost` and private LAN hosts so hosted OpenAI-compatible APIs never reject unknown parameters.

## Settings, Encrypted Storage &amp; Security

All AI and MCP settings live under **Settings → AI &amp; MCP Tokens** (`/settings?tab=tokens`), organized into three independent cards:

1. **AI Assistant (LLM)**: Toggle between the optional server default (`AI_BASE_URL` / `AI_MODEL`) and your own OpenAI-compatible provider (BYOK), with a built-in **Test LLM connection** probe.
2. **Decision Model (System 1)**: Bring your own Google AI Studio API key (`gemini-decision-2`) with a lightweight 1-question **Test Decision Model** ping. Server defaults (`GEMINI_API_KEY`) are intentionally left empty by default so operators never expose a personal billed key, while keeping the backend ready for a future rate-limited hosted tier.
3. **MCP Server &amp; Personal Access Tokens**: Generate, copy, link, revoke, or permanently delete scoped PATs (`read`, `timer`, `plan`), open the always-available **MCP Setup Guide**, and test live MCP connectivity.

### Security Invariants

- **Encrypted at rest (`AES-256-GCM`)**: All user credentials (`llm_api_key_enc`, `mcp_token_enc`, `decision_api_key_enc`) are stored in PostgreSQL (`user_ai_settings`, 1:1 with `users` with `ON DELETE CASCADE`) using a unique 96-bit random IV and 128-bit authentication tag (`src/lib/server/crypto/secrets.ts`).
- **Fail-closed production encryption**: In `NODE_ENV=production`, `AI_SETTINGS_ENCRYPTION_KEY` is mandatory — Diem refuses to persist secrets without it.
- **Write-only secrets**: After saving, raw keys and tokens are never returned to the browser or stored in `localStorage`. The UI receives only boolean status flags (`hasApiKey`, `hasToken`) and a short non-sensitive `mcpTokenPrefix`, while execution endpoints load credentials strictly server-side by `locals.user.id`.
- **No server-secret exfiltration**: Server-level `AI_API_KEY` and `AI_MCP_TOKEN` are never forwarded to a user-supplied custom URL.
- **SSRF &amp; URL guard**: Custom endpoints are validated (`src/lib/domain/ai-url.ts`) to require `http://` or `https://`, reject embedded URL credentials (`user:pass@host`), and block cloud metadata and link-local addresses (`169.254.0.0/16`, `metadata.google.internal`, `fe80::/10`, `0.0.0.0`) while permitting `localhost` and private LAN hosts for self-hosted `llama.cpp` and local MCP.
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
```

## Next

- Connect external IDEs or run model benchmarks in the [MCP Server &amp; Eval Harness](/docs/mcp-server) guide.
- Explore upcoming intelligence phases in the [AI Roadmap](/docs/roadmap).
