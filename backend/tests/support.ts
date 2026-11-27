import { Ledger, type CommitResult, type LedgerEvent } from "../src/ledger/index";

/** Deterministic ledger: predictable ids and timestamps, no randomness in tests. */
export function makeLedger(id = "ledger-test"): Ledger {
  let counter = 0;
  return new Ledger(id, {
    newEventId: () => `evt-${++counter}`,
    now: () => "2026-11-26T00:00:00.000Z",
  });
}

export function firstEvent(result: CommitResult): LedgerEvent {
  const event = result.events[0];
  if (!event) throw new Error("expected at least one event");
  return event;
}

export function lastEvent(result: CommitResult): LedgerEvent {
  const event = result.events[result.events.length - 1];
  if (!event) throw new Error("expected at least one event");
  return event;
}

/** Seeded LCG so property tests are reproducible. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}
