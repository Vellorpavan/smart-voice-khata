FROM oven/bun:1-alpine

WORKDIR /app

# Copy lockfile and package manifest first for layer caching
COPY backend/package.json backend/bun.lock ./
RUN bun install --frozen-lockfile

# Copy backend source, SQL migrations, and web UI
COPY backend/src ./src
COPY backend/migrations ./migrations
COPY backend/web ./web
COPY backend/tsconfig.json ./tsconfig.json

ENV NODE_ENV=development
ENV PORT=3000

EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=5s --start-period=15s --retries=5 \
  CMD bun -e "const r = await fetch('http://localhost:' + (process.env.PORT || 3000) + '/health'); if (!r.ok) process.exit(1);"

CMD ["bun", "run", "src/server.ts"]
