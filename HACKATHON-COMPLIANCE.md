# Smart Voice Khata — Round 2 Hackathon Compliance Report

**Scope:** Round 2 Rule 1 — GitHub source code & Docker-ready prototype  
**Verified on:** `2026-11-30`

---

## Compliance Matrix

| # | Requirement | Status | Evidence | Notes / Blockers |
|---|---|---|---|---|
| 1.1 | Public-ready GitHub repository (source, lockfiles, docs, `.gitignore`) | **PASS** | `git status --short`; `backend/bun.lock`, `backend/package.json`, `README.md`, `.gitignore` present | Not pushed remotely without explicit user approval |
| 1.2 | No secrets/credentials in repo or Docker image | **PASS** | `git grep` secret scan found 0 real keys (only `.env.example` placeholder); `.dockerignore` excludes `.env`, `.env.*`, `.git`, `audit/` | `.env` and `backend/.env` are gitignored |
| 1.3 | Meaningful original code (≥ ~300 LOC) | **PASS** | `backend/src/` + `backend/web/` + `backend/tests/` (>3,000 LOC TypeScript/JS/SQL/CSS) | — |
| 2.1 | Complete Docker setup (`Dockerfile`, `docker-compose.yml`, `.dockerignore`, DB, auto-migrations, volume, healthchecks) | **PASS** | `Dockerfile`, `docker-compose.yml`, `.dockerignore`; `docker compose logs app` showed `Applied migrations: 001_init.sql, 002_login_codes.sql, 003_drafts_and_profile.sql`; `book-db-1` healthy | — |
| 2.2 | `docker compose up --build` exposes port `3000` (unless documented constraint) | **PASS** | `docker-compose.yml` maps `${HOST_PORT:-3000}:3000`. On this workstation `ssh` PID 3128 held `127.0.0.1:3000`, so Docker stack was verified on `HOST_PORT=3001` (`http://localhost:3001/health` → `{"ok":true,"env":"development"}`) | Default port is `3000` on any clean host |
| 2.3 | Actual Smart Voice Khata app served on `/` + responsive layout | **PASS** | `GET http://localhost:3001/` returned full `Smart Voice Khata` SPA HTML (`backend/web/index.html`, `app.js`, `styles.css` with 430px mobile frame & `@media (max-width: 400px)`) | Automated Chrome DevTools MCP attach was unavailable (`DevToolsActivePort` not enabled) |
| 3.1 | Zero-secret startup (no `.env`, no OpenAI/Google/Wispr/Sarvam keys) | **PASS** | `book-app-1` started with `AUTH_PROVIDER=dev`, `VOICE_PROVIDER=none`, zero `.env` mounted | — |
| 3.2 | External services fail gracefully with clear message | **PASS** | `POST /voice/transcribe` returned `503 VOICE_NOT_CONFIGURED`; UI directs user to Wispr Flow / Text entry or Manual Entry | — |
| 4.1 | `.env.example` with all supported variables & placeholders | **PASS** | Root `.env.example` and `backend/.env.example` | — |
| 5.1 | Wispr Flow text-entry + offline local parser | **PASS** | Ledger UI has `#wispr-text-input` + `#wispr-correct-input` calling `POST /drafts/parse-text` (local `TestRuleVoiceProvider` when `VOICE_PROVIDER=none`) | — |
| 5.2 | Optional seeded demo accounts (Owner + Customer, clearly labeled) | **PASS** | `POST /auth/demo/seed` (`role: "owner" \| "customer"`) + Welcome UI buttons + `DEMO ACCOUNT (Synthetic)` banner | Refused when `NODE_ENV=production` |
| 5.3 | Mandatory Acceptance Scenario (`20 rice bags × ₹300 = ₹6,000` → `−₹3,000 PhonePe = ₹3,000` → `−₹3,000 cash = ₹0`, identical Owner/Customer views) | **PASS** | Executed live against Docker stack (`http://localhost:3001`): `600000` → `300000` → `0` paise; owner & customer `GET /ledgers/:id/events` identical; customer write returned `403` | — |
| 5.4 | Pre-confirm correction (`₹200 → ₹250`) | **PASS** | `POST /drafts/parse-text` (`"10 rice bags 200"` → `200000` paise, then `"Actually 250 per bag"` → `250000` paise) | — |
| 5.5 | Post-commit correction, duplicate prevention (`Idempotency-Key`), restart persistence | **PASS** | Duplicate `Idempotency-Key` returned `replayed: true` with same event ID; different payload rejected (`DUPLICATE_KEY_MISMATCH`); `POST /ledgers/:id/corrections` adjusted `₹500 → ₹400`; `docker compose restart app` preserved `balancePaise=40000` | — |
| 5.6 | Automated TypeScript & Test Suite | **PASS** | `./node_modules/.bin/tsc --noEmit` (exit `0`), `bun test` (**126 pass, 0 fail, 1551 expect() calls**), `bun run verify:web` (**7/7**) | — |
| 5.7 | Live Browser Visual Inspection of Docker `:3001` | **NOT VERIFIED** | — | Chrome remote debugging (`DevToolsActivePort`) was not enabled on this host |
