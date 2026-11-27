# `@khata/ledger` — deterministic ledger kernel

The money authority for Smart Voice Khata. Pure TypeScript, no I/O, no framework.
Every amount is integer paise held in a `bigint`; no float ever touches a total.

## Run

```bash
cd backend
bun install
bun test          # 53 tests
bun run typecheck # tsc --noEmit
bun run demo      # the ledger.md fixture, printed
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
