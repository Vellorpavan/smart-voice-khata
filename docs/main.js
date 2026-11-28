// src/ledger/errors.ts
class LedgerError extends Error {
  code;
  details;
  constructor(code, message, details = {}) {
    super(message);
    this.name = "LedgerError";
    this.code = code;
    this.details = details;
  }
}
// src/ledger/money.ts
var CURRENCY = "INR";
var PAISE_PER_RUPEE = 100n;
var QUANTITY_SCALE = 1000n;
var MAX_QUANTITY_MILLI = 1000000000n;
var MAX_UNIT_PRICE_PAISE = 1000000000n;
var MAX_AMOUNT_PAISE = 100000000000n;
var QTY_RE = /^(\d{1,9})(?:\.(\d{1,3}))?$/;
var RUPEE_RE = /^(\d{1,12})(?:\.(\d{1,2}))?$/;
var ISO_WITH_OFFSET_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
function parseQuantity(input) {
  const s = input.trim();
  if (s.length === 0) {
    throw new LedgerError("INVALID_QUANTITY", "Quantity is required.", { input });
  }
  const m = QTY_RE.exec(s);
  if (!m) {
    throw new LedgerError("INVALID_QUANTITY", "Quantity must be a positive decimal with at most 3 fractional digits.", { input });
  }
  const whole = BigInt(m[1]);
  const frac = (m[2] ?? "").padEnd(3, "0");
  const milli = whole * QUANTITY_SCALE + BigInt(frac);
  if (milli <= 0n) {
    throw new LedgerError("INVALID_QUANTITY", "Quantity must be greater than zero.", { input });
  }
  if (milli > MAX_QUANTITY_MILLI) {
    throw new LedgerError("INVALID_QUANTITY", "Quantity exceeds the supported maximum.", {
      input,
      maxMilli: MAX_QUANTITY_MILLI.toString()
    });
  }
  return milli;
}
function formatQuantity(milli) {
  const negative = milli < 0n;
  const abs = negative ? -milli : milli;
  const whole = abs / QUANTITY_SCALE;
  const frac = (abs % QUANTITY_SCALE).toString().padStart(3, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}
function parseRupeesToPaise(input) {
  const s = input.replace(/[,\s]/g, "").trim();
  if (s.length === 0) {
    throw new LedgerError("INVALID_AMOUNT", "Amount is required.", { input });
  }
  if (s.startsWith("-")) {
    throw new LedgerError("INVALID_AMOUNT", "Amount cannot be negative.", { input });
  }
  const m = RUPEE_RE.exec(s);
  if (!m) {
    throw new LedgerError("INVALID_AMOUNT", "Amount must be a non-negative decimal with at most 2 fractional digits.", { input });
  }
  const whole = BigInt(m[1]);
  const frac = (m[2] ?? "").padEnd(2, "0");
  const paise = whole * PAISE_PER_RUPEE + BigInt(frac);
  if (paise > MAX_AMOUNT_PAISE) {
    throw new LedgerError("AMOUNT_OVERFLOW", "Amount exceeds the supported maximum.", {
      input,
      maxPaise: MAX_AMOUNT_PAISE.toString()
    });
  }
  return paise;
}
function groupIndian(digits) {
  if (digits.length <= 3)
    return digits;
  const last3 = digits.slice(-3);
  let rest = digits.slice(0, -3);
  const groups = [];
  while (rest.length > 2) {
    groups.unshift(rest.slice(-2));
    rest = rest.slice(0, -2);
  }
  if (rest.length > 0)
    groups.unshift(rest);
  return `${groups.join(",")},${last3}`;
}
function formatPaise(paise) {
  const negative = paise < 0n;
  const abs = negative ? -paise : paise;
  const rupees = abs / PAISE_PER_RUPEE;
  const remainder = abs % PAISE_PER_RUPEE;
  return `${negative ? "-" : ""}₹${groupIndian(rupees.toString())}.${remainder.toString().padStart(2, "0")}`;
}
function assertEffectiveAt(value) {
  if (typeof value !== "string" || !ISO_WITH_OFFSET_RE.test(value.trim())) {
    throw new LedgerError("INVALID_DATE", "Effective date/time must be ISO-8601 with an explicit timezone offset.", { value });
  }
  const trimmed = value.trim();
  if (Number.isNaN(Date.parse(trimmed))) {
    throw new LedgerError("INVALID_DATE", "Effective date/time is not a real instant.", {
      value
    });
  }
  return trimmed;
}
// src/ledger/calculate.ts
function computeLineTotal(quantityMilli, unitPricePaise) {
  if (quantityMilli < 0n || unitPricePaise < 0n) {
    throw new Error("computeLineTotal received a negative operand");
  }
  const numerator = quantityMilli * unitPricePaise;
  return (numerator + QUANTITY_SCALE / 2n) / QUANTITY_SCALE;
}
function sumLineTotals(lineTotals) {
  let total = 0n;
  for (const value of lineTotals)
    total += value;
  return total;
}
// src/ledger/sha256.ts
var K = new Uint32Array([
  1116352408,
  1899447441,
  3049323471,
  3921009573,
  961987163,
  1508970993,
  2453635748,
  2870763221,
  3624381080,
  310598401,
  607225278,
  1426881987,
  1925078388,
  2162078206,
  2614888103,
  3248222580,
  3835390401,
  4022224774,
  264347078,
  604807628,
  770255983,
  1249150122,
  1555081692,
  1996064986,
  2554220882,
  2821834349,
  2952996808,
  3210313671,
  3336571891,
  3584528711,
  113926993,
  338241895,
  666307205,
  773529912,
  1294757372,
  1396182291,
  1695183700,
  1986661051,
  2177026350,
  2456956037,
  2730485921,
  2820302411,
  3259730800,
  3345764771,
  3516065817,
  3600352804,
  4094571909,
  275423344,
  430227734,
  506948616,
  659060556,
  883997877,
  958139571,
  1322822218,
  1537002063,
  1747873779,
  1955562222,
  2024104815,
  2227730452,
  2361852424,
  2428436474,
  2756734187,
  3204031479,
  3329325298
]);
function rotr(value, bits) {
  return (value >>> bits | value << 32 - bits) >>> 0;
}
function sha256Hex(input) {
  const bytes = new TextEncoder().encode(input);
  const bitLength = bytes.length * 8;
  const padded = new Uint8Array(bytes.length + 9 + 63 >> 6 << 6);
  padded.set(bytes);
  padded[bytes.length] = 128;
  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLength / 4294967296);
  const lowBits = bitLength >>> 0;
  view.setUint32(padded.length - 8, highBits);
  view.setUint32(padded.length - 4, lowBits);
  let h0 = 1779033703;
  let h1 = 3144134277;
  let h2 = 1013904242;
  let h3 = 2773480762;
  let h4 = 1359893119;
  let h5 = 2600822924;
  let h6 = 528734635;
  let h7 = 1541459225;
  const w = new Uint32Array(64);
  for (let offset = 0;offset < padded.length; offset += 64) {
    for (let i = 0;i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4);
    }
    for (let i = 16;i < 64; i += 1) {
      const x = w[i - 15];
      const y = w[i - 2];
      const s0 = rotr(x, 7) ^ rotr(x, 18) ^ x >>> 3;
      const s1 = rotr(y, 17) ^ rotr(y, 19) ^ y >>> 10;
      w[i] = w[i - 16] + s0 + w[i - 7] + s1 >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let i = 0;i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = e & f ^ ~e & g;
      const temp1 = h + s1 + ch + K[i] + w[i] >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = a & b ^ a & c ^ b & c;
      const temp2 = s0 + maj >>> 0;
      h = g;
      g = f;
      f = e;
      e = d + temp1 >>> 0;
      d = c;
      c = b;
      b = a;
      a = temp1 + temp2 >>> 0;
    }
    h0 = h0 + a >>> 0;
    h1 = h1 + b >>> 0;
    h2 = h2 + c >>> 0;
    h3 = h3 + d >>> 0;
    h4 = h4 + e >>> 0;
    h5 = h5 + f >>> 0;
    h6 = h6 + g >>> 0;
    h7 = h7 + h >>> 0;
  }
  let hex = "";
  for (const word of [h0, h1, h2, h3, h4, h5, h6, h7]) {
    hex += word.toString(16).padStart(8, "0");
  }
  return hex;
}

// src/ledger/canonical.ts
function canonicalize(value) {
  if (value === null)
    return "null";
  if (typeof value === "bigint")
    return `{"$bigint":"${value.toString()}"}`;
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new Error("Cannot canonicalize a non-finite number");
    return JSON.stringify(value);
  }
  if (typeof value === "string" || typeof value === "boolean")
    return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value.map(canonicalize).join(",")}]`;
  if (typeof value === "object") {
    const record = value;
    const keys = Object.keys(record).filter((key) => record[key] !== undefined).sort();
    const body = keys.map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`).join(",");
    return `{${body}}`;
  }
  throw new Error(`Cannot canonicalize value of type ${typeof value}`);
}
function hashPayload(payload) {
  return sha256Hex(canonicalize(payload));
}
// src/ledger/types.ts
var PAYMENT_METHODS = [
  "cash",
  "phonepe",
  "bank_transfer",
  "other"
];
var UNITS = [
  "bag",
  "kg",
  "quintal",
  "tonne",
  "litre",
  "piece",
  "box",
  "packet",
  "dozen",
  "sack",
  "bundle"
];

// src/ledger/ledger.ts
var defaultContext = {
  newEventId: () => crypto.randomUUID(),
  now: () => new Date().toISOString()
};

class Ledger {
  id;
  currency = CURRENCY;
  eventsList = [];
  byId = new Map;
  commandIndex = new Map;
  balance = 0n;
  ctx;
  constructor(id, context = {}) {
    if (!id || id.trim().length === 0)
      throw new Error("Ledger id is required");
    this.id = id;
    this.ctx = { ...defaultContext, ...context };
  }
  get balancePaise() {
    return this.balance;
  }
  get sequence() {
    return this.eventsList.length;
  }
  events() {
    return this.eventsList;
  }
  findEvent(id) {
    return this.byId.get(id);
  }
  commit(command) {
    const hash = hashPayload({ ledgerId: this.id, command });
    const prior = this.commandIndex.get(command.commandId);
    if (prior) {
      if (prior.hash !== hash) {
        throw new LedgerError("DUPLICATE_KEY_MISMATCH", "This command id was already used with a different payload.", { commandId: command.commandId });
      }
      return { ...prior.result, replayed: true };
    }
    const events = this.prepare(command, hash);
    const result = this.appendAll(events);
    this.commandIndex.set(command.commandId, { hash, result });
    return result;
  }
  commitCorrection(input) {
    const hash = hashPayload({ ledgerId: this.id, correction: input });
    const prior = this.commandIndex.get(input.commandId);
    if (prior) {
      if (prior.hash !== hash) {
        throw new LedgerError("DUPLICATE_KEY_MISMATCH", "This command id was already used with a different payload.", { commandId: input.commandId });
      }
      return { ...prior.result, replayed: true };
    }
    const events = this.prepareCorrection(input, hash);
    const result = this.appendAll(events);
    this.commandIndex.set(input.commandId, { hash, result });
    return result;
  }
  static replay(id, events, context = {}) {
    const ledger = new Ledger(id, context);
    let expectedSequence = 1;
    let running = 0n;
    let currentCommand = null;
    for (const event of events) {
      if (event.ledgerId !== id) {
        throw new LedgerError("SEQUENCE_GAP", "Event belongs to a different ledger.", {
          expectedLedger: id,
          actualLedger: event.ledgerId
        });
      }
      if (event.sequence !== expectedSequence) {
        throw new LedgerError("SEQUENCE_GAP", "Event sequence is not gap-free.", {
          expected: expectedSequence,
          actual: event.sequence
        });
      }
      if (event.kind === "reversal") {
        if (!event.reversesEventId) {
          throw new LedgerError("INVALID_REVERSAL", "Reversal event has no target.", {
            eventId: event.id
          });
        }
        const target = ledger.byId.get(event.reversesEventId);
        if (!target) {
          throw new LedgerError("INVALID_REVERSAL", "Reversal targets an unknown event.", {
            eventId: event.id,
            target: event.reversesEventId
          });
        }
        if (event.signedDeltaPaise !== -target.signedDeltaPaise) {
          throw new LedgerError("INVALID_REVERSAL", "Reversal delta does not mirror its target.", {
            eventId: event.id
          });
        }
      }
      if (currentCommand !== null && event.commandId !== currentCommand) {
        if (running < 0n) {
          throw new LedgerError("NEGATIVE_BALANCE", "Ledger balance is negative between commands.", {
            balancePaise: running.toString()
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
        balancePaise: running.toString()
      });
    }
    ledger.balance = running;
    ledger.rebuildCommandIndex();
    return ledger;
  }
  prepare(command, hash) {
    const start = this.eventsList.length + 1;
    switch (command.type) {
      case "purchase":
        return this.buildPurchase(command, hash, start);
      case "payment":
        return this.buildPayment(command, hash, start, this.balance);
      case "settle_all":
        return this.buildSettleAll(command, hash, start);
      default: {
        const exhaustive = command;
        throw new Error(`Unknown command type: ${JSON.stringify(exhaustive)}`);
      }
    }
  }
  prepareCorrection(input, hash) {
    const target = this.byId.get(input.targetEventId);
    if (!target) {
      throw new LedgerError("EVENT_NOT_FOUND", "Cannot correct an event that does not exist.", {
        targetEventId: input.targetEventId
      });
    }
    if (target.kind === "reversal") {
      throw new LedgerError("CANNOT_REVERSE_REVERSAL", "A reversal event cannot itself be corrected.");
    }
    if (this.isReversed(target.id)) {
      throw new LedgerError("ALREADY_REVERSED", "This event has already been corrected.", {
        targetEventId: target.id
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
      reason
    });
    const balanceAfterReversal = this.balance - target.signedDeltaPaise;
    const normalized = { ...input.replacement, commandId: input.commandId };
    const replacementEvents = normalized.type === "purchase" ? this.buildPurchase(normalized, hash, start + 1) : this.buildPayment(normalized, hash, start + 1, balanceAfterReversal);
    const replacementDelta = replacementEvents.reduce((sum, e) => sum + e.signedDeltaPaise, 0n);
    const finalBalance = balanceAfterReversal + replacementDelta;
    if (finalBalance < 0n) {
      throw new LedgerError("NEGATIVE_BALANCE", "This correction would push the outstanding balance below zero.", { finalBalancePaise: finalBalance.toString() });
    }
    return [reversal, ...replacementEvents];
  }
  buildPurchase(command, hash, start) {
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
        totalPaise: total.toString()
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
        purchaseLines: lines
      })
    ];
  }
  buildLine(line, index) {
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
        allowed: UNITS
      });
    }
    const unitPricePaise = line.unitPricePaise;
    if (typeof unitPricePaise !== "bigint" || unitPricePaise <= 0n) {
      throw new LedgerError("INVALID_RATE", `Line ${index + 1} needs a unit price greater than zero.`, {
        index
      });
    }
    if (unitPricePaise > MAX_UNIT_PRICE_PAISE) {
      throw new LedgerError("AMOUNT_OVERFLOW", `Line ${index + 1} unit price is too large.`, {
        index
      });
    }
    const lineTotalPaise = computeLineTotal(quantityMilli, unitPricePaise);
    if (lineTotalPaise <= 0n) {
      throw new LedgerError("INVALID_AMOUNT", `Line ${index + 1} rounds to zero.`, { index });
    }
    return { description, quantityMilli, unit, unitPricePaise, lineTotalPaise };
  }
  buildPayment(command, hash, start, balancePaise) {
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
        remainingPaise: (amount - balancePaise).toString()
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
        ...command.reference ? { paymentReference: command.reference } : {}
      })
    ];
  }
  buildSettleAll(command, hash, start) {
    this.assertCurrency(command.currency);
    const effectiveAt = assertEffectiveAt(command.effectiveAt);
    this.assertMethod(command.method);
    if (this.balance <= 0n) {
      throw new LedgerError("ZERO_SETTLEMENT", "There is no outstanding balance to settle.", {
        balancePaise: this.balance.toString()
      });
    }
    const asserted = command.assertedAmountPaise;
    if (asserted !== undefined && asserted !== this.balance) {
      throw new LedgerError("SETTLEMENT_MISMATCH", "The stated amount does not match the outstanding balance.", {
        assertedPaise: asserted.toString(),
        outstandingPaise: this.balance.toString(),
        differencePaise: (this.balance - asserted).toString()
      });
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
        ...command.reference ? { paymentReference: command.reference } : {}
      })
    ];
  }
  appendAll(events) {
    if (events.length === 0)
      throw new Error("appendAll requires at least one event");
    let expected = this.eventsList.length + 1;
    let delta = 0n;
    for (const event of events) {
      if (event.ledgerId !== this.id) {
        throw new LedgerError("SEQUENCE_GAP", "Event belongs to a different ledger.");
      }
      if (event.sequence !== expected) {
        throw new LedgerError("SEQUENCE_GAP", "Event sequence is not contiguous.", {
          expected,
          actual: event.sequence
        });
      }
      delta += event.signedDeltaPaise;
      expected += 1;
    }
    const finalBalance = this.balance + delta;
    if (finalBalance < 0n) {
      throw new LedgerError("NEGATIVE_BALANCE", "Commit would push the balance below zero.", {
        finalBalancePaise: finalBalance.toString()
      });
    }
    for (const event of events) {
      this.eventsList.push(event);
      this.byId.set(event.id, event);
      this.balance += event.signedDeltaPaise;
    }
    const last = events[events.length - 1];
    return {
      commandId: last.commandId,
      eventIds: events.map((event) => event.id),
      events: [...events],
      balancePaise: this.balance,
      sequence: last.sequence,
      replayed: false
    };
  }
  rebuildCommandIndex() {
    let running = 0n;
    const groups = new Map;
    for (const event of this.eventsList) {
      running += event.signedDeltaPaise;
      const group = groups.get(event.commandId) ?? {
        hash: event.commandHash,
        events: [],
        balance: 0n
      };
      group.events.push(event);
      group.balance = running;
      groups.set(event.commandId, group);
    }
    for (const [commandId, group] of groups) {
      const last = group.events[group.events.length - 1];
      this.commandIndex.set(commandId, {
        hash: group.hash,
        result: {
          commandId,
          eventIds: group.events.map((event) => event.id),
          events: [...group.events],
          balancePaise: group.balance,
          sequence: last.sequence,
          replayed: true
        }
      });
    }
  }
  isReversed(eventId) {
    return this.eventsList.some((event) => event.reversesEventId === eventId);
  }
  assertCurrency(currency) {
    if (currency !== CURRENCY) {
      throw new LedgerError("UNSUPPORTED_CURRENCY", "Only INR is supported in the MVP.", { currency });
    }
  }
  assertMethod(method) {
    if (!PAYMENT_METHODS.includes(method)) {
      throw new LedgerError("INVALID_METHOD", "Unsupported payment method.", { method });
    }
  }
  makeEvent(input) {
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
      ...input.reversesEventId ? { reversesEventId: input.reversesEventId } : {},
      ...input.reason ? { reason: input.reason } : {},
      ...input.purchaseLines ? { purchaseLines: input.purchaseLines } : {},
      ...input.paymentMethod ? { paymentMethod: input.paymentMethod } : {},
      ...input.paymentReference ? { paymentReference: input.paymentReference } : {}
    };
  }
}
// ../demo/src/main.ts
var LEDGER_ID = "ledger-demo";
var ACTOR = "owner-demo";
var STORAGE_KEY = "khata.demo.ops.v1";
var CUSTOMER = "Ravi Kumar";
function loadOps() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw)
      return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function saveOps(ops) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ops));
  } catch {}
}
function toCommand(op) {
  const base = { commandId: op.id, actorId: ACTOR, currency: "INR" };
  if (op.kind === "purchase") {
    return {
      ...base,
      type: "purchase",
      effectiveAt: op.effectiveAt,
      lines: op.lines.map((line) => ({
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        unitPricePaise: BigInt(line.unitPricePaise)
      }))
    };
  }
  if (op.kind === "payment") {
    return {
      ...base,
      type: "payment",
      effectiveAt: op.effectiveAt,
      amountPaise: BigInt(op.amountPaise),
      method: op.method,
      ...op.reference ? { reference: op.reference } : {}
    };
  }
  return {
    ...base,
    type: "settle_all",
    effectiveAt: op.effectiveAt,
    method: op.method,
    ...op.assertedAmountPaise ? { assertedAmountPaise: BigInt(op.assertedAmountPaise) } : {}
  };
}
function toCorrection(op) {
  const replacement = op.replacement.type === "purchase" ? {
    type: "purchase",
    commandId: op.id,
    actorId: ACTOR,
    currency: "INR",
    effectiveAt: op.replacement.effectiveAt,
    lines: op.replacement.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unit: line.unit,
      unitPricePaise: BigInt(line.unitPricePaise)
    }))
  } : {
    type: "payment",
    commandId: op.id,
    actorId: ACTOR,
    currency: "INR",
    effectiveAt: op.replacement.effectiveAt,
    amountPaise: BigInt(op.replacement.amountPaise),
    method: op.replacement.method,
    ...op.replacement.reference ? { reference: op.replacement.reference } : {}
  };
  return {
    commandId: op.id,
    actorId: ACTOR,
    targetEventId: op.targetEventId,
    reason: op.reason,
    effectiveAt: op.effectiveAt,
    replacement
  };
}
function buildLedger(ops) {
  let counter = 0;
  const ledger = new Ledger(LEDGER_ID, {
    newEventId: () => `evt-${counter += 1}`,
    now: () => new Date().toISOString()
  });
  for (const op of ops) {
    if (op.kind === "correction")
      ledger.commitCorrection(toCorrection(op));
    else
      ledger.commit(toCommand(op));
  }
  return ledger;
}
function nowIso() {
  const date = new Date;
  const pad = (value) => String(value).padStart(2, "0");
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` + `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` + `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}
function shortTime(iso) {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime()))
    return iso;
  return parsed.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit"
  });
}
function newId() {
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
function need(id) {
  const element = document.getElementById(id);
  if (!element)
    throw new Error(`Missing element #${id}`);
  return element;
}
var el = {
  balance: need("balance"),
  balanceStatus: need("balance-status"),
  balanceMeta: need("balance-meta"),
  events: need("events"),
  empty: need("empty"),
  toast: need("toast"),
  purchaseForm: need("panel-purchase"),
  paymentForm: need("panel-payment"),
  desc: need("p-desc"),
  qty: need("p-qty"),
  unit: need("p-unit"),
  rate: need("p-rate"),
  total: need("p-total"),
  amount: need("pay-amount"),
  method: need("pay-method"),
  reference: need("pay-ref"),
  settleAll: need("settle-all"),
  reset: need("reset"),
  loadExample: need("load-example"),
  tabPurchase: need("tab-purchase"),
  tabPayment: need("tab-payment"),
  dialog: need("correct-dialog"),
  correctForm: need("correct-form"),
  correctSummary: need("correct-summary"),
  correctLabel: need("correct-label"),
  correctValue: need("c-value"),
  correctReason: need("c-reason"),
  correctCancel: need("correct-cancel")
};
for (const unit of UNITS) {
  const option = document.createElement("option");
  option.value = unit;
  option.textContent = unit;
  el.unit.appendChild(option);
}
el.unit.value = "bag";
for (const method of PAYMENT_METHODS) {
  const option = document.createElement("option");
  option.value = method;
  option.textContent = method === "bank_transfer" ? "bank transfer" : method;
  el.method.appendChild(option);
}
el.method.value = "cash";
var ops = loadOps();
var ledger = buildLedger(ops);
var toastTimer;
var correcting = null;
function toast(message, isError = false) {
  el.toast.textContent = message;
  el.toast.classList.toggle("is-error", isError);
  el.toast.classList.add("is-visible");
  if (toastTimer !== undefined)
    window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.toast.classList.remove("is-visible"), 3600);
}
function refresh() {
  ledger = buildLedger(ops);
  renderBalance();
  renderEvents();
}
function renderBalance() {
  const balance = ledger.balancePaise;
  el.balance.textContent = formatPaise(balance);
  if (balance === 0n) {
    el.balanceStatus.textContent = "All settled";
    el.balanceStatus.classList.remove("is-due");
  } else {
    el.balanceStatus.textContent = `${CUSTOMER} owes this amount`;
    el.balanceStatus.classList.add("is-due");
  }
  const count = ledger.events().length;
  el.balanceMeta.textContent = count === 0 ? "No entries yet" : `${count} ${count === 1 ? "entry" : "entries"} in the shared khata`;
}
function describeEvent(event) {
  if (event.kind === "purchase" && event.purchaseLines) {
    const first = event.purchaseLines[0];
    if (!first)
      return { title: "Purchase", sub: "" };
    const more = event.purchaseLines.length > 1 ? ` +${event.purchaseLines.length - 1} more` : "";
    return {
      title: `${first.description}${more}`,
      sub: `${formatQuantity(first.quantityMilli)} ${first.unit} × ${formatPaise(first.unitPricePaise)}`
    };
  }
  if (event.kind === "payment") {
    const method = event.paymentMethod ? event.paymentMethod.replace("_", " ") : "payment";
    return {
      title: `Payment · ${method}`,
      sub: event.paymentReference ? `ref ${event.paymentReference}` : "no reference"
    };
  }
  return {
    title: "Reversal",
    sub: event.reason ?? "original entry cancelled"
  };
}
function renderEvents() {
  const events = [...ledger.events()].reverse();
  el.events.replaceChildren();
  el.empty.hidden = events.length > 0;
  const reversed = new Set(ledger.events().map((event) => event.reversesEventId).filter((id) => typeof id === "string"));
  for (const event of events) {
    const item = document.createElement("li");
    item.className = `event${event.kind === "reversal" ? " is-reversal" : ""}`;
    const { title, sub } = describeEvent(event);
    const isCredit = event.signedDeltaPaise < 0n;
    const titleEl = document.createElement("span");
    titleEl.className = "event-title";
    titleEl.textContent = title;
    const amountEl = document.createElement("span");
    amountEl.className = `event-amount ${isCredit ? "credit" : "debit"}`;
    amountEl.textContent = `${isCredit ? "−" : "+"}${formatPaise(isCredit ? -event.signedDeltaPaise : event.signedDeltaPaise)}`;
    const subEl = document.createElement("span");
    subEl.className = "event-sub";
    subEl.textContent = sub;
    const foot = document.createElement("div");
    foot.className = "event-foot";
    const left = document.createElement("span");
    const chip = document.createElement("span");
    chip.className = `chip ${event.kind}`;
    chip.textContent = event.kind;
    left.append(chip, document.createTextNode(`#${event.sequence} · ${shortTime(event.effectiveAt)}`));
    if (reversed.has(event.id)) {
      const replaced = document.createElement("span");
      replaced.className = "chip reversed";
      replaced.textContent = "reversed";
      left.append(replaced);
    }
    foot.append(left);
    const canCorrect = event.kind !== "reversal" && !reversed.has(event.id) && event.sequence > 0;
    if (canCorrect) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "link";
      button.textContent = "Correct";
      button.addEventListener("click", () => openCorrection(event));
      foot.append(button);
    }
    item.append(titleEl, amountEl, subEl, foot);
    el.events.append(item);
  }
}
function commit(op) {
  try {
    const next = [...ops, op];
    buildLedger(next);
    ops = next;
    saveOps(ops);
    refresh();
    return true;
  } catch (error) {
    if (error instanceof LedgerError) {
      toast(error.message, true);
    } else {
      toast(error instanceof Error ? error.message : "Something went wrong", true);
    }
    return false;
  }
}
function readRupees(value) {
  const trimmed = value.trim();
  if (!trimmed)
    throw new LedgerError("INVALID_AMOUNT", "Enter an amount.");
  return parseRupeesToPaise(trimmed);
}
function updatePreview() {
  try {
    const quantity = parseQuantity(el.qty.value.trim());
    const rate = readRupees(el.rate.value);
    el.total.textContent = formatPaise(computeLineTotal(quantity, rate));
  } catch {
    el.total.textContent = "—";
  }
}
el.qty.addEventListener("input", updatePreview);
el.rate.addEventListener("input", updatePreview);
el.purchaseForm.addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    const description = el.desc.value.trim();
    if (!description)
      throw new LedgerError("INVALID_LINE", "Describe the item.");
    const rate = readRupees(el.rate.value);
    const op = {
      kind: "purchase",
      id: newId(),
      effectiveAt: nowIso(),
      lines: [
        {
          description,
          quantity: el.qty.value.trim(),
          unit: el.unit.value,
          unitPricePaise: rate.toString()
        }
      ]
    };
    if (commit(op)) {
      const total = computeLineTotal(parseQuantity(el.qty.value.trim()), rate);
      toast(`Recorded ${formatPaise(total)} purchase`);
    }
  } catch (error) {
    toast(error instanceof Error ? error.message : "Invalid entry", true);
  }
});
el.paymentForm.addEventListener("submit", (event) => {
  event.preventDefault();
  try {
    const amount = readRupees(el.amount.value);
    const reference = el.reference.value.trim();
    const op = {
      kind: "payment",
      id: newId(),
      effectiveAt: nowIso(),
      amountPaise: amount.toString(),
      method: el.method.value,
      ...reference ? { reference } : {}
    };
    if (commit(op)) {
      el.amount.value = "";
      el.reference.value = "";
      toast(`Recorded ${formatPaise(amount)} payment`);
    }
  } catch (error) {
    toast(error instanceof Error ? error.message : "Invalid payment", true);
  }
});
el.settleAll.addEventListener("click", () => {
  const due = ledger.balancePaise;
  if (due === 0n) {
    toast("Nothing is outstanding.", true);
    return;
  }
  const op = {
    kind: "settle_all",
    id: newId(),
    effectiveAt: nowIso(),
    method: el.method.value
  };
  if (commit(op))
    toast(`Cleared ${formatPaise(due)}`);
});
function openCorrection(event) {
  correcting = event;
  if (event.kind === "purchase" && event.purchaseLines) {
    const first = event.purchaseLines[0];
    if (!first)
      return;
    el.correctSummary.textContent = `${first.description} · ${formatQuantity(first.quantityMilli)} ${first.unit} × ${formatPaise(first.unitPricePaise)}`;
    el.correctLabel.innerHTML = 'New rate per unit <span class="hint">₹</span>';
    el.correctValue.value = (Number(first.unitPricePaise) / 100).toString();
  } else {
    el.correctSummary.textContent = `Payment of ${formatPaise(event.signedDeltaPaise < 0n ? -event.signedDeltaPaise : event.signedDeltaPaise)}`;
    el.correctLabel.innerHTML = 'New amount <span class="hint">₹</span>';
    el.correctValue.value = (Number(event.signedDeltaPaise < 0n ? -event.signedDeltaPaise : event.signedDeltaPaise) / 100).toString();
  }
  el.dialog.showModal();
  el.correctValue.focus();
  el.correctValue.select();
}
el.correctCancel.addEventListener("click", () => {
  correcting = null;
  el.dialog.close();
});
el.correctForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const target = correcting;
  if (!target)
    return;
  try {
    const value = readRupees(el.correctValue.value);
    const reason = el.correctReason.value.trim() || "Corrected by owner";
    let replacement;
    if (target.kind === "purchase" && target.purchaseLines) {
      replacement = {
        type: "purchase",
        effectiveAt: target.effectiveAt,
        lines: target.purchaseLines.map((line, index) => ({
          description: line.description,
          quantity: formatQuantity(line.quantityMilli),
          unit: line.unit,
          unitPricePaise: (index === 0 ? value : line.unitPricePaise).toString()
        }))
      };
    } else {
      replacement = {
        type: "payment",
        effectiveAt: target.effectiveAt,
        amountPaise: value.toString(),
        method: target.paymentMethod ?? "cash",
        ...target.paymentReference ? { reference: target.paymentReference } : {}
      };
    }
    const op = {
      kind: "correction",
      id: newId(),
      targetEventId: target.id,
      reason,
      effectiveAt: nowIso(),
      replacement
    };
    if (commit(op)) {
      toast("Corrected: original reversed, replacement recorded");
      el.dialog.close();
      correcting = null;
    }
  } catch (error) {
    toast(error instanceof Error ? error.message : "Correction failed", true);
  }
});
el.reset.addEventListener("click", () => {
  ops = [];
  saveOps(ops);
  refresh();
  toast("Ledger cleared");
});
el.loadExample.addEventListener("click", () => {
  const example = [
    {
      kind: "purchase",
      id: newId(),
      effectiveAt: nowIso(),
      lines: [
        { description: "Rice bags", quantity: "10", unit: "bag", unitPricePaise: "25000" }
      ]
    },
    {
      kind: "purchase",
      id: newId(),
      effectiveAt: nowIso(),
      lines: [{ description: "Rice bags", quantity: "3", unit: "bag", unitPricePaise: "50000" }]
    },
    {
      kind: "payment",
      id: newId(),
      effectiveAt: nowIso(),
      amountPaise: "300000",
      method: "phonepe",
      reference: "TXN-88213"
    }
  ];
  try {
    buildLedger(example);
  } catch (error) {
    toast(error instanceof Error ? error.message : "Could not load the example", true);
    return;
  }
  ops = example;
  saveOps(ops);
  refresh();
  toast("Example loaded: ₹4,000 due, ₹3,000 paid");
});
function selectTab(which) {
  const isPurchase = which === "purchase";
  el.purchaseForm.hidden = !isPurchase;
  el.paymentForm.hidden = isPurchase;
  el.tabPurchase.classList.toggle("is-active", isPurchase);
  el.tabPayment.classList.toggle("is-active", !isPurchase);
  el.tabPurchase.setAttribute("aria-selected", String(isPurchase));
  el.tabPayment.setAttribute("aria-selected", String(!isPurchase));
}
el.tabPurchase.addEventListener("click", () => selectTab("purchase"));
el.tabPayment.addEventListener("click", () => selectTab("payment"));
updatePreview();
refresh();
