# Deployment & Production Readiness Guide

This guide covers deploying the Smart Voice Khata backend + web application + PostgreSQL.
Do **not** deploy or publish without explicit user authorization.

## 1. Required Environment Variables (`NODE_ENV=production`)
- `NODE_ENV=production`
- `PORT=8787` (or platform-assigned port)
- `DATABASE_URL=postgres://<user>:<pass>@<host>:5432/<db>` (least-privilege DB role, TLS enabled)
- `JWT_SECRET=<at least 32 random bytes, e.g. openssl rand -base64 48>`
- `AUTH_PROVIDER=google`
- `GOOGLE_CLIENT_ID=<Web OAuth client ID>`
- `GOOGLE_CLIENT_SECRET=<rotated Web OAuth client secret>`
- `GOOGLE_REDIRECT_URI=https://<your-backend-domain>/auth/google/callback`
- `APP_ORIGIN=https://<your-backend-domain>`
- `VOICE_PROVIDER=sarvam`
- `SARVAM_API_KEY=<rotated Sarvam API key>`

Startup guardrails in `src/config.ts` automatically refuse to boot in `production` if `AUTH_PROVIDER=dev`, `VOICE_PROVIDER=test_rule`, or the default `JWT_SECRET` is set.

## 2. Google Cloud OAuth Checklist
1. Rotate any `GOOGLE_CLIENT_SECRET` shared during development.
2. Add `https://<your-backend-domain>/auth/google/callback` to **Authorized redirect URIs**.
3. Publish the OAuth consent screen (only `openid email profile` non-sensitive scopes are used).

## 3. Database Migrations & Backups (`T13`)
- Run migrations before traffic: `bun run migrate`
- Automated daily `pg_dump` backups with periodic restore drills:
  ```bash
  pg_dump "$DATABASE_URL" > backup.sql
  createdb khata_restore_check && psql khata_restore_check < backup.sql
  ```

## 4. Security & Operations Checklist
- Terminate TLS (HTTPS) at your reverse proxy / load balancer; set `trustProxy: true` on `rateLimit` only if behind a single trusted proxy.
- Never log request bodies, JWTs, API keys, or audio buffers.
- Rotate `JWT_SECRET`, `GOOGLE_CLIENT_SECRET`, and `SARVAM_API_KEY` on a regular schedule.
