---
title: Getting Started
description: Requirements, local Bun and PostgreSQL setup, Docker Compose (including the MCP profile), database migrations, and the demo workspace.
---

<script lang="ts">
	import Callout from '#lib/components/docs/Callout.svelte';
</script>

Diem (repository: [`FerrarioChristian/diem`](https://github.com/FerrarioChristian/diem)) is a self-hosted, multi-user personal productivity workspace built on **SvelteKit 3 (Svelte 5 Runes)**, **Bun**, **PostgreSQL 17**, and **Drizzle ORM**. It ships in **5 languages** (`en`, `it`, `fr`, `de`, `es`) out of the box.

This guide walks through starting a local development environment or launching the full stack (with optional MCP server) via Docker Compose.

## Prerequisites

Make sure the following tools are available on your machine:

- **Bun** `>= 1.2` (runtime, package manager, and test runner)
- **Docker** with Docker Compose (for PostgreSQL 17 or full-stack self-hosting)
- **Git**

<Callout variant="tip" title="Native PostgreSQL">
	If you already run PostgreSQL 17 natively on your machine, you can skip Docker and point <code>DATABASE_URL</code> directly to your local database.
</Callout>

## 1. Clone and Configure Environment

Clone the repository and create your local `.env` file from the provided template:

```bash
git clone https://github.com/FerrarioChristian/diem.git
cd diem
cp .env.example .env
```

Inspect `.env` and set a PostgreSQL password (plus a 32-byte encryption key if you plan to store BYOK AI keys or MCP tokens in Settings):

```dotenv
# PostgreSQL connection string (works with local PostgreSQL 17 or Docker Compose)
DATABASE_URL="postgres://timetrack:YOUR_LOCAL_PASSWORD@localhost:5432/timetrack"

# Docker Compose PostgreSQL defaults
POSTGRES_USER=timetrack
POSTGRES_PASSWORD=YOUR_LOCAL_PASSWORD
POSTGRES_DB=timetrack
POSTGRES_PORT=5432

# App runtime configuration
PORT=3000
ORIGIN=http://localhost:3000

# Required in production to encrypt saved AI API keys / MCP tokens (openssl rand -hex 32)
AI_SETTINGS_ENCRYPTION_KEY=
```

<Callout variant="warning" title="CSRF Protection in Production">
	When running behind a reverse proxy, set <code>ORIGIN</code> to your exact public HTTPS URL (for example <code>https://diem.example.com</code>). SvelteKit validates this header on form actions and state mutations.
</Callout>

## 2. Install Dependencies and Start PostgreSQL

Install packages with Bun, boot the `postgres:17-alpine` container, and apply Drizzle migrations:

```bash
bun install
bun run db:start      # Starts postgres:17-alpine via Docker Compose (bound to 127.0.0.1)
bun run db:migrate    # Applies Drizzle SQL migrations in drizzle/
bun run db:seed       # Optional: seeds the idempotent demo workspace
```

`bun run db:seed` creates a complete demo account with sample categories, activities, first-class todos, routines, goals, and sessions. Every seed check is scoped strictly to the demo user, so it is safe to run alongside real user accounts.

## 3. Start the Development Server

Run Vite through Bun:

```bash
bun run dev
```

Open `http://localhost:5173` in your browser. From the login screen you can either register a personal account or sign in immediately with the demo workspace:

| Field | Demo Credential |
| :--- | :--- |
| **Username** | `demo` |
| **Password** | `demo1234` |

## First-Run Personalization (`/settings`)

Once signed in, visit **Settings** (`/settings`) to tailor Diem to your rhythm:

- **Timezone & Daily Rhythm**: Pick your IANA timezone, default wake time, bedtime (including overnight schedules past midnight), and sleep target.
- **Language**: Switch seamlessly between **English**, **Italian**, **French**, **German**, and **Spanish** (stored in a cookie via Paraglide JS).
- **Timer Audio & Notifications**: Toggle completion chimes (enabled by default) and opt-in browser notifications for Countdown and Pomodoro transitions.
- **Account Security**: Rotate your password at any time — Diem automatically revokes all other active browser sessions.

## Quick Full-Stack Preview (Docker Compose)

If you prefer to run the compiled production bundle without installing Bun locally, Docker Compose builds the non-root `oven/bun:1-alpine` image, runs pending Drizzle migrations automatically on boot, and starts the server:

```bash
cp .env.example .env
# Set POSTGRES_PASSWORD, ORIGIN, and AI_SETTINGS_ENCRYPTION_KEY in .env
docker compose up -d --build
```

The production build listens on `http://localhost:3000` (or the `PORT` configured in `.env`).

For production homelab deployments using `compose.prod.yaml`, you can also enable the hardened Streamable HTTP MCP sidecar with the optional `mcp` profile:

```bash
docker compose -f compose.prod.yaml --profile mcp up -d --build
```

## Essential Scripts

| Command | Purpose |
| :--- | :--- |
| `bun run dev` | Start Vite dev server under Bun |
| `bun run check` | Compile Paraglide i18n (5 locales), run `svelte-kit sync`, and run strict `svelte-check` |
| `bun run lint` | Run Prettier formatting check and ESLint (Svelte 5 + TypeScript) |
| `bun test` | Run zero-IO pure domain unit tests in `tests/domain/*.test.ts` |
| `bun run test:services` | Run isolated multi-tenant Postgres integration tests (`tests/integration/*.test.ts`) |
| `bun run test:integration` | Run MCP HTTP & tool integration tests (`tests/mcp/*.test.ts`) |
| `bun run build` | Build production SSR + client bundle (`@sveltejs/adapter-node`) |
| `bun run db:generate` | Generate a non-destructive Drizzle SQL migration from `schema.ts` |
| `bun run db:migrate` | Apply pending SQL migrations |
| `bun run db:studio` | Open Drizzle Studio to inspect tables |
| `bun run mcp` | Start the Diem MCP server on `stdio` |
| `bun run mcp:http` | Start the hardened Streamable HTTP MCP server on `127.0.0.1:3001/mcp` |
| `bun run telemetry:start` | Start local Arize Phoenix OTLP trace viewer (`http://127.0.0.1:6006`) |

## Next Steps

- Read [Core Concepts](/docs/core-concepts) to learn how Activities, Blocks, First-Class Todos, Routines, the 3-Mode Timer, and the Overnight Day Cycle fit together.
- Walk through the [Daily Workflow](/docs/daily-workflow) to use Today, Tomorrow, Calendar, and Statistics effectively.
- Explore [Keyboard Shortcuts](/docs/keyboard-shortcuts) to operate Diem without touching the mouse.
