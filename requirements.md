# Product requirements
Status: confirmed product intent (MUST) unless explicitly marked PROPOSED. Acceptance is defined in testing.md.

| ID | Requirement |
|---|---|
| R01 | One app, business owner and customer roles; distinct role-specific access and dashboards. |
| R02 | Registration/sign-in using mobile number, email or Google; verified identity; proper logout/session recovery. |
| R03 | User/business profiles: display name and identity/contact fields with consent and visibility controls. |
| R04 | Connect via QR, verified mobile number or invitation; explicit customer acceptance, duplicate prevention and revocation. |
| R05 | Owner manages connected customers, searches/selects ledger; customer sees connected businesses. |
| R06 | One logical ledger per business-customer relationship. Both parties see identical canonical chronological confirmed transactions and balance. |
| R07 | Natural speech input in Telugu, English and code-mixed Telugu/English, with visible editable transcript; manual input alternative. |
| R08 | Extract purchase items, quantity, unit, unit price and date; deterministic calculation and confirmation before save. Multiple items supported by proposed baseline. |
| R09 | Within-draft correction by voice or keyboard, e.g. change 200 to 250 per bag; show recalculated amount before confirmation. |
| R10 | Record full or partial payments through voice/manual, with cash, PhonePe, bank transfer or other label; amount, date/time and optional reference. |
| R11 | Resolve "clear all" against actual ledger balance; require confirmation, reconcile mismatches rather than force zero. |
| R12 | Chronological chat-like view: product/quantity/rate/date/time left; signed amount right; payments and corrections visibly distinct. |
| R13 | Running/outstanding balance pinned near bottom, accessible on both sides; owner can record; customer read-only for financial writes. |
| R14 | Correct confirmed entries only through auditable reversal/replacement or approved adjustment workflow (ledger.md); no silent editing. |
| R15 | Owner dashboard: outstanding total, connected customers, sales and payments charts with clear periods and definitions. |
| R16 | Customer dashboard: connected businesses, purchases, payments, balance per business. |
| R17 | Android and iOS responsive UI, accessible touch targets, safe areas, localization and manual fallback. |
| R18 | Secure authentication, server-side role/membership enforcement, tenant isolation, audit history and reliable synchronization. |
| R19 | Visible recording/processing/review/error states and consent; unclear speech must not commit anything. |
| R20 | Low-bandwidth behavior: cached confirmed data clearly marked stale; no misleading success while offline. Proposed initial offline draft support, no offline confirmed writes. |
| R21 | Transaction/date/time/history details visible to both authorized parties; server order and currency formatting consistent. |
| R22 | Recovery from interruption, retry, duplicate submissions, account switching and denied permissions. |

## Roles and lifecycle
One identity may have different roles in different businesses (PROPOSED); never trust client role flags. Business owner can post only for owned/authorized business and active relationship. Customer sees own relationships, profile and ledger; cannot post financial entries. Customer acceptance is connection consent, not approval of each debt. No automatic contact upload. Display disconnected relationship history only to previously authorized parties subject to approved retention rules; prohibit new writes. Customer dispute flag and export are PROPOSED post-MVP.

## MVP priorities
P0 preflight, accounts/connection, manual ledger vertical slice, deterministic ledger and access tests, voice review/correction, shared sync, dashboards, adaptive UI. P1 robustness/accessibility, performance and device checks. Post-MVP only with approval: automated payment provider reconciliation, receipts, reminders, inventory, taxes, multi-staff accounting, full offline writes, other languages.
## Nonfunctional targets (proposed, measure before claiming)
- Clear stale/pending/confirmed indicators. Never show a speculative local balance as server-confirmed.
- On a defined normal test network, target p95 manual commit acknowledgment ≤2s, other device visible ≤5s; voice review latency measured separately with sample lengths/provider/network recorded.
- Paginate ledger, no full history download each launch; no blocking network work on UI thread.
- App remains usable without microphone; errors expose recovery. No unsupported "all mobiles" guarantee: certify a documented device/OS matrix.
- Privacy: data minimization, recording consent, masked logs, secret management, account recovery/deletion workflow; retention policy before production.
