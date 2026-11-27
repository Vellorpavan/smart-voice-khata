import { describe, expect, test } from "bun:test";
import { LedgerError, PurchaseDraft, parseRupeesToPaise } from "../src/ledger/index";

function draft() {
  return new PurchaseDraft({
    lines: [
      {
        description: "Rice bags",
        quantity: "10",
        unit: "bag",
        unitPricePaise: parseRupeesToPaise("200"),
      },
    ],
  });
}

describe("PurchaseDraft", () => {
  test("computes the preview total before any commit", () => {
    expect(draft().totalPaise()).toBe(200_000n);
  });

  test("a rate correction bumps the revision and recalculates", () => {
    const d = draft();
    expect(d.revision).toBe(1);
    d.updateRate(0, parseRupeesToPaise("250"));
    expect(d.revision).toBe(2);
    expect(d.totalPaise()).toBe(250_000n);
  });

  test("a correction invalidates a prior confirmation", () => {
    const d = draft();
    d.confirm();
    expect(d.isConfirmed()).toBe(true);
    d.updateRate(0, parseRupeesToPaise("250"));
    expect(d.isConfirmed()).toBe(false);
  });

  test("refuses to build a command from an unconfirmed draft", () => {
    const d = draft();
    expect(() => d.toCommand({ commandId: "c1", actorId: "a", effectiveAt: "2026-11-26T10:00:00+05:30" })).toThrow(
      LedgerError,
    );
  });

  test("refuses a command whose revision is stale", () => {
    const d = draft();
    d.confirm();
    d.updateRate(0, parseRupeesToPaise("250"));
    try {
      d.toCommand({ commandId: "c1", actorId: "a", effectiveAt: "2026-11-26T10:00:00+05:30" });
      throw new Error("should have thrown");
    } catch (error) {
      expect((error as LedgerError).code).toBe("STALE_REVISION");
    }
  });

  test("builds a valid command after re-confirmation", () => {
    const d = draft();
    d.updateRate(0, parseRupeesToPaise("250"));
    const revision = d.confirm();
    const command = d.toCommand({
      commandId: "c1",
      actorId: "owner-1",
      effectiveAt: "2026-11-26T10:00:00+05:30",
    });
    expect(revision).toBe(2);
    expect(command.lines[0]?.unitPricePaise).toBe(25_000n);
    expect(command.type).toBe("purchase");
  });

  test("rejects invalid edits", () => {
    const d = draft();
    expect(() => d.updateQuantity(0, "0")).toThrow(LedgerError);
    expect(() => d.updateRate(0, 0n)).toThrow(LedgerError);
    expect(() => d.updateUnit(0, "spaceship")).toThrow(LedgerError);
    expect(() => d.updateDescription(0, "  ")).toThrow(LedgerError);
    expect(() => d.updateRate(5, 100n)).toThrow(LedgerError);
  });

  test("supports multiple lines and line removal", () => {
    const d = new PurchaseDraft({
      lines: [
        { description: "Rice", quantity: "1", unit: "bag", unitPricePaise: 100n },
        { description: "Wheat", quantity: "2", unit: "bag", unitPricePaise: 200n },
      ],
    });
    expect(d.totalPaise()).toBe(500n);
    d.removeLine(0);
    expect(d.totalPaise()).toBe(400n);
    expect(() => d.removeLine(0)).toThrow(LedgerError);
  });
});
