# Smart Voice Khata

A **deterministic, shared credit ledger** for Indian business owners and their customers — built for voice-first entry (Telugu, English, and code-mixed speech or **Wispr Flow** dictation), synchronized owner/customer views, and zero-secret Docker startup.

---

## Problem & Solution

**Problem:** Local shopkeepers, rice/flour mills, and rural businesses still track credit (*khata*) in paper notebooks. Handwritten entries are hard to search, easy to dispute, and invisible to customers until settlement time.

**Solution:** Smart Voice Khata replaces paper notebooks with a **single canonical, event-sourced ledger** shared in real time between shop owner and customer:
- **Left side:** item name, quantity, unit, unit price, date & time.
- **Right side:** signed amount (`+₹6,000` purchases, `−₹3,000` payments).
- **Bottom:** pinned live outstanding balance.
- **Voice & Wispr Flow:** speak or dictate transactions, preview `quantity × unit price` before saving, apply corrections (e.g. `₹200 → ₹250`), and confirm explicitly. **No AI model ever calculates authoritative money or commits without user confirmation.**

---

## Architecture Summary

```
┌─────────────────────────────────────────────────────────────────────────┐
│                    Responsive Web App (port 3000)                       │
│              backend/web/ (index.html, styles.css, app.js)              │
│  • Owner & Customer Dashboards   • Profile Photo Upload (256×256 JPEG)  │
│  • QR Invite + Camera Scan       • Wispr Flow / Text + Voice Review     │
│  • Shared Chronological Ledger   • Monthly Analytics + Month Picker     │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ HTTP / SSE (/ledgers/:id/stream)
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                     Bun + Hono API Server (backend/)                    │
│  • Auth: Zero-secret Dev/Demo | Supabase Google OAuth | Direct Google   │
│  • Voice / Text Guardrail: Sarvam AI (optional) or Local Rule Parser    │
│    -> Strict Zod schema -> Server Drafts (never auto-commits)           │
│  • Deterministic Ledger Kernel: BigInt paise, Idempotency-Key,          │
│    Reversal + Replacement corrections, Role & Tenant Policy Enforcement │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ postgres.js (auto-migrations)
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                    PostgreSQL 17 (Docker or Supabase)                   │
│   users • sessions • businesses • memberships • relationships • drafts  │
│   invitations • ledgers • ledger_events • purchase_lines • commands     │
│   outbox • login_codes • oauth_states • schema_migrations               │
└─────────────────────────────────────────────────────────────────────────┘
```

---

## Technology Stack

- **Runtime & HTTP:** Bun `1.x`, TypeScript, Hono, Zod, `jose` (JWT)
- **Database:** PostgreSQL 17 (`postgres` / `postgres.js`, forward-only SQL migrations)
- **Frontend:** Vanilla HTML/CSS/JS mobile-first SPA (430px frame, responsive, light/dark theme, Web Speech API TTS)
- **Containerization:** Docker + Docker Compose (`postgres:17-alpine` + `oven/bun:1-alpine`)
- **Optional Integrations:** Wispr Flow (OS dictation into text inputs), Sarvam AI (`saaras:v4` + `sarvam-105b-conversations`), Supabase Auth (Google OAuth)

---

## Prerequisites

- **Docker & Docker Compose** (recommended — zero local setup, no API keys or `.env` needed)
- *Optional for local non-Docker dev:* [Bun](https://bun.sh) `>= 1.2` and PostgreSQL `16/17`

---

## Docker Quick Start (Zero-Secret Startup)

Run the entire stack with a single command — **no `.env` file or external API keys required**:

```bash
docker compose up --build
```

- **Application URL:** [http://localhost:3000](http://localhost:3000)
- PostgreSQL 17 starts automatically, waits for healthcheck, runs SQL migrations (`001`–`003`), and persists data in the `khata_pgdata` volume.
- To stop: `docker compose down` (data persists) or `docker compose down -v` (reset database).

---

## Demo Account Instructions

When running in default local/Docker mode (`AUTH_PROVIDER=dev`), the welcome screen provides **1-click Demo Accounts** (clearly labeled as synthetic local sandbox data):

1. Open [http://localhost:3000](http://localhost:3000).
2. Click **Demo: Shop Owner** to sign in as `Sri Lakshmi Mill (Demo)` with connected customer `Ravi Kumar (Demo)`.
3. Open `Ravi Kumar (Demo)`'s ledger to test purchases, payments, corrections, and analytics.
4. Sign out from **Profile** and click **Demo: Customer** (or open a second incognito window) to view the exact same synchronized ledger from the customer's read-only perspective.

---

## Wispr Flow Usage Instructions

[Wispr Flow](https://wisprflow.ai/) operates at the OS level (macOS / Windows / iOS / Android) by dictating speech into any focused text field:

1. Open any customer ledger as the Shop Owner.
2. Focus the **Wispr Flow / Text entry** input box at the bottom of the ledger.
3. Dictate naturally with Wispr Flow (e.g. `"20 rice bags 300"`, `"Paid 3000 PhonePe"`, or `"Paid 3000 cash"`).
4. Click **Preview** (or press `Enter`). When no external AI key is configured, the app routes your text to its **offline deterministic local parser** (`POST /drafts/parse-text`) and opens the **Review** card showing `20 × ₹300 = ₹6,000`.
5. To test a correction before saving, type or dictate `"Actually 250 per bag"` in the correction box and click **Apply** — the preview updates to `₹5,000` before you click **Confirm & Save**.

> **Note:** Audio mic recording (`POST /voice/transcribe`) requires an external speech provider (`VOICE_PROVIDER=sarvam` + `SARVAM_API_KEY`). If unconfigured, the app fails gracefully and directs you to Wispr Flow / Text entry or Manual Entry.

---

## Environment Variables

See [`.env.example`](.env.example) for all supported variables. The app starts without copying `.env.example` to `.env`.

| Variable | Default (Docker) | Description |
|---|---|---|
| `PORT` | `3000` | HTTP server port |
| `DATABASE_URL` | `postgres://khata:...@db:5432/khata` | PostgreSQL connection string (SSL auto-enabled for `supabase.co`) |
| `JWT_SECRET` | Local dev secret | 32+ char signing secret for access tokens |
| `AUTH_PROVIDER` | `dev` | `dev` (zero-secret + demo), `supabase` (Google via Supabase), or `google` |
| `VOICE_PROVIDER` | `none` | `none` (offline local parser + manual), `test_rule`, or `sarvam` |
| `APP_ORIGIN` | `http://localhost:3000` | Public origin for CORS and OAuth callbacks |
| `SARVAM_API_KEY` | *(unset)* | Optional Sarvam AI key for Telugu/English audio transcription |
| `SUPABASE_URL` / `SUPABASE_ANON_KEY` | *(unset)* | Optional Supabase Auth settings when `AUTH_PROVIDER=supabase` |

---

## Implemented Features

- Owner & Customer roles with server-side authorization (`canWrite` enforced on every write/draft endpoint).
- Profile photo upload (`POST /me/avatar`, cropped to 256×256 JPEG) displayed on customer cards, business cards, and ledger headers.
- Single-use QR / link invitations (`POST /businesses/:id/invitations`) and live camera QR scan (`BarcodeDetector`).
- Voice/text purchase & payment extraction into server-scoped drafts, with within-draft corrections and explicit confirmation.
- Deterministic BigInt paise math, `Idempotency-Key` duplicate prevention, and atomic reversal + replacement corrections.
- Date-grouped shared ledger with running balance math (`Total: ₹X`, `₹X − ₹Y → Bal ₹Z`), settled history collapse, and `🔊` Web Speech read-aloud.
- Real-time SSE updates (`/ledgers/:id/stream`) and Monthly Analytics with custom month picker (`?month=YYYY-MM`).

---

## Known Limitations

- **External Voice AI (`SARVAM_API_KEY`) & Google OAuth:** Disabled by default in zero-secret Docker mode; audio mic transcription requires a Sarvam API key, while Wispr Flow text dictation and manual entry work fully offline.
- **Flutter Mobile Client:** Not included in this Docker prototype; the responsive web UI serves mobile viewports (`320px`–`430px`) and desktop browsers.
- **Boundary:** Records credit transactions only; does not move money, connect to bank APIs, or verify UPI/PhonePe transfers.

---

## Troubleshooting

- **Port `3000` already in use:** Stop the conflicting process or change `ports: ["3001:3000"]` in `docker-compose.yml`.
- **Docker build cache / stale DB:** Run `docker compose down -v && docker compose up --build` for a clean database reset.
- **Running unit/integration tests locally:**
  ```bash
  cd backend
  bun install
  ./node_modules/.bin/tsc --noEmit
  bun test
  ```

---

## Contributors

- **Vellorpavan** — [@Vellorpavan](https://github.com/Vellorpavan)
