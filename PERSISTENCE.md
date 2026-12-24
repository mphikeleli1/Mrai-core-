# Independent Core persistence schema and D1 task adapter

`schema/core.sql` defines the Core persistence schema using opaque identifiers and explicit ownership boundaries.

## Data boundaries

- Authenticated inbound events are keyed by channel and stable provider event ID so webhook redelivery can be detected durably. Event claims are separate from task events and do not contain message bodies.

- Actors and verified channel identities use opaque IDs and hashed channel subjects.
- Tasks contain owner, capability reference, status, version and correlation metadata only.
- Task events are append-only lifecycle evidence; raw message content and personal documents do not belong in these rows.
- Consent and exact approval grants are separate records.
- Execution intents use provider-scoped idempotency keys and explicit UNKNOWN state.
- Provider evidence stores hashes and opaque evidence references, not raw provider payloads.
- Recovery leases carry monotonically increasing fencing tokens.
- Vault records point to encrypted objects and encrypted metadata only.

## D1 task repository

`src/infrastructure/d1-task-repository.js` implements the Core task repository port. It uses one D1 `batch()` call per task mutation. The batch:
1. creates or compare-and-sets the task row and records the new `last_event_id`;
2. inserts the matching audit event only when that task row carries the same event ID.

The repository reports success only when both statements report exactly one changed row. The compare-and-set checks task ID, owner, version, status, capability reference, correlation ID and creation timestamp. A stale or forged snapshot cannot overwrite the task.

D1 batch transaction behavior, inbound-event uniqueness and the SQL schema must still be verified against a local Cloudflare D1 emulator, including rollback on second-statement failure, foreign-key enforcement, concurrent CAS and duplicate provider event delivery. The inbound-event adapter has isolated unit tests; it is not yet wired into Core ingress. No production database is bound or migrated by this work.
