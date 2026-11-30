# Smart Voice Khata

A **deterministic, shared credit ledger** for Indian business owners and their customers — with **Telugu/English/mixed voice entry** (Sarvam AI), **Supabase PostgreSQL + Google Auth**, **realtime SSE sync**, **profile photos**, and a **mobile-first web app**.

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         Mobile-First Web App                            │
│              backend/web/ (index.html, styles.css, app.js)              │
│  • Owner & Customer Views   • Profile Photo Upload (256×256 JPEG)       │
│  • QR Invite + Camera Scan  • Telugu/English Voice + Web Speech TTS     │
│  • Date-Grouped Ledger      • Monthly Analytics + Custom Month Picker   │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ HTTPS / SSE (/ledgers/:id/stream)
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                      Bun + Hono API Server (backend/)                   │
│                                                                         │
│  Auth Layer (src/http/routes/auth.ts)                                   │
│    • Supabase Auth (Google OAuth -> /auth/supabase/start & /exchange)   │
│    • Direct Google OAuth2 + PKCE (/auth/google/start & /callback)       │
│    • JWT Access Tokens + Rotating Refresh Sessions                      │
│                                                                         │
│  Voice AI Guardrail (src/voice/)                                        │
│    • Sarvam saaras:v4 STT + sarvam-105b-conversations extraction        │
│    • Strict Zod schema validation -> Server Drafts (never auto-commits) │
│                                                                         │
│  Deterministic Ledger Kernel (src/ledger/ & src/data/ledger.ts)         │
│    • Integer BigInt paise arithmetic (INR)                              │
│    • Append-only events + Idempotency keys + Reversal-based corrections │
│    • Policy enforcement (only owner/staff can write; customer read-only)│
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ postgres.js (SSL)
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                    Supabase PostgreSQL (vofyayekusefujgodbsx)           │
│   users • sessions • businesses • memberships • relationships           │
│   invitations • ledgers • ledger_events • purchase_lines • drafts       │
│   commands • outbox • login_codes • oauth_states                        │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Key Features

| Module | What it does |
|---|---|
| **Deterministic Shared Ledger** | Append-only event-sourced ledger in integer paise (`BigInt`). Corrections create atomic reversal + replacement pairs. |
| **Voice-First (Telugu / English)** | Records `audio/webm` / `video/webm`, transcribes via Sarvam `saaras:v4`, extracts structured items/payments via `sarvam-105b-conversations`, validates with `.strict()` Zod, and stages a draft for human confirmation. |
| **Running Balance & Settled History** | Shows purchase subtotals (`Total: ₹X`), payment math (`₹X − ₹Y → Bal ₹Z`), and collapses settled cycles when balance reaches `₹0`. |
| **Profile Photos** | Camera/gallery upload cropped to 256×256 JPEG (`POST /me/avatar`), shown on customer cards, business cards, and ledger headers so users can identify faces immediately. |
| **QR Connect & Realtime Sync** | Single-use QR / link invitations (`48h` expiry) and live Server-Sent Events (`GET /ledgers/:id/stream`) so owner and customer see updates instantly. |
| **Analytics + Month Picker** | Homepage always tracks **This month** (resets to `₹0` on a new month); **Analytics** lets you pick any historical month (`?month=YYYY-MM`) or preset (`this_month`, `last_30_days`, `all_time`). |

---

## Quick Start (Local + Supabase)

### 1. Configure Environment
```bash
cd backend
cp .env.example .env
```
Fill in `backend/.env`:
- `DATABASE_URL` — Your Supabase PostgreSQL connection string (from Supabase Dashboard → **Project Settings → Database → Connection string**).
- `AUTH_PROVIDER=supabase`
- `SUPABASE_URL=https://vofyayekusefujgodbsx.supabase.co`
- `SUPABASE_ANON_KEY=...`
- `SARVAM_API_KEY=...` (for Telugu/English voice transcription & extraction)
- `JWT_SECRET=...` (generate with `openssl rand -base64 48`)

### 2. Configure Google OAuth in Supabase
1. In **Supabase Dashboard → Authentication → Providers → Google**, enable Google and paste your Google Client ID & Client Secret.
2. In **Authentication → URL Configuration**, add Redirect URLs:
   - `http://localhost:8787/auth/supabase/callback` (local)
   - `https://<your-deployed-domain>/auth/supabase/callback` (production)

### 3. Install, Migrate & Run
```bash
cd backend
bun install
bun run migrate
bun run dev
```
Open `http://localhost:8787`.

---

## Verification & Tests

```bash
cd backend
./node_modules/.bin/tsc --noEmit   # TypeScript type check
bun test                           # 126 unit & integration tests
bun run verify:web                 # 7-step full-stack HTTP + SSE + Voice E2E
bun run voice:benchmark            # 8-case voice extraction benchmark
```

---

## Repository Structure

```
book/
├── README.md                  # Project overview & setup
├── STATE.md                   # Verification & gate ledger
├── backend/
│   ├── migrations/            # SQL schema migrations (001–003)
│   ├── src/
│   │   ├── auth/              # JWT, PKCE, Google OAuth providers
│   │   ├── data/              # PostgreSQL queries (ledger, analytics, users, drafts)
│   │   ├── db/                # postgres.js client (auto-SSL for Supabase) & migrator
│   │   ├── http/              # Hono app, routes, rate limiter, CSP headers
│   │   ├── ledger/            # Pure deterministic paise math & state machine
│   │   └── voice/             # Sarvam AI client + strict Zod extraction schemas
│   ├── web/                   # Mobile-first SPA (HTML/CSS/JS)
│   ├── scripts/               # E2E, voice benchmark, doctor scripts
│   └── tests/                 # 15 test suites (126 tests)
└── docs/                      # Architecture & deployment references
```

---

## Boundary & Safety
- Records credit transactions; **does not** move money, access bank accounts, or verify UPI/PhonePe transfers.
- **No silent AI writes**: voice extraction only populates a server draft (`open`); only an explicit user-confirmed deterministic command writes to `ledger_events`.
- Customer role is read-only at the policy layer (`canWrite = false`).
