# OpenCode skill and multi-agent workflow
## First: inventory (no edits yet)
Read core docs, existing AGENTS.md/config, project files and versions. Inspect actual agents/skills/plugins/MCPs available to the active OpenCode session. Read complete relevant skill instructions and dependencies. Identify ECC and GStack by actual installed IDs/content and what each can do, not guessed slash commands. Record capability, version/path, role, permission, dependencies, overlaps, evidence and work assignment in STATE.md. Missing skills are blockers only if indispensable; report fallback. Never install or enable a plugin without approval. Consult OpenCode docs matching installed version before generating configuration. Do not overwrite global settings.

## Proposed roles — use installed agents where capabilities fit
| Role | Scope | Deliverable |
|---|---|---|
| Lead/orchestrator | Requirements map, decomposition, approvals, contract ownership | Phase plan, integration review |
| UX/mobile | UI system, responsive layouts, platform adapters | Screen implementations and device screenshots |
| Backend/auth | Auth, profiles, connections, policy | API contracts and access tests |
| Ledger/domain | Decimal math, event schema, command validation | Pure domain tests; DB transaction tests |
| Voice AI | Audio/transcript/extraction, clarification, provider benchmark | Typed adapter + held-out results |
| Sync/data | DB migration, outbox, cache and recovery | Replay/concurrency integration tests |
| QA/security reviewer | Read-only independent review, adversarial tests | Findings and actual gate evidence |
| Build/release | Dependency pinning, reproducible build, CI/device test | Artifacts, logs and support matrix |

## Operating protocol
1. Lead confirms requirement IDs, dependencies, acceptance tests, allowed paths, interfaces, tool/skill permissions, task owner and expected output.
2. Freeze shared contracts for each phase before parallel work; agents work on independent paths/worktrees if supported. Do not have two agents modify same file concurrently. Ledger/domain and API contracts precede dependent mobile work. Design review may run concurrently with domain work.
3. Load relevant complete ECC/GStack/other workflows for planning, security, TDD, review, design or testing as actually discovered. Use built-in agent functions, tools and skills together when justified. Project rules and higher-level restrictions apply. Log conflicts; do not let agents silently overwrite requirements.
4. Agents return changed paths, requirement IDs, commands/exit codes, test evidence, uncertainty, security findings and integration notes. They must not claim success based on narrative. Lead verifies results and merges in dependency order after review.
5. Independent agent reviews money/security paths; QA tests against contracts; resolve critical/high findings; record remaining risks. User approval at Gates 0, 2, 4 and prior to external release. No autonomous production deployment or spend.
6. If no supported parallel facilities exist, serialize tasks. Version-specific agents config is optional and only created after verified installed OpenCode schema. AGENTS.md is the portable instruction entry point, not a guarantee every model obeys; enforce invariant checks in code/CI.
