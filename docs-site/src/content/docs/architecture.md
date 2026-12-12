---
title: Architecture & Self-Hosting
description: Layered SvelteKit architecture, multi-tenant security invariants, Drizzle ORM persistence, Paraglide i18n, and Docker deployment.
---

Diem is structured around strict architectural boundaries so pure domain logic stays fast and testable, routes stay thin, and multi-user isolation is enforced by construction.

## Layered Architecture

Dependencies flow strictly downward:

```text
Routes (+page.svelte / +page.server.ts / +server.ts)
   │
   ├──► Feature & Shared Components (src/lib/components/<feature>/*, shared/*)
   │       └──► shadcn-svelte Primitives (src/lib/components/ui/*)
   │
   ├──► Zod Validation Schemas (src/lib/schemas/*)
   │
   └──► Server Services (src/lib/server/services/*)  [transactional, userId-scoped]
           ├──► Pure Domain Logic (src/lib/server/domain/* & src/lib/domain/*)
           └──► Drizzle DB Client (src/lib/server/db/*)
```

### Key Codebase Invariants

- **SvelteKit 3 + Svelte 5 Runes**: Runes mode (`$state`, `$derived`, `$props`, `$effect`, `{#snippet}`) is strictly enforced in `vite.config.ts`. Legacy Svelte 4 syntax is disallowed.
- **Node Subpath Imports (`#lib/*`)**: Internal imports use `#lib/*` mapped to `./src/lib/*` in `package.json` with explicit `.js` extensions.
- **Hard Server/Client Boundary**: Runtime imports from `#lib/server/*` inside `.svelte` or browser modules fail Vite's `server_only_import` guard. Pure cross-environment algorithms (date helpers, focus compatibility, heatmap math) live in `src/lib/utils/` and `src/lib/domain/`.
- **Zero-IO Domain Tests**: Recurrence evaluation, overnight day-cycle resolution, real-time budget pacing, tomorrow capacity/overlap detection, and midnight session splitting execute in milliseconds under `bun test`.

## Authentication & Multi-Tenant Security

Diem supports multiple isolated user accounts on a single self-hosted instance:

- **Password Hashing**: Salted `node:crypto` `scrypt` verified via constant-time `timingSafeEqual` (`src/lib/server/auth/password.ts`).
- **Stateful Sessions**: PostgreSQL-backed sessions (`tt_session` cookie with `HttpOnly`, `SameSite=Lax`, SHA-256 hash stored in DB, 30-day sliding expiry).
- **Central Auth Guard**: `src/hooks.server.ts` runs `sequence(handleParaglide, handleAuth)`, redirecting unauthenticated `(app)` page requests (`303 → /login`) and rejecting unauthenticated `/api/*` requests with `401 JSON`.
- **Anti-IDOR Enforcement**: Every service function accepts `userId: string` as its first argument, scopes every query and mutation by `eq(table.userId, userId)`, and verifies ownership of every referenced foreign key (`categoryId`, `activityId`, `planItemId`, `todoId`).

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
      SEED_DEMO_ON_START: ${SEED_DEMO_ON_START:-false}

volumes:
  pgdata:
```

### Homelab Best Practices

1. **Bind strictly to localhost**: Expose `127.0.0.1:3000:3000` and terminate TLS through Nginx or Caddy.
2. **Keep PostgreSQL internal**: Omit host port mapping on `db` in production so Postgres stays isolated inside the Compose bridge network.
3. **Set `ORIGIN` accurately**: Match the exact HTTPS domain (e.g. `https://diem.example.com`) for SvelteKit CSRF verification.
4. **Disable demo auto-seeding when restoring backups**: Set `SEED_DEMO_ON_START=false` on existing production databases.
