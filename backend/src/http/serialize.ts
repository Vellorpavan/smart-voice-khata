import { formatQuantity, type CommitResult, type LedgerEvent } from "../ledger/index";

/**
 * JSON serialization for money. All paise values leave the API as strings so
 * no JavaScript client can lose precision by parsing them as numbers.
 */
export function serializeEvent(event: LedgerEvent): Record<string, unknown> {
  return {
    id: event.id,
    ledgerId: event.ledgerId,
    sequence: event.sequence,
    kind: event.kind,
    signedDeltaPaise: event.signedDeltaPaise.toString(),
    effectiveAt: event.effectiveAt,
    recordedAt: event.recordedAt,
    actorId: event.actorId,
    ...(event.reversesEventId ? { reversesEventId: event.reversesEventId } : {}),
    ...(event.reason ? { reason: event.reason } : {}),
    ...(event.paymentMethod ? { paymentMethod: event.paymentMethod } : {}),
    ...(event.paymentReference ? { paymentReference: event.paymentReference } : {}),
    ...(event.purchaseLines
      ? {
          lines: event.purchaseLines.map((line) => ({
            description: line.description,
            quantity: formatQuantity(line.quantityMilli),
            unit: line.unit,
            unitPricePaise: line.unitPricePaise.toString(),
            lineTotalPaise: line.lineTotalPaise.toString(),
          })),
        }
      : {}),
  };
}

export function serializeResult(result: CommitResult): Record<string, unknown> {
  return {
    commandId: result.commandId,
    eventIds: result.eventIds,
    events: result.events.map(serializeEvent),
    balancePaise: result.balancePaise.toString(),
    sequence: result.sequence,
    replayed: result.replayed,
  };
}
