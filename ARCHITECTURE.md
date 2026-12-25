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

Dependency direction is inward: transport/providers/infrastructure implement ports defined by the Core. Core never imports a provider SDK or transport implementation.

## 2. One authenticated ingress contract

Every inbound item carries an opaque `identityProof`; the envelope does not establish its own actor identity. The required IdentityVerificationPort validates the provider proof and returns a trusted binding containing actor ID, channel-identity ID, channel and verification time. Any caller-supplied actor ID is ignored.

Ingress order is mandatory:

1. Validate envelope shape and size.
2. Verify channel identity through IdentityVerificationPort.
3. Fail closed if proof is absent, invalid, expired or cannot be checked.
4. Record authenticated ingress audit evidence.
5. Send free-form text and voice transcripts through the single InterpretationPort.
6. Verify structured callback proof separately, then pass its typed event into Core policy.

The interpreter receives only the actor binding returned by the verifier, never identity claims supplied by the message. The transport must derive the proof from authenticated provider evidence; it must not manufacture an actor binding from a WhatsApp phone number or request body alone.

The ingress slice enforces the verifier port and ignores caller-supplied actor IDs. `src/core/identity-verifier.js` resolves verified claims to an active identity. The Green API transport issues event-bound HMAC proofs; the Worker composes the shared Core with Cloudflare AI intent interpretation, context-bound AES-GCM artifact sealing, D1 audit and deterministic replies when all required runtime bindings are present. Identity enrollment and secure PIN onboarding remain unimplemented; encrypted recipient-route resolution, scheduled dispatch and reconciliation are composed but still require a verified enrollment caller and Cron Trigger. See `IDENTITY-BOUNDARY.md` and `GREEN-API-RUNTIME.md`.

No regex/keyword/phrase routing, command parser, generic YES handler, menu fallback, or service-specific ingress path is permitted.

## 3. Interpretation boundary

The interpreter returns a proposal, never an instruction to execute:
- user goal in plain semantic form;
- extracted entities with confidence and provenance;
- missing or conflicting information;
- candidate capability reference (not an executable function name);
- clarification question when the request is ambiguous.

Core validates the proposal against the capability registry, task context, actor permissions and policy. Low confidence, malformed output, timeout or model disagreement produces a safe clarification with zero external side effects. The model cannot write state, issue approvals, call providers, choose arbitrary URLs, or supply authority claims.

## 3A. Platform-wide plain-language requirement\n\nEvery user-facing surface must follow [PLAIN-LANGUAGE-STANDARD.md](PLAIN-LANGUAGE-STANDARD.md). Users communicate in ordinary language; the Core and OS systems handle the complexity invisibly. Clarification is one concise, natural question at a time. Internal codes, system names and technical terms must never leak into user-facing replies.\n\n## 4. One task lifecycle

All capabilities use the same state machine:

`RECEIVED -> UNDERSTANDING -> NEEDS_INPUT -> PREPARING -> AWAITING_APPROVAL -> APPROVED -> EXECUTING -> VERIFYING -> SUCCEEDED`

Terminal/exception states include `CANCELLED`, `REJECTED`, `FAILED`, and `UNKNOWN`. Recovery is a Core transition, not a second workflow engine.

- A task has an opaque ID, owner actor, current version, capability reference, status, timestamps and audit sequence.
- State changes use atomic compare-and-set against the expected version.
- Each inbound event must be deduplicated by authenticated source and stable provider event ID before any state transition or side effect. The schema, D1 adapter and Core ingress use fenced inbox processing, context-bound encrypted interpretation-result persistence and durable outbox insertion. The provider-neutral dispatcher sends only when a delivery adapter reports VERIFIED readiness. A separate reconciler resolves UNKNOWN outcomes through authoritative lookup; only final proof of non-delivery makes the same idempotency key retryable. The Green API transport, Cloudflare AI intent-only interpreter, AES-GCM artifact sealer, D1 audit adapter and conditional Worker composition are authored. The outbound dispatcher and UNKNOWN reconciler are composed with encrypted, identity-bound recipient routing and a live Green API authorization probe. The Cloudflare Cron Trigger and verified identity-enrolment integration are still outstanding, as are secure PIN setup, runtime secret provisioning, isolated D1 schema application, Cloudflare D1 validation and end-to-end tests.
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
- `UNKNOWN` is reconciled by provider lookup before any retry. The provider-neutral dispatcher sends only encrypted replies already persisted by Core and requires VERIFIED readiness. The reconciler records SENT only from authoritative delivery evidence, returns a message to READY only when the provider proves final non-delivery, and otherwise leaves it UNKNOWN. It never sends during reconciliation.
- Retry is allowed only when the adapter proves no effect occurred or supports provider-enforced idempotency with a verified lookup contract.
- Recovery uses expiring ownership leases and fencing tokens; stale workers cannot finalise newer claims.

## 7. Capability and provider contracts

A capability declares input schema, required permissions/consent, risk class, preparation function and supported action types. It does not own task state or approvals.

The outbound delivery and reconciliation semantics are specified in `DELIVERY-ADAPTER-CONTRACT.md`. A provider adapter declares:
- provider identity and supported operations;
- readiness state: CONFIGURED, VERIFIED, PREPARATION_ONLY, NOT_CONFIGURED, UNAVAILABLE or RETIRED;
- prepare (side-effect free), execute, verify and reconcile/lookup contracts;
- idempotency and retry guarantees;
- authoritative evidence shape, timeout and rate-limit behavior.

An adapter's existence is not proof of readiness. Direct official integrations are preferred. Official portal automation is permitted only when authorised and compliant. Third-party brokers are a last resort. No CAPTCHA, access-control or identity verification bypass.

## 8. Persistence model

The first durable model is designed independently. Core records are logically separated into:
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

## 9A. Compounding knowledge and learning\n\nThe shared Core knowledge service separates private owner lessons from shared platform knowledge. Private lessons are encrypted and owner-scoped. Shared contributions require separate active sharing permission, explicit confirmation and an independent review before publication. Published knowledge records carry provenance, source publisher, jurisdiction, domain, observation time, freshness limit, confidence, reviewer and version. Expired knowledge is excluded from normal retrieval. No private work record, document, client detail or user memory is silently converted into shared knowledge. Domain OS layers and Chief of Staff consume the same governed knowledge service; none may create a parallel learning engine. See `CAPABILITY-MODEL.md` and `schema/core.sql`.\n\n## 10. Modality

Text, voice, image and document inputs are transport modalities into the same task and Core lifecycle. Voice transcription and document extraction are untrusted evidence-producing services; they do not create separate assistants or task engines. Live voice sessions must use the same identity, consent, task, approval and execution rules as text.

## 11. Architecture enforcement

Tests must enforce, not merely document:
- exactly one Worker entrypoint and composition root;
- forbidden dependency/import boundaries;
- all runtime dependencies, routes and migrations are explicitly declared and reviewed;
- all free-form ingress reaches the single interpreter port after identity verification;
- no capability/provider can mutate task lifecycle directly;
- approval payload hash/version/actor binding and single use;
- replay protection, CAS, idempotency and recovery fencing;
- fail-closed behavior under missing AI, D1, keys, provider credentials or malformed callbacks;
- no external side effects during interpretation or preparation;
- deployment bundle and Wrangler configuration point only at this new runtime.

These tests must run locally without GitHub Actions. A passing architecture test is evidence only for the tested revision and environment.

## 12. Rollout and data preservation

Build and validate the new foundation in isolation. No production database, account, queue, secret or resource is connected by this work. Any future production connection or cutover requires a separate explicit approval. All implementation and configuration are maintained within this repository and approved product requirements.


## 12. Specialist agent boundary

Professional Work OS and Trades OS may expose specialised agent roles, but agents are workers inside the existing Core architecture, not independent assistants or lifecycle engines. Each run must use the authenticated actor's owner-scoped records and approved shared knowledge, carry source record/version references, declare its domain, and report whether it caused side effects. Agents cannot grant themselves permissions, approve their own output, change task state, contact customers or suppliers, schedule work, place orders, issue invoices, or claim external completion. Research is jurisdiction-scoped and uses independently verified knowledge only. Missing data or unavailable provider integrations produce an explicit gap and a human next step. Any future draft writes must use the existing encrypted record services; consequential actions must pass the same Core consent, exact-approval, execution and reconciliation path as every other capability.


## 13. Unlimited destinations; immutable Core engine

Core is the permanent engine. AI interpretation, destination resolution, task lifecycle, identity, consent, approval, evidence, execution, audit, Vault, memory and recovery are shared Core services. AI is not a parallel service: all free-form text and voice-transcript input enters the single Core interpretation gate.

Destinations are declarative rule-book data loaded from the shared Cloudflare KV rule-book catalogue (binding: `MRAI_RULEBOOKS`). Adding a destination means adding a destination record; adding a new territory means adding a rule-book JSON file under `rulebooks/`. Neither operation may require a change to Core, the AI interpreter, the Worker ingress or the shared lifecycle. Rule books may describe rules and references but may not own handlers, state machines, workflow engines, approval systems, task managers or provider execution.

Core supplies the registered destination catalogue and associated rule-book interpretation instructions to AI. AI returns an exact destination reference; Core resolves it against the validated registry and derives the capability reference. Unknown references fail closed. Consent, approval and execution authority never come from AI or rule-book content. Provider readiness must be verified independently; a listed destination is not proof of an operational integration.

A genuinely new operation/provider may require a reusable capability adapter. That adapter plugs into the existing Core capability and execution contracts. It must not create a parallel lifecycle, permission, approval, evidence or recovery path. The architecture test suite must include a synthetic new destination and prove that registration does not alter Core or the interpreter.
