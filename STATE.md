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
