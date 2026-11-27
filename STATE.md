# Smart Voice Khata — project state
Specification v0.1 | Status: PHASE A COMPLETE (ledger kernel) | Gate 0: APPROVED | Gate 1: DOMAIN PORTION PASSING

## Gate 0 — read-only preflight (2026-11-27)

### Repository
- No application code, no git repo, no package manifests before this phase. Contents were 11 spec docs + 7 design PNGs.
- D01 has no existing stack to reconcile against; greenfield choice.

### Toolchain evidence (commands actually run)
| Check | Command | Result |
|---|---|---|
| OS | `sw_vers` | macOS 26.2, arm64 |
| Node | `node -v` | v24.13.1 |
| bun | `bun -v` | 1.4.4 |
| PostgreSQL | `psql --version` / `pg_isready` | 17.11 installed; server down |
| Docker | `docker --version` / `docker info` | 29.10.0 installed; daemon DOWN |
| Flutter | `which flutter` | NOT FOUND |
| Dart | `which dart` | NOT FOUND |
| Xcode | `xcode-select -p` | /Library/Developer/CommandLineTools (CLT only, no iOS SDK/simulators) |
| CocoaPods | `which pod` | NOT FOUND |
| Android SDK | `ls ~/Library/Android/sdk` / `which adb` | NOT FOUND |
| Android Studio | `ls /Applications` | not installed |
| Java | `java -version` | OpenJDK 25.0.2 LTS |

### Capability inventory — skills / agents / MCP
- GStack skills installed: ~130 under `~/.claude/skills/` (`.gstack-owned`), incl. `spec`, `writing-plans`, `tdd`, `review`, `cso`, `qa`, `design-review`, `careful`, `freeze`.
- ECC: `~/.claude/.opencode/plugins/ecc-hooks.ts`, `ecc-guide` skill.
- MCP live: `blender`, `rea` — neither relevant here.
- No dedicated agent definitions in `~/.config/opencode/agent` (empty); roles from agent-workflow.md are simulated.

### Hard blocker (unchanged)
- **No mobile build capability.** Flutter/Dart absent; no iOS SDK (CLT only); no Android SDK/adb/Studio; no CocoaPods. Gate 4 cannot start.

## Decisions (Gate 0) — CONFIRMED by user 2026-11-27
| ID | Decision | Confirmed choice |
|---|---|---|
| D01 | Stack | Flutter + TypeScript + PostgreSQL |
| D02 | OS/SDK/device matrix | BLOCKED until toolchains installed; `flutter doctor` evidence required |
| D03 | Auth provider | **Google sign-in** (requires a Google Cloud OAuth client — not yet created) |
| D04 | Voice provider | Deferred to Gate 3; adapter interface + manual path first |
| D05 | Money policy | integer paise, INR, max 3 qty decimals, round-half-up per line, reject overpayment |
| D06 | Offline/drafts | Server-scoped drafts for MVP |
| D07 | UI palette | Adopt ui-design.md tokens |
| D08 | Agent/skill usage | Serial execution; independent review of ledger/security |
| D09 | Demo vs production | Local hackathon-grade build; no deploy, no live credentials |

## Gate ledger
| Gate | Status | Evidence |
|---|---|---|
| 0 | APPROVED | this section; user answers 2026-11-27 |
| 1 | PARTIAL — domain kernel passing; API/auth/DB not started | see Phase A below |
| 2–5 | Not run | — |

## Phase A — ledger domain kernel (2026-11-27)

### Scope
Pure TypeScript package `backend/` — deterministic ledger authority only. No HTTP, no DB, no UI, no voice.

### Changed files
| File | Purpose |
|---|---|
| `backend/package.json` | `@khata/ledger`, bun scripts |
| `backend/tsconfig.json` | strict TS, noUncheckedIndexedAccess |
| `backend/src/ledger/errors.ts` | typed `LedgerError` + stable codes |
| `backend/src/ledger/money.ts` | paise/quantity parsing, Indian formatting, bounds |
| `backend/src/ledger/calculate.ts` | round-half-up line totals, exact bigint |
| `backend/src/ledger/canonical.ts` | canonical JSON + SHA-256 payload hash |
| `backend/src/ledger/types.ts` | events, commands, results, correction input |
| `backend/src/ledger/ledger.ts` | `Ledger`: commit, idempotency, replay, corrections |
| `backend/src/ledger/draft.ts` | `PurchaseDraft`: revisions, confirmation binding |
| `backend/src/ledger/index.ts` | public API surface |
| `backend/scripts/demo.ts` | runnable fixture walkthrough |
| `backend/tests/*.test.ts` | 7 files, 53 tests |
| `backend/bun.lock` | lockfile (dev deps only: typescript, @types/bun) |

### Commands and exit statuses
| Command | Result |
|---|---|
| `cd backend && bun install` | exit 0 — 5 packages (dev only) |
| `cd backend && bun test` | exit 0 — **53 pass, 0 fail, 966 expect() calls, 7 files** |
| `cd backend && ./node_modules/.bin/tsc --noEmit` | exit 0 — no type errors |
| `cd backend && bun run scripts/demo.ts` | exit 0 — fixture reproduces ₹2,500 → ₹4,000 → ₹1,000 → ₹0; all rejections fire |

### Requirement coverage (domain portion only)
| Req | Covered by | Honest limit |
|---|---|---|
| R06 | `Ledger`, `Ledger.replay`; fixture test asserts identical event ids/balance across two views | No shared server yet — both views are in-process |
| R08 | `computeLineTotal`, `PurchaseDraft.totalPaise`; multi-line purchases | Voice extraction not built |
| R09 | `PurchaseDraft.updateRate` bumps revision, invalidates confirmation | No UI/voice input |
| R10 | payment command with cash/phonepe/bank_transfer/other + optional reference | Method is owner-reported, not provider-verified (as specified) |
| R11 | `settle_all` rejects `SETTLEMENT_MISMATCH`, `ZERO_SETTLEMENT` | — |
| R12 | event model carries product/qty/rate/effective+recorded time/signed delta | Timeline UI not built |
| R13 | `balancePaise` recomputed from deltas | No pinned UI |
| R14 | `commitCorrection`: reversal + replacement, `ALREADY_REVERSED`, `CANNOT_REVERSE_REVERSAL` | DB atomicity not yet exercised |
| R21 | `formatPaise` Indian grouping; both timestamps on every event | — |

### Tests mapped to acceptance cases
- T02 (preview ₹2,000 → correction ₹2,500 → confirm once) — `fixture.test.ts`, `draft.test.ts`
- T03 (stale revision refused, contradictory correction blocked) — `draft.test.ts`, `corrections.test.ts`
- T04 (₹4,000 → ₹1,000 → ₹0; overpayment rejected; "clear all" mismatch) — `fixture.test.ts`, `ledger.test.ts`
- T05 (reversal links, history preserved, duplicate reversal blocked, negative balance blocked) — `corrections.test.ts`
- T07 (idempotent replay; same key different body rejected) — `ledger.test.ts`, `property.test.ts`

### Design choices recorded (not in spec, chosen here)
- Money/quantity held as `bigint`; never `number`/float.
- Bounds: qty ≤ 1,000,000.000; unit price ≤ ₹1,00,00,000; event total ≤ ₹1,00,00,00,000. Adjustable at Gate 1 review.
- Effective timestamps must carry an explicit UTC offset; no implicit timezone.
- Units are a closed allow-list (`UNITS` in types.ts) — unknown units rejected, not coerced.
- Idempotency hash stored on each event so `replay()` can rebuild the command index.

## Open blockers / next decisions
1. **Mobile toolchain** — install Flutter + full Xcode + Android SDK + CocoaPods before Phase C. Needs user go-ahead (large download).
2. **Google OAuth** — needs a Google Cloud project + OAuth client IDs (web/Android/iOS). User must create or authorize me to guide them.
3. **Postgres** — server is installed but not running; start `postgresql@17` before Phase B.
4. **Git** — no repository yet. Recommend `git init` + first commit before Phase B so slices are reviewable.
5. **Voice provider** — unresolved until Gate 3 benchmark.

## Update template
Date/commit:
Task + requirement IDs:
Agents/skills actually used:
Changed files:
Commands and exit statuses:
Evidence paths:
Findings and blockers:
Decisions (confirmed/proposed):
Next gate/approval:
