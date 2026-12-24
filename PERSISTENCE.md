# Independent Core persistence schema and D1 task adapter

`schema/core.sql` defines the Core persistence schema using opaque identifiers and explicit ownership boundaries.

## Data boundaries

- Authenticated inbound events are keyed by channel and stable provider event ID so webhook redelivery can be detected durably. Event rows contain no message body.
- Inbound processing uses a lease owner, expiry and monotonically increasing fencing token. An expired claim can be recovered only by acquiring a newer fence; a stale worker cannot finalise work under an earlier token.
- Interpretation results are retained only as authenticated ciphertext plus a hash. Replays can reuse the stored result without re-running interpretation; plaintext and personal content do not belong in event rows.
- Outbound replies are separate durable records. Each response has a stable per-event index, encrypted payload, payload hash and unique idempotency key. Dispatch state distinguishes READY, DISPATCHING, SENT, UNKNOWN, RECONCILING and FAILED. Both dispatch and reconciliation claims are lease-fenced.
- An uncertain provider acknowledgement is UNKNOWN, not SENT or FAILED. It must be reconciled against authoritative provider evidence before retry; a non-final not-found response remains UNKNOWN.
- Actors and verified channel identities use opaque IDs and hashed channel subjects.
- Tasks contain owner, capability reference, status, version and correlation metadata only.
- Task events are append-only lifecycle evidence; raw message content and personal documents do not belong in these rows.
- Consent and exact approval grants are separate records.
- Execution intents use provider-scoped idempotency keys and explicit UNKNOWN state.
- Provider evidence stores hashes and opaque evidence references, not raw provider payloads. Green API outgoing status callbacks are bearer-authenticated and correlated to the outbox through the provider message ID; only minimal status evidence is retained.
- Recovery leases carry monotonically increasing fencing tokens.
- Vault records point to encrypted objects and encrypted metadata only.

## Inbound/outbound recovery protocol

1. Verify the transport proof and resolve the active channel identity before claiming an event.
2. Claim the provider event using the unique channel/provider-event key. A duplicate returns its durable state; it does not trigger a second interpretation.
3. Acquire or renew processing only with a lease and a strictly newer fencing token after expiry. Every finalisation checks the current owner and token.
4. Persist the encrypted interpretation result before preparing a reply. This prevents replay from invoking the interpreter again.
5. Insert every outbound response into the outbox before dispatch. Unique event/response-index and idempotency constraints prevent duplicate response records. Response IDs and idempotency keys must be deterministic from the inbound event ID and response index; replay must reproduce the same payload hash. The artifact sealer uses AES-GCM with a fresh nonce and authenticates the identity owner, event ID, artifact purpose and (for replies) outbox message ID as additional authenticated data. Its plaintext content hash remains stable across fresh-nonce encryption attempts.
6. Mark a response SENT only with authoritative provider acknowledgement. Timeout, crash or ambiguous acknowledgement becomes UNKNOWN and must be reconciled before any retry.
7. Mark the inbound event COMPLETED only after its required response records reach a terminal, verified state. A crash at any intermediate point leaves recoverable durable work.

The schema, D1 adapter and Core ingress now use provider-event claiming, duplicate-state lookup, fenced processing leases, encrypted-result persistence and batched outbox insertion. The repository also provides bounded READY/UNKNOWN queues, fenced dispatch and reconciliation claims, SENT/FAILED/UNKNOWN/RECONCILING recording, expiry of abandoned leases back to UNKNOWN and completion only after all outbox messages are SENT. The provider-neutral dispatcher sends only durable encrypted replies when the delivery adapter reports VERIFIED readiness. The Green API adapter keeps the Core idempotency key internal; the authenticated outgoing-status webhook correlates provider idMessage to the persisted outbox provider message ID and stores minimal status evidence. Missing status evidence remains UNKNOWN because historical webhook events cannot be fetched. Neither service interprets requests or executes business actions. The Worker composes the Green API route with the shared Core only when the required D1, AI and secret bindings are present. The route can durably accept and queue inbound text for an already-enrolled identity. Encrypted recipient-route resolution and scheduled outbox dispatch/reconciliation are now composed, but no verified enrollment caller or Cron Trigger is configured, so queued replies are not yet operationally delivered. The schema has not been applied to any D1 database; real D1 validation and end-to-end delivery remain to be verified.

## D1 task repository

`src/infrastructure/d1-task-repository.js` implements the Core task repository port. It uses one D1 `batch()` call per task mutation. The batch:
1. creates or compare-and-sets the task row and records the new `last_event_id`;
2. inserts the matching audit event only when that task row carries the same event ID.

The repository reports success only when both statements report exactly one changed row. The compare-and-set checks task ID, owner, version, status, capability reference, correlation ID and creation timestamp. A stale or forged snapshot cannot overwrite the task.

D1 batch transaction behavior, inbound-event uniqueness, lease fencing, outbox constraints and the SQL schema must still be verified against a local Cloudflare D1 emulator, including rollback on second-statement failure, foreign-key enforcement, concurrent CAS and duplicate provider event delivery. The inbound-event adapter and Core ingress now use the durable claim/lease/result/outbox flow. The provider-neutral dispatcher and fenced reconciliation service are implemented as ports-based components; the concrete adapter and webhook route are authored, but isolated D1 setup, runtime secret binding, live provider verification and end-to-end validation remain outstanding. Adapter tests use a mock binding. The core inbox/outbox SQL lifecycle was exercised against local SQLite, but Cloudflare D1 behavior and the full project test suite remain unverified. No production database is bound or migrated by this work.


## Governed compounding knowledge

The `knowledge_entries` table separates private owner lessons from shared platform knowledge. Content and titles are encrypted; the table retains only the minimum provenance and retrieval metadata needed for governance.

- Private lessons are owner-scoped and require separate `knowledge:private:read` / `knowledge:private:write` grants.
- Shared contributions require a separate `knowledge:share` grant, explicit owner confirmation, and a declaration that personal data is absent.
- Shared entries remain `PENDING_REVIEW` until an independent review authority confirms source authenticity, privacy clearance and freshness. Only `VERIFIED` entries are returned by shared search.
- Entries record source type, source reference, publisher, jurisdiction, domain, observation time, freshness limit, confidence, reviewer, review event and version.
- Expired entries are excluded at retrieval. Verified entries cannot be overwritten by ordinary contribution updates.
- The content-encryption event reference is immutable across review events so authenticated encryption remains decryptable after publication.
- Private work records are not automatically converted into shared knowledge. Any reusable contribution requires a separate, explicit and reviewed process.

The shared knowledge service is composed once in Core and exposed to both Professional Work OS and Trades OS. No domain-specific learning engine is created.
