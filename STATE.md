# Smart Voice Khata — project state
Specification v0.1 | Status: PHASE B COMPLETE (API + Postgres) | Gate 0: APPROVED | Gate 1: DOMAIN + ACCESS PASSING | Gate 2: API PORTION PASSING

## Gate 0 — read-only preflight (2026-11-27)

### Toolchain evidence
| Check | Result |
|---|---|
| macOS 26.2 arm64 | verified |
| Node v24.13.1 / bun 1.4.4 | verified |
| PostgreSQL 17.11 | installed, now running (`pg_isready` → accepting connections) |
| Docker 29.10.0 | installed, daemon DOWN (not used) |
| Flutter / Dart | NOT FOUND |
| Xcode | Command Line Tools only — no iOS SDK, no simulators |
| CocoaPods / Android SDK / adb / Android Studio | NOT FOUND |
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
| D03 | Auth | Google sign-in (code path built; needs Google Cloud OAuth client) |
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
| 1 | PASSING (domain + access) | 85 tests, tsc clean |
| 2 | PARTIAL — API slice passes; mobile client not built | integration tests + live curl flow |
| 3–5 | Not run | — |

## Phase A — ledger domain kernel (2026-11-27)
Pure TypeScript money authority. See `backend/src/ledger/`.

- 53 domain tests initially; now part of the 85-test suite.
- Reproduces the `ledger.md` fixture exactly (₹2,500 → ₹4,000 → ₹1,000 → ₹0).
- Enforces: integer paise, gap-free sequence, idempotent commands, no negative
  outstanding, reversal+replacement corrections, revision-bound drafts.

## Phase B — HTTP API + PostgreSQL (2026-11-27)

### Changed files
| Area | Files |
|---|---|
| Schema | `backend/migrations/001_init.sql` |
| Config | `backend/src/config.ts`, `backend/.env.example` |
| DB | `backend/src/db/client.ts`, `db/migrate.ts`, `scripts/migrate.ts` |
| Auth | `auth/tokens.ts`, `auth/provider.ts`, `auth/google.ts` |
| Policy | `policy/access.ts` (pure) |
| Data | `data/users.ts`, `sessions.ts`, `businesses.ts`, `relationships.ts`, `ledger.ts` |
| HTTP | `http/app.ts`, `http/errors.ts`, `http/middleware.ts`, `http/access.ts`, `http/serialize.ts`, `http/routes/{auth,me,businesses,relationships,ledgers}.ts` |
| Entry | `backend/src/server.ts` |
| Tests | `tests/policy.test.ts`, `tests/auth.test.ts`, `tests/api.integration.test.ts` |

### Commands and exit statuses
| Command | Result |
|---|---|
| `brew services start postgresql@17` | started; `pg_isready` accepting |
| `createdb khata_dev` / `createdb khata_test` | exit 0 |
| `bun add hono postgres zod jose` | exit 0 — 4 deps |
| `cd backend && ./node_modules/.bin/tsc --noEmit` | exit 0 |
| `cd backend && bun test` | exit 0 — **85 pass, 0 fail, 1113 expect() calls, 10 files** |
| `bun run src/server.ts` | applied `001_init.sql`; listening :8787 |
| live curl flow | health 200; owner purchase 201; customer write 403; both summaries `250000` |

### Requirement coverage (API portion)
| Req | Covered by | Honest limit |
|---|---|---|
| R02 | JWT access + rotating refresh sessions, logout/revocation | Google path unexercised (no credentials) |
| R03 | `GET/PATCH /me` with display name + language | visibility controls not implemented |
| R04 | single-use hashed invitation token, explicit acceptance, duplicate 409, disconnect | QR encoding not built; phone lookup not built |
| R05 | owner lists relationships; customer lists own | search not built |
| R06 | one ledger per relationship (unique constraint), shared event stream | realtime not built |
| R10 | payment command with method + reference | method owner-reported, not verified |
| R11 | settle_all mismatch/zero rejected | — |
| R14 | correction endpoint, reversal+replacement, history preserved | — |
| R18 | server-side actor derivation, 404 for non-participants, customer write 403, `FOR UPDATE` commits, audit columns | RLS not enabled; independent security review pending |
| R22 | idempotency replay, duplicate-key conflict, concurrent overdraw prevented | client retry UX not built |

### Tests mapped to acceptance cases
- T06 — `api.integration.test.ts` "authorization": customer 403, stranger 404, revocation blocks writes, history readable.
- T07 — "idempotency and concurrency": replay, changed-body 409, concurrent payments one 201/one 422, balance stays correct, missing key 422.
- T02/T04/T05 domain — existing fixture/corrections tests.
- Pagination — sequence-cursor pages stable.

### Design choices recorded
- Money over the wire is a **string of paise**; never a JSON number.
- Idempotency key = command id; unique `(ledger_id, actor_id, idempotency_key)`.
- Commit path loads the ledger's events inside a `FOR UPDATE` transaction and
  replays the tested kernel, then inserts only new events. Correct but O(events)
  per commit; optimisation deferred with a note.
- Invitation tokens are returned once; only SHA-256 hashes are stored.
- Non-participants receive 404 (no existence leak).
- `AUTH_PROVIDER=dev` and the default JWT secret throw at startup in production.

## Open blockers / next decisions
1. **Mobile toolchain** — Flutter + full Xcode + Android SDK + CocoaPods. Needs go-ahead (large download).
2. **Google OAuth** — create a Google Cloud project + OAuth client IDs (web/Android/iOS). Until then the dev stub is the only working login.
3. **Voice provider** — unresolved until Gate 3 benchmark with Telugu/English samples.
4. **QR connection** — invitation token exists; QR encoding/scanning not built.
5. **Realtime** — outbox is written but no publisher/subscriber yet.
6. **Drafts API** — `PurchaseDraft` exists in the kernel but has no HTTP endpoints yet.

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
