import { describe, expect, test } from "bun:test";
import {
  Ledger,
  PurchaseDraft,
  formatPaise,
  parseRupeesToPaise,
} from "../src/ledger/index";
import { firstEvent, makeLedger } from "./support";

const OWNER = "owner-sri-lakshmi";
const EFFECTIVE = "2026-11-26T10:02:00+05:30";

/**
 * The exact fixture from ledger.md §Fixture:
 *   #1 10 bags × ₹250 (rate corrected before confirmation)  +₹2,500  → ₹2,500
 *   #2  3 bags × ₹500                                        +₹1,500  → ₹4,000
 *   #3  PhonePe payment                                      −₹3,000  → ₹1,000
 *   #4  Cash payment                                         −₹1,000  → ₹0
 */
describe("ledger.md fixture", () => {
  test("reproduces the four-row balance table exactly", () => {
    const ledger = makeLedger("ledger-ravi");

    // Owner speaks 10 × ₹200, then corrects to ₹250 before confirming.
    const draft = new PurchaseDraft({
      lines: [
        {
          description: "Rice bags",
          quantity: "10",
          unit: "bag",
          unitPricePaise: parseRupeesToPaise("200"),
        },
      ],
    });
    expect(draft.totalPaise()).toBe(200_000n);
    draft.updateRate(0, parseRupeesToPaise("250"));
    expect(draft.totalPaise()).toBe(250_000n);
    draft.confirm();

    const step1 = ledger.commit(
      draft.toCommand({ commandId: "cmd-1", actorId: OWNER, effectiveAt: EFFECTIVE }),
    );
    expect(step1.balancePaise).toBe(250_000n);

    const step2 = ledger.commit({
      type: "purchase",
      commandId: "cmd-2",
      actorId: OWNER,
      currency: "INR",
      effectiveAt: "2026-11-26T11:28:00+05:30",
      lines: [
        {
          description: "Rice bags",
          quantity: "3",
          unit: "bag",
          unitPricePaise: parseRupeesToPaise("500"),
        },
      ],
    });
    expect(step2.balancePaise).toBe(400_000n);

    const step3 = ledger.commit({
      type: "payment",
      commandId: "cmd-3",
      actorId: OWNER,
      currency: "INR",
      effectiveAt: "2026-11-26T16:15:00+05:30",
      amountPaise: parseRupeesToPaise("3000"),
      method: "phonepe",
      reference: "UPI-REF-88213",
    });
    expect(step3.balancePaise).toBe(100_000n);

    const step4 = ledger.commit({
      type: "payment",
      commandId: "cmd-4",
      actorId: OWNER,
      currency: "INR",
      effectiveAt: "2026-11-26T18:40:00+05:30",
      amountPaise: parseRupeesToPaise("1000"),
      method: "cash",
    });
    expect(step4.balancePaise).toBe(0n);

    // The canonical table, rendered.
    expect(ledger.events().map((event) => event.signedDeltaPaise)).toEqual([
      250_000n,
      150_000n,
      -300_000n,
      -100_000n,
    ]);
    expect(ledger.events().map((event) => event.sequence)).toEqual([1, 2, 3, 4]);
    expect(formatPaise(ledger.balancePaise)).toBe("₹0.00");
  });

  test("the corrected rate is what actually committed (₹2,500, not ₹2,000)", () => {
    const ledger = makeLedger("ledger-ravi");
    const draft = new PurchaseDraft({
      lines: [
        {
          description: "Rice bags",
          quantity: "10",
          unit: "bag",
          unitPricePaise: parseRupeesToPaise("200"),
        },
      ],
    });
    draft.updateRate(0, parseRupeesToPaise("250"));
    draft.confirm();
    const result = ledger.commit(
      draft.toCommand({ commandId: "cmd-1", actorId: OWNER, effectiveAt: EFFECTIVE }),
    );
    const line = firstEvent(result).purchaseLines?.[0];
    expect(line?.unitPricePaise).toBe(25_000n);
    expect(line?.lineTotalPaise).toBe(250_000n);
  });

  test("both parties would read the same events and balance", () => {
    const ledger = makeLedger("ledger-ravi");
    ledger.commit({
      type: "purchase",
      commandId: "cmd-1",
      actorId: OWNER,
      currency: "INR",
      effectiveAt: EFFECTIVE,
      lines: [
        {
          description: "Rice bags",
          quantity: "10",
          unit: "bag",
          unitPricePaise: parseRupeesToPaise("250"),
        },
      ],
    });

    // Simulate a second device reading the same persisted event stream.
    const customerView = Ledger.replay("ledger-ravi", ledger.events());
    expect(customerView.balancePaise).toBe(ledger.balancePaise);
    expect(customerView.events().map((event) => event.id)).toEqual(
      ledger.events().map((event) => event.id),
    );
  });
});
