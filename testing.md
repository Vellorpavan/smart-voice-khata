# Verification and release gates
Evidence means command, environment, timestamp, exit status, actual log/report and commit hash where applicable. Planned test ≠ passed. Synthetic fixtures isolated, no customer data. All checks below mandatory for relevant gate; blockers recorded.

| Gate | Scope | Exit criteria |
|---|---|---|
| 0 | Read-only preflight | Inventory actual OpenCode capabilities, skills, repo, stack/provider options, cost/privacy and device toolchain; approve decisions and test plan. |
| 1 | Domain & auth contracts | Typed schema, arithmetic/replay/idempotency tests, migration policy, role matrix, spec traceability pass. |
| 2 | Manual end-to-end ledger | Auth + accepted connection + owner posts manual purchase/payment + both accounts see identical confirmed event IDs and balances; unauthorized writes/reads rejected; concurrency/retry tested. User review. |
| 3 | Voice and sync | Real provider validated with held-out language fixtures, correction workflow, ambiguous commands, manual fallback; outbox/reconnect tested. No false commits. |
| 4 | UI and device | All screens/states, dashboards and actual Android/iOS builds + device/simulator tests per approved matrix, visual/a11y checks; user review. |
| 5 | Release readiness | Independent security review, dependency scans, backup recovery, privacy/vendor consent, no secrets/mocks, reproducible signed release artifacts when authorized. No public deploy without approval. |

## Acceptance cases
| Test | Requirement(s) | Expected evidence |
|---|---|---|
| T01 | R01–R05 | Both signup and all requested auth routes verified with provider sandbox; profile/role/connection acceptance, expired token and duplicate blocked. |
| T02 | R06,R08,R12,R13,R21 | 10×200 = ₹2,000 preview, correction to 250 = ₹2,500; explicit confirm once; other account same ordered event and amount/time. |
| T03 | R09,R19 | Stale revision/refused confirmation; ambiguous number/name/intent or contradictory correction cannot save. |
| T04 | R10,R11 | Fixture ₹4,000 → ₹1,000 for PhonePe ₹3,000 → ₹0 for cash ₹1,000. Overpayment rejected in proposed policy. "Clear all" mismatch prompts. |
| T05 | R14,R21 | Post-commit correction creates links and atomic reversal+replacement, preserves history; duplicate reversal or negative balance blocked. |
| T06 | R18 | Customer direct write denied, unrelated user cannot query/subscribe, spoofed business/customer ID rejected, revoked relation writes denied, expired session rejected. |
| T07 | R18,R22 | Same key/same body returns same result; changed body rejects; two simultaneous stale revisions one rejects, no duplicate commits; crash/outbox retry and repeated notifications handled. |
| T08 | R06,R20,R22 | Offline stale label, local draft only, reconnect re-review and REST catch-up; logout/account switch does not leak cached data. |
| T09 | R07,R09,R19 | Consented held-out English/Telugu/mixed recordings with noise/numbers/corrections; exact-field metrics and clarification behavior; no unconfirmed commit; mic denied/interrupt/error/manual alternative. |
| T10 | R15,R16 | Charts/totals match same event data, period boundaries and reversal accounting; no fake chart values. |
| T11 | R17,R22 | Widths 320/360/390/430/600/768, orientations, safe areas, keyboard, 200% text, screen readers, permission, slow network; screenshot evidence and device matrix. |
| T12 | R18,R19 | Prompt-injection transcript inert; malformed payloads, decimal overflow, invalid quantities, forged auth, invite enumeration, secrets/logging reviewed. |
| T13 | R02,R18,R20 | Backup restore and replay agree with prior event/balance; account removal and privacy retention tested as approved. |

Additional automated tests: property tests for arithmetic/replay/order/rounding; integration tests with real DB transactions; API schema contract checks; lint/typecheck; dependency scan; UI tests, integration tests and release build for each platform. Test synthetic data full and partial payments, no balance, long names, multiple items, historic dates, duplicate requests, provider timeout, low-memory/background. Performance metrics defined in requirements.md; report measured values rather than claims. Severity threshold: no unresolved critical/high blockers at release, medium risks explicitly reviewed.
