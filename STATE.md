# Smart Voice Khata — project state
Specification v0.1 | Status: PHASE B+ COMPLETE (API, Postgres, Google sign-in) | Gate 0: APPROVED | Gate 1: DOMAIN + ACCESS PASSING | Gate 2: API PORTION PASSING | Gate 3: GOOGLE FLOW IMPLEMENTED, AWAITING CREDENTIALS

## Gate 0 — read-only preflight (2026-11-27)

### Toolchain evidence
| Check | Result |
|---|---|
| macOS 26.2 arm64 | verified |
| Node v24.13.1 / bun 1.4.4 | verified |
| PostgreSQL 17.11 | installed and running (`pg_isready` → accepting connections) |
| Docker 29.10.0 | installed, daemon DOWN (not used) |
| Flutter / Dart | NOT FOUND |
| Xcode | Command Line Tools only — no iOS SDK, no simulators |
| CocoaPods / Android SDK / adb / Android Studio | NOT FOUND |
| gcloud CLI | NOT FOUND |
| Java | OpenJDK 25.0.2 LTS |

### Capability inventory
- GStack ~130 skills under `~/.claude/skills/`; ECC hooks at `~/.claude/.opencode/plugins/ecc-hooks.ts`.
- MCP live: `blender`, `rea` (not relevant here).
- No dedicated agent definitions; roles simulated.

### Hard blocker (unchanged)
- **No mobile build capability.** Gate 4 blocked until Flutter + Xcode + Android SDK + CocoaPods exist.

## Decisions (Gate 0) — CONFIRMED 2026-11-27
| ID | Decision | Choice |
|---|---|---|
| D01 | Stack | Flutter + TypeScript + PostgreSQL |
| D02 | Device matrix | BLOCKED |
| D03 | Auth | Google sign-in — **implemented and tested; needs OAuth client credentials** |
| D04 | Voice provider | Deferred to Gate 3 |
| D05 | Money policy | integer paise, INR, 3 qty decimals, round-half-up per line, reject overpayment |
| D06 | Offline/drafts | server-scoped drafts |
| D07 | UI palette | ui-design.md tokens |
| D08 | Agents | serial; independent review of ledger/security |
| D09 | Demo vs prod | local build; no deploy, no live credentials |

## Gate ledger
| Gate | Status | Evidence |
|---|---|---|
| 0 | APPROVED | user answers 2026-11-27 |
| 1 | PASSING (domain + access) | 104 tests, tsc clean |
| 2 | PARTIAL — API slice passes; mobile client not built | integration tests + live curl flow |
| 3 | PARTIAL — Google flow proven end-to-end with a stand-in; real Google exchange unrun | `demo:google` output; needs credentials |
| 4–5 | Not run | — |

## Phase A — ledger domain kernel (2026-11-27)
Pure TypeScript money authority. See `backend/src/ledger/`.
Reproduces the `ledger.md` fixture exactly (₹2,500 → ₹4,000 → ₹1,000 → ₹0).
Enforces integer paise, gap-free sequence, idempotent commands, no negative
outstanding, reversal+replacement corrections, revision-bound drafts.

## Phase B — HTTP API + PostgreSQL (2026-11-27)
Hono + `postgres` driver, zod validation, JWT access tokens with rotating
refresh sessions, pure authorization policy, cursor-paginated events, outbox rows.

Key properties: actor always derived from the JWT; non-participants get 404;
customers are read-only for money; every commit takes `SELECT … FOR UPDATE` on
the ledger row and replays the tested kernel before inserting.

## Phase B+ — real Google sign-in (2026-11-28)

### Changed files
| File | Purpose |
|---|---|
| `backend/migrations/002_login_codes.sql` | one-time browser→app handoff codes |
| `backend/src/data/loginCodes.ts` | create/consume/purge, atomic single use |
| `backend/src/http/types.ts` | `AppDeps.providers` injection point |
| `backend/src/http/routes/auth.ts` | rewritten: 302 start, callback, `/auth/exchange`, unverified-email guard |
| `backend/src/http/app.ts` | no 5xx logging in test env |
| `backend/tests/google-signin.test.ts` | 19 tests, deterministic fake provider |
| `backend/tests/api.integration.test.ts` | truncate list includes `login_codes` |
| `backend/scripts/google-doctor.ts` | readiness check, exits non-zero on blockers |
| `backend/scripts/google-flow-demo.ts` | live HTTP walkthrough with a fake Google |
| `backend/docs/google-signin.md` | exact Google Cloud console steps |
| `backend/README.md`, `backend/.env.example`, `backend/package.json` | docs + scripts |

### Commands and exit statuses
| Command | Result |
|---|---|
| `cd backend && ./node_modules/.bin/tsc --noEmit` | exit 0 |
| `cd backend && bun test` | exit 0 — **105 pass, 0 fail, 1190 expect() calls, 11 files** |
| `bun run scripts/google-flow-demo.ts` | exit 0 — all 8 steps pass |
| `bun run scripts/walkthrough.ts` | exit 0 — **17 steps, live HTTP + real Postgres** |
| `bun run scripts/google-doctor.ts` | exit 0 with real credentials |
| Google token endpoint (bogus code) | `invalid_grant` → client id/secret accepted |

### Walkthrough evidence (`demo:flow`, :8898, khata_test)
```
 1. two people sign in
 2. owner creates a business                    201
 3. invite + accept → one shared ledger         201
 4. invitation replay                           410
 5. 10 bags × ₹250                    balance ₹2,500.00
 6. 3 bags × ₹500                     balance ₹4,000.00
 7. ₹3,000 PhonePe                    balance ₹1,000.00
 8. customer attempts a write                   403
 9. overpayment ₹1,500 vs ₹1,000 due            422 OVERPAYMENT
10. settle_all ₹3,000 vs ₹1,000 due             422 SETTLEMENT_MISMATCH
11. settle_all actual ₹1,000         balance ₹0.00
12. retry same key + body                      200 replayed, ids match
13. retry same key, different amount           409 DUPLICATE_KEY_MISMATCH
14. both sides read identical event ids        true
15. correction → reversal + purchase  ₹1,500 → ₹1,200, history kept
16. stranger reads the ledger                  404 (no existence leak)
17. final balance ₹0.00, ledger version 4
```

### Live server evidence (:8787, real Google credentials)
```
GET /health            → 200 {"ok":true,"env":"development"}
GET /auth/google/start → 302 → accounts.google.com
  client_id    = 862542906422-…apps.googleusercontent.com
  redirect_uri = http://localhost:8787/auth/google/callback
  scope        = openid email profile
  PKCE         = S256, 43-char challenge
GET /auth/callback     → 200 text/html (dev landing page)
```

### Live demo evidence (`demo:google`)
```
1. start            → 200, state + S256 code_challenge issued
2. browser start    → 302 to accounts.google.com
3. callback         → 302 to /auth/callback?code=… ; PKCE verifier sent; no tokens in URL
4. state replay     → 400 INVALID_STATE
5. code exchange    → 200, access + refresh issued
6. /me              → 200, ravi.kumar@gmail.com / Ravi Kumar
7. code reuse       → 410 LOGIN_CODE_INVALID
8. storage          → 1 row, 64-char hash, hash ≠ code
```

### Requirement coverage (auth portion)
| Req | Covered by | Honest limit |
|---|---|---|
| R02 | Google OIDC + PKCE, JWT access, rotating refresh, logout, unverified-email refusal | Real Google token endpoint never called — no credentials |
| R18 | actor derived server-side, single-use state/codes, hash-only storage, atomic redemption | no rate limiting; RLS not enabled |

### Design choices recorded
- Tokens are never placed in a URL. The callback issues a **60-second single-use
  handoff code**; the client POSTs it to `/auth/exchange`.
- `state` is consumed with `DELETE … RETURNING` (10-minute TTL); handoff codes
  with `UPDATE … RETURNING`. Both are single-use under concurrency.
- Only SHA-256 hashes of handoff codes are persisted.
- Google identities are keyed by `(provider, sub)`, never by email — the same
  email with a different `sub` is a different user (tested).
- Unverified Google emails are refused with `403 EMAIL_NOT_VERIFIED`.
- Providers are injected through `AppDeps.providers`, so tests exercise the whole
  flow without network access.

## Phase E — published browser demo (2026-11-29)

**Repository:** https://github.com/Vellorpavan/smart-voice-khata (private, Pro plan)
**Live demo:** https://vellorpavan.github.io/smart-voice-khata/ (public)

### Why a browser demo rather than hosting the API
GitHub Pages serves static files only. It cannot run a Bun process or reach
PostgreSQL, so the real API cannot live there. The ledger kernel, however, is
pure TypeScript with no I/O — so the *same kernel* runs in the browser. The
demo is a genuine exercise of the money rules, not a mock.

### Change that made it possible
`src/ledger/canonical.ts` hashed payloads with `node:crypto`, tying the kernel to
Node. Replaced with `src/ledger/sha256.ts`, a pure TypeScript SHA-256 that runs
identically in Node, Bun and the browser. Verified against the NIST vectors and
against `node:crypto` for 200 random inputs, 12 padding boundaries, and
multi-byte UTF-8 (₹, Telugu, Hindi, emoji).

### Evidence
| Check | Result |
|---|---|
| `tsc --noEmit` | exit 0 |
| `bun test` | **112 pass, 0 fail, 1411 expect() calls, 12 files** |
| `demo:flow` (live HTTP + Postgres) | 17/17 steps |
| `demo:build` | docs/ built, 37.5 kB bundle, zero server-only imports |
| `demo:verify` (local docs/) | 13/13 steps in headless Chrome |
| `DEMO_URL=… demo:verify` (live Pages URL) | **13/13 steps against the public site** |

Browser checks, driven over the Chrome DevTools Protocol — not asserted from
source: purchase commits and updates the balance; 1.5 kg × ₹33.33 rounds to
₹50.00; a payment reduces the balance; an overpayment is refused with a message
and **writes no event**; settle-all clears the exact amount due; state survives a
reload; a correction emits a reversal plus a replacement and marks the original
`reversed`; the corrected entry can no longer be corrected; **zero console or
page errors**.

### Publishing safety
- Pages source was initially set to the repo **root**, which would have published
  `STATE.md`, `ledger.md`, `requirements.md` and the rest of the spec pack.
  Corrected to `/docs` before announcing the URL.
- Verified from outside: `/`, `/index.html`, `/main.js`, `/styles.css`,
  `/favicon.svg` → 200. `/README.md`, `/STATE.md`, `/ledger.md`,
  `/requirements.md`, `/backend/.env`, `/backend/src/...`, `/demo/src/...` → 404.
- No secret is in git history. The real `GOOGLE_CLIENT_SECRET` never entered a
  commit; only the `GOCSPX-xxxx` placeholder in `.env.example` and the format
  check in `google-doctor.ts` match the pattern. `.env` is untracked.
- `build-demo.ts` builds into a staging directory and verifies the bundle before
  replacing `docs/`. This was not the first design: an earlier version deleted
  `backend/docs/` before building and destroyed `backend/docs/google-signin.md`
  when the build failed. Restored from git; the script is now incapable of that
  failure mode.

### What the demo is not
Single device, no login, no server, no multi-user sync. Data lives in the
browser's localStorage. It demonstrates the ledger, not the product.

## Open blockers / next decisions
1. **Google client secret must be rotated** — it was shared in chat on 2026-11-28.
   Reset it in Google Cloud → Credentials, update `GOOGLE_CLIENT_SECRET` in
   `backend/.env`, re-run `bun run doctor`. The client ID needs no rotation.
2. **Browser consent not yet completed by a human** — the code path is proven, but
   no real Google sign-in has been performed end to end. Requires an account on
   the consent screen's Test users list.
3. **Mobile toolchain** — Flutter + full Xcode + Android SDK + CocoaPods.
4. **Voice provider** — unresolved until a Gate 3 benchmark with Telugu/English samples.
5. **QR connection** — invitation token exists; QR encode/scan not built.
6. **Realtime** — outbox written, no publisher/subscriber.
7. **Drafts API** — `PurchaseDraft` exists in the kernel, no HTTP endpoints.
8. **Rate limiting** on `/auth/google/start` and `/auth/exchange` before any deploy.
9. **Pages site is public while the repo is private.** Only `/docs` is served, and
   it contains no secrets, but this is a deliberate fact to confirm before adding
   anything else to that folder.

## Phase 0 preflight refresh (2026-11-29)
- **Toolchain re-verified**: macOS 26.2 arm64, Node `v24.13.1`, Bun `1.4.4`, PostgreSQL `17.11` (started via `brew services start postgresql@17`, `/tmp:5432 - accepting connections`), OpenJDK `25.0.2`. Flutter, Dart, full Xcode/iOS SDK, CocoaPods, Android SDK, and `adb` remain **NOT FOUND** (Gate 4 blocked).
- **Commands & exit statuses**:
  - `cd backend && ./node_modules/.bin/tsc --noEmit` → exit 0
  - `cd backend && bun test` → exit 0 (`112 pass, 0 fail, 1411 expect() calls, 12 files`)
  - `cd backend && bun run demo:flow` → exit 0 (17/17 steps, live HTTP + Postgres)
  - `cd backend && bun run demo:google` → exit 0 (8/8 steps)
  - `cd backend && bun run doctor` → exit 0
- **Confirmed decisions (2026-11-29)**:
  1. Auth scope (`R02`/`R04`): Google sign-in only for MVP; Phone OTP & Email auth deferred to post-MVP.
  2. Offline drafts (`R20`/`D06`): Server-scoped drafts only, with encrypted local read-only cache on mobile.
  3. Gate 0 bounds (`ledger.md`/`voice-ai.md`): max qty `999,999.999`, max unit price `₹1,00,00,000` (`1,000,000,000` paise), max `50` lines/purchase, draft TTL `24h`, max voice audio `60s / 10 MB`.
  4. Execution order: Proceed with Phases 1–3 (Backend API, Realtime Sync, Voice AI) now while mobile toolchain is set up later.
- **Open decision (Phase 3)**: Voice AI STT + extraction provider(s) for Telugu/English benchmark (`D04`).

## Phase 1 — Drafts API, Analytics, Rate Limiting, Account Deletion & OpenAPI (2026-11-29)
- **Requirements addressed**: R02 (account deletion/anonymization), R08/R09 (server-scoped revision-bound drafts), R15/R16 (business analytics & customer summary), R18/R22 (rate limiting, deleted-user JWT rejection, atomic draft confirmation & idempotent replay), T10, T13 (partial).
- **Changed / added files**:
  - `backend/migrations/003_drafts_and_profile.sql`
  - `backend/src/data/drafts.ts`, `backend/src/data/analytics.ts`, `backend/src/data/ledger.ts`, `backend/src/data/users.ts`
  - `backend/src/http/routes/drafts.ts`, `backend/src/http/routes/businesses.ts`, `backend/src/http/routes/me.ts`, `backend/src/http/routes/ledgers.ts`, `backend/src/http/routes/relationships.ts`
  - `backend/src/http/middleware.ts`, `backend/src/http/rateLimit.ts`, `backend/src/http/app.ts`
  - `backend/docs/openapi.json`
  - `backend/tests/phase1.integration.test.ts`
- **Independent security review**: 3 High, 3 Medium, 2 Low findings reported and **all 8 resolved** (proxy-safe rate limiting + bucket cap; `deleted_at IS NULL` check in `requireAuth`/`findUserById`; atomic `confirmDraft` + `commitCommandInTx` with idempotency replay; optimistic revision lock on `updateDraft`; `Asia/Kolkata` boundary on `this_month`; full `computePreviewAmounts` validation; duplicate route removal; UUID param validation).
- **Commands & exit statuses**:
  - `cd backend && ./node_modules/.bin/tsc --noEmit` → exit 0
  - `cd backend && bun test` → exit 0 (`117 pass, 0 fail, 1498 expect() calls, 13 files`)
  - `cd backend && bun run demo:flow` → exit 0 (17/17 steps)
  - `cd backend && bun run demo:google` → exit 0 (8/8 steps)

## Phase 2 — Realtime Sync & Outbox Delivery (2026-11-29)
- **Requirements addressed**: R06, R18, R20, R22, T06, T07 (outbox publisher, SSE invalidation, reconnect cursor catch-up).
- **Changed / added files**:
  - `backend/src/data/outbox.ts` (`OutboxHub` with `FOR UPDATE SKIP LOCKED` atomic dispatch & subscriber pub/sub)
  - `backend/src/http/routes/ledgers.ts` (`GET /ledgers/:id/stream` SSE endpoint with `snapshot`, `invalidate`, `ping`, `after_sequence`/`Last-Event-ID` catch-up, and `requireLedgerAccess(..., "read")`)
  - `backend/src/http/routes/drafts.ts` (dispatch outbox after `confirmDraft`)
  - `backend/src/http/types.ts`, `backend/src/http/app.ts`, `backend/src/server.ts` (wired `OutboxHub` + 2s fallback poller)
  - `backend/docs/openapi.json`
  - `backend/tests/phase2.integration.test.ts`
- **Commands & exit statuses**:
  - `cd backend && ./node_modules/.bin/tsc --noEmit` → exit `0`
  - `cd backend && bun test` → exit `0` (`120 pass, 0 fail, 1515 expect() calls, 14 files`)

## Phase 3 — Voice AI Pipeline & Benchmark Harness (2026-11-29)
- **Requirements addressed**: R07, R08, R09, R10, R11, R19, T03, T09, T12.
- **Changed / added files**:
  - `backend/src/voice/types.ts` (replaceable `SpeechToTextProvider` / `ExtractionProvider` interfaces, Gate 0 bounds: 10 MB / 60s / allowed audio MIME types)
  - `backend/src/voice/schema.ts` (`.strict()` Zod schema rejecting unexpected fields/tool calls/totals + deterministic `extractionToDraftInput` normalizer)
  - `backend/src/voice/providers.ts` (`TestRuleVoiceProvider` test/dev baseline + `HttpVoiceProvider` replaceable external adapter)
  - `backend/src/http/routes/voice.ts` (`POST /voice/transcribe` with consent/size/MIME/duration checks; `POST /drafts/interpret` creating/updating server-scoped drafts without auto-committing)
  - `backend/src/config.ts`, `backend/src/http/types.ts`, `backend/src/http/app.ts`, `backend/package.json`, `backend/docs/openapi.json`
  - `backend/scripts/voice-benchmark.ts`, `backend/tests/phase3.integration.test.ts`
- **Commands & exit statuses**:
  - `cd backend && ./node_modules/.bin/tsc --noEmit` → exit `0`
  - `cd backend && bun test` → exit `0` (`125 pass, 0 fail, 1545 expect() calls, 15 files`)
  - `cd backend && bun run voice:benchmark` → exit `0` (`8/8 passed, clean_accuracy=100.0%, false_commits=0` on synthetic baseline fixtures)
- **Honest scope / remaining blocker**:
  - `VOICE_PROVIDER=test_rule` is a deterministic test/dev baseline (explicitly refused in `NODE_ENV=production`). Real external STT/LLM vendor evaluation on consented, de-identified rural Telugu/English audio recordings is still required before certifying Gate 3 for production.
  - **Gate 4 (Flutter Mobile App)** remains blocked until Flutter, Dart, full Xcode/iOS SDK, CocoaPods, and Android SDK are installed.

## Sarvam AI + Full Web App (2026-11-29)
- **Sarvam AI integration**:
  - Installed `sarvamai@1.1.23`; verified `sarvam-105b` chat completion via `backend/scripts/sarvam-smoke.ts` (exit `0`).
  - Implemented `backend/src/voice/sarvam.ts` (`SarvamVoiceProvider`: `saaras:v4` STT in `codemix` mode + `sarvam-105b` strict JSON extraction), wired via `VOICE_PROVIDER=sarvam` in `backend/src/config.ts` and `backend/src/voice/providers.ts`.
- **Full Multi-User Web App (`backend/web/`)**:
  - Built `backend/web/index.html`, `backend/web/styles.css`, `backend/web/app.js` served from `backend/src/http/app.ts` (`/`, `/app.js`, `/styles.css`), with `GET /auth/mode` and automatic `/auth/callback` token handoff in `backend/src/http/devCallbackPage.ts`.
  - Covers Google Sign-In, Owner & Customer dashboards, invite/accept Connect flow, live SSE Shared Ledger, Voice Recording (`MediaRecorder` + consent) -> Sarvam transcription & interpretation -> Voice Review & Confirm, Manual Entry, Reversal+Replacement Corrections, Analytics, and Profile (English/Telugu, role switch, logout, account deletion).
- **Commands & exit statuses**:
  - `cd backend && ./node_modules/.bin/tsc --noEmit` → exit `0`
  - `cd backend && bun test` → exit `0` (`126 pass, 0 fail, 1551 expect() calls, 15 files`)
  - `cd backend && bun run demo:flow` → exit `0` (`17/17` steps)
  - `cd backend && bun run demo:google` → exit `0` (`8/8` steps)
  - `cd backend && bun run doctor` → exit `0` (new Google OAuth credentials verified)

- **Live server verification (2026-11-29)**: Started `bun run dev` on `:8787`, applied `003_drafts_and_profile.sql`, and user confirmed `http://localhost:8787/` is working with Google OAuth + Sarvam AI (`saaras:v4` / `sarvam-105b`).

## Phase 5 Readiness, Security Audit, Backup Drill & UI Polish (2026-11-29)
- **UI & QR enhancements**:
  - Added server-side QR SVG generation (`qrcode@1.5.4`) to `POST /businesses/:id/invitations`, rendered safely as `<img src="data:image/svg+xml;...">` on Connect (`backend/web/app.js`), plus Copy Invite Link, Disconnect Relationship button, and Light/Dark theme toggle (`backend/web/styles.css`).
- **Live Sarvam AI extraction (`sarvam-105b-conversations` + `saaras:v4`)**:
  - Verified live extraction on code-mixed Telugu-English utterance (`"Ravi purchased 10 bags, ఒక్కో బ్యాగ్ రెండు వందల యాభై రూపాయలు"`) → valid `purchase` (`10` `bag` × `25000` paise, `uncertainties: []`), with plural unit normalization in `backend/src/voice/schema.ts` and 15s timeouts + `502 VOICE_PROVIDER_ERROR` mapping in `backend/src/voice/sarvam.ts`.
- **T13 PostgreSQL Backup & Restore Drill**:
  - `pg_dump khata_dev | psql khata_restore_test`: `ORIG=2|250000` matched `REST=2|250000` (`T13_BACKUP_RESTORE_OK`).
- **Independent Phase 5 Security Audit**:
  - **0 Critical / 0 High** findings; 3 Medium & key Low findings resolved (`userId`-keyed rate limiting + `/drafts/interpret` rate limit in `app.ts`/`rateLimit.ts`, strict CSP + `X-Frame-Options: DENY` + `X-Content-Type-Options: nosniff`, Sarvam 15s timeouts, safe `<img>` QR rendering, double-submit `state.busy` guard).
- **Deployment Guide**: Added `backend/docs/deploy.md` (no deploy/push performed without explicit authorization).
- **Commands & exit statuses**:
  - `cd backend && ./node_modules/.bin/tsc --noEmit` → exit `0`
  - `cd backend && bun test` → exit `0` (`126 pass, 0 fail, 1551 expect() calls, 15 files`)
  - `cd backend && bun run demo:flow` → exit `0` (`17/17`)
  - `cd backend && bun run demo:google` → exit `0` (`8/8`)
  - `cd backend && bun run voice:benchmark` → exit `0` (`8/8`, `clean_accuracy=100.0%`, `false_commits=0`)

## Agent Architecture Audit (`/agent-architecture-audit`, 2026-11-29)
- **Scope**: 12-layer stack across `backend/src/voice/` (`sarvam.ts`, `schema.ts`, `providers.ts`), `backend/src/http/routes/voice.ts`, `backend/src/data/relationships.ts`, and `backend/web/app.js`.
- **Findings & fixes applied**:
  - **High** (Layer 10/12): `web/app.js` no longer clears `customerRef` uncertainties blindly on `PATCH /drafts/:id`.
  - **High** (Layer 8): `applyCorrectionToPayload` in `backend/src/voice/schema.ts` now handles `unit` and `method` corrections in addition to `unitPricePaise`, `quantityDecimal`, `description`, and `amountPaise`.
  - **Medium** (Layer 9): `extractionToDraftInput` in `backend/src/voice/schema.ts` validates `quantityDecimal` format & positive `unitPricePaise`, routing malformed LLM numbers to `uncertainties` instead of throwing 422 before draft review.
  - **Medium** (Layer 10): `POST /voice/transcribe` checks `Content-Length` before buffering `formData()`, and `web/app.js` sends `durationSeconds`.
- **Verification**: `tsc --noEmit` exit `0`, `bun test` **126 pass, 0 fail, 1551 expect() calls**, `bun run voice:benchmark` **8/8 passed (`clean_accuracy=100.0%`, `false_commits=0`)**.

## Full Web + Backend + Voice Verification (`verify:web`, 2026-11-29)
- **Bug fixed during E2E check**: `COALESCE(m.role IN ('owner', 'staff') AND r.status = 'active', false) AS "canWrite"` in `backend/src/data/relationships.ts` so customers receive boolean `false` instead of SQL `NULL`.
- **Added**: `backend/scripts/verify-full-web.ts` (`bun run verify:web`).
- **All checks passing (exit `0`)**:
  - `./node_modules/.bin/tsc --noEmit` → exit `0`
  - `bun test` → **126 pass, 0 fail, 1551 expect() calls, 15 files**
  - `bun run verify:web` → **7/7** full-project E2E checks (Web UI + CSP, auth, QR SVG invite/accept, `myRole`/`canWrite`, `video/webm` voice → draft → correction → confirm → live SSE `invalidate`, analytics/customer summary, disconnect & `DELETE /me`)
  - `bun run demo:flow` → **17/17** steps
  - `bun run demo:google` → **8/8** steps
  - `bun run voice:benchmark` → **8/8** (`clean_accuracy=100.0%`, `false_commits=0`)
  - `bun run doctor` → exit `0`

## Update template
Date/commit:
Task + requirement IDs:
Agents/skills actually used:
Changed files:
Commands and exit statuses:
Evidence paths:
Findings and blockers:
Decisions (confirmed/proposed):
Next gate/approval:

## Monthly Analytics Picker + Supabase Migration & Auth Integration (2026-11-30)
- **Analytics Month Picker & Homepage Monthly Reset**:
  - Updated `backend/src/data/analytics.ts` and `backend/src/http/routes/businesses.ts` to support `?month=YYYY-MM` (`custom_month` in `Asia/Kolkata`).
  - Updated `backend/web/app.js` so Homepage (`state.homeAnalytics`) always displays `this_month` (resetting to `₹0` when a new month starts), while Analytics provides `<input type="month" id="ana-month">` alongside presets and displays `Sales` + `Received` per day.
- **Supabase Migration & Auth**:
  - Applied `001_init`, `002_login_codes`, and `003_drafts_and_profile` migrations to Supabase project `vofyayekusefujgodbsx` via `supabase-mcp-server` (`apply_migration`); verified 15 tables created (`list_tables`).
  - Updated `backend/src/db/client.ts` for automatic `ssl: "require"` on `supabase.co`/`supabase.com` URLs and `prepare: false` on `:6543` pooler.
  - Added `AUTH_PROVIDER=supabase` support in `backend/src/config.ts`, `backend/src/auth/provider.ts`, `backend/src/http/devCallbackPage.ts` (`renderSupabaseCallbackPage`), `backend/src/http/routes/auth.ts` (`/auth/supabase/start`, `/auth/supabase/callback`, `/auth/supabase/exchange`), `backend/src/http/app.ts` (rate limits), and `backend/web/app.js`.
  - Security gate: `skillspector scan` on `supabase/agent-skills` returned score `97` (`CRITICAL`, `DO_NOT_INSTALL`), so installation was blocked per policy.
- **Docs**: Updated `README.md` and `backend/.env.example`.
- **Verification**:
  - `./node_modules/.bin/tsc --noEmit` → exit `0`
  - `bun test` → **126 pass, 0 fail, 1551 expect() calls, 15 files** (exit `0`)
  - `bun run verify:web` → **7/7** E2E checks passed (exit `0`)
- **Pending user action**:
  - Set `DATABASE_URL` (with Supabase DB password) + `AUTH_PROVIDER=supabase` + `SUPABASE_URL` + `SUPABASE_ANON_KEY` in `backend/.env`.
  - Review Supabase RLS advisory (enable RLS on `public.*` tables to block direct PostgREST `anon` access).
  - Confirm when ready to `git commit` and `git push` to GitHub (`origin/main`).

## Round 2 Hackathon Compliance (Docker + Zero-Secret + Wispr Flow) (2026-11-30)
- **Added**: Root `Dockerfile`, `docker-compose.yml` (`${HOST_PORT:-3000}:3000`, Postgres 17 + `khata_pgdata` volume + healthchecks), `.dockerignore`, root `.env.example`, and `HACKATHON-COMPLIANCE.md`.
- **Offline Wispr Flow / Text Parser & Demo Accounts**:
  - Added `POST /drafts/parse-text` in `backend/src/http/routes/voice.ts` (falling back to deterministic local `TestRuleVoiceProvider` when `VOICE_PROVIDER=none`) and improved `TestRuleVoiceProvider` in `backend/src/voice/providers.ts` for `"20 rice bags ₹300"` patterns.
  - Added `POST /auth/demo/seed` in `backend/src/http/routes/auth.ts` (dev-only) and UI controls (`#wispr-text-input`, `#wispr-correct-input`, `#demo-owner-btn`, `#demo-cust-btn`) in `backend/web/app.js`.
- **Verification**:
  - `./node_modules/.bin/tsc --noEmit` → exit `0`
  - `bun test` → **126 pass, 0 fail, 1551 expect() calls** (exit `0`)
  - `bun run verify:web` → **7/7** E2E checks (exit `0`)
  - `HOST_PORT=3001 docker compose up --build -d` (since host `ssh` PID 3128 held `:3000`) → `db` healthy, `app` healthy, auto-migrations `001`–`003` applied, mandatory acceptance (`₹6,000 → ₹3,000 → ₹0`), `₹200 → ₹250` draft correction, idempotency replay, post-commit correction, `403` customer write denial, and `docker compose restart app` persistence all **PASSED**.
  - Secret scan (`git grep`) → clean (0 real secrets).
  - Chrome DevTools MCP visual inspection → **NOT VERIFIED** (`DevToolsActivePort` not enabled).
- **Pending user approval**: Commit and push to GitHub (`origin/main`).
