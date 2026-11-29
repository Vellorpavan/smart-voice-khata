/**
 * Verifies the built demo in a real browser.
 *
 *   bun run demo:verify
 *
 * Serves docs/ over HTTP, drives headless Chrome through the DevTools
 * Protocol, and asserts the page actually works: no console errors, the
 * balance renders, a purchase commits, a payment reduces the balance, an
 * overpayment is refused, a correction reverses and replaces, and the state
 * survives a reload.
 *
 * A green unit test suite says the kernel is correct. This says the page a
 * person will open is correct.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = new URL("../../", import.meta.url).pathname;
const DOCS = join(ROOT, "docs");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PAGE_PORT = 8899;
const DEBUG_PORT = 9333;

const RESET = "\u001b[0m";
const BOLD = "\u001b[1m";
const DIM = "\u001b[2m";
const GREEN = "\u001b[32m";
const RED = "\u001b[31m";
const CYAN = "\u001b[36m";

let failures = 0;
let stepNo = 0;

function step(title: string): void {
  stepNo += 1;
  console.log(`\n${CYAN}${String(stepNo).padStart(2, " ")}. ${title}${RESET}`);
}
function ok(message: string): void {
  console.log(`    ${GREEN}✓${RESET} ${message}`);
}
function fail(message: string): void {
  failures += 1;
  console.log(`    ${RED}✗ ${message}${RESET}`);
}
function check(label: string, condition: boolean, detail = ""): void {
  if (condition) ok(detail ? `${label} — ${detail}` : label);
  else fail(detail ? `${label} — ${detail}` : label);
}

/* ------------------------------------------------------------ static server */

const REMOTE = process.env.DEMO_URL;
const BASE = REMOTE ?? `http://localhost:${PAGE_PORT}`;

const server = REMOTE
  ? null
  : Bun.serve({
      port: PAGE_PORT,
      async fetch(request) {
        const url = new URL(request.url);
        const path = url.pathname === "/" ? "/index.html" : url.pathname;
        const file = Bun.file(join(DOCS, path));
        if (!(await file.exists())) return new Response("Not found", { status: 404 });
        const type =
          path.endsWith(".js")
            ? "text/javascript"
            : path.endsWith(".css")
              ? "text/css"
              : path.endsWith(".svg")
                ? "image/svg+xml"
                : "text/html";
        return new Response(file, { headers: { "content-type": type } });
      },
    });

/* ----------------------------------------------------------------- chrome */

const profile = await mkdtemp(join(tmpdir(), "khata-chrome-"));

const chrome = Bun.spawn(
  [
    CHROME,
    "--headless=new",
    `--remote-debugging-port=${DEBUG_PORT}`,
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-gpu",
    "--hide-scrollbars",
    "about:blank",
  ],
  { stdout: "ignore", stderr: "ignore" },
);

interface Cdp {
  send(method: string, params?: unknown): Promise<any>;
  on(event: string, handler: (params: any) => void): void;
  close(): void;
}

async function connect(): Promise<Cdp> {
  // wait for the debugger to come up
  let target: { webSocketDebuggerUrl: string } | undefined;
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`);
      const targets = (await response.json()) as Array<{
        type: string;
        webSocketDebuggerUrl: string;
      }>;
      target = targets.find((t) => t.type === "page");
      if (target) break;
    } catch {
      /* not up yet */
    }
    await Bun.sleep(100);
  }
  if (!target) throw new Error("Chrome DevTools endpoint never became ready");

  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener("open", () => resolve(), { once: true });
    socket.addEventListener("error", () => reject(new Error("CDP socket error")), {
      once: true,
    });
  });

  let nextId = 1;
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  const handlers = new Map<string, Array<(params: any) => void>>();

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data)) as {
      id?: number;
      method?: string;
      params?: unknown;
      result?: unknown;
      error?: { message: string };
    };
    if (typeof message.id !== "number") {
      if (message.method) {
        for (const handler of handlers.get(message.method) ?? []) handler(message.params);
      }
      return;
    }
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message));
    else waiter.resolve(message.result);
  });

  return {
    send(method, params) {
      const id = nextId;
      nextId += 1;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ id, method, params }));
      });
    },
    on(event, handler) {
      const list = handlers.get(event) ?? [];
      list.push(handler);
      handlers.set(event, list);
    },
    close() {
      socket.close();
    },
  };
}

const cdp = await connect();

const consoleErrors: string[] = [];
const pageErrors: string[] = [];

cdp.on("Runtime.exceptionThrown", (params: any) => {
  const details = params?.exceptionDetails;
  pageErrors.push(details?.exception?.description ?? details?.text ?? "unknown exception");
});
cdp.on("Runtime.consoleAPICalled", (params: any) => {
  if (params?.type !== "error") return;
  const text = (params.args ?? [])
    .map((arg: any) => arg?.value ?? arg?.description ?? "")
    .join(" ");
  consoleErrors.push(text);
});
cdp.on("Log.entryAdded", (params: any) => {
  const entry = params?.entry;
  if (entry?.level === "error") consoleErrors.push(entry.text ?? "unknown log error");
});

await cdp.send("Runtime.enable");
await cdp.send("Log.enable");
await cdp.send("Page.enable");

async function evaluate<T = unknown>(expression: string): Promise<T> {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(
      result.exceptionDetails.exception?.description ??
        result.exceptionDetails.text ??
        "evaluation failed",
    );
  }
  return result.result.value as T;
}

async function goto(url: string): Promise<void> {
  await cdp.send("Page.navigate", { url });
  // wait for the module to boot: the balance element gets text
  for (let attempt = 0; attempt < 100; attempt += 1) {
    await Bun.sleep(60);
    const ready = await evaluate<boolean>(
      `document.readyState === "complete" && !!document.getElementById("balance")`,
    );
    if (ready) return;
  }
  throw new Error(`page never became ready: ${url}`);
}

function text(selector: string): Promise<string> {
  return evaluate<string>(
    `(document.querySelector(${JSON.stringify(selector)})?.textContent ?? "").trim()`,
  );
}

function count(selector: string): Promise<number> {
  return evaluate<number>(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
}

console.log(`\n${BOLD}Smart Voice Khata — browser verification${RESET}`);
console.log(`${DIM}Headless Chrome, real DOM, the built docs/ bundle.${RESET}`);

try {
  step("The page loads with no errors");
  await goto(`${BASE}/`);
  await evaluate(`localStorage.clear()`);
  await goto(`${BASE}/`);
  check("title", (await evaluate<string>("document.title")) === "Smart Voice Khata — demo");
  check("balance renders", (await text("#balance")) === "₹0.00", await text("#balance"));
  check("empty state shown", (await count("#events .event")) === 0);
  check("history is empty", (await text("#balance-meta")).includes("No entries"));

  step("The line-total preview is live and exact");
  await evaluate(`
    const q = document.getElementById("p-qty");
    const r = document.getElementById("p-rate");
    q.value = "10"; q.dispatchEvent(new Event("input", { bubbles: true }));
    r.value = "250"; r.dispatchEvent(new Event("input", { bubbles: true }));
  `);
  check("10 × ₹250 previews as ₹2,500.00", (await text("#p-total")) === "₹2,500.00", await text("#p-total"));

  step("Recording a purchase commits and updates the balance");
  await evaluate(`document.getElementById("panel-purchase").requestSubmit()`);
  await Bun.sleep(120);
  check("balance is ₹2,500.00", (await text("#balance")) === "₹2,500.00", await text("#balance"));
  check("status says the customer owes", (await text("#balance-status")).includes("owes"));
  check("one event in history", (await count("#events .event")) === 1);
  check("event is a purchase", (await text("#events .event .chip")) === "purchase");

  step("A fractional quantity rounds half-up per line");
  await evaluate(`
    document.getElementById("p-desc").value = "Sugar";
    document.getElementById("p-qty").value = "1.5";
    document.getElementById("p-qty").dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("p-unit").value = "kg";
    document.getElementById("p-rate").value = "33.33";
    document.getElementById("p-rate").dispatchEvent(new Event("input", { bubbles: true }));
  `);
  check("1.5 kg × ₹33.33 previews as ₹50.00", (await text("#p-total")) === "₹50.00", await text("#p-total"));
  await evaluate(`document.getElementById("panel-purchase").requestSubmit()`);
  await Bun.sleep(120);
  check("balance is ₹2,550.00", (await text("#balance")) === "₹2,550.00", await text("#balance"));

  step("A payment reduces the balance");
  await evaluate(`
    document.getElementById("tab-payment").click();
    document.getElementById("pay-amount").value = "500";
    document.getElementById("pay-method").value = "phonepe";
    document.getElementById("pay-ref").value = "TXN-88213";
    document.getElementById("panel-payment").requestSubmit();
  `);
  await Bun.sleep(120);
  check("balance is ₹2,050.00", (await text("#balance")) === "₹2,050.00", await text("#balance"));
  check("three events", (await count("#events .event")) === 3);
  check("payment chip renders", (await count("#events .chip.payment")) === 1);

  step("Overpayment is refused with a message, not silently accepted");
  const before = await text("#balance");
  await evaluate(`
    document.getElementById("pay-amount").value = "9999";
    document.getElementById("panel-payment").requestSubmit();
  `);
  await Bun.sleep(150);
  check("balance unchanged", (await text("#balance")) === before, before);
  check("toast is visible and flagged as an error", await evaluate<boolean>(
    `document.getElementById("toast").classList.contains("is-visible") && document.getElementById("toast").classList.contains("is-error")`,
  ));
  const toastText = await text("#toast");
  check("the refusal explains itself", toastText.length > 10, toastText);
  check("no event was written", (await count("#events .event")) === 3);

  step("Clear all settles the exact amount due");
  await evaluate(`document.getElementById("settle-all").click()`);
  await Bun.sleep(150);
  check("balance is ₹0.00", (await text("#balance")) === "₹0.00", await text("#balance"));
  check("status returns to settled", (await text("#balance-status")) === "All settled");
  check("the settlement is in history", (await count("#events .event")) === 4);

  step("State survives a reload");
  await goto(`${BASE}/`);
  check("balance is still ₹0.00", (await text("#balance")) === "₹0.00", await text("#balance"));
  check("history is still 4 events", (await count("#events .event")) === 4);

  step("Reset clears the ledger");
  await evaluate(`document.getElementById("reset").click()`);
  await Bun.sleep(120);
  check("balance back to ₹0.00", (await text("#balance")) === "₹0.00");
  check("no events", (await count("#events .event")) === 0);
  check("empty state returns", (await text("#balance-meta")).includes("No entries"));

  step("Load example reproduces the ledger.md fixture");
  await evaluate(`document.getElementById("load-example").click()`);
  await Bun.sleep(150);
  check("balance is ₹1,000.00", (await text("#balance")) === "₹1,000.00", await text("#balance"));
  check("three events", (await count("#events .event")) === 3);
  check("newest first", (await text("#events .event .chip")) === "payment");

  step("A correction reverses the original and records a replacement");
  await evaluate(`
    const buttons = [...document.querySelectorAll("#events .event button.link")]
      .filter((b) => b.textContent === "Correct");
    buttons[0].click();
  `);
  await Bun.sleep(120);
  check("dialog opens", await evaluate<boolean>(`document.getElementById("correct-dialog").open`));
  const summary = await text("#correct-summary");
  check("dialog names the entry being corrected", summary.includes("Payment"), summary);

  await evaluate(`
    document.getElementById("c-value").value = "1200";
    document.getElementById("c-reason").value = "Wrong amount keyed in";
    document.getElementById("correct-form").requestSubmit();
  `);
  await Bun.sleep(200);
  check("dialog closes", !(await evaluate<boolean>(`document.getElementById("correct-dialog").open`)));
  check("history grew to 5", (await count("#events .event")) === 5);
  check("a reversal is visible", (await count("#events .chip.reversal")) === 1);
  check("the original is marked reversed", (await count("#events .chip.reversed")) === 1);
  // purchases 2500 + 1500 = 4000; the 3000 payment is corrected to 1200 → 2800 due
  check("balance is ₹2,800.00", (await text("#balance")) === "₹2,800.00", await text("#balance"));

  step("The corrected entry can no longer be corrected again");
  const correctable = await evaluate<number>(
    `[...document.querySelectorAll("#events .event button.link")].filter((b) => b.textContent === "Correct").length`,
  );
  // 2 purchases + the replacement payment; the reversed original and the reversal offer nothing
  check("three entries offer Correct", correctable === 3, `${correctable} offered`);

  step("No console or page errors were produced");
  check("no uncaught exceptions", pageErrors.length === 0, pageErrors.join(" | "));
  check("no console errors", consoleErrors.length === 0, consoleErrors.join(" | "));

  const shotPath = process.env.DEMO_SHOT;
  if (shotPath) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 560,
      height: 1500,
      deviceScaleFactor: 2,
      mobile: false,
    });
    const shot = await cdp.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
    });
    await Bun.write(shotPath, Buffer.from(shot.data, "base64"));
    ok(`screenshot written to ${shotPath}`);
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
} finally {
  cdp.close();
  chrome.kill();
  server?.stop(true);
  await rm(profile, { recursive: true, force: true });
}

console.log(
  failures === 0
    ? `\n${GREEN}${BOLD}All checks passed.${RESET} ${DIM}${stepNo} steps in headless Chrome.${RESET}\n`
    : `\n${RED}${BOLD}${failures} check(s) failed.${RESET}\n`,
);
process.exit(failures === 0 ? 0 : 1);
