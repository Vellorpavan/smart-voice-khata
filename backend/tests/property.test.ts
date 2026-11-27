import { describe, expect, test } from "bun:test";
import { Ledger, computeLineTotal, parseRupeesToPaise } from "../src/ledger/index";
import { seededRandom } from "./support";

const ACTOR = "owner-1";
const EFFECTIVE = "2026-11-26T10:00:00+05:30";

describe("property: arithmetic", () => {
  test("line total always equals round-half-up of qty × rate, for 500 random cases", () => {
    const random = seededRandom(20261126);
    for (let i = 0; i < 500; i += 1) {
      const quantityMilli = BigInt(1 + Math.floor(random() * 5_000_000));
      const unitPricePaise = BigInt(1 + Math.floor(random() * 50_000_000));
      const numerator = quantityMilli * unitPricePaise;
      const expected = (numerator + 500n) / 1000n;
      expect(computeLineTotal(quantityMilli, unitPricePaise)).toBe(expected);
    }
  });

  test("total is never less than the sum of individually floored lines", () => {
    const random = seededRandom(7);
    for (let i = 0; i < 200; i += 1) {
      const q = BigInt(1 + Math.floor(random() * 100_000));
      const r = BigInt(1 + Math.floor(random() * 10_000_000));
      const exact = computeLineTotal(q, r);
      const floored = (q * r) / 1000n;
      expect(exact === floored || exact === floored + 1n).toBe(true);
    }
  });
});

describe("property: ledger invariants", () => {
  test("random purchase/payment sequences keep a non-negative, reproducible balance", () => {
    const random = seededRandom(99);
    const ledger = new Ledger("ledger-prop", {
      newEventId: () => crypto.randomUUID(),
      now: () => "2026-11-26T00:00:00.000Z",
    });

    let expectedBalance = 0n;
    for (let i = 0; i < 60; i += 1) {
      const wantsPayment = expectedBalance > 0n && random() < 0.45;
      if (wantsPayment) {
        const max = Number(expectedBalance / 100n);
        const rupees = 1 + Math.floor(random() * Math.max(1, max));
        const amount = parseRupeesToPaise(String(rupees));
        const safe = amount > expectedBalance ? expectedBalance : amount;
        const result = ledger.commit({
          type: "payment",
          commandId: `p-${i}`,
          actorId: ACTOR,
          currency: "INR",
          effectiveAt: EFFECTIVE,
          amountPaise: safe,
          method: "cash",
        });
        expectedBalance -= safe;
        expect(result.balancePaise).toBe(expectedBalance);
      } else {
        const quantity = String(1 + Math.floor(random() * 20));
        const rate = 1 + Math.floor(random() * 5000);
        const result = ledger.commit({
          type: "purchase",
          commandId: `b-${i}`,
          actorId: ACTOR,
          currency: "INR",
          effectiveAt: EFFECTIVE,
          lines: [
            {
              description: "Item",
              quantity,
              unit: "kg",
              unitPricePaise: parseRupeesToPaise(String(rate)),
            },
          ],
        });
        expectedBalance += BigInt(Number(quantity) * rate * 100);
        expect(result.balancePaise).toBe(expectedBalance);
      }
      expect(ledger.balancePaise >= 0n).toBe(true);
    }

    // Replay must reproduce the exact balance and event ids.
    const replayed = Ledger.replay("ledger-prop", ledger.events());
    expect(replayed.balancePaise).toBe(ledger.balancePaise);
    expect(replayed.events().map((event) => event.id)).toEqual(
      ledger.events().map((event) => event.id),
    );

    // Sequences are exactly 1..n.
    const sequences = ledger.events().map((event) => event.sequence);
    expect(sequences).toEqual(Array.from({ length: ledger.sequence }, (_, index) => index + 1));
  });

  test("a hundred replays of the same command produce one event", () => {
    const ledger = new Ledger("ledger-idem", {
      newEventId: () => crypto.randomUUID(),
      now: () => "2026-11-26T00:00:00.000Z",
    });
    const command = {
      type: "purchase" as const,
      commandId: "same-key",
      actorId: ACTOR,
      currency: "INR" as const,
      effectiveAt: EFFECTIVE,
      lines: [
        { description: "Rice", quantity: "10", unit: "bag", unitPricePaise: parseRupeesToPaise("250") },
      ],
    };
    for (let i = 0; i < 100; i += 1) ledger.commit(command);
    expect(ledger.sequence).toBe(1);
    expect(ledger.balancePaise).toBe(250_000n);
  });
});
