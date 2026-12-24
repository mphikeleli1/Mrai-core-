# Architecture contract

Status: foundation contract, not a claim of implementation completeness.

## 1. Runtime shape

The runtime has one composition root and one Worker entrypoint:

`transport ingress -> authenticated event envelope -> Core.handle(envelope) -> typed outcome -> transport response`

The composition root wires interfaces to implementations. It contains no business rules. The Worker does not select a department engine or route free text to a service-specific workflow.

Only these layers are permitted:

1. **Transport** — WhatsApp webhook verification, payload bounds, normalization, outbound delivery.
2. **Core** — actor and task resolution, interpretation boundary, policy, state transitions, consent, approvals, execution, audit and recovery.
3. **Capabilities** — reusable domain operations called by Core after policy validation; no independent lifecycle.
4. **Providers** — thin adapters for external APIs and official permitted portals.
5. **Infrastructure** — persistence, cryptography, queues/leases, clock, IDs and observability.

Dependency direction is inward: transport/providers/infrastructure implement ports defined by the Core. Core never imports a provider SDK, transport implementation, or legacy module.

## 2. One ingress contract

Every inbound item becomes an immutable envelope containing:
- eventId and event type;
- authenticated channel identity and verified actor binding;
- receivedAt and correlationId;
- modality (text, voice transcript, image/document metadata, or structured protocol event);
- bounded content reference, not arbitrary executable instructions;
- provider verification evidence for callbacks.

Free-form text and voice transcripts always pass through the single InterpretationPort. Structured events may bypass language interpretation only after cryptographic/provider verification and schema validation; they still enter Core policy and task-state handling.

No regex/keyword/phrase routing, command parser, generic YES handler, menu fallback, or service-specific ingress path is permitted.

## 3. Interpretation boundary

The interpreter returns a proposal, never an instruction to execute:
- user goal in plain semantic form;
- extracted entities with confidence and provenance;
- missing or conflicting information;
- candidate capability reference (not an executable function name);
- clarification question when the request is ambiguous.

Core validates the proposal against the capability registry, task context, actor permissions and policy. Low confidence, malformed output, timeout or model disagreement produces a safe clarification with zero external side effects. The model cannot write state, issue approvals, call providers, choose arbitrary URLs, or supply authority claims.

## 4. One task lifecycle

All capabilities use the same state machine:

`RECEIVED -> UNDERSTANDING -> NEEDS_INPUT -> PREPARING -> AWAITING_APPROVAL -> APPROVED -> EXECUTING -> VERIFYING -> SUCCEEDED`

Terminal/exception states include `CANCELLED`, `REJECTED`, `FAILED`, and `UNKNOWN`. Recovery is a Core transition, not a second workflow engine.

- A task has an opaque ID, owner actor, current version, capability reference, status, timestamps and audit sequence.
- State changes use atomic compare-and-set against the expected version.
- Each inbound event is deduplicated by authenticated source and stable event ID.
- Task ownership is checked on every read, mutation, approval and recovery operation.
- Switching tasks never silently transfers context, approval or provider selection.

## 5. Consent and approval

Consent is scoped, recorded, revocable and checked at the moment of use.

An approval is a one-time capability over a canonical immutable payload. It binds:
- actor and channel identity;
- task ID and task version;
- capability and exact action;
- provider/account and target;
- canonical payload hash;
- issuedAt, expiresAt and nonce.

Any change to amount, recipient, content, answers, document, provider, target, date, terms or other material field invalidates approval. Generic affirmative language is not approval. Only an authenticated structured approval event or a narrowly defined exact approval interaction bound to the pending approval can authorise execution.

## 6. Deterministic execution and recovery

Core alone can request an external effect, and only after revalidating task ownership, consent, policy, provider readiness, approval and state version.

Every operation has a stable idempotency key scoped to the provider and action. Execution records the intent before dispatch. Provider responses are evidence, not success by themselves.

- `SUCCEEDED` requires authoritative provider verification.
- `FAILED` requires definitive evidence that the provider did not complete the operation.
- Timeout, worker crash, malformed response, or uncertain acknowledgement becomes `UNKNOWN`.
- `UNKNOWN` is reconciled by provider lookup before any retry.
- Retry is allowed only when the adapter proves no effect occurred or supports provider-enforced idempotency with a verified lookup contract.
- Recovery uses expiring ownership leases and fencing tokens; stale workers cannot finalise newer claims.

## 7. Capability and provider contracts

A capability declares input schema, required permissions/consent, risk class, preparation function and supported action types. It does not own task state or approvals.

A provider adapter declares:
- provider identity and supported operations;
- readiness state: CONFIGURED, VERIFIED, PREPARATION_ONLY, NOT_CONFIGURED, UNAVAILABLE or RETIRED;
- prepare (side-effect free), execute, verify and reconcile/lookup contracts;
- idempotency and retry guarantees;
- authoritative evidence shape, timeout and rate-limit behavior.

An adapter's existence is not proof of readiness. Direct official integrations are preferred. Official portal automation is permitted only when authorised and compliant. Third-party brokers are a last resort. No CAPTCHA, access-control or identity verification bypass.

## 8. Persistence model

The first durable model is designed independently; it does not reuse production table names or legacy migration numbering. Core records are logically separated into:
- actors and verified channel identities;
- tasks and task events;
- scoped consent grants;
- approval grants and consumed nonces;
- execution intents and provider evidence;
- idempotency/reconciliation leases;
- capability/provider configuration and readiness;
- encrypted Vault object index.

Use opaque identifiers, strict owner scoping, unique constraints and atomic transactions/CAS. Do not place raw message bodies, personal entity values, document contents, OAuth tokens or provider secrets in task rows or logs. Encrypt sensitive payloads with authenticated encryption and bind ciphertext to owner, record and purpose.

Schema design must be validated against the target Cloudflare D1/Worker runtime before any production data migration is considered.

## 9. Vault and privacy

The Vault is the only boundary for personal documents and sensitive long-lived artifacts. Encrypt bytes before object storage; separately encrypt metadata; bind ciphertext to owner and item identity; never create public object URLs. Reads, writes, shares and deletes require authenticated owner-scoped Core authorization. Sharing/submission is a separate exact approval.

Memory is user-controlled, consented, purpose-limited and deletable. No secret, PIN, token, or raw document is exposed to the interpreter unless strictly needed for a specific user-authorised task.

## 10. Modality

Text, voice, image and document inputs are transport modalities into the same task and Core lifecycle. Voice transcription and document extraction are untrusted evidence-producing services; they do not create separate assistants or task engines. Live voice sessions must use the same identity, consent, task, approval and execution rules as text.

## 11. Architecture enforcement

Tests must enforce, not merely document:
- exactly one Worker entrypoint and composition root;
- forbidden dependency/import boundaries;
- no legacy package, engine, route or migration dependency;
- all free-form ingress reaches the single interpreter port;
- no capability/provider can mutate task lifecycle directly;
- approval payload hash/version/actor binding and single use;
- replay protection, CAS, idempotency and recovery fencing;
- fail-closed behavior under missing AI, D1, keys, provider credentials or malformed callbacks;
- no external side effects during interpretation or preparation;
- deployment bundle and Wrangler configuration point only at the new runtime.

These tests must run locally without GitHub Actions. A passing architecture test is evidence only for the tested revision and environment.

## 12. Rollout and data preservation

Build and validate the new foundation in isolation. Inventory existing production data separately. Later migration must use explicit exports, mapping, checksums, owner reconciliation, dry-run reports, rollback and post-migration verification. Existing production remains untouched until a separate written cutover approval. No production D1 binding, account ID, queue, secret or resource identifier is copied into this repository.
