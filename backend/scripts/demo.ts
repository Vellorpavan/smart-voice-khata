/**
 * Runnable walkthrough of the ledger.md fixture. Prints only — writes nothing.
 * Run: bun run demo
 */
import {
  Ledger,
  LedgerError,
  PurchaseDraft,
  formatPaise,
  formatPaiseCompact,
  formatQuantity,
  parseRupeesToPaise,
  type LedgerEvent,
} from "../src/ledger/index";

const OWNER = "owner-sri-lakshmi";
const EFFECTIVE = "2026-11-26T10:02:00+05:30";

function line(index: number): void {
  console.log(index % 2 === 0 ? "─".repeat(64) : "─".repeat(64));
}

function show(event: LedgerEvent, balance: bigint): void {
  const label =
    event.kind === "purchase"
      ? event.purchaseLines
          ?.map(
            (l) =>
              `${formatQuantity(l.quantityMilli)} ${l.unit} × ${formatPaiseCompact(
                l.unitPricePaise,
              )}`,
          )
          .join(" + ") ?? "purchase"
      : event.kind === "payment"
        ? `payment (${event.paymentMethod ?? "unknown"})`
        : `reversal of ${event.reversesEventId?.slice(0, 8)}`;
  const sign = event.signedDeltaPaise >= 0n ? "+" : "−";
  console.log(
    `#${String(event.sequence).padStart(2)}  ${label.padEnd(34)} ${sign}${formatPaise(
      event.signedDeltaPaise < 0n ? -event.signedDeltaPaise : event.signedDeltaPaise,
    ).padStart(12)}   balance ${formatPaise(balance)}`,
  );
}

function expectRejection(label: string, fn: () => unknown): void {
  try {
    fn();
    console.log(`✗ ${label}: expected a rejection, but it succeeded`);
  } catch (error) {
    if (error instanceof LedgerError) {
      console.log(`✓ ${label}: rejected [${error.code}] ${error.message}`);
    } else {
      console.log(`✗ ${label}: wrong error type: ${String(error)}`);
    }
  }
}

console.log("\nSmart Voice Khata — deterministic ledger walkthrough\n");
console.log("Ledger: Sri Lakshmi Rice Mill ↔ Ravi Kumar\n");

const ledger = new Ledger("ledger-ravi", {
  newEventId: () => crypto.randomUUID(),
  now: () => new Date().toISOString(),
});

// 1. Owner speaks: "Ravi purchased 10 bags, each 200 rupees."
const draft = new PurchaseDraft({
  lines: [{ description: "Rice bags", quantity: "10", unit: "bag", unitPricePaise: parseRupeesToPaise("200") }],
});
line(1);
console.log(`Draft r${draft.revision}: 10 bags × ₹200  →  ${formatPaise(draft.totalPaise())}`);

// 2. "Actually 250 per bag." — draft correction, not a ledger write.
draft.updateRate(0, parseRupeesToPaise("250"));
console.log(`Draft r${draft.revision}: 10 bags × ₹250  →  ${formatPaise(draft.totalPaise())}`);
console.log(`  confirmation after correction: ${draft.isConfirmed() ? "valid" : "invalidated ✓"}`);

// 3. Confirm and commit.
draft.confirm();
const first = ledger.commit(draft.toCommand({ commandId: "cmd-1", actorId: OWNER, effectiveAt: EFFECTIVE }));
show(first.events[0] as LedgerEvent, first.balancePaise);

// 4. Another purchase: 3 bags × ₹500.
const second = ledger.commit({
  type: "purchase",
  commandId: "cmd-2",
  actorId: OWNER,
  currency: "INR",
  effectiveAt: "2026-11-26T11:28:00+05:30",
  lines: [{ description: "Rice bags", quantity: "3", unit: "bag", unitPricePaise: parseRupeesToPaise("500") }],
});
show(second.events[0] as LedgerEvent, second.balancePaise);

// 5. "Today he paid 3,000 through PhonePe."
const third = ledger.commit({
  type: "payment",
  commandId: "cmd-3",
  actorId: OWNER,
  currency: "INR",
  effectiveAt: "2026-11-26T16:15:00+05:30",
  amountPaise: parseRupeesToPaise("3000"),
  method: "phonepe",
  reference: "UPI-REF-88213",
});
show(third.events[0] as LedgerEvent, third.balancePaise);

// 6. "Paid 3000, clear everything" while ₹1,000 is due → contradiction.
line(2);
expectRejection('settle_all asserted ₹3,000 against ₹1,000 due', () =>
  ledger.commit({
    type: "settle_all",
    commandId: "cmd-4-bad",
    actorId: OWNER,
    currency: "INR",
    effectiveAt: EFFECTIVE,
    method: "cash",
    assertedAmountPaise: parseRupeesToPaise("3000"),
  }),
);
expectRejection("overpayment of ₹1,500 against ₹1,000 due", () =>
  ledger.commit({
    type: "payment",
    commandId: "cmd-4-over",
    actorId: OWNER,
    currency: "INR",
    effectiveAt: EFFECTIVE,
    amountPaise: parseRupeesToPaise("1500"),
    method: "cash",
  }),
);

// 7. Record the real remaining ₹1,000.
const fourth = ledger.commit({
  type: "settle_all",
  commandId: "cmd-5",
  actorId: OWNER,
  currency: "INR",
  effectiveAt: "2026-11-26T18:40:00+05:30",
  method: "cash",
  assertedAmountPaise: parseRupeesToPaise("1000"),
});
show(fourth.events[0] as LedgerEvent, fourth.balancePaise);

// 8. Idempotency: replay cmd-3 exactly.
line(3);
const replay = ledger.commit({
  type: "payment",
  commandId: "cmd-3",
  actorId: OWNER,
  currency: "INR",
  effectiveAt: "2026-11-26T16:15:00+05:30",
  amountPaise: parseRupeesToPaise("3000"),
  method: "phonepe",
  reference: "UPI-REF-88213",
});
console.log(`✓ replay of cmd-3 returned ${replay.eventIds.length} event(s), replayed=${replay.replayed}`);
expectRejection("reusing cmd-3 with a different amount", () =>
  ledger.commit({
    type: "payment",
    commandId: "cmd-3",
    actorId: OWNER,
    currency: "INR",
    effectiveAt: EFFECTIVE,
    amountPaise: parseRupeesToPaise("2500"),
    method: "phonepe",
  }),
);

// 9. Post-commit correction on a separate ledger: ₹1,500 was really 3 × ₹400.
line(4);
console.log("Separate ledger — correct a committed ₹1,500 purchase to ₹1,200");
const correctionLedger = new Ledger("ledger-correction", {
  newEventId: () => crypto.randomUUID(),
  now: () => new Date().toISOString(),
});
const originalPurchase = correctionLedger.commit({
  type: "purchase",
  commandId: "cb-1",
  actorId: OWNER,
  currency: "INR",
  effectiveAt: "2026-11-26T11:28:00+05:30",
  lines: [{ description: "Rice bags", quantity: "3", unit: "bag", unitPricePaise: parseRupeesToPaise("500") }],
});
show(originalPurchase.events[0] as LedgerEvent, originalPurchase.balancePaise);

const correction = correctionLedger.commitCorrection({
  commandId: "cc-1",
  actorId: OWNER,
  targetEventId: originalPurchase.eventIds[0] as string,
  reason: "Rate entered incorrectly; invoice shows ₹400 per bag.",
  effectiveAt: "2026-11-27T09:10:00+05:30",
  replacement: {
    type: "purchase",
    commandId: "ignored",
    actorId: OWNER,
    currency: "INR",
    effectiveAt: "2026-11-26T11:28:00+05:30",
    lines: [{ description: "Rice bags", quantity: "3", unit: "bag", unitPricePaise: parseRupeesToPaise("400") }],
  },
});
for (const event of correction.events) {
  console.log(
    `  #${event.sequence} ${event.kind.padEnd(8)} ${formatPaise(event.signedDeltaPaise)}` +
      (event.reason ? `   reason: ${event.reason}` : ""),
  );
}
console.log(`  original event preserved: ${correctionLedger.findEvent(originalPurchase.eventIds[0] as string) ? "yes ✓" : "no"}`);
console.log(`  balance after correction: ${formatPaise(correctionLedger.balancePaise)}`);

// 10. The invariant: the same correction on the settled ledger is refused.
line(5);
console.log("Same correction on the fully-settled ledger (balance ₹0):");
expectRejection("correction that would drive the balance negative", () =>
  ledger.commitCorrection({
    commandId: "cmd-6",
    actorId: OWNER,
    targetEventId: second.eventIds[0] as string,
    reason: "Rate entered incorrectly; invoice shows ₹400 per bag.",
    effectiveAt: "2026-11-27T09:10:00+05:30",
    replacement: {
      type: "purchase",
      commandId: "ignored",
      actorId: OWNER,
      currency: "INR",
      effectiveAt: "2026-11-26T11:28:00+05:30",
      lines: [{ description: "Rice bags", quantity: "3", unit: "bag", unitPricePaise: parseRupeesToPaise("400") }],
    },
  }),
);

// 11. Replay the whole chain and confirm the balance reproduces.
line(6);
const replayed = Ledger.replay("ledger-ravi", ledger.events());
console.log(`Original balance: ${formatPaise(ledger.balancePaise)}`);
console.log(`Replayed balance: ${formatPaise(replayed.balancePaise)}  (${replayed.sequence} events)`);
console.log(
  replayed.balancePaise === ledger.balancePaise ? "✓ replay reproduces the balance exactly\n" : "✗ mismatch\n",
);
