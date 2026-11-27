# Architecture — proposed, validate at Gate 0
## Stack proposal (not installed or selected by user)
Flutter/Dart single mobile codebase, platform-native audio/QR permissions; TypeScript modular REST backend, PostgreSQL authoritative store; managed OIDC/phone authentication and streaming/speech-to-text provider selected after verified capability/cost/privacy evaluation. HTTPS; WebSocket/SSE invalidation with cursor REST reconciliation (polling fallback). SQLite local cache/drafts behind repository interface. Alternatives allowed only through recorded ADR with user approval. Exact versions, cloud, SDK targets, auth and speech vendors TBD; verify compatibility on real environment. iOS release requires compatible macOS/Xcode, signing/provisioning; Android release compatible JDK/SDK, keystore.

## Component boundaries
Mobile UI → state/view models → typed repositories → API.
API auth middleware → relationship policy → command/queries → ledger domain → PostgreSQL.
Audio → speech adapter → transcript → structured extraction adapter → validation → editable draft → confirmation → ledger transaction.
Database transaction → transactional outbox → publisher → authorized subscriber → fetch missing events → local cache.
AI cannot access ledger write API or arbitrary tools. Do not send unrelated customer histories to AI.

## Data model (logical, migrations required)
- users(id, auth_subject unique, profile fields); businesses(id, owner_user_id, display_name); memberships(business_id, user_id, role); relationships(id, business_id, customer_user_id, status, unique business/customer).
- invitations(id, business_id, token_hash, intended recipient where applicable, expiry, consumed_at); single-use short-lived tokens, explicit acceptance; no secrets in QR. Prevent phone enumeration.
- ledgers(id, relationship_id unique, currency, version); ledger_events(id, ledger_id, sequence unique per ledger, kind, signed_delta_paise, effective_at, recorded_at, actor_id, reverses_event_id, command_id).
- purchase_lines(event_id, description, decimal quantity, unit, unit_price_paise, line_total_paise); payment_details(event_id, method, optional reference).
- commands(actor_id, ledger_id, idempotency_key unique within actor+ledger, payload_hash, result); outbox(id, ledger_id, sequence, delivered state); audit metadata with no raw audio.
- Draft local or server-scoped, revision, transcript ephemeral, extracted fields, expiry. No draft in customer-visible history.
- Foreign keys, uniqueness, bounds/check constraints; transaction lock ledger row or equivalent isolation; immutable event privileges; migrations tested. Enforce scoped access in query/service layer; optional DB RLS verified, not sole defense.

## API contracts (proposed endpoints; OpenAPI before coding)
- GET/PATCH /me; POST /businesses; GET /businesses; POST /businesses/{id}/invitations; POST /invitations/accept; POST /relationships/{id}/disconnect
- GET /relationships; GET /ledgers/{id}/events?after_sequence=...&limit=...; GET /ledgers/{id}/summary?period=...
- POST /voice/transcribe (bounded multipart audio; consent; return transcript and metadata); POST /drafts/interpret; PATCH /drafts/{id}; POST /drafts/{id}/confirm
- Draft preview includes revision, canonical normalized fields, base ledger version, projected balance and expiry. Confirm sends revision, expected version, idempotency key; server independently validates, calculates and returns committed event(s), version and balance.
- Conflict 409 for stale version or reused key with mismatched payload; 400/422 validation; 401/403 auth; 429 throttling; structured error codes and retry guidance. Unauthorized lookups avoid existence leakage.
- Pagination is sequence-cursor based; realtime notification only after commit; snapshot contains version; duplicates ignored, missing sequence fetched. Outbox retries at least once.
- Do not create duplicate ledgers per device. Ledger events are authoritative; cached totals rebuilt from event replay. Query and materialized balance updates transactionally reconciled.

## Network and recovery
App caches last authorized confirmed snapshot encrypted with appropriate platform storage; separate identities and purge on logout. Offline manual drafts are clearly local, pending server review on reconnect; never auto-submit voice drafts. Invalidate stale confirmation after reconnect or ledger change. Show last synced timestamp. Stream disconnect -> exponential backoff, REST recovery. Outbox failure cannot undo commit; retries deliver. Backups/restore drills required before production.

## Security and environments
Dev/test/prod separation, sandbox auth, synthetic fixtures, rate limits (voice, auth, invites), TLS, key rotation, network timeouts, dependency/license scans, least-privilege DB credentials, secure logging, no provider credentials in app. Verify tenant escape, IDOR, token expiry, replay, malformed audio/text, prompt injection and data deletion. Establish vendor terms, data location, retention and applicable privacy obligations prior to real user rollout.
