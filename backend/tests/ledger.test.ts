import { describe, expect, test } from "bun:test";
import {
  Ledger,
  LedgerError,
  formatPaise,
  parseRupeesToPaise,
  type PurchaseCommand,
} from "../src/ledger/index";
import { firstEvent, makeLedger } from "./support";

const ACTOR = "owner-1";
const EFFECTIVE = "2026-11-26T10:00:00+05:30";

function purchase(overrides: Partial<PurchaseCommand> = {}): PurchaseCommand {
  return {
    type: "purchase",
    commandId: "cmd-1",
    actorId: ACTOR,
    currency: "INR",
    effectiveAt: EFFECTIVE,
    lines: [
      {
        description: "Rice bags",
        quantity: "10",
        unit: "bag",
        unitPricePaise: parseRupeesToPaise("200"),
      },
    ],
    ...overrides,
  };
}

describe("Ledger.commit — purchases", () => {
  test("commits a purchase and increases the balance", () => {
    const ledger = makeLedger();
    const result = ledger.commit(purchase());
    expect(result.balancePaise).toBe(200_000n);
    expect(result.sequence).toBe(1);
    expect(result.replayed).toBe(false);
    expect(firstEvent(result).kind).toBe("purchase");
    expect(firstEvent(result).signedDeltaPaise).toBe(200_000n);
    expect(ledger.balancePaise).toBe(200_000n);
  });

  test("sums multiple lines and rounds each line first", () => {
    const ledger = makeLedger();
    const result = ledger.commit(
      purchase({
        lines: [
          { description: "Rice", quantity: "1.005", unit: "kg", unitPricePaise: 100n },
          { description: "Wheat", quantity: "2", unit: "kg", unitPricePaise: 333n },
        ],
      }),
    );
    // 101 + 666 = 767
    expect(result.balancePaise).toBe(767n);
  });

  test("rejects empty, zero-value and invalid-unit purchases", () => {
    const ledger = makeLedger();
    expect(() => ledger.commit(purchase({ lines: [] }))).toThrow(LedgerError);
    expect(() =>
      ledger.commit(
        purchase({
          lines: [{ description: "x", quantity: "1", unit: "spaceship", unitPricePaise: 100n }],
        }),
      ),
    ).toThrow(LedgerError);
    expect(() =>
      ledger.commit(
        purchase({
          lines: [{ description: "x", quantity: "0", unit: "kg", unitPricePaise: 100n }],
        }),
      ),
    ).toThrow(LedgerError);
    expect(() =>
      ledger.commit(
        purchase({
          lines: [{ description: "x", quantity: "1", unit: "kg", unitPricePaise: 0n }],
        }),
      ),
    ).toThrow(LedgerError);
  });

  test("rejects a non-INR currency", () => {
    const ledger = makeLedger();
    expect(() => ledger.commit(purchase({ currency: "USD" as "INR" }))).toThrow(LedgerError);
  });
});

describe("Ledger.commit — payments", () => {
  function funded() {
    const ledger = makeLedger();
    ledger.commit(purchase());
    return ledger;
  }

  test("reduces the balance", () => {
    const ledger = funded();
    const result = ledger.commit({
      type: "payment",
      commandId: "pay-1",
      actorId: ACTOR,
      currency: "INR",
      effectiveAt: EFFECTIVE,
      amountPaise: 50_000n,
      method: "cash",
    });
    expect(result.balancePaise).toBe(150_000n);
    expect(firstEvent(result).signedDeltaPaise).toBe(-50_000n);
  });

  test("rejects overpayment", () => {
    const ledger = funded();
    try {
      ledger.commit({
        type: "payment",
        commandId: "pay-over",
        actorId: ACTOR,
        currency: "INR",
        effectiveAt: EFFECTIVE,
        amountPaise: 250_000n,
        method: "cash",
      });
      throw new Error("should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(LedgerError);
      expect((error as LedgerError).code).toBe("OVERPAYMENT");
    }
    expect(ledger.balancePaise).toBe(200_000n);
  });

  test("rejects a payment on an empty ledger", () => {
    const ledger = makeLedger();
    expect(() =>
      ledger.commit({
        type: "payment",
        commandId: "pay-1",
        actorId: ACTOR,
        currency: "INR",
        effectiveAt: EFFECTIVE,
        amountPaise: 1n,
        method: "cash",
      }),
    ).toThrow(LedgerError);
  });

  test("rejects an unsupported payment method", () => {
    const ledger = funded();
    expect(() =>
      ledger.commit({
        type: "payment",
        commandId: "pay-1",
        actorId: ACTOR,
        currency: "INR",
        effectiveAt: EFFECTIVE,
        amountPaise: 100n,
        method: "cheque" as "cash",
      }),
    ).toThrow(LedgerError);
  });
});

describe("Ledger.commit — settle all", () => {
  function funded() {
    const ledger = makeLedger();
    ledger.commit(purchase());
    return ledger;
  }

  test("settles the exact outstanding balance", () => {
    const ledger = funded();
    const result = ledger.commit({
      type: "settle_all",
      commandId: "settle-1",
      actorId: ACTOR,
      currency: "INR",
      effectiveAt: EFFECTIVE,
      method: "cash",
    });
    expect(result.balancePaise).toBe(0n);
  });

  test("rejects a stated amount that contradicts the balance", () => {
    const ledger = funded();
    try {
      ledger.commit({
        type: "settle_all",
        commandId: "settle-bad",
        actorId: ACTOR,
        currency: "INR",
        effectiveAt: EFFECTIVE,
        method: "cash",
        assertedAmountPaise: 300_000n,
      });
      throw new Error("should have thrown");
    } catch (error) {
      expect((error as LedgerError).code).toBe("SETTLEMENT_MISMATCH");
    }
    expect(ledger.balancePaise).toBe(200_000n);
  });

  test("rejects settling when nothing is outstanding", () => {
    const ledger = makeLedger();
    expect(() =>
      ledger.commit({
        type: "settle_all",
        commandId: "settle-zero",
        actorId: ACTOR,
        currency: "INR",
        effectiveAt: EFFECTIVE,
        method: "cash",
      }),
    ).toThrow(LedgerError);
  });
});

describe("idempotency", () => {
  test("same key and same body replays without a second effect", () => {
    const ledger = makeLedger();
    const first = ledger.commit(purchase());
    const second = ledger.commit(purchase());
    expect(second.replayed).toBe(true);
    expect(second.eventIds).toEqual(first.eventIds);
    expect(ledger.balancePaise).toBe(200_000n);
    expect(ledger.sequence).toBe(1);
  });

  test("same key with a different body is rejected", () => {
    const ledger = makeLedger();
    ledger.commit(purchase());
    try {
      ledger.commit(
        purchase({
          lines: [{ description: "Rice bags", quantity: "5", unit: "bag", unitPricePaise: 20_000n }],
        }),
      );
      throw new Error("should have thrown");
    } catch (error) {
      expect((error as LedgerError).code).toBe("DUPLICATE_KEY_MISMATCH");
    }
    expect(ledger.balancePaise).toBe(200_000n);
  });
});

describe("sequence and replay", () => {
  test("sequences are gap-free and monotonic", () => {
    const ledger = makeLedger();
    ledger.commit(purchase({ commandId: "a" }));
    ledger.commit(purchase({ commandId: "b" }));
    ledger.commit({
      type: "payment",
      commandId: "c",
      actorId: ACTOR,
      currency: "INR",
      effectiveAt: EFFECTIVE,
      amountPaise: 50_000n,
      method: "phonepe",
    });
    expect(ledger.events().map((event) => event.sequence)).toEqual([1, 2, 3]);
  });

  test("replay reproduces the balance and the idempotency index", () => {
    const ledger = makeLedger();
    ledger.commit(purchase({ commandId: "a" }));
    ledger.commit({
      type: "payment",
      commandId: "b",
      actorId: ACTOR,
      currency: "INR",
      effectiveAt: EFFECTIVE,
      amountPaise: 75_000n,
      method: "bank_transfer",
    });

    const copy = Ledger.replay("ledger-test", ledger.events());
    expect(copy.balancePaise).toBe(ledger.balancePaise);
    expect(copy.sequence).toBe(ledger.sequence);

    // A retried command is recognised as a replay after reconstruction.
    const retry = copy.commit(purchase({ commandId: "a" }));
    expect(retry.replayed).toBe(true);
    expect(copy.sequence).toBe(2);
  });

  test("replay rejects a gap in the sequence", () => {
    const ledger = makeLedger();
    ledger.commit(purchase({ commandId: "a" }));
    const events = ledger.events();
    const tampered = [{ ...(events[0] as (typeof events)[number]), sequence: 2 }];
    expect(() => Ledger.replay("ledger-test", tampered)).toThrow(LedgerError);
  });
});

describe("balance formatting sanity", () => {
  test("reports the fixture total in rupees", () => {
    const ledger = makeLedger();
    ledger.commit(purchase());
    expect(formatPaise(ledger.balancePaise)).toBe("₹2,000.00");
  });
});
