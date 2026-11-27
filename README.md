# Smart Voice Khata
**Specification v0.1 — proposed baseline, not implemented**

## Vision
Make business accounting as simple as speaking naturally in your own language.
One mobile application for business owners (sender) and customers (receiver), replacing handwritten credit ledgers with a shared, chronological, voice-first ledger. Target grocery stores, rice mills, flour mills and other local businesses, especially rural India.

## Source of truth
Read AGENTS.md, requirements.md, rules.md, ledger.md, voice-ai.md, architecture.md, ui-design.md, agent-workflow.md, testing.md and STATE.md before implementation. Designs are proposed references, not an existing application. Requirement IDs are stable. MUST means required; PROPOSED is a decision needing confirmation or validation. No implementation, deployment or integration is claimed.

## Core demonstration
1. Register/sign in, create profiles, connect business and customer through QR, verified phone or invitation.
2. Owner opens Ravi's ledger and speaks: "Ravi purchased 10 bags, each costing 200 rupees."
3. Preview 10 × ₹200 = ₹2,000; owner says "Actually 250 per bag." Preview becomes ₹2,500.
4. Confirm: both parties see the same ledger entry, item/quantity/rate/date/time at left, amount at right.
5. Later enter another purchase for ₹1,500 (example: 3 bags × ₹500); balance ₹4,000.
6. Speak "Today he paid 3,000 through PhonePe." Confirm payment: balance ₹1,000.
7. Record remaining ₹1,000 payment, confirm; balance ₹0. Both sides see the same history.
8. Reopen app, refresh, and compare the two balances and event IDs.

## Boundary
This records transactions; it does not move money, access bank accounts, verify PhonePe payments, issue tax invoices or guarantee debt recovery. Voice is optional; manual input remains fully functional. No silent financial writes.

## Start in OpenCode
Place the extracted folder at the repository root (or merge only after checking existing files). Open the folder in OpenCode. Read AGENTS.md. Ask for preflight only:
"Read the complete specification pack and design references. Discover my installed agents and skills (including ECC and GStack if available). Report actual capabilities, conflicts, proposed stack, support matrix, implementation phases and blockers. Do not code until I approve the plan."
After approval, implement one gated slice at a time. Never overwrite existing repository files without review.

## References (verified documentation links)
- https://opencode.ai/docs/instructions
- https://opencode.ai/docs/skills
- https://opencode.ai/docs/agents
- https://opencode.ai/docs/permissions/
- https://docs.flutter.dev/reference/supported-platforms
- https://docs.flutter.dev/ui/adaptive-responsive/
- https://docs.flutter.dev/ui/adaptive-responsive/safearea-mediaquery
- https://developer.android.com/guide/topics/ui/accessibility/apps
- https://developer.apple.com/design/human-interface-guidelines/accessibility
Check installed versions and current official provider docs before choosing dependencies or APIs.
