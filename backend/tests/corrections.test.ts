import { describe, expect, test } from "bun:test";
import { LedgerError, parseRupeesToPaise, type PurchaseCommand } from "../src/ledger/index";
import { firstEvent, lastEvent, makeLedger } from "./support";

const ACTOR = "owner-1";
const EFFECTIVE = "2026-11-26T10:00:00+05:30";

function purchase(commandId: string, quantity: string, rateRupees: string): PurchaseCommand {
  return {
    type: "purchase",
    commandId,
    actorId: ACTOR,
    currency: "INR",
    effectiveAt: EFFECTIVE,
    lines: [
      {
        description: "Rice bags",
        quantity,
        unit: "bag",
        unitPricePaise: parseRupeesToPaise(rateRupees),
      },
    ],
  };
}

describe("commitCorrection", () => {
  test("reverses the original and posts a replacement atomically", () => {
    const ledger = makeLedger();
    const original = ledger.commit(purchase("p1", "3", "500"));
    expect(ledger.balancePaise).toBe(150_000n);

    const correction = ledger.commitCorrection({
      commandId: "c1",
      actorId: ACTOR,
      targetEventId: firstEvent(original).id,
      reason: "Invoice shows ₹400 per bag.",
      effectiveAt: EFFECTIVE,
      replacement: {
        type: "purchase",
        commandId: "ignored",
        actorId: ACTOR,
        currency: "INR",
        effectiveAt: EFFECTIVE,
        lines: [
          {
            description: "Rice bags",
            quantity: "3",
            unit: "bag",
            unitPricePaise: parseRupeesToPaise("400"),
          },
        ],
      },
    });

    expect(correction.events).toHaveLength(2);
    expect(correction.events[0]?.kind).toBe("reversal");
    expect(correction.events[0]?.signedDeltaPaise).toBe(-150_000n);
    expect(correction.events[0]?.reversesEventId).toBe(firstEvent(original).id);
    expect(correction.events[0]?.reason).toBe("Invoice shows ₹400 per bag.");
    expect(lastEvent(correction).kind).toBe("purchase");
    expect(lastEvent(correction).signedDeltaPaise).toBe(120_000n);
    expect(ledger.balancePaise).toBe(120_000n);
    expect(ledger.sequence).toBe(3);

    // History is preserved: the original event is still present and unchanged.
    expect(ledger.findEvent(firstEvent(original).id)?.signedDeltaPaise).toBe(150_000n);
  });

  test("both correction events share one command id for idempotency", () => {
    const ledger = makeLedger();
    const original = ledger.commit(purchase("p1", "3", "500"));
    const input = {
      commandId: "c1",
      actorId: ACTOR,
      targetEventId: firstEvent(original).id,
      reason: "Fix rate",
      effectiveAt: EFFECTIVE,
      replacement: purchase("ignored", "3", "400"),
    };
    const first = ledger.commitCorrection(input);
    const retry = ledger.commitCorrection(input);
    expect(retry.replayed).toBe(true);
    expect(retry.eventIds).toEqual(first.eventIds);
    expect(ledger.sequence).toBe(3);
  });

  test("refuses to reverse the same event twice", () => {
    const ledger = makeLedger();
    const original = ledger.commit(purchase("p1", "3", "500"));
    ledger.commitCorrection({
      commandId: "c1",
      actorId: ACTOR,
      targetEventId: firstEvent(original).id,
      reason: "Fix rate",
      effectiveAt: EFFECTIVE,
      replacement: purchase("r1", "3", "400"),
    });
    try {
      ledger.commitCorrection({
        commandId: "c2",
        actorId: ACTOR,
        targetEventId: firstEvent(original).id,
        reason: "Fix again",
        effectiveAt: EFFECTIVE,
        replacement: purchase("r2", "3", "300"),
      });
      throw new Error("should have thrown");
    } catch (error) {
      expect((error as LedgerError).code).toBe("ALREADY_REVERSED");
    }
  });

  test("refuses to correct a reversal event", () => {
    const ledger = makeLedger();
    const original = ledger.commit(purchase("p1", "3", "500"));
    const correction = ledger.commitCorrection({
      commandId: "c1",
      actorId: ACTOR,
      targetEventId: firstEvent(original).id,
      reason: "Fix rate",
      effectiveAt: EFFECTIVE,
      replacement: purchase("r1", "3", "400"),
    });
    const reversalId = (correction.events[0] as { id: string }).id;
    expect(() =>
      ledger.commitCorrection({
        commandId: "c2",
        actorId: ACTOR,
        targetEventId: reversalId,
        reason: "Nope",
        effectiveAt: EFFECTIVE,
        replacement: purchase("r2", "3", "300"),
      }),
    ).toThrow(LedgerError);
  });

  test("requires a reason", () => {
    const ledger = makeLedger();
    const original = ledger.commit(purchase("p1", "3", "500"));
    expect(() =>
      ledger.commitCorrection({
        commandId: "c1",
        actorId: ACTOR,
        targetEventId: firstEvent(original).id,
        reason: "   ",
        effectiveAt: EFFECTIVE,
        replacement: purchase("r1", "3", "400"),
      }),
    ).toThrow(LedgerError);
  });

  test("blocks a correction that would push the balance negative", () => {
    const ledger = makeLedger();
    const original = ledger.commit(purchase("p1", "10", "250")); // ₹2,500
    ledger.commit({
      type: "payment",
      commandId: "pay1",
      actorId: ACTOR,
      currency: "INR",
      effectiveAt: EFFECTIVE,
      amountPaise: 200_000n, // ₹2,000 paid → ₹500 outstanding
      method: "cash",
    });
    expect(ledger.balancePaise).toBe(50_000n);

    try {
      // Reversing ₹2,500 then replacing with ₹100 would leave -₹2,000 + ... < 0.
      ledger.commitCorrection({
        commandId: "c1",
        actorId: ACTOR,
        targetEventId: firstEvent(original).id,
        reason: "Too large a reduction",
        effectiveAt: EFFECTIVE,
        replacement: purchase("r1", "1", "1"),
      });
      throw new Error("should have thrown");
    } catch (error) {
      expect((error as LedgerError).code).toBe("NEGATIVE_BALANCE");
    }
    expect(ledger.balancePaise).toBe(50_000n);
    expect(ledger.sequence).toBe(2);
  });

  test("correction of a payment re-adds the debt", () => {
    const ledger = makeLedger();
    ledger.commit(purchase("p1", "10", "250"));
    const payment = ledger.commit({
      type: "payment",
      commandId: "pay1",
      actorId: ACTOR,
      currency: "INR",
      effectiveAt: EFFECTIVE,
      amountPaise: 100_000n,
      method: "phonepe",
    });
    expect(ledger.balancePaise).toBe(150_000n);

    const correction = ledger.commitCorrection({
      commandId: "c1",
      actorId: ACTOR,
      targetEventId: firstEvent(payment).id,
      reason: "Payment was recorded against the wrong customer.",
      effectiveAt: EFFECTIVE,
      replacement: {
        type: "payment",
        commandId: "ignored",
        actorId: ACTOR,
        currency: "INR",
        effectiveAt: EFFECTIVE,
        amountPaise: 50_000n,
        method: "phonepe",
      },
    });
    // +₹1,000 reversal, −₹500 replacement → balance ₹2,000
    expect(correction.events[0]?.signedDeltaPaise).toBe(100_000n);
    expect(ledger.balancePaise).toBe(200_000n);
  });
});
