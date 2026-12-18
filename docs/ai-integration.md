# In-App AI Architecture (System 1 & System 2)

This guide documents the architecture, invariants, and extension patterns for TimeTrack's in-app AI features: **System 1 Decision Models** (fast, single-pass structured classification) and **System 2 Generative Assistant** (multi-step tool calling over MCP).

---

## 1. Core Mental Model: Right-Sized Intelligence

TimeTrack separates AI features into two distinct tiers so slow generative models are never invoked for simple classification tasks:

| Tier                    | Engine                                                                         | Latency     | Output                                       | Use Cases                                                                               |
| :---------------------- | :----------------------------------------------------------------------------- | :---------- | :------------------------------------------- | :-------------------------------------------------------------------------------------- |
| **System 1 (Decision)** | `gemini-decision-2` via `@google/genai` (`ai.decisions.create`)                | ~150–350 ms | Calibrated probabilities (`0 output tokens`) | Form Assist (category, focus level, estimated duration); upcoming `Cmd+K` intent router |
| **System 2 (Agent)**    | OpenAI-compatible LLM (local `llama.cpp` or hosted BYOK) + Streamable HTTP MCP | ~2–4 s      | Streaming text + multi-step MCP tool calls   | Open-ended questions, multi-step planning, rescheduling, ambiguous commands             |

---

## 2. System 1 — Form Assist (Port & Adapter Architecture)

Form Assist pre-fills structured fields (`categoryId`, `focusLevel`, `estimatedMinutes`) in creation dialogs on explicit user click (**never** auto-triggered on keystroke/blur to protect usage-billed BYOK keys).

### Layer Separation (Single Responsibility)

```text
FormAssistButton.svelte (UI)
  └─ src/lib/client/form-assist.ts                  # Typed fetch (no secrets sent from browser)
       └─ src/routes/api/ai/suggest-fields/+server.ts  # Auth (401) + Zod validation (400) + DB settings lookup
            └─ src/lib/server/services/form-assist.service.ts  # Loads userId-scoped categories, orchestrates
                 ├─ src/lib/domain/form-assist.ts   # Pure question builder + result mapper (unit tested)
                 └─ src/lib/server/ai/decision/
                      ├─ provider.ts                # Vendor-agnostic Port (`DecisionProvider`) + Factory
                      └─ gemini.adapter.ts          # Only file in `src/` importing `@google/genai`
```

### Design Rationale & Conventions

1. **Vendor isolation (Port & Adapter)**: Application services depend only on `DecisionProvider` (`src/lib/server/ai/decision/provider.ts`). Swapping or adding another decision backend requires implementing one new adapter and registering it in `createDecisionProvider`.
2. **Dynamic closed-set options (no MCP loop needed)**: Instead of giving a Decision Model autonomous tools, `form-assist.service.ts` queries the user's real categories and sample activity names (`eq(categories.userId, userId)`) beforehand and injects them as `choice` criteria — making hallucinated category IDs structurally impossible.
3. **Question types**:
   - `category`: `choice` over the user's real category IDs plus an explicit `none` fallback (required because `choice` probabilities always sum to `1.0`).
   - `focus_level` & `estimated_minutes`: ordered `score` rubrics (`LOW/MEDIUM/HIGH` and target-specific duration buckets) rather than unordered `choice`, preserving ordinal distance between adjacent levels.
4. **Always pick top-scoring option on mandatory form fields**: For form creation dialogs, the user must choose values anyway; omitting a strict abstention gate keeps the domain mapper simple and saves clicks whenever the suggestion is right without adding clicks when overridden.
5. **Extending Form Assist to a new form**:
   1. Add the new `FormAssistTarget` and duration rubric in `src/lib/domain/form-assist.ts` and `aiSuggestFieldsRequestSchema` in `src/lib/schemas/ai.ts`.
   2. Drop `<FormAssistButton target="..." title={...} onApply={...} />` (`src/lib/components/shared/FormAssistButton.svelte`) into the dialog and map the returned fields to local `$state`.

---

## 3. System 2 — In-App AI Assistant (`Cmd+K` + Sheet + HTTP MCP)

The generative assistant reuses TimeTrack's standalone Streamable HTTP MCP server (`mcp/http.ts`) rather than duplicating tool handlers inside SvelteKit routes.

- **Client State**: `src/lib/stores/ai-assistant.svelte.ts` manages `AiAssistantSheet` open state, streaming NDJSON events (`tool-call`, `tool-result`, `text-delta`, `done`, `error`), and a hydrated **non-sensitive** view (`UserAiSettingsView`) loaded from PostgreSQL in `(app)/+layout.server.ts`. No API keys or MCP tokens are ever stored in `localStorage` or returned to the browser.
- **Mutation Refresh**: When `done.mutated === true` (any tool in `AI_WRITE_TOOLS` ran), the store calls `invalidateAll()` so Today, Tomorrow, and Active Timer UI stay in sync immediately.
- **Endpoints**:
  - `GET / PATCH /api/ai/settings` (`src/routes/api/ai/settings/+server.ts`): reads the masked settings view and saves per-section updates (`llm`, `mcp`, `decision`) to `user_ai_settings`.
  - `POST /api/ai/chat` (`src/routes/api/ai/chat/+server.ts`): streams NDJSON from `src/lib/server/services/ai-agent.service.ts` using the authenticated user's persisted DB settings.
  - `POST /api/ai/health` (`src/routes/api/ai/health/+server.ts`): checks LLM and/or MCP connectivity (supports unsaved Settings form overrides) and lists scoped tools.
  - `POST /api/ai/decision-health` (`src/routes/api/ai/decision-health/+server.ts`): lightweight 1-question `noul` ping verifying the Decision Model API key and latency.

---

## 4. Settings UI, Encrypted Persistence & Security Model

All AI and MCP configuration lives in **Settings → AI & MCP Tokens** (`src/routes/(app)/settings/+page.svelte`) split into three independent cards:

1. **AI Assistant (LLM)** — `src/lib/components/settings/AiAssistantSettingsCard.svelte` (server default vs custom OpenAI-compatible BYOK toggle).
2. **Decision Model (System 1)** — `src/lib/components/settings/DecisionModelSettingsCard.svelte` (BYOK first; predisposed for an optional server default via `GEMINI_API_KEY`, left empty by default until a hosted/rate-limited tier exists).
3. **MCP Server & API Tokens** — `src/lib/components/settings/McpConnectionPanel.svelte` + PAT generation/revocation/deletion and connection guide dialog.

### Security Invariants

- **Encrypted at rest (AES-256-GCM)**: `user_ai_settings` stores `llm_api_key_enc`, `mcp_token_enc`, and `decision_api_key_enc` encrypted via `src/lib/server/crypto/secrets.ts` (unique 96-bit random IV + 128-bit auth tag, keyed by `AI_SETTINGS_ENCRYPTION_KEY`, which **fails closed** in `NODE_ENV=production`).
- **Write-only secrets**: After saving, the API returns only boolean indicators (`hasApiKey`, `hasToken`) and a non-sensitive `mcpTokenPrefix` — never raw credentials. Execution endpoints (`/api/ai/chat`, `/api/ai/suggest-fields`) load credentials strictly server-side by `locals.user.id`.
- **No server-secret exfiltration**: `resolveAiConfig()` never forwards server-level `AI_API_KEY` or `AI_MCP_TOKEN` to a user-supplied custom URL.
- **SSRF & URL validation**: `src/lib/domain/ai-url.ts` (`validateAiEndpointUrl`) enforces `http:`/`https:`, rejects embedded URL credentials (`user:pass@host`), and blocks cloud metadata / link-local endpoints (`169.254.0.0/16`, `metadata.google.internal`, `fe80::/10`, `0.0.0.0`) while permitting `localhost` and private LAN hosts for self-hosted `llama.cpp` / local MCP.
- **Upstream error sanitization**: `src/lib/server/ai/sanitize-error.ts` redacts Bearer tokens, PATs, and API keys before returning upstream errors to the client.

---

## 5. Known Pitfalls & Gotchas

- **`chat_template_kwargs.enable_thinking`**: Local `llama.cpp` endpoints accept `enable_thinking: false`, whereas hosted OpenAI-compatible APIs reject unknown top-level keys. Always guard with `shouldSendThinkingKwargs(baseUrl)` (`src/lib/schemas/ai.ts`), which only enables it for `localhost` and private LAN hosts.
- **Decisions API `apiVersion`**: `@google/genai` requires `httpOptions: { apiVersion: 'v1beta' }` when calling `client.decisions.create(...)`.
- **Vite dev `.env` loading**: `vite.config.ts` calls Vite's `loadEnv(mode, process.cwd(), '')` into `process.env` so server services using `process.env` work identically under both `bun` and `node` in dev mode.
- **Password manager autofill**: API key inputs in Settings cards include `autocomplete="new-password"`, `data-1p-ignore="true"`, and `data-lpignore="true"` so browser password managers do not overwrite keys with login passwords.
