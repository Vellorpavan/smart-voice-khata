# Deterministic ledger contract
INR only for MVP. Positive delta increases amount customer owes; purchase +, payment -. Outstanding = sum of confirmed signed deltas in sequence. Use exact integer paise and decimal quantity strings; parse with bounded precision. Proposed max 3 fractional quantity digits; unit price integer paise; round each line half-up to nearest paise, then sum lines. Reject zero/negative quantity/rate/payment, invalid units, malformed amount, overflow, unsupported currency; verify maximum limits at Gate 0. Format ₹ and Indian grouping consistently. Never use a float.
## Commands
- purchase: line_items nonempty; total = sum(round_half_up(qty × rate_paise)); event +total.
- payment: amount > 0, recorded method; event -amount. Payment greater than positive outstanding: proposed MVP reject/clarify; advance credit not supported until approval. Payment method is owner-reported, not provider-verified.
- settle all: intent only; show actual outstanding and method; explicit amount mismatch blocks save. Zero outstanding cannot record a settlement. With ₹4,000 outstanding, "paid 3000 clear everything" prompts ₹1,000 remaining or confirm actual payment ₹4,000; never invent a discount or erase balance.
- corrections: draft changes increment revision; confirmed purchase/payment correction uses reversal of original signed delta and replacement in a single DB transaction; link original ID, reason, actor, server time; original stays visible. Validate resultant balance and prevent second reversal. No arbitrary direct balance editing. Post-MVP discounts/write-offs require explicit policy.
- date/time: server recorded UTC and sequence establish ordering; effective date/time from user with timezone (default Asia/Kolkata, proposed); no guessed historic dates. Display both effective and recorded timestamps on details; show exact local date/time incl seconds when expanded. Corrections appear as new history entries.
## Invariants
One currency; one active ledger per relationship; monotonically increasing gap-free committed sequence; actor authorized at commit; event delta matches validated command; running balance reproducible; no duplicate command effect; no partial reversal; no negative outstanding under proposed MVP policy. Recheck balance under lock. If correction would cause negative balance, stop for resolution rather than silently coercing.
## Fixture (synthetic)
| Sequence | Event | Delta | Balance |
|---|---|---:|---:|
| 1 | 10 bags × ₹250 (corrected before confirmation) | +₹2,500 | ₹2,500 |
| 2 | 3 bags × ₹500 | +₹1,500 | ₹4,000 |
| 3 | PhonePe payment | -₹3,000 | ₹1,000 |
| 4 | Cash payment | -₹1,000 | ₹0 |
Owner and customer share event IDs, dates, canonical order and amounts; presentation role labels may differ. Dashboard outstanding=sum of per-ledger balance; sales=sum purchase deltas net linked reversals within stated recorded/effective period (proposed recorded date default); payments=sum payment collections net reversals. Don't count unpaid sales as cash collected.
