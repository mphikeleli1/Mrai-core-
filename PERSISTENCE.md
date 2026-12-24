# Independent Core persistence schema and D1 task adapter

`schema/core.sql` defines a new, independent Core schema. It does not reuse production table names or legacy migration numbering.

## Data boundaries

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

D1 batch transaction behavior and the SQL schema must still be verified against a local Cloudflare D1 emulator, including rollback on second-statement failure, foreign-key enforcement, concurrent CAS and duplicate event IDs. No production database is bound or migrated by this work.
