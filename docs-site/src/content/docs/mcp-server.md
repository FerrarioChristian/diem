---
title: MCP Server & Eval Harness
description: Connect AI agents to Diem via stdio or Streamable HTTP using scoped Personal Access Tokens, 8 tools, 3 resources, 2 prompts, and the isolated LLM eval harness.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
</script>

Phase 1 of Diem's AI integration is **live in the repository** under `mcp/`, built with `@modelcontextprotocol/server` and backed directly by Diem's multi-tenant Drizzle services. Any MCP-compatible client can read your daily agenda, check tomorrow's capacity, start or stop timers, and schedule blocks safely through scoped tokens.

## Dual Transport Support

- **Local `stdio` (`bun run mcp`)**: Ideal for desktop clients and IDEs (Antigravity, Claude Desktop, Cursor).
- **Streamable HTTP (`bun run mcp:http`)**: Listens on `http://127.0.0.1:3001/mcp` (with a `/health` probe), strict `Host` and `Origin` header validation, and `Authorization: Bearer <token>` authentication.

## Scoped Personal Access Tokens (PATs)

Every MCP connection authenticates with a user-scoped Personal Access Token (`api_tokens`) carrying granular capability scopes (`read`, `timer`, `plan`). Raw tokens are shown once at creation and stored hashed in PostgreSQL. Tools are registered dynamically based on the token's granted scopes so read-only agents never even see write tools.

- **Create in UI**: Open **Settings → AI &amp; MCP Tokens** (`/settings?tab=tokens`), enter a token label, select scopes (`read`, `timer`, `plan`) and optional expiry, then copy the raw token, click **Use for AI Assistant** to bind it encrypted to your account, or open the **MCP Setup Guide** at any time for `stdio` and Streamable HTTP snippets. Tokens can be both revoked and permanently deleted.
- **Create via CLI (for `@demo` testing)**:

```bash
bun mcp/scripts/create-demo-token.ts "Antigravity Read Token"
```

## Connecting MCP Clients

### Option 1 — Local `stdio` Transport (Desktop & IDE Agents)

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

### Option 2 — Streamable HTTP Transport (Remote / Shared Agents)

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

## Available MCP Tools (8)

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

## MCP Resources (3) & Prompts (2)

- **Resources**:
  - `timetrack://today/budget` — live JSON snapshot of waking budget, planned load, tracked time, and free buffer.
  - `timetrack://tomorrow/plan` — tomorrow's planned blocks, flexible items, and capacity metrics.
  - `timetrack://activity/{activityId}` — resource template with live autocompletion returning stats, open todos, and recent sessions.
- **Prompts**:
  - `evening-planning` — guides an agent to inspect today's unfinished items, backlog, and tomorrow's capacity, then present a plan and wait for confirmation before mutating.
  - `focus-session` — autocompletes activity names, checks for running timer conflicts, and initiates a focus or Pomodoro session.

## Isolated MCP &amp; Decision Eval Lab (`eval/`)

Diem ships an isolated, modular evaluation lab in `eval/` (zero coupling to production `package.json`) supporting both **System 2 MCP Agent** benchmarks (`llama-server`, Ollama, hosted OpenAI-compatible APIs) and **System 1 Decision Model** benchmarks (`gemini-decision-2`):

- **Ephemeral RAM-backed Postgres (`tmpfs`)** on `127.0.0.1:5439` (`timetrack_eval`) with a strict `*_eval` guard that prevents touching the dev database.
- **Dedicated MCP HTTP instance** on `127.0.0.1:3002/mcp` with auto-minted `@demo` scoped tokens (`read`, `timer`, `full`).
- **Externalized prompts &amp; modular runners**: System prompts live as Markdown templates under `eval/prompts/` (`concise.md`, `strict.md`), executed via dedicated runners (`eval/src/runners/mcp-agent.ts` and `eval/src/runners/decision-model.ts`).
- **Deterministic anti-hallucination &amp; calibration telemetry**: Snapshots real `@demo` UUIDs prior to each run, flags hallucinated UUIDs and timid abstentions (`WARN` vs `FAIL`), and generates a unified interactive multi-run HTML dashboard (`eval/src/viewer.ts`) with accuracy/latency charts and per-step trace inspection.

```bash
cd eval
bun run db:up
bun run db:reset
bun run mcp:start

# System 2 — MCP agent benchmark
bun run eval -- --models gemma-4-12b-it-Q4_K_M,Qwen3.5-9B-Q4_K_M --profiles full-fast,full-strict

# System 1 — Decision Model benchmark (requires GEMINI_API_KEY in eval/.env)
bun run eval -- --mode decision
```

## Next

- Learn how Diem uses this MCP server and Decision Models inside the app in [AI Assistant &amp; Form Assist](/docs/ai-assistant).
- See the [AI Roadmap](/docs/roadmap) for upcoming Statistical (Layer A), Decision Model (Layer B), and Generative LLM (Layer C) capabilities.
