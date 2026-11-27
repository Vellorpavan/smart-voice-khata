import { computeLineTotal, sumLineTotals } from "./calculate";
import { LedgerError } from "./errors";
import { parseQuantity } from "./money";
import { UNITS, type PurchaseCommand, type PurchaseLineInput } from "./types";

/**
 * An owner-side draft of a purchase, before any commit exists.
 *
 * Rules (requirements R08/R09, rules.md #4):
 *  - every edit bumps the revision and invalidates any prior confirmation;
 *  - confirmation binds an exact revision;
 *  - converting to a command is refused unless the current revision is confirmed.
 *
 * Nothing here writes to a ledger. The draft is not visible to the customer.
 */
export class PurchaseDraft {
  readonly id: string;
  private revisionValue = 1;
  private lines: PurchaseLineInput[];
  private confirmedRevision: number | null = null;

  constructor(input: { id?: string; lines: PurchaseLineInput[] }) {
    this.id = input.id ?? crypto.randomUUID();
    this.lines = input.lines.map((line) => ({ ...line }));
  }

  get revision(): number {
    return this.revisionValue;
  }

  getLines(): readonly PurchaseLineInput[] {
    return this.lines.map((line) => ({ ...line }));
  }

  /** Per-line totals, rounded half-up, in paise. */
  lineTotals(): bigint[] {
    return this.lines.map((line) =>
      computeLineTotal(parseQuantity(line.quantity), line.unitPricePaise),
    );
  }

  totalPaise(): bigint {
    return sumLineTotals(this.lineTotals());
  }

  updateRate(index: number, unitPricePaise: bigint): void {
    this.assertIndex(index);
    if (typeof unitPricePaise !== "bigint" || unitPricePaise <= 0n) {
      throw new LedgerError("INVALID_RATE", "Unit price must be greater than zero.", { index });
    }
    this.replaceLine(index, { unitPricePaise });
  }

  updateQuantity(index: number, quantity: string): void {
    this.assertIndex(index);
    parseQuantity(quantity);
    this.replaceLine(index, { quantity });
  }

  updateDescription(index: number, description: string): void {
    this.assertIndex(index);
    const trimmed = description.trim();
    if (trimmed.length === 0) {
      throw new LedgerError("INVALID_LINE", "Description cannot be empty.", { index });
    }
    this.replaceLine(index, { description: trimmed });
  }

  updateUnit(index: number, unit: string): void {
    this.assertIndex(index);
    const normalized = unit.trim().toLowerCase();
    if (!UNITS.includes(normalized)) {
      throw new LedgerError("INVALID_UNIT", "Unsupported unit.", { index, unit });
    }
    this.replaceLine(index, { unit: normalized });
  }

  addLine(line: PurchaseLineInput): void {
    this.lines.push({ ...line });
    this.touch();
  }

  removeLine(index: number): void {
    this.assertIndex(index);
    if (this.lines.length === 1) {
      throw new LedgerError("EMPTY_LINES", "A draft must keep at least one line.");
    }
    this.lines.splice(index, 1);
    this.touch();
  }

  /** Freeze the current revision for commit. Returns the confirmed revision. */
  confirm(): number {
    if (this.lines.length === 0) {
      throw new LedgerError("EMPTY_LINES", "Cannot confirm an empty draft.");
    }
    this.totalPaise(); // force validation of every line
    this.confirmedRevision = this.revisionValue;
    return this.revisionValue;
  }

  isConfirmed(): boolean {
    return this.confirmedRevision !== null && this.confirmedRevision === this.revisionValue;
  }

  /** Convert to a commit-ready command. Refuses stale or unconfirmed drafts. */
  toCommand(input: { commandId: string; actorId: string; effectiveAt: string }): PurchaseCommand {
    if (this.confirmedRevision === null) {
      throw new LedgerError("STALE_REVISION", "Draft has not been confirmed.");
    }
    if (this.confirmedRevision !== this.revisionValue) {
      throw new LedgerError("STALE_REVISION", "Draft changed after confirmation; re-confirm.", {
        confirmedRevision: this.confirmedRevision,
        currentRevision: this.revisionValue,
      });
    }
    return {
      type: "purchase",
      commandId: input.commandId,
      actorId: input.actorId,
      currency: "INR",
      effectiveAt: input.effectiveAt,
      lines: [...this.getLines()],
    };
  }

  private replaceLine(index: number, patch: Partial<PurchaseLineInput>): void {
    const current = this.lines[index] as PurchaseLineInput;
    this.lines[index] = { ...current, ...patch };
    this.touch();
  }

  private touch(): void {
    this.revisionValue += 1;
    this.confirmedRevision = null;
  }

  private assertIndex(index: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.lines.length) {
      throw new LedgerError("INVALID_LINE", "Line index is out of range.", { index });
    }
  }
}
