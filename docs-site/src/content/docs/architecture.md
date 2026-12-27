---
title: Architecture & Self-Hosting
description: Layered SvelteKit architecture (#lib/*, domain/, ui/, stores/), unified active_timers, migrations 0010–0013, 5-locale Paraglide i18n, and Docker deployment.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
	import ArchitectureDiagram from '#lib/components/docs/ArchitectureDiagram.svelte';
</script>

Diem is structured around strict architectural boundaries so pure domain logic stays fast and testable, routes stay thin, and multi-user isolation is enforced by construction.

## Layered Architecture

Dependencies flow strictly downward:

<ArchitectureDiagram />

### Module Map (`#lib/*`)

Internal imports use Node subpath aliases (`#lib/*` → `./src/lib/*` with explicit `.js` extensions) rather than SvelteKit's legacy `$lib/*`. Modules are separated cleanly by runtime environment:

| Layer | Path | Responsibility |
| :--- | :--- | :--- |
| **Pure Domain** | `src/lib/domain/*` | 100% pure TypeScript (zero DB, zero Paraglide, zero Svelte): `focus`, `category`, `timer`, `day-cycle`, `budget`, `planner`, `schedule-reorder`, `calendar-grid`, `calibration`, `recurrence`, `projection`, `intervals`, `stats`, `heatmap`, and `ai/*` |
| **UI Tokens** | `src/lib/ui/*` | Paraglide-localized labels, Tailwind badges, 8-color non-warning palette, and `@lucide/svelte` icon maps |
| **Reactive Stores** | `src/lib/stores/*` | Svelte 5 rune stores: `clock.svelte.ts` (`liveClock.nowMs` + minute-aligned `minuteMs`), `timer-dialog.svelte.ts`, `day-schedule.svelte.ts`, `commands.svelte.ts`, `list-navigation.svelte.ts`, `undo-toast.svelte.ts`, and context-scoped `ai-assistant.svelte.ts` |
| **Browser Client** | `src/lib/client/*` | Browser-only helpers: `timer-alerts.svelte.ts` (Web Audio & Notifications), `toast.ts` (`toastWithUndo`), `schedule-actions.ts`, and `ai/*` command execution |
| **Shared Utils & Schemas** | `src/lib/utils/*`, `src/lib/schemas/*` | Timezone-safe `'YYYY-MM-DD'` dates, `fuse.js` fuzzy search (`fuzzy.ts`), `Intl` formatters (`i18n.ts`), and Zod validation schemas |
| **Server Services & HTTP** | `src/lib/server/*` | Transactional `userId`-scoped Drizzle services, shared HTTP helpers (`http/api.ts`), foreign-key ownership checks (`db/ownership.ts`), AES-256-GCM crypto, and AI Decision / OTLP telemetry |

### Key Codebase Invariants

- **SvelteKit 3 + Svelte 5 Runes**: Runes mode (`$state`, `$derived`, `$props`, `$effect`, `{#snippet}`) is strictly enforced in `vite.config.ts`.
- **Single-Source-of-Truth REST APIs**: Form Actions handle page-local forms only; cross-page mutations (timers, schedules, checklists, estimates, archiving, settings) live in REST endpoints under `src/routes/api/*` backed by `src/lib/server/http/api.ts` and `ownership.ts`.
- **Hard Server/Client Boundary**: Runtime imports from `#lib/server/*` inside `.svelte` or browser modules fail Vite's `server_only_import` guard.
- **Shared Menus & Live Sync**: Row actions are shared between `DropdownMenu` and `ContextMenu` via `ActionMenuItems.svelte`, and returning to a background browser tab automatically refreshes stale data via `invalidateAll()` on `visibilitychange`.

## Authentication & Multi-Tenant Security

Diem supports multiple isolated user accounts on a single self-hosted instance:

- **Password Hashing & Rotation**: Salted `node:crypto` `scrypt` verified via constant-time `timingSafeEqual` (`src/lib/server/auth/password.ts`). Rotating a password via **Settings** (`POST /api/user/password`) automatically revokes all other active browser sessions.
- **Stateful Sessions**: PostgreSQL-backed sessions (`tt_session` cookie with `HttpOnly`, `SameSite=Lax`, SHA-256 hash stored in DB, 30-day sliding expiry).
- **Central Auth Guard**: `src/hooks.server.ts` runs `sequence(handleParaglide, handleAuth)`, redirecting unauthenticated `(app)` page requests (`303 → /login`) and rejecting unauthenticated `/api/*` requests with `401 JSON`.
- **Anti-IDOR Enforcement**: Every service function takes `userId: string` first, scopes all `SELECT`/`UPDATE`/`DELETE` queries by `eq(table.userId, userId)`, and verifies ownership of every referenced foreign key via `src/lib/server/db/ownership.ts`.
- **Encrypted AI Credentials**: User BYOK keys and linked MCP tokens in `user_ai_settings` are encrypted at rest with **AES-256-GCM** (`src/lib/server/crypto/secrets.ts`, keyed via `AI_SETTINGS_ENCRYPTION_KEY`, fail-closed in production), never returned to the browser, and protected by an SSRF URL guard (`src/lib/domain/ai/url-guard.ts`).

## Persistence, Unified `active_timers` & Migrations (`0010`–`0013`)

Diem runs on **PostgreSQL 17** managed through **Drizzle ORM** (`src/lib/server/db/schema.ts`, non-destructive SQL migrations in `drizzle/`):

- **Lazy DB Proxy**: `DATABASE_URL` is read lazily on first query so `vite build` and multi-stage Docker builds succeed without a live database.
- **Unified `active_timers` Table**: Replaced separate `active_routine_timers` and session Pomodoro columns with one `active_timers` model supporting `ACTIVITY`, `PLAN_ITEM`, and `ROUTINE` targets, `stopwatch` / `countdown` modes, and segment-based pause/resume persistence.
- **Concurrent Session Integrity**: A partial unique index on `activity_sessions` (`WHERE end_at IS NULL`) prevents duplicate active timers on the same Activity while allowing concurrent timers across different Activities.
- **Bounded Queries & Pagination**: Range queries enforce upper bounds, `/routines` bounds catalog completion history to 365 days with SQL-aggregated all-time KPIs, and detail pages paginate sessions and routine completions 30 rows per page.
- **Timezone-Safe Calendar Dates**: Calendar days (`completed_date`, `planned_date`, `due_date`) are stored as `'YYYY-MM-DD'` strings alongside `timestamptz` instants, eliminating UTC midnight drift.

### Recent Schema Migrations (`0010`–`0013`)

| Migration | Summary |
| :--- | :--- |
| `0010_unified_active_timers.sql` | Introduces `timer_mode`, `timer_target_type`, and unified `active_timers` table with segment pause/resume and backfill for open sessions |
| `0011_indexes_and_constraints.sql` | Adds missing FK/composite indexes across sessions, todos, routines, goals, and plan items, drops duplicate indexes, and enforces `CHECK` constraints |
| `0012_session_focus_quality.sql` | Adds optional `activity_sessions.focus_quality` (`smallint` `1..3` with `CHECK` constraint) |
| `0013_todos_and_monthly_recurrence.sql` | Adds `todo_priority` (`LOW`/`NORMAL`/`HIGH`), `activity_todos.due_date`, `activity_todo_checklist_items`, and `MONTHLY_DATE` routine recurrence (`target_day_of_month` `1..31`) |

```bash
# Schema workflow
bun run db:generate   # Generate SQL migration from schema.ts
bun run db:migrate    # Apply pending migrations programmatically
bun run db:studio     # Inspect database via Drizzle Studio
```

## Multi-Tier Test Suite

Diem validates business logic, database isolation, and MCP protocol behavior across three independent test tiers:

```bash
bun test                 # Fast zero-IO domain, Zod schema, and AI security unit tests
bun run test:services    # Isolated multi-tenant Postgres integration tests (tmpfs eval DB :5439)
bun run test:integration # Streamable HTTP MCP & tool integration tests
```

## Internationalization (Paraglide JS — 5 Locales)

All user-facing UI copy, date/range formatting (`src/lib/utils/i18n.ts`), and validation/error feedback are compiled type-safely via **Paraglide JS** from `messages/*.json` into `src/lib/paraglide/`. Diem ships with **five complete locales** selectable from Settings:

| Locale | Language | Message Catalog |
| :--- | :--- | :--- |
| `en` | English | `messages/en.json` |
| `it` | Italian | `messages/it.json` |
| `fr` | French | `messages/fr.json` |
| `de` | German | `messages/de.json` |
| `es` | Spanish | `messages/es.json` |

To add another locale, register its code in `project.inlang/settings.json`, mirror all keys and `{placeholders}` from `messages/en.json`, wire `INTL_LOCALES` in `src/lib/utils/i18n.ts`, and run `bun run i18n:compile`.

## Self-Hosting with Docker Compose

The repository includes a multi-stage `Dockerfile` (`oven/bun:1-alpine`, running as a **non-root `bun` user** in production), `compose.yaml` for local preview, and `compose.prod.yaml` for homelab deployments. On container startup, pending Drizzle migrations run automatically before handing off to Bun:

```dockerfile
CMD ["sh", "-c", "bun run src/lib/server/db/migrate.ts && exec bun build/index.js"]
```

### Production Compose (`compose.prod.yaml` + Optional MCP Sidecar)

The production Compose file keeps PostgreSQL isolated on the internal bridge network, binds the app to loopback (`127.0.0.1`), and packages the Streamable HTTP MCP server under an optional `mcp` profile:

```bash
# Core web app + PostgreSQL 17
docker compose -f compose.prod.yaml up -d --build

# Web app + PostgreSQL 17 + hardened Streamable HTTP MCP sidecar (:3001)
docker compose -f compose.prod.yaml --profile mcp up -d --build
```

```yaml
services:
  db:
    image: postgres:17-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER:-timetrack}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?Set POSTGRES_PASSWORD in .env}
      POSTGRES_DB: ${POSTGRES_DB:-timetrack}
    volumes:
      - diem-pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U ${POSTGRES_USER:-timetrack} -d ${POSTGRES_DB:-timetrack}']
      interval: 5s
      timeout: 5s
      retries: 10

  app:
    build:
      context: .
      dockerfile: Dockerfile
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    ports:
      - '127.0.0.1:5006:3000'
    environment:
      NODE_ENV: production
      PORT: 3000
      ORIGIN: ${ORIGIN:-https://diem.example.com}
      DATABASE_URL: postgres://${POSTGRES_USER:-timetrack}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB:-timetrack}
      AI_SETTINGS_ENCRYPTION_KEY: ${AI_SETTINGS_ENCRYPTION_KEY:?Set AI_SETTINGS_ENCRYPTION_KEY in .env}

  mcp:
    profiles: ['mcp']
    build:
      context: .
      dockerfile: Dockerfile
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    command: ['bun', 'mcp/http.ts']
    ports:
      - '127.0.0.1:3001:3001'
    environment:
      NODE_ENV: production
      DATABASE_URL: postgres://${POSTGRES_USER:-timetrack}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB:-timetrack}
      MCP_HOST: 0.0.0.0
      MCP_PORT: 3001
      MCP_ALLOWED_HOSTS: ${MCP_ALLOWED_HOSTS:-127.0.0.1,localhost}
      MCP_ALLOWED_ORIGINS: ${MCP_ALLOWED_ORIGINS:-http://127.0.0.1:3001,http://localhost:3001}
      MCP_RATE_LIMIT_RPM: ${MCP_RATE_LIMIT_RPM:-180}
      MCP_REQUEST_TIMEOUT_MS: ${MCP_REQUEST_TIMEOUT_MS:-30000}
      MCP_AUDIT_LOG: ${MCP_AUDIT_LOG:-.logs/mcp-audit.jsonl}

volumes:
  diem-pgdata:
```

### Homelab Best Practices

1. **Bind strictly to localhost**: Expose `127.0.0.1:<port>:3000` (and `127.0.0.1:3001:3001` for MCP) and terminate TLS through Nginx or Caddy.
2. **Keep PostgreSQL internal**: Omit host port mapping on `db` in production so Postgres stays isolated inside the Compose bridge network.
3. **Set `ORIGIN` accurately**: Match the exact HTTPS domain (e.g. `https://diem.example.com`) for SvelteKit CSRF verification.
4. **Set `AI_SETTINGS_ENCRYPTION_KEY`**: Generate a 32-byte hex key (`openssl rand -hex 32`) in `.env` so per-user AI API keys and MCP tokens are encrypted with AES-256-GCM in PostgreSQL (fail-closed in production).
5. **Lock down MCP host/origin allowlists**: When exposing the MCP sidecar over HTTPS, set `MCP_ALLOWED_HOSTS` and `MCP_ALLOWED_ORIGINS` to your exact public MCP domain.

### Reverse Proxy Examples (Nginx & Caddy)

Forward `Host`, `X-Forwarded-For`, and `X-Forwarded-Proto` cleanly so SvelteKit CSRF checks and `SameSite=Lax` cookies behave reliably over HTTPS:

```nginx
# /etc/nginx/sites-available/diem.conf
server {
    listen 443 ssl http2;
    server_name diem.example.com;

    ssl_certificate     /etc/letsencrypt/live/diem.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/diem.example.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:5006;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Or with **Caddy** (automatic TLS certificates out of the box, including an optional MCP subdomain):

```caddy
diem.example.com {
    reverse_proxy 127.0.0.1:5006
}

mcp.example.com {
    reverse_proxy 127.0.0.1:3001
}
```

### PostgreSQL Backup & Restore

Back up your self-hosted database cleanly with `pg_dump` in custom compressed format without stopping the application:

```bash
# Create a timestamped compressed backup from the Compose db service
docker compose -f compose.prod.yaml exec -T db pg_dump \
  -U timetrack -d timetrack -Fc \
  > "backup-diem-$(date +%Y-%m-%d).dump"

# Restore into a fresh database
docker compose -f compose.prod.yaml exec -T db pg_restore \
  -U timetrack -d timetrack --clean --if-exists --no-owner \
  < backup-diem-2026-12-12.dump
```

<Callout variant="warning" title="Keep AI_SETTINGS_ENCRYPTION_KEY Alongside Backups">
	Store <code>AI_SETTINGS_ENCRYPTION_KEY</code> in your secrets manager alongside database backups. Restoring <code>user_ai_settings</code> without the matching encryption key prevents decrypting previously saved BYOK credentials.
</Callout>
