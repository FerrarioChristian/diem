---
title: Architecture & Self-Hosting
description: Layered SvelteKit architecture, multi-tenant security invariants, Drizzle ORM persistence, Paraglide i18n, and Docker deployment.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
	import ArchitectureDiagram from '#lib/components/docs/ArchitectureDiagram.svelte';
</script>

Diem is structured around strict architectural boundaries so pure domain logic stays fast and testable, routes stay thin, and multi-user isolation is enforced by construction.

## Layered Architecture

Dependencies flow strictly downward:

<ArchitectureDiagram />

### Key Codebase Invariants

- **SvelteKit 3 + Svelte 5 Runes**: Runes mode (`$state`, `$derived`, `$props`, `$effect`, `{#snippet}`) is strictly enforced in `vite.config.ts`. Legacy Svelte 4 syntax is disallowed.
- **shadcn-svelte Inset Shell (`rhea` / `neutral`)**: The authenticated `(app)` layout uses `Sidebar.Root` + `Sidebar.Inset` with thin page orchestrators delegating feature panels and dialogs to `src/lib/components/<feature>/*`.
- **Node Subpath Imports (`#lib/*`)**: Internal imports use `#lib/*` mapped to `./src/lib/*` in `package.json` with explicit `.js` extensions.
- **Hard Server/Client Boundary**: Runtime imports from `#lib/server/*` inside `.svelte` or browser modules fail Vite's `server_only_import` guard. Pure cross-environment algorithms (date helpers, focus compatibility, heatmap math) live in `src/lib/utils/` and `src/lib/domain/`.
- **Zero-IO Domain Tests**: Recurrence evaluation, overnight day-cycle resolution, real-time budget pacing, tomorrow capacity/overlap detection, and midnight session splitting execute in milliseconds under `bun test`.

## Authentication & Multi-Tenant Security

Diem supports multiple isolated user accounts on a single self-hosted instance:

- **Password Hashing**: Salted `node:crypto` `scrypt` verified via constant-time `timingSafeEqual` (`src/lib/server/auth/password.ts`).
- **Stateful Sessions**: PostgreSQL-backed sessions (`tt_session` cookie with `HttpOnly`, `SameSite=Lax`, SHA-256 hash stored in DB, 30-day sliding expiry).
- **Central Auth Guard**: `src/hooks.server.ts` runs `sequence(handleParaglide, handleAuth)`, redirecting unauthenticated `(app)` page requests (`303 → /login`) and rejecting unauthenticated `/api/*` requests with `401 JSON`.
- **Anti-IDOR Enforcement**: Every service function accepts `userId: string` as its first argument, scopes every query and mutation by `eq(table.userId, userId)`, and verifies ownership of every referenced foreign key (`categoryId`, `activityId`, `planItemId`, `todoId`).
- **Encrypted AI Credentials**: User BYOK keys and linked MCP tokens in `user_ai_settings` are encrypted at rest with **AES-256-GCM** (`src/lib/server/crypto/secrets.ts`, keyed via `AI_SETTINGS_ENCRYPTION_KEY`), never returned to the browser, and protected by an SSRF URL guard (`src/lib/domain/ai-url.ts`).

## Persistence & Database Design

Diem runs on **PostgreSQL 17** managed through **Drizzle ORM** (`src/lib/server/db/schema.ts`, SQL migrations in `drizzle/`):

- **Lazy DB Proxy**: `DATABASE_URL` is read lazily on first query rather than module evaluation, allowing `vite build` and multi-stage Docker builds to succeed without a live database.
- **Concurrent Session Integrity**: A partial unique index on `activity_sessions` (`WHERE end_at IS NULL`) prevents duplicate active timers on the same Activity while allowing concurrent timers across different Activities.
- **Non-Destructive Deletion**: Deleting a Category or Activity applies `ON DELETE SET NULL` to historical references so past tracked sessions and analytics remain intact.
- **Timezone-Safe Calendar Dates**: Calendar days (`completed_date`, `planned_date`) are stored as `'YYYY-MM-DD'` strings alongside `timestamptz` instants, eliminating UTC midnight drift on streaks and heatmaps.

```bash
# Schema workflow
bun run db:generate   # Generate SQL migration from schema.ts
bun run db:migrate    # Apply pending migrations programmatically
bun run db:studio     # Inspect database via Drizzle Studio
```

## Internationalization (Paraglide JS)

All user-facing UI strings are compiled type-safely via **Paraglide JS** from `messages/*.json` into `src/lib/paraglide/`. Diem ships with **five complete locales** selectable from Settings:

| Locale | Language | Message Catalog |
| :--- | :--- | :--- |
| `en` | English | `messages/en.json` |
| `it` | Italian | `messages/it.json` |
| `fr` | French | `messages/fr.json` |
| `de` | German | `messages/de.json` |
| `es` | Spanish | `messages/es.json` |

To add another locale, register its code in `project.inlang/settings.json`, mirror keys from `messages/en.json`, and run `bun run i18n:compile`.

## Self-Hosting with Docker Compose

The repository includes a multi-stage `Dockerfile` (`oven/bun:1-alpine`) and `compose.yaml` tailored for self-hosting. On container startup, the entrypoint runs pending Drizzle migrations automatically before handing off to Bun:

```dockerfile
CMD ["sh", "-c", "bun run src/lib/server/db/migrate.ts && exec bun build/index.js"]
```

### Standard Production Setup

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
      - pgdata:/var/lib/postgresql/data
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
      - '127.0.0.1:${PORT:-3000}:3000'
    environment:
      NODE_ENV: production
      PORT: 3000
      ORIGIN: ${ORIGIN:-https://diem.example.com}
      DATABASE_URL: postgres://${POSTGRES_USER:-timetrack}:${POSTGRES_PASSWORD}@db:5432/${POSTGRES_DB:-timetrack}
      AI_SETTINGS_ENCRYPTION_KEY: ${AI_SETTINGS_ENCRYPTION_KEY:?Set AI_SETTINGS_ENCRYPTION_KEY in .env}
      SEED_DEMO_ON_START: ${SEED_DEMO_ON_START:-false}

volumes:
  pgdata:
```

### Homelab Best Practices

1. **Bind strictly to localhost**: Expose `127.0.0.1:3000:3000` and terminate TLS through Nginx or Caddy.
2. **Keep PostgreSQL internal**: Omit host port mapping on `db` in production so Postgres stays isolated inside the Compose bridge network.
3. **Set `ORIGIN` accurately**: Match the exact HTTPS domain (e.g. `https://diem.example.com`) for SvelteKit CSRF verification.
4. **Set `AI_SETTINGS_ENCRYPTION_KEY`**: Generate a 32-byte hex key (`openssl rand -hex 32`) in `.env` so per-user AI API keys and MCP tokens are encrypted with AES-256-GCM in PostgreSQL (fail-closed in production).
5. **Disable demo auto-seeding when restoring backups**: Set `SEED_DEMO_ON_START=false` on existing production databases.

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
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Or with **Caddy** (automatic TLS certificates out of the box):

```caddy
diem.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

### PostgreSQL Backup & Restore

Back up your self-hosted database cleanly with `pg_dump` in custom compressed format without stopping the application:

```bash
# Create a timestamped compressed backup from the Compose db service
docker compose exec -T db pg_dump \
  -U timetrack -d timetrack -Fc \
  > "backup-diem-$(date +%Y-%m-%d).dump"

# Restore into a fresh database (ensure SEED_DEMO_ON_START=false in .env)
docker compose exec -T db pg_restore \
  -U timetrack -d timetrack --clean --if-exists --no-owner \
  < backup-diem-2026-12-12.dump
```

<Callout variant="warning" title="Restoring onto an existing host">
	Always set <code>SEED_DEMO_ON_START=false</code> in <code>.env</code> before booting the app container against a restored production database so the startup script skips demo seeding.
</Callout>
