# `@khata/ledger` — deterministic ledger kernel

The money authority for Smart Voice Khata. Pure TypeScript, no I/O, no framework.
Every amount is integer paise held in a `bigint`; no float ever touches a total.

## Run

```bash
cd backend
bun install
bun test          # 105 tests
bun run typecheck # tsc --noEmit
bun run demo      # the ledger.md fixture, printed
bun run demo:flow # 17-step product walkthrough over live HTTP
```

## What it guarantees

| Invariant | Enforced by |
|---|---|
| INR only | `assertCurrency` |
| Gap-free monotonic sequence | `appendAll`, `Ledger.replay` |
| Running balance reproducible from events | `Ledger.replay` |
| No duplicate command effect | `commandIndex` keyed by `commandId` |
| Same key + different body rejected | `DUPLICATE_KEY_MISMATCH` |
| Committed events immutable | no mutation API; corrections only |
| No negative outstanding | `appendAll`, correction pre-check |
| Payments never exceed debt | `OVERPAYMENT` |
| "Clear all" must match reality | `SETTLEMENT_MISMATCH` |

## Core API

```ts
import { Ledger, PurchaseDraft, parseRupeesToPaise } from "./src/ledger";

const ledger = new Ledger("ledger-ravi");

// Draft → correct → confirm → commit
const draft = new PurchaseDraft({
  lines: [{ description: "Rice bags", quantity: "10", unit: "bag",
            unitPricePaise: parseRupeesToPaise("200") }],
});
draft.updateRate(0, parseRupeesToPaise("250")); // revision 2, confirmation invalidated
draft.confirm();

ledger.commit(draft.toCommand({
  commandId: "cmd-1", actorId: "owner-1",
  effectiveAt: "2026-11-26T10:02:00+05:30",
}));

ledger.commit({ type: "payment", commandId: "cmd-2", actorId: "owner-1",
  currency: "INR", effectiveAt: "2026-11-26T16:15:00+05:30",
  amountPaise: parseRupeesToPaise("3000"), method: "phonepe" });

// Corrections are reversal + replacement, never an edit
ledger.commitCorrection({
  commandId: "cmd-3", actorId: "owner-1",
  targetEventId: "<event id>",
  reason: "Invoice shows ₹400 per bag",
  effectiveAt: "2026-11-27T09:10:00+05:30",
  replacement: { /* a purchase or payment command */ },
});
```

## Not in this package

HTTP, auth, Postgres, outbox, UI, voice. Those are Phase B onward. This package is
what they must call — it is the deterministic authority, not a suggestion.

---

# Phase B — HTTP API

`src/server.ts` exposes the kernel over REST. Hono + Postgres (`postgres` driver),
zod validation, JWT access tokens with rotating refresh sessions.

## Run

```bash
brew services start postgresql@17
createdb khata_dev
cd backend
cp .env.example .env
bun run dev        # applies migrations, listens on :8787
```

## Endpoints

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/health` | — | liveness |
| POST | `/auth/dev/login` | — | dev stub only; refused in production |
| GET | `/auth/google/start` | — | 302 to Google; `?mode=json` returns the URL |
| GET | `/auth/google/callback` | — | exchanges code, redirects with a 60 s handoff code |
| POST | `/auth/exchange` | — | redeems the handoff code for tokens |
| POST | `/auth/refresh` | — | rotates refresh token |
| POST | `/auth/logout` | — | revokes refresh token |
| GET/PATCH | `/me` | bearer | profile |
| GET/POST | `/businesses` | bearer | list / create |
| POST | `/businesses/:id/invitations` | bearer | single-use token, returned once |
| POST | `/invitations/accept` | bearer | creates relationship + ledger |
| GET | `/relationships` | bearer | both sides see their own |
| GET | `/relationships/:id` | bearer | detail with `canWrite` |
| POST | `/relationships/:id/disconnect` | bearer | revocation blocks writes |
| GET | `/ledgers/:id/summary` | bearer | version + balance |
| GET | `/ledgers/:id/events` | bearer | cursor pagination |
| POST | `/ledgers/:id/commands` | owner | purchase / payment / settle_all |
| POST | `/ledgers/:id/corrections` | owner | reversal + replacement |

Money crosses the wire as **strings** of paise. Writes require an
`Idempotency-Key` header (8–200 chars).

## Security posture

- Actor is always derived from the JWT; client ids are never trusted.
- Non-participants get `404`, not `403`, so existence does not leak.
- Customers are read-only for financial writes, enforced server-side.
- Ledger row is locked (`FOR UPDATE`) for every commit; concurrent payments
  cannot overdraw.
- `AUTH_PROVIDER=dev` and the default JWT secret are refused when
  `NODE_ENV=production`.

## Tests

```bash
bun test          # 105 tests: domain, policy, auth, Google flow, real-Postgres integration
bun run demo:flow # 17-step product walkthrough over live HTTP
```

`demo:flow` boots the API on `:8898` against `khata_test` with the dev login
stub and drives the whole story: sign-in, invitation, shared ledger, purchases,
payment, authorization, overpayment refusal, settlement mismatch, idempotent
retry, conflicting retry, correction, and stranger access. Every step asserts a
real HTTP status; it exits non-zero if any step fails.

The integration suite uses `khata_test` and truncates between tests. It covers
T06 (authorization) and T07 (idempotency, concurrency, pagination).

---

# Google sign-in

Fully implemented and tested. It needs an OAuth client from your Google Cloud
project — see **[`docs/google-signin.md`](docs/google-signin.md)** for the exact
console steps.

```bash
cp .env.example .env          # then fill GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET
bun run doctor                # validates config + reachability, prints the URL
bun run demo:google           # proves the whole flow with a fake Google
bun run dev                   # then open /auth/google/start
```

Two one-time values keep tokens out of URLs:

| Value | Lifetime | Purpose |
|---|---|---|
| `state` | 10 min, single use | CSRF protection on the redirect |
| handoff `code` | 60 s, single use | token delivery over POST, never a URL |

Only SHA-256 hashes of handoff codes are stored. Both are consumed with
`UPDATE/DELETE … RETURNING`, so concurrent redemptions cannot both succeed.
