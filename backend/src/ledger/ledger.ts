import { computeLineTotal, sumLineTotals } from "./calculate";
import { hashPayload } from "./canonical";
import { LedgerError } from "./errors";
import {
  CURRENCY,
  MAX_AMOUNT_PAISE,
  MAX_UNIT_PRICE_PAISE,
  assertEffectiveAt,
  parseQuantity,
} from "./money";
import {
  PAYMENT_METHODS,
  UNITS,
  type Command,
  type CommitResult,
  type CorrectionInput,
  type EventKind,
  type LedgerEvent,
  type LedgerId,
  type PaymentCommand,
  type PaymentMethod,
  type PurchaseCommand,
  type PurchaseLine,
  type PurchaseLineInput,
  type SettleAllCommand,
} from "./types";

export interface LedgerContext {
  newEventId(): string;
  now(): string;
}

const defaultContext: LedgerContext = {
  newEventId: () => crypto.randomUUID(),
  now: () => new Date().toISOString(),
};

interface IndexedCommand {
  hash: string;
  result: CommitResult;
}

/**
 * In-memory, append-only, event-sourced ledger.
 *
 * Invariants enforced here (ledger.md):
 *  - one currency (INR);
 *  - gap-free monotonic sequence;
 *  - running balance is reproducible from the event list;
 *  - an idempotency key may not produce two effects;
 *  - the same key with a different payload is rejected;
 *  - a committed event is never mutated — corrections are reversal + replacement;
 *  - outstanding never goes below zero.
 *
 * Persistence, transactions and authorization are the API layer's job; this
 * kernel is the deterministic authority they must call.
 */
export class Ledger {
  readonly id: LedgerId;
  readonly currency = CURRENCY;

  private readonly eventsList: LedgerEvent[] = [];
  private readonly byId = new Map<string, LedgerEvent>();
  private readonly commandIndex = new Map<string, IndexedCommand>();
  private balance = 0n;
  private readonly ctx: LedgerContext;

  constructor(id: LedgerId, context: Partial<LedgerContext> = {}) {
    if (!id || id.trim().length === 0) throw new Error("Ledger id is required");
    this.id = id;
    this.ctx = { ...defaultContext, ...context };
  }

  get balancePaise(): bigint {
    return this.balance;
  }

  /** Last committed sequence (0 for an empty ledger). */
  get sequence(): number {
    return this.eventsList.length;
  }

  events(): readonly LedgerEvent[] {
    return this.eventsList;
  }

  findEvent(id: string): LedgerEvent | undefined {
    return this.byId.get(id);
  }

  /** Commit a validated command. Idempotent on commandId. */
  commit(command: Command): CommitResult {
    const hash = hashPayload({ ledgerId: this.id, command });
    const prior = this.commandIndex.get(command.commandId);
    if (prior) {
      if (prior.hash !== hash) {
        throw new LedgerError(
          "DUPLICATE_KEY_MISMATCH",
          "This command id was already used with a different payload.",
          { commandId: command.commandId },
        );
      }
      return { ...prior.result, replayed: true };
    }

    const events = this.prepare(command, hash);
    const result = this.appendAll(events);
    this.commandIndex.set(command.commandId, { hash, result });
    return result;
  }

  /**
   * Correct a committed event by atomically reversing it and posting a
   * replacement. The original event remains visible; the reversal links to it.
   */
  commitCorrection(input: CorrectionInput): CommitResult {
    const hash = hashPayload({ ledgerId: this.id, correction: input });
    const prior = this.commandIndex.get(input.commandId);
    if (prior) {
      if (prior.hash !== hash) {
        throw new LedgerError(
          "DUPLICATE_KEY_MISMATCH",
          "This command id was already used with a different payload.",
          { commandId: input.commandId },
        );
      }
      return { ...prior.result, replayed: true };
    }

    const events = this.prepareCorrection(input, hash);
    const result = this.appendAll(events);
    this.commandIndex.set(input.commandId, { hash, result });
    return result;
  }

  /** Rebuild a ledger from persisted events, validating the chain. */
  static replay(id: LedgerId, events: readonly LedgerEvent[], context: Partial<LedgerContext> = {}): Ledger {
    const ledger = new Ledger(id, context);
    let expectedSequence = 1;
    let running = 0n;
    let currentCommand: string | null = null;

    for (const event of events) {
      if (event.ledgerId !== id) {
        throw new LedgerError("SEQUENCE_GAP", "Event belongs to a different ledger.", {
          expectedLedger: id,
          actualLedger: event.ledgerId,
        });
      }
      if (event.sequence !== expectedSequence) {
        throw new LedgerError("SEQUENCE_GAP", "Event sequence is not gap-free.", {
          expected: expectedSequence,
          actual: event.sequence,
        });
      }
      if (event.kind === "reversal") {
        if (!event.reversesEventId) {
          throw new LedgerError("INVALID_REVERSAL", "Reversal event has no target.", {
            eventId: event.id,
          });
        }
        const target = ledger.byId.get(event.reversesEventId);
        if (!target) {
          throw new LedgerError("INVALID_REVERSAL", "Reversal targets an unknown event.", {
            eventId: event.id,
            target: event.reversesEventId,
          });
        }
        if (event.signedDeltaPaise !== -target.signedDeltaPaise) {
          throw new LedgerError("INVALID_REVERSAL", "Reversal delta does not mirror its target.", {
            eventId: event.id,
          });
        }
      }

      // Check the balance at each command boundary, not mid-transaction.
      if (currentCommand !== null && event.commandId !== currentCommand) {
        if (running < 0n) {
          throw new LedgerError("NEGATIVE_BALANCE", "Ledger balance is negative between commands.", {
            balancePaise: running.toString(),
          });
        }
      }
      currentCommand = event.commandId;

      ledger.eventsList.push(event);
      ledger.byId.set(event.id, event);
      running += event.signedDeltaPaise;
      expectedSequence += 1;
    }

    if (running < 0n) {
      throw new LedgerError("NEGATIVE_BALANCE", "Ledger balance is negative.", {
        balancePaise: running.toString(),
      });
    }

    ledger.balance = running;
    ledger.rebuildCommandIndex();
    return ledger;
  }

  // ---------------------------------------------------------------------------
  // Command preparation (pure; no mutation)
  // ---------------------------------------------------------------------------

  private prepare(command: Command, hash: string): LedgerEvent[] {
    const start = this.eventsList.length + 1;
    switch (command.type) {
      case "purchase":
        return this.buildPurchase(command, hash, start);
      case "payment":
        return this.buildPayment(command, hash, start, this.balance);
      case "settle_all":
        return this.buildSettleAll(command, hash, start);
      default: {
        const exhaustive: never = command;
        throw new Error(`Unknown command type: ${JSON.stringify(exhaustive)}`);
      }
    }
  }

  private prepareCorrection(input: CorrectionInput, hash: string): LedgerEvent[] {
    const target = this.byId.get(input.targetEventId);
    if (!target) {
      throw new LedgerError("EVENT_NOT_FOUND", "Cannot correct an event that does not exist.", {
        targetEventId: input.targetEventId,
      });
    }
    if (target.kind === "reversal") {
      throw new LedgerError("CANNOT_REVERSE_REVERSAL", "A reversal event cannot itself be corrected.");
    }
    if (this.isReversed(target.id)) {
      throw new LedgerError("ALREADY_REVERSED", "This event has already been corrected.", {
        targetEventId: target.id,
      });
    }
    const reason = (input.reason ?? "").trim();
    if (reason.length === 0) {
      throw new LedgerError("INVALID_REVERSAL", "A correction requires a reason.");
    }
    const effectiveAt = assertEffectiveAt(input.effectiveAt);
    const start = this.eventsList.length + 1;

    const reversal = this.makeEvent({
      sequence: start,
      kind: "reversal",
      delta: -target.signedDeltaPaise,
      effectiveAt,
      actorId: input.actorId,
      commandId: input.commandId,
      hash,
      reversesEventId: target.id,
      reason,
    });

    const balanceAfterReversal = this.balance - target.signedDeltaPaise;
    const normalized = { ...input.replacement, commandId: input.commandId } as
      | PurchaseCommand
      | PaymentCommand;
    const replacementEvents =
      normalized.type === "purchase"
        ? this.buildPurchase(normalized, hash, start + 1)
        : this.buildPayment(normalized, hash, start + 1, balanceAfterReversal);

    const replacementDelta = replacementEvents.reduce((sum, e) => sum + e.signedDeltaPaise, 0n);
    const finalBalance = balanceAfterReversal + replacementDelta;
    if (finalBalance < 0n) {
      throw new LedgerError(
        "NEGATIVE_BALANCE",
        "This correction would push the outstanding balance below zero.",
        { finalBalancePaise: finalBalance.toString() },
      );
    }
    return [reversal, ...replacementEvents];
  }

  private buildPurchase(command: PurchaseCommand, hash: string, start: number): LedgerEvent[] {
    this.assertCurrency(command.currency);
    const effectiveAt = assertEffectiveAt(command.effectiveAt);
    if (!Array.isArray(command.lines) || command.lines.length === 0) {
      throw new LedgerError("EMPTY_LINES", "A purchase needs at least one line.");
    }
    const lines = command.lines.map((line, index) => this.buildLine(line, index));
    const total = sumLineTotals(lines.map((line) => line.lineTotalPaise));
    if (total <= 0n) {
      throw new LedgerError("INVALID_AMOUNT", "Purchase total must be greater than zero.");
    }
    if (total > MAX_AMOUNT_PAISE) {
      throw new LedgerError("AMOUNT_OVERFLOW", "Purchase total exceeds the supported maximum.", {
        totalPaise: total.toString(),
      });
    }
    return [
      this.makeEvent({
        sequence: start,
        kind: "purchase",
        delta: total,
        effectiveAt,
        actorId: command.actorId,
        commandId: command.commandId,
        hash,
        purchaseLines: lines,
      }),
    ];
  }

  private buildLine(line: PurchaseLineInput, index: number): PurchaseLine {
    const description = (line.description ?? "").trim();
    if (description.length === 0) {
      throw new LedgerError("INVALID_LINE", `Line ${index + 1} needs a description.`, { index });
    }
    const quantityMilli = parseQuantity(line.quantity);
    const unit = (line.unit ?? "").trim().toLowerCase();
    if (!UNITS.includes(unit)) {
      throw new LedgerError("INVALID_UNIT", `Line ${index + 1} has an unsupported unit.`, {
        index,
        unit: line.unit,
        allowed: UNITS,
      });
    }
    const unitPricePaise = line.unitPricePaise;
    if (typeof unitPricePaise !== "bigint" || unitPricePaise <= 0n) {
      throw new LedgerError("INVALID_RATE", `Line ${index + 1} needs a unit price greater than zero.`, {
        index,
      });
    }
    if (unitPricePaise > MAX_UNIT_PRICE_PAISE) {
      throw new LedgerError("AMOUNT_OVERFLOW", `Line ${index + 1} unit price is too large.`, {
        index,
      });
    }
    const lineTotalPaise = computeLineTotal(quantityMilli, unitPricePaise);
    if (lineTotalPaise <= 0n) {
      throw new LedgerError("INVALID_AMOUNT", `Line ${index + 1} rounds to zero.`, { index });
    }
    return { description, quantityMilli, unit, unitPricePaise, lineTotalPaise };
  }

  private buildPayment(
    command: PaymentCommand,
    hash: string,
    start: number,
    balancePaise: bigint,
  ): LedgerEvent[] {
    this.assertCurrency(command.currency);
    const effectiveAt = assertEffectiveAt(command.effectiveAt);
    const amount = command.amountPaise;
    if (typeof amount !== "bigint" || amount <= 0n) {
      throw new LedgerError("INVALID_AMOUNT", "Payment amount must be greater than zero.");
    }
    if (amount > MAX_AMOUNT_PAISE) {
      throw new LedgerError("AMOUNT_OVERFLOW", "Payment exceeds the supported maximum.");
    }
    this.assertMethod(command.method);
    if (amount > balancePaise) {
      throw new LedgerError("OVERPAYMENT", "Payment exceeds the outstanding balance.", {
        amountPaise: amount.toString(),
        outstandingPaise: balancePaise.toString(),
        remainingPaise: (amount - balancePaise).toString(),
      });
    }
    return [
      this.makeEvent({
        sequence: start,
        kind: "payment",
        delta: -amount,
        effectiveAt,
        actorId: command.actorId,
        commandId: command.commandId,
        hash,
        paymentMethod: command.method,
        ...(command.reference ? { paymentReference: command.reference } : {}),
      }),
    ];
  }

  private buildSettleAll(command: SettleAllCommand, hash: string, start: number): LedgerEvent[] {
    this.assertCurrency(command.currency);
    const effectiveAt = assertEffectiveAt(command.effectiveAt);
    this.assertMethod(command.method);
    if (this.balance <= 0n) {
      throw new LedgerError("ZERO_SETTLEMENT", "There is no outstanding balance to settle.", {
        balancePaise: this.balance.toString(),
      });
    }
    const asserted = command.assertedAmountPaise;
    if (asserted !== undefined && asserted !== this.balance) {
      throw new LedgerError(
        "SETTLEMENT_MISMATCH",
        "The stated amount does not match the outstanding balance.",
        {
          assertedPaise: asserted.toString(),
          outstandingPaise: this.balance.toString(),
          differencePaise: (this.balance - asserted).toString(),
        },
      );
    }
    if (this.balance > MAX_AMOUNT_PAISE) {
      throw new LedgerError("AMOUNT_OVERFLOW", "Outstanding balance exceeds the supported maximum.");
    }
    return [
      this.makeEvent({
        sequence: start,
        kind: "payment",
        delta: -this.balance,
        effectiveAt,
        actorId: command.actorId,
        commandId: command.commandId,
        hash,
        paymentMethod: command.method,
        ...(command.reference ? { paymentReference: command.reference } : {}),
      }),
    ];
  }

  // ---------------------------------------------------------------------------
  // Append (atomic)
  // ---------------------------------------------------------------------------

  private appendAll(events: LedgerEvent[]): CommitResult {
    if (events.length === 0) throw new Error("appendAll requires at least one event");

    let expected = this.eventsList.length + 1;
    let delta = 0n;
    for (const event of events) {
      if (event.ledgerId !== this.id) {
        throw new LedgerError("SEQUENCE_GAP", "Event belongs to a different ledger.");
      }
      if (event.sequence !== expected) {
        throw new LedgerError("SEQUENCE_GAP", "Event sequence is not contiguous.", {
          expected,
          actual: event.sequence,
        });
      }
      delta += event.signedDeltaPaise;
      expected += 1;
    }

    const finalBalance = this.balance + delta;
    if (finalBalance < 0n) {
      throw new LedgerError("NEGATIVE_BALANCE", "Commit would push the balance below zero.", {
        finalBalancePaise: finalBalance.toString(),
      });
    }

    for (const event of events) {
      this.eventsList.push(event);
      this.byId.set(event.id, event);
      this.balance += event.signedDeltaPaise;
    }

    const last = events[events.length - 1] as LedgerEvent;
    return {
      commandId: last.commandId,
      eventIds: events.map((event) => event.id),
      events: [...events],
      balancePaise: this.balance,
      sequence: last.sequence,
      replayed: false,
    };
  }

  private rebuildCommandIndex(): void {
    let running = 0n;
    const groups = new Map<string, { hash: string; events: LedgerEvent[]; balance: bigint }>();
    for (const event of this.eventsList) {
      running += event.signedDeltaPaise;
      const group = groups.get(event.commandId) ?? {
        hash: event.commandHash,
        events: [],
        balance: 0n,
      };
      group.events.push(event);
      group.balance = running;
      groups.set(event.commandId, group);
    }
    for (const [commandId, group] of groups) {
      const last = group.events[group.events.length - 1] as LedgerEvent;
      this.commandIndex.set(commandId, {
        hash: group.hash,
        result: {
          commandId,
          eventIds: group.events.map((event) => event.id),
          events: [...group.events],
          balancePaise: group.balance,
          sequence: last.sequence,
          replayed: true,
        },
      });
    }
  }

  private isReversed(eventId: string): boolean {
    return this.eventsList.some((event) => event.reversesEventId === eventId);
  }

  private assertCurrency(currency: string): void {
    if (currency !== CURRENCY) {
      throw new LedgerError("UNSUPPORTED_CURRENCY", "Only INR is supported in the MVP.", { currency });
    }
  }

  private assertMethod(method: PaymentMethod): void {
    if (!PAYMENT_METHODS.includes(method)) {
      throw new LedgerError("INVALID_METHOD", "Unsupported payment method.", { method });
    }
  }

  private makeEvent(input: {
    sequence: number;
    kind: EventKind;
    delta: bigint;
    effectiveAt: string;
    actorId: string;
    commandId: string;
    hash: string;
    purchaseLines?: PurchaseLine[];
    paymentMethod?: PaymentMethod;
    paymentReference?: string;
    reversesEventId?: string;
    reason?: string;
  }): LedgerEvent {
    return {
      id: this.ctx.newEventId(),
      ledgerId: this.id,
      sequence: input.sequence,
      kind: input.kind,
      signedDeltaPaise: input.delta,
      effectiveAt: input.effectiveAt,
      recordedAt: this.ctx.now(),
      actorId: input.actorId,
      commandId: input.commandId,
      commandHash: input.hash,
      ...(input.reversesEventId ? { reversesEventId: input.reversesEventId } : {}),
      ...(input.reason ? { reason: input.reason } : {}),
      ...(input.purchaseLines ? { purchaseLines: input.purchaseLines } : {}),
      ...(input.paymentMethod ? { paymentMethod: input.paymentMethod } : {}),
      ...(input.paymentReference ? { paymentReference: input.paymentReference } : {}),
    };
  }
}
