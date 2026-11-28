/**
 * Smart Voice Khata — browser demo.
 *
 * Runs the real ledger kernel from backend/src/ledger. No server, no network:
 * the same money rules, the same rejections, persisted in localStorage as a
 * command log and replayed on load.
 */

import {
  Ledger,
  LedgerError,
  PAYMENT_METHODS,
  UNITS,
  computeLineTotal,
  formatPaise,
  formatQuantity,
  parseQuantity,
  parseRupeesToPaise,
  type Command,
  type CorrectionInput,
  type LedgerEvent,
  type PaymentMethod,
} from "../../backend/src/ledger/index";

const LEDGER_ID = "ledger-demo";
const ACTOR = "owner-demo";
const STORAGE_KEY = "khata.demo.ops.v1";
const CUSTOMER = "Ravi Kumar";

/* ---------------------------------------------------------------- storage */

interface LineSpec {
  description: string;
  quantity: string;
  unit: string;
  unitPricePaise: string;
}

type ReplacementSpec =
  | { type: "purchase"; effectiveAt: string; lines: LineSpec[] }
  | {
      type: "payment";
      effectiveAt: string;
      amountPaise: string;
      method: PaymentMethod;
      reference?: string;
    };

type Op =
  | { kind: "purchase"; id: string; effectiveAt: string; lines: LineSpec[] }
  | {
      kind: "payment";
      id: string;
      effectiveAt: string;
      amountPaise: string;
      method: PaymentMethod;
      reference?: string;
    }
  | {
      kind: "settle_all";
      id: string;
      effectiveAt: string;
      method: PaymentMethod;
      assertedAmountPaise?: string;
    }
  | {
      kind: "correction";
      id: string;
      targetEventId: string;
      reason: string;
      effectiveAt: string;
      replacement: ReplacementSpec;
    };

function loadOps(): Op[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as Op[]) : [];
  } catch {
    return [];
  }
}

function saveOps(ops: Op[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(ops));
  } catch {
    /* private mode: the demo still works, it just will not persist */
  }
}

/* ------------------------------------------------------------- conversion */

function toCommand(op: Exclude<Op, { kind: "correction" }>): Command {
  const base = { commandId: op.id, actorId: ACTOR, currency: "INR" as const };

  if (op.kind === "purchase") {
    return {
      ...base,
      type: "purchase",
      effectiveAt: op.effectiveAt,
      lines: op.lines.map((line) => ({
        description: line.description,
        quantity: line.quantity,
        unit: line.unit,
        unitPricePaise: BigInt(line.unitPricePaise),
      })),
    };
  }

  if (op.kind === "payment") {
    return {
      ...base,
      type: "payment",
      effectiveAt: op.effectiveAt,
      amountPaise: BigInt(op.amountPaise),
      method: op.method,
      ...(op.reference ? { reference: op.reference } : {}),
    };
  }

  return {
    ...base,
    type: "settle_all",
    effectiveAt: op.effectiveAt,
    method: op.method,
    ...(op.assertedAmountPaise ? { assertedAmountPaise: BigInt(op.assertedAmountPaise) } : {}),
  };
}

function toCorrection(op: Extract<Op, { kind: "correction" }>): CorrectionInput {
  const replacement: CorrectionInput["replacement"] =
    op.replacement.type === "purchase"
      ? {
          type: "purchase",
          commandId: op.id,
          actorId: ACTOR,
          currency: "INR",
          effectiveAt: op.replacement.effectiveAt,
          lines: op.replacement.lines.map((line) => ({
            description: line.description,
            quantity: line.quantity,
            unit: line.unit,
            unitPricePaise: BigInt(line.unitPricePaise),
          })),
        }
      : {
          type: "payment",
          commandId: op.id,
          actorId: ACTOR,
          currency: "INR",
          effectiveAt: op.replacement.effectiveAt,
          amountPaise: BigInt(op.replacement.amountPaise),
          method: op.replacement.method,
          ...(op.replacement.reference ? { reference: op.replacement.reference } : {}),
        };

  return {
    commandId: op.id,
    actorId: ACTOR,
    targetEventId: op.targetEventId,
    reason: op.reason,
    effectiveAt: op.effectiveAt,
    replacement,
  };
}

/** Rebuild the ledger by replaying the stored command log. */
function buildLedger(ops: Op[]): Ledger {
  let counter = 0;
  const ledger = new Ledger(LEDGER_ID, {
    newEventId: () => `evt-${(counter += 1)}`,
    now: () => new Date().toISOString(),
  });

  for (const op of ops) {
    if (op.kind === "correction") ledger.commitCorrection(toCorrection(op));
    else ledger.commit(toCommand(op));
  }

  return ledger;
}

/* ------------------------------------------------------------------ time */

function nowIso(): string {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const abs = Math.abs(offsetMinutes);
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

function shortTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function newId(): string {
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/* ------------------------------------------------------------------- dom */

function need<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

const el = {
  balance: need<HTMLParagraphElement>("balance"),
  balanceStatus: need<HTMLParagraphElement>("balance-status"),
  balanceMeta: need<HTMLParagraphElement>("balance-meta"),
  events: need<HTMLOListElement>("events"),
  empty: need<HTMLParagraphElement>("empty"),
  toast: need<HTMLDivElement>("toast"),
  purchaseForm: need<HTMLFormElement>("panel-purchase"),
  paymentForm: need<HTMLFormElement>("panel-payment"),
  desc: need<HTMLInputElement>("p-desc"),
  qty: need<HTMLInputElement>("p-qty"),
  unit: need<HTMLSelectElement>("p-unit"),
  rate: need<HTMLInputElement>("p-rate"),
  total: need<HTMLElement>("p-total"),
  amount: need<HTMLInputElement>("pay-amount"),
  method: need<HTMLSelectElement>("pay-method"),
  reference: need<HTMLInputElement>("pay-ref"),
  settleAll: need<HTMLButtonElement>("settle-all"),
  reset: need<HTMLButtonElement>("reset"),
  loadExample: need<HTMLButtonElement>("load-example"),
  tabPurchase: need<HTMLButtonElement>("tab-purchase"),
  tabPayment: need<HTMLButtonElement>("tab-payment"),
  dialog: need<HTMLDialogElement>("correct-dialog"),
  correctForm: need<HTMLFormElement>("correct-form"),
  correctSummary: need<HTMLParagraphElement>("correct-summary"),
  correctLabel: need<HTMLLabelElement>("correct-label"),
  correctValue: need<HTMLInputElement>("c-value"),
  correctReason: need<HTMLInputElement>("c-reason"),
  correctCancel: need<HTMLButtonElement>("correct-cancel"),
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

/* ---------------------------------------------------------------- state */

let ops: Op[] = loadOps();
let ledger: Ledger = buildLedger(ops);
let toastTimer: number | undefined;
let correcting: LedgerEvent | null = null;

function toast(message: string, isError = false): void {
  el.toast.textContent = message;
  el.toast.classList.toggle("is-error", isError);
  el.toast.classList.add("is-visible");
  if (toastTimer !== undefined) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.toast.classList.remove("is-visible"), 3600);
}

function refresh(): void {
  ledger = buildLedger(ops);
  renderBalance();
  renderEvents();
}

function renderBalance(): void {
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
  el.balanceMeta.textContent =
    count === 0 ? "No entries yet" : `${count} ${count === 1 ? "entry" : "entries"} in the shared khata`;
}

function describeEvent(event: LedgerEvent): { title: string; sub: string } {
  if (event.kind === "purchase" && event.purchaseLines) {
    const first = event.purchaseLines[0];
    if (!first) return { title: "Purchase", sub: "" };
    const more = event.purchaseLines.length > 1 ? ` +${event.purchaseLines.length - 1} more` : "";
    return {
      title: `${first.description}${more}`,
      sub: `${formatQuantity(first.quantityMilli)} ${first.unit} × ${formatPaise(first.unitPricePaise)}`,
    };
  }
  if (event.kind === "payment") {
    const method = event.paymentMethod ? event.paymentMethod.replace("_", " ") : "payment";
    return {
      title: `Payment · ${method}`,
      sub: event.paymentReference ? `ref ${event.paymentReference}` : "no reference",
    };
  }
  return {
    title: "Reversal",
    sub: event.reason ?? "original entry cancelled",
  };
}

function renderEvents(): void {
  const events = [...ledger.events()].reverse();
  el.events.replaceChildren();
  el.empty.hidden = events.length > 0;

  const reversed = new Set(
    ledger
      .events()
      .map((event) => event.reversesEventId)
      .filter((id): id is string => typeof id === "string"),
  );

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
    amountEl.textContent = `${isCredit ? "−" : "+"}${formatPaise(
      isCredit ? -event.signedDeltaPaise : event.signedDeltaPaise,
    )}`;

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

    const canCorrect =
      event.kind !== "reversal" && !reversed.has(event.id) && event.sequence > 0;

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

/* ------------------------------------------------------------- mutations */

function commit(op: Op): boolean {
  try {
    const next = [...ops, op];
    buildLedger(next); // validate before persisting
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

function readRupees(value: string): bigint {
  const trimmed = value.trim();
  if (!trimmed) throw new LedgerError("INVALID_AMOUNT", "Enter an amount.");
  return parseRupeesToPaise(trimmed);
}

/* --------------------------------------------------------------- forms */

function updatePreview(): void {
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
    if (!description) throw new LedgerError("INVALID_LINE", "Describe the item.");

    const rate = readRupees(el.rate.value);
    const op: Op = {
      kind: "purchase",
      id: newId(),
      effectiveAt: nowIso(),
      lines: [
        {
          description,
          quantity: el.qty.value.trim(),
          unit: el.unit.value,
          unitPricePaise: rate.toString(),
        },
      ],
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
    const op: Op = {
      kind: "payment",
      id: newId(),
      effectiveAt: nowIso(),
      amountPaise: amount.toString(),
      method: el.method.value as PaymentMethod,
      ...(reference ? { reference } : {}),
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
  const op: Op = {
    kind: "settle_all",
    id: newId(),
    effectiveAt: nowIso(),
    method: el.method.value as PaymentMethod,
  };
  if (commit(op)) toast(`Cleared ${formatPaise(due)}`);
});

/* ---------------------------------------------------------- corrections */

function openCorrection(event: LedgerEvent): void {
  correcting = event;

  if (event.kind === "purchase" && event.purchaseLines) {
    const first = event.purchaseLines[0];
    if (!first) return;
    el.correctSummary.textContent = `${first.description} · ${formatQuantity(
      first.quantityMilli,
    )} ${first.unit} × ${formatPaise(first.unitPricePaise)}`;
    el.correctLabel.innerHTML = 'New rate per unit <span class="hint">₹</span>';
    el.correctValue.value = (Number(first.unitPricePaise) / 100).toString();
  } else {
    el.correctSummary.textContent = `Payment of ${formatPaise(
      event.signedDeltaPaise < 0n ? -event.signedDeltaPaise : event.signedDeltaPaise,
    )}`;
    el.correctLabel.innerHTML = 'New amount <span class="hint">₹</span>';
    el.correctValue.value = (
      Number(event.signedDeltaPaise < 0n ? -event.signedDeltaPaise : event.signedDeltaPaise) / 100
    ).toString();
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
  if (!target) return;

  try {
    const value = readRupees(el.correctValue.value);
    const reason = el.correctReason.value.trim() || "Corrected by owner";

    let replacement: ReplacementSpec;
    if (target.kind === "purchase" && target.purchaseLines) {
      replacement = {
        type: "purchase",
        effectiveAt: target.effectiveAt,
        lines: target.purchaseLines.map((line, index) => ({
          description: line.description,
          quantity: formatQuantity(line.quantityMilli),
          unit: line.unit,
          unitPricePaise: (index === 0 ? value : line.unitPricePaise).toString(),
        })),
      };
    } else {
      replacement = {
        type: "payment",
        effectiveAt: target.effectiveAt,
        amountPaise: value.toString(),
        method: (target.paymentMethod as PaymentMethod | undefined) ?? "cash",
        ...(target.paymentReference ? { reference: target.paymentReference } : {}),
      };
    }

    const op: Op = {
      kind: "correction",
      id: newId(),
      targetEventId: target.id,
      reason,
      effectiveAt: nowIso(),
      replacement,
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

/* -------------------------------------------------------------- actions */

el.reset.addEventListener("click", () => {
  ops = [];
  saveOps(ops);
  refresh();
  toast("Ledger cleared");
});

el.loadExample.addEventListener("click", () => {
  const example: Op[] = [
    {
      kind: "purchase",
      id: newId(),
      effectiveAt: nowIso(),
      lines: [
        { description: "Rice bags", quantity: "10", unit: "bag", unitPricePaise: "25000" },
      ],
    },
    {
      kind: "purchase",
      id: newId(),
      effectiveAt: nowIso(),
      lines: [{ description: "Rice bags", quantity: "3", unit: "bag", unitPricePaise: "50000" }],
    },
    {
      kind: "payment",
      id: newId(),
      effectiveAt: nowIso(),
      amountPaise: "300000",
      method: "phonepe",
      reference: "TXN-88213",
    },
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

/* ---------------------------------------------------------------- tabs */

function selectTab(which: "purchase" | "payment"): void {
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

/* ----------------------------------------------------------------- boot */

updatePreview();
refresh();
