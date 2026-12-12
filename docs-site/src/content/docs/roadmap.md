---
title: Roadmap (AI & MCP)
description: Shipped TimeTrack MCP Server, PAT setup, client configurations, isolated LLM eval harness, and the four-layer AI roadmap.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
</script>

Diem's AI architecture follows one core principle: **right-sizing the intelligence layer**. Instead of sending every simple calculation or classification to a slow generative reasoning LLM, Diem combines deterministic statistics, calibrated single-pass Decision Models, selective System 2 LLMs, and an open **Model Context Protocol (MCP)** interface.

## Shipped: TimeTrack MCP Server

Phase 1 of the roadmap is **already live in the repository** under `mcp/`, built with `@modelcontextprotocol/server` and backed directly by Diem's multi-tenant Drizzle services.

### Dual Transport Support

- **Local `stdio` (`bun run mcp`)**: Ideal for desktop clients and IDEs (Antigravity, Claude Desktop, Cursor).
- **Streamable HTTP (`bun run mcp:http`)**: Listens on `http://127.0.0.1:3001/mcp` (with `/health` probe), strict `Host` and `Origin` header validation, and `Authorization: Bearer <token>` authentication.

### Scoped Personal Access Tokens (PATs)

Every MCP connection authenticates with a user-scoped Personal Access Token (`api_tokens`) carrying granular capability scopes (`read`, `timer`, `plan`). Raw tokens are shown once at creation and stored hashed in PostgreSQL. Tools are registered dynamically based on the token's granted scopes so read-only agents never even see write tools.

- **Create in UI**: Open **Settings → API Tokens** (`/settings`), enter a token label, select scopes (`read`, `timer`, `plan`) and optional expiry, then copy either the raw token or the pre-filled MCP JSON snippet.
- **Create via CLI (for `@demo` testing)**:

```bash
bun mcp/scripts/create-demo-token.ts "Antigravity Read Token"
```

### Connecting MCP Clients (Claude Desktop, Cursor, Antigravity)

#### Option 1 — Local `stdio` Transport (Recommended for Desktop & IDE Agents)

Add the following entry to your MCP client config (`claude_desktop_config.json`, `.cursor/mcp.json`, or Antigravity MCP settings). `TIMETRACK_TOKEN` resolves the authenticated user on startup so `userId` is never passed as a tool parameter:

```json
{
  "mcpServers": {
    "timetrack": {
      "command": "bun",
      "args": ["/absolute/path/to/timetrack/mcp/server.ts"],
      "env": {
        "DATABASE_URL": "postgres://timetrack:YOUR_PASSWORD@localhost:5432/timetrack",
        "TIMETRACK_TOKEN": "tt_pat_YOUR_SCOPED_TOKEN"
      }
    }
  }
}
```

#### Option 2 — Streamable HTTP Transport (Remote / Shared Agents)

Start the HTTP MCP server locally or on your homelab:

```bash
bun run mcp:http
# Listening on http://127.0.0.1:3001/mcp (health probe at /health)
```

Then configure your HTTP-capable MCP client with a Bearer header:

```json
{
  "mcpServers": {
    "timetrack": {
      "url": "http://127.0.0.1:3001/mcp",
      "headers": {
        "Authorization": "Bearer tt_pat_YOUR_SCOPED_TOKEN"
      }
    }
  }
}
```

<Callout variant="note" title="Streamable HTTP Security Environment Variables">
	By default, <code>mcp/http.ts</code> binds to <code>127.0.0.1:3001</code> and accepts only localhost <code>Host</code> and <code>Origin</code> headers. When exposing behind a reverse proxy, configure <code>MCP_HOST</code>, <code>MCP_PORT</code>, <code>MCP_ALLOWED_HOSTS</code>, and <code>MCP_ALLOWED_ORIGINS</code> explicitly.
</Callout>

### Available MCP Tools (8)

| Scope | Tool Name | Capability |
| :--- | :--- | :--- |
| `read` | `get_today_agenda` | Fetch active execution day, waking budget, pace status, and scheduled/anytime rows |
| `read` | `get_activities` | List active projects, categories, focus levels, and open todo counts |
| `read` | `get_tomorrow_plan` | Read tomorrow's capacity budget, scheduled blocks, overlaps, and flexible queue |
| `read` | `get_backlog` | Inspect open Activity Todos ready for planning |
| `timer` | `start_timer` | Start an Activity or Routine timer (with optional Pomodoro minutes and focus-conflict checks) |
| `timer` | `stop_timer` | Stop an active timer and optionally record wrap-up notes or completion |
| `plan` | `plan_tomorrow_item` | Schedule an Activity Block, Todo, or Event into tomorrow's agenda |
| `plan` | `reschedule_item` | Move or re-time an existing planned item cleanly |

### MCP Resources (3) & Prompts (2)

- **Resources**:
  - `timetrack://today/budget` — live JSON snapshot of waking budget, planned load, tracked time, and free buffer.
  - `timetrack://tomorrow/plan` — tomorrow's planned blocks, flexible items, and capacity metrics.
  - `timetrack://activity/{activityId}` — resource template with live autocompletion returning stats, open todos, and recent sessions.
- **Prompts**:
  - `evening-planning` — guides an agent to inspect today's unfinished items, backlog, and tomorrow's capacity, then present a plan and wait for confirmation before mutating.
  - `focus-session` — autocompletes activity names, checks for running timer conflicts, and initiates a focus or Pomodoro session.

### Isolated MCP Agent Eval Harness (`eval/`)

Diem ships an isolated evaluation harness in `eval/` (zero coupling to production `package.json`) to benchmark local and cloud LLMs (`llama-server`, Ollama, Gemini OpenAI-compatible endpoints) across models, agent profiles, and token scopes:

- **Ephemeral RAM-backed Postgres (`tmpfs`)** on `127.0.0.1:5439` (`timetrack_eval`) with a strict `*_eval` guard that prevents touching the dev database.
- **Dedicated MCP HTTP instance** on `127.0.0.1:3002/mcp` with auto-minted `@demo` scoped tokens (`read`, `timer`, `full`).
- **Deterministic anti-hallucination telemetry**: snapshots real `@demo` UUIDs prior to each run and flags any placeholder or hallucinated UUID passed to write tools, outputting terminal matrices plus JSON and standalone HTML dashboards.

```bash
cd eval
bun run db:up
bun run db:reset
bun run mcp:start
bun run eval -- --models qwen3-8b,qwen3-4b --profiles full-fast,full-strict
```

---

## Upcoming 4-Layer Intelligence Roadmap

### Layer A — Statistical & Algorithmic Models (Zero-LLM)

Fast, zero-cost, privacy-preserving computations directly over your PostgreSQL history:

1. **Duration Calibration & Estimation Bias Correction**: Compare `estimatedMinutes` against actual `activity_sessions` durations per Activity and Focus Level to display calibrated hints (e.g. *“Estimated 45m · Historically ~62m (+38%)”*).
2. **Adaptive Daily Capacity & Burnout Guard**: Dynamically adjust recommended `Deep Focus` caps and free-buffer targets on `/tomorrow` using rolling 5–7 day `sleep_logs` debt and cumulative `HIGH` focus hours.
3. **Local Backlog Scorer**: Rank `Todo Backlog` candidates by age, urgency, focus level, and historical completion rate by time-of-day without any external API call.

### Layer B — Decision Models (System 1: Calibrated Single-Pass Evaluation)

Non-generative evaluators (such as `gemini-decision-1` via the Gemini Decisions API) that produce calibrated probabilities across `Yes/No`, `Choice`, and `Score` questions in a single forward pass with zero output token generation:

1. **Batch Triage for `/tomorrow`**: Score all backlog and unfinished items in one pass (*Should this be scheduled tomorrow?*, *Capacity fit 1–10*, *Best time slot?*), surfacing calibrated confidence tiers (`P(Yes) > 0.85` → Recommended).
2. **Closed-Set Auto-Classification**: While typing a Todo or Event title, select the best Activity strictly from existing UUIDs (zero hallucinated names), plus Focus Level, duration bucket, and `#context` tags.
3. **Tomorrow Plan Sanity Check**: Rubric-scored workload realism and per-block slip-risk badges triggered only at high confidence (`> 0.80`).
4. **Confidence-Gated Intent Router (`System 1 → System 2`)**: Route natural-language `Mod+K` inputs directly when intent confidence exceeds `0.90`, escalating ambiguous or multi-constraint requests to a System 2 LLM.

### Layer C — Generative LLMs & Tool Calling (System 2)

Invoked selectively where open-ended language parsing, multi-constraint planning, or analytical synthesis adds clear value:

1. **Natural Language Quick Capture**: Parse messy brain dumps (*“Tomorrow dentist at 16:00 for 40m, then 1h30 on Diem Core before dinner”*) into Zod-validated `Activity Block`, `Activity Todo`, and `Event` preview cards before saving.
2. **AI Day Architect (`/tomorrow`)**: Propose a full conflict-free schedule diff balancing focus mix and pulling upcoming routines via an explicit **Preview → Approve / Reject → Atomic Apply** human-in-the-loop workflow.
3. **Retrospective Coach (`/stats`)**: Answer open-ended questions (*“When is my Deep Focus peak?”*, *“Why did I miss my weekly goal?”*) using read-only aggregation tools over sessions, goals, and sleep logs.

### Layer D — External MCP Client & Continuous Eval Loop

- **Diem as an MCP Client**: Connect external MCP servers (GitHub PRs/issues, Google Calendar) to ingest draft `Activity Todo` and `Event` candidates into `/tomorrow`'s Planning Inbox.
- **Acceptance-Rate Telemetry**: Record user approvals, edits, and dismissals of AI suggestions to expand the evaluation dataset and continuously improve calibration accuracy.

## Execution Priority Matrix

| Phase | Initiative | Layer | Status |
| :--- | :--- | :--- | :--- |
| **Phase 1** | TimeTrack MCP Server (`stdio` + HTTP) &amp; Eval Harness | MCP | **Shipped** |
| **Phase 2** | Duration Calibration Hint | Algorithmic (Layer A) | Next |
| **Phase 3** | Decision Model Backlog Triage &amp; Auto-Classify | Decision Model (Layer B) | Planned |
| **Phase 4** | Confidence-Gated Quick Capture (`Mod+K`) | Hybrid (Layer B + C) | Planned |
| **Phase 5** | AI Day Architect + Acceptance Evals | System 2 + Evals (Layer C + D) | Planned |
| **Phase 6** | Retrospective Coach &amp; External MCP Client | System 2 + MCP | Planned |
