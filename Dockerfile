FROM oven/bun:1-alpine AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts

FROM oven/bun:1-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN bun run i18n:compile && bun run build

FROM oven/bun:1-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts --production

COPY --from=builder /app/build ./build
COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/src/lib ./src/lib
COPY --from=builder /app/mcp ./mcp
COPY --from=builder /app/tsconfig.json ./tsconfig.json

EXPOSE 3000 3001

USER bun

CMD ["sh", "-c", "bun run src/lib/server/db/migrate.ts && exec bun build/index.js"]
