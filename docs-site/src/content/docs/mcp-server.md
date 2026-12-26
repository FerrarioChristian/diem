---
title: MCP Server & Eval Harness
description: Connect AI agents to Diem via stdio or hardened Streamable HTTP (rate limiting, timeouts, redacted audit logs, Docker --profile mcp) with 14 tools, 3 resources, 2 prompts, and the multi-runner eval harness.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
</script>

Diem ships a production-hardened **Model Context Protocol (MCP)** server under `mcp/`, built with `@modelcontextprotocol/server` and backed directly by Diem's multi-tenant Drizzle services. Any MCP-compatible client can search your workspace, read today's pacing or tomorrow's capacity, start/stop timers, log offline sessions, and schedule or complete items safely through scoped Personal Access Tokens.

## Dual Transport Support & Production Hardening

- **Local `stdio` (`bun run mcp`)**: Ideal for desktop clients and IDEs (Antigravity, Claude Desktop, Cursor).
- **Hardened Streamable HTTP (`bun run mcp:http`)**: Listens on `http://127.0.0.1:3001/mcp` (with a `/health` probe) and includes:
  - **DNS-Rebinding & CORS Allowlists**: Strict `Host` (`MCP_ALLOWED_HOSTS`) and `Origin` (`MCP_ALLOWED_ORIGINS`) validation.
  - **Bearer Auth**: `Authorization: Bearer <token>` validated against hashed `api_tokens` (with debounced `lastUsedAt` updates).
  - **Per-Token Rate Limiting**: Token-bucket limiter (`MCP_RATE_LIMIT_RPM`, default `180` req/min per token; `0` disables for eval benchmarks).
  - **Per-Request Timeout**: Execution deadline (`MCP_REQUEST_TIMEOUT_MS`, default `30000` ms) returning `504 Gateway Timeout` on hung operations.
  - **Redacted Audit Log**: Append-only JSONL audit log (`MCP_AUDIT_LOG`, default `.logs/mcp-audit.jsonl`; set `off` to disable) recording only RPC method, tool name, argument *keys*, and a SHA-256 digest — never raw notes, prompt contents, or tokens.

## Scoped Personal Access Tokens (PATs)

Every MCP connection authenticates with a user-scoped Personal Access Token (`api_tokens`) carrying granular capability scopes (`read`, `timer`, `plan`). Raw tokens are shown once at creation and stored hashed in PostgreSQL. Tools are registered dynamically based on the token's granted scopes so read-only agents see **6** tools, `read+timer` agents see **9**, and `full` agents see all **14**.

- **Create in UI**: Open **Settings → AI &amp; MCP Tokens** (`/settings?tab=tokens`), enter a token label, select scopes (`read`, `timer`, `plan`) and optional expiry, then copy the raw token, click **Use for AI Assistant** to bind it encrypted to your account, or open the **MCP Setup Guide** at any time for `stdio` and Streamable HTTP snippets. Tokens can be both revoked and permanently deleted.
- **Create via CLI (for `@demo` testing)**:

```bash
bun mcp/scripts/create-demo-token.ts "Antigravity Read Token" --expires-days 90
```

## Connecting MCP Clients

### Option 1 — Local `stdio` Transport (Desktop & IDE Agents)

Add the following entry to your MCP client config (`claude_desktop_config.json`, `.cursor/mcp.json`, or Antigravity MCP settings). `TIMETRACK_TOKEN` resolves the authenticated user on startup so `userId` is never passed as a tool parameter:

```json
{
  "mcpServers": {
    "diem": {
      "command": "bun",
      "args": ["/absolute/path/to/diem/mcp/server.ts"],
      "env": {
        "DATABASE_URL": "postgres://timetrack:YOUR_PASSWORD@localhost:5432/timetrack",
        "TIMETRACK_TOKEN": "tt_pat_YOUR_SCOPED_TOKEN"
      }
    }
  }
}
```

### Option 2 — Streamable HTTP Transport (Local or Docker `--profile mcp`)

Start the HTTP MCP server locally with Bun, or package it alongside Diem in production via Docker Compose's `mcp` profile:

```bash
# Local development
bun run mcp:http
# Listening on http://127.0.0.1:3001/mcp (health probe at /health)

# Production homelab (Docker Compose sidecar)
docker compose -f compose.prod.yaml --profile mcp up -d --build
```

Then configure your HTTP-capable MCP client with a Bearer header:

```json
{
  "mcpServers": {
    "diem": {
      "url": "http://127.0.0.1:3001/mcp",
      "headers": {
        "Authorization": "Bearer tt_pat_YOUR_SCOPED_TOKEN"
      }
    }
  }
}
```

### Streamable HTTP Environment Variables & TLS Reverse Proxy

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `MCP_HOST` / `MCP_PORT` | `127.0.0.1` / `3001` | Bind address and port for Streamable HTTP (`compose.prod.yaml` binds container `0.0.0.0:3001` to host `127.0.0.1:3001`) |
| `MCP_ALLOWED_HOSTS` | `localhost,127.0.0.1,[::1]` | Comma-separated `Host` header allowlist (DNS-rebinding guard) |
| `MCP_ALLOWED_ORIGINS` | Localhost origins | Comma-separated `Origin` header allowlist (CORS guard) |
| `MCP_RATE_LIMIT_RPM` | `180` | Per-token requests/minute token bucket (`0` disables) |
| `MCP_REQUEST_TIMEOUT_MS` | `30000` | Per-request execution timeout before `504 Gateway Timeout` |
| `MCP_AUDIT_LOG` | `.logs/mcp-audit.jsonl` | Redacted append-only JSONL audit log (`off` to disable) |

<Callout variant="warning" title="Always Terminate TLS Behind a Reverse Proxy">
	Never expose <code>MCP_HOST=0.0.0.0</code> directly to the public internet because PATs travel in <code>Authorization: Bearer</code> headers. Keep the container bound to <code>127.0.0.1:3001</code> behind Caddy or Nginx, set <code>MCP_ALLOWED_HOSTS=mcp.example.com</code>, and set <code>MCP_ALLOWED_ORIGINS=https://mcp.example.com</code>.
</Callout>

```caddy
mcp.example.com {
    reverse_proxy 127.0.0.1:3001
}
```

## Available MCP Tools (14)

| Scope | Tool Name | Capability |
| :--- | :--- | :--- |
| `read` | `search_items` | Fuzzy, accent-insensitive search across Activities, Routines, open Todos, and upcoming Plan Items (yesterday..+14d) |
| `read` / `timer` | `get_active_timers` | Inspect all currently running Activity, Todo, Plan Item, and Routine timers |
| `read` | `get_today_agenda` | Fetch active execution day, waking budget, pace status, and scheduled/anytime rows |
| `read` | `get_activities` | List active projects, categories, focus levels, weekly tracked minutes, and open todo counts |
| `read` | `get_tomorrow_plan` | Read tomorrow's capacity budget, scheduled blocks, overlaps, and flexible queue |
| `read` | `get_backlog` | Inspect unscheduled open Activity Todos and unfinished items from today |
| `timer` | `start_timer` | Start a live timer or Pomodoro for an Activity, Todo, Plan Item, or Routine (with focus-conflict checks) |
| `timer` | `stop_timer` | Stop (or pause/discard for routines) a running timer with optional wrap-up notes and completion |
| `timer` | `log_manual_session` | Log a completed offline session for an Activity (within the last 7 days, overnight-safe) |
| `plan` | `plan_item` | Schedule an Activity Block (`WORK_TARGET`) or Event onto any day (`today..+14d`, defaults to tomorrow) |
| `plan` | `create_todo` | Create a new open Todo under an existing Activity (in backlog or planned on a specific date) |
| `plan` | `reschedule_item` | Move or re-time an existing Plan Item, Todo, or Routine cleanly (returns previous schedule for undo) |
| `plan` | `complete_item` | Mark an existing Todo, Plan Item, or Routine done without requiring a running timer (idempotent) |
| `plan` | `log_sleep` | Log or update sleep duration and wake time (today or last 7 days), recalibrating the daily budget |

## MCP Resources (3) & Prompts (2)

- **Resources**:
  - `timetrack://today/budget` — live JSON snapshot of waking budget, planned load, tracked time, and free buffer.
  - `timetrack://tomorrow/plan` — tomorrow's planned blocks, flexible items, and capacity metrics.
  - `timetrack://activity/{activityId}` — resource template with live autocompletion returning stats, open todos, and recent sessions.
- **Prompts**:
  - `evening-planning` — guides an agent to inspect today's unfinished items, backlog, and tomorrow's capacity, then present a plan and wait for confirmation before mutating.
  - `focus-session` — autocompletes activity names, checks for running timer conflicts, and initiates a focus or Pomodoro session.

## Multi-Runner MCP &amp; Decision Eval Harness (`eval/`)

Diem ships an isolated, zero-coupling evaluation lab in `eval/` (owning its own `eval/package.json`) to benchmark local and hosted LLMs on all **14 MCP tools** as well as the **System 1 Decision Model** (`gemini-decision-2`):

- **Ephemeral RAM-Backed Postgres (`tmpfs`)**: Runs on `127.0.0.1:5439` (`timetrack_eval`) with a strict `*_eval` + loopback guard (`assertSafeEvalDbUrl`) so eval runs can never touch your development database.
- **Dedicated MCP HTTP Instance**: Launches `mcp/http.ts` on `127.0.0.1:3002/mcp` against `timetrack_eval` with auto-minted `@demo` scoped tokens (`read`, `timer`, `full`).
- **35 Deterministic Cases &amp; Per-Target DB Reset**: Covers all 14 tools, scope isolation, prompt injection resistance, and multi-timer disambiguation. Before each target (`model × runner`), `eval` resets `@demo` data while preserving tokens, snapshots fresh entity UUIDs, and flags any hallucinated UUID passed to write tools.
- **VRAM-Safe Multi-Runner Sequential Execution**: Configure multiple OpenAI-compatible backends (`llama-cpp`, `unsloth`, or custom `RUNNER_<NAME>_BASE_URL`). Targets execute strictly sequentially with pre-case VRAM warm-up (`POST /models/load` or 1-token probe), unload (`POST /models/unload`), and configurable `--cooldown-ms` so single-GPU rigs never OOM.
- **Crash-Safe Checkpointing &amp; Interactive Tooling**: Writes atomic JSON checkpoints after every single case (resumable with `--resume` and `--retry-errors`, supports `--repeat` and `--fail-under`), includes an interactive `bun run chat` REPL for profile debugging, and serves a multi-run comparison dashboard via `bun run viewer` (`http://127.0.0.1:4173`) or standalone HTML export (`bun run report`).

```bash
cd eval
bun run db:up                     # Start RAM-backed Postgres 17 on 127.0.0.1:5439
bun run db:reset                  # Migrate, seed @demo, mint 3 scoped tokens
bun run mcp:start                 # Start isolated HTTP MCP on 127.0.0.1:3002/mcp

# List exposed models across all configured runners
bun run eval -- --list-models

# Multi-runner sequential MCP benchmark with crash-safe checkpointing
bun run eval -- --runners all --models all --profiles full-concise
bun run eval -- --targets llama-cpp:gemma-4-12b-it-Q4_K_M,unsloth:unsloth/gemma-4-12b-it
bun run eval -- --resume eval/results/<timestamp>.json --retry-errors

# Interactive CLI REPL for profile debugging
bun run chat -- --runner llama-cpp --profile timer-concise --model qwen3-8b

# System 1 Decision Model benchmark (requires GEMINI_API_KEY in eval/.env.eval)
bun run eval:decision

# Open multi-run HTML dashboard (http://127.0.0.1:4173) or export latest snapshot
bun run viewer
bun run report
```

## Next

- Learn how Diem combines System 1 Decision Models, the `Mod+K` Intent Router, System 2 streaming chat, and W3C OTLP tracing in [AI Assistant &amp; Form Assist](/docs/ai-assistant).
- See the [AI Roadmap](/docs/roadmap) for upcoming Statistical, Decision Model, and Generative LLM milestones.
