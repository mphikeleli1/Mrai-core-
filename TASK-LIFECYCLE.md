# Shared task lifecycle contract

Every destination creates and advances the same Core task. A task references a capability; it does not instantiate a destination-specific engine.

## Service and ports

`src/core/task-service.js` is a pure Core service with no Cloudflare, D1, WhatsApp, provider SDK, or domain-pack dependency.

Injected ports:
- `repository.createTask(task, event)`: atomically creates the task and first audit event.
- `repository.compareAndSetTask(...)`: atomically checks owner, expected version, expected status, capability reference, correlation ID and creation timestamp, then stores the next task and event. The adapter must reject stale or forged task snapshots.
- `clock.now()` and `idGenerator.next()`: infrastructure ports.
- `transitionPolicy.authorize(...)`: mandatory deterministic Core policy port. It must verify the actor, current task, requested transition and evidence; protected approval/execution/finalisation transitions cannot be authorised by generic affirmative text or caller-supplied claims.

The repository must return literal `true` only after the complete atomic operation commits. False, thrown, or ambiguous results are never reported as success.

## Integrated request-thread and intake foundation

- One shared task shape and explicit transition graph in `src/core/task-service.js`.
- Green API composition now creates the D1 task repository, shared task service, capability registry and request-intake coordinator.
- Every authenticated free-form text or voice-transcript event enters the same AI interpreter, then is assigned to one owner-bound request thread and its shared Core task, either new or safely resumed.
- The task is created as `RECEIVED`, then deterministically advanced to `UNDERSTANDING`; ambiguous or failed interpretations advance to `NEEDS_INPUT`.
- `request_threads` is the durable owner-scoped goal container (`OPEN`, `ARCHIVED`, `CLOSED`). Each task belongs to one thread; composite foreign keys enforce that task and thread ownership cannot diverge.
- New request-thread and task creation is idempotently correlated to the inbound event and committed with the first task event in one D1 batch; owner/correlation uniqueness prevents duplicate threads on retries.
- Task state transitions update the task, append its thread-linked task event, and advance the owning thread version in one D1 batch. Inbound events persist both task and thread IDs under a composite foreign key.
- Only `OPEN` threads are supplied to the AI Front Door. Thread archive/close commands and paginated thread history are not yet implemented.
- The AI Front Door receives at most ten active resumable task summaries, each carrying its request-thread ID, belonging to the authenticated actor. It may propose `new`, `continue` with one exact candidate task ID, or `ambiguous`; it cannot invent an executable reference.
- A deterministic continuity resolver checks the proposed task ID against that bounded owner-scoped candidate set. Ordinary continuation accepts `NEEDS_INPUT`, `UNDERSTANDING` and `PREPARING`; explicit resume accepts only `PAUSED` tasks and restores their recorded prior state.
- A validated follow-up can resume the exact selected task in its existing request thread instead of creating a second task or mixing another goal's context. Candidate goal summaries are decrypted only for the authenticated owner and are supplied in a bounded context list. An unclear or invalid match remains an unassigned clarification event: it is durably persisted with no task/thread foreign keys, and no new task is created until the interpreter explicitly identifies a new request or a valid exact existing candidate.
- The inbound event stores its encrypted interpretation durably. When Core validates a request association, both request-thread and task foreign keys are stored together; when association is ambiguous, both remain NULL so no task or thread is invented.
- User-goal summaries and extracted entities are stored separately in `task_contexts`, encrypted with task-owner and context-version-bound associated data; task rows remain metadata-only.
- The AI Front Door receives decrypted context only for the authenticated owner’s bounded active tasks. Context updates use compare-and-set versions and inbound-event idempotency.
- Actor ownership, exact version and repository compare-and-set are required for transitions.
- The current transition policy authorises only three non-executing intake transitions: receive, clarification, and resume. It cannot authorise preparation, approval, execution or completion.
- Task and task-event writes are committed through one D1 batch operation.
- Task rows contain metadata only; user content, PII, document bytes, provider payloads and secrets remain outside the task table.
- The only runtime capability currently registered is `core.request.intake`. This is a shared intake capability, not a resolved government, jobs, trades, professional or commerce destination.

## Still required before a complete request journey is operational

- Request threads are now durable owner-bound records and every task belongs to exactly one thread. Explicit archive/close controls, thread listing/pagination, and richer multi-task-per-thread evolution remain to be implemented; AI cannot switch threads except by selecting one exact authenticated-owner candidate validated by Core.
- Safe interruption is universal: `NEEDS_INPUT`, `UNDERSTANDING`, and `PREPARING` tasks can transition to `PAUSED`, with the exact previous state persisted. An explicit resume proposal must select that exact owner-bound task; Core restores the prior state. Approval, execution, verification, and unknown provider outcomes cannot be paused through this mechanism.
- The Compiler Card and domain diagnosis pipeline: validated destination, jurisdiction, Rule Book, authoritative sources, memory references, required tools and completion condition.
- Populated, versioned domain capability packs and deterministic validation of the AI's untrusted destination/capability proposal.
- Consent, authority, evidence and exact approval services connected to transition policy.
- Shared preparation, provider execution, outcome verification, tracking, reconciliation and recovery services.
- Verified structured protocol handlers for exact approvals; ordinary free text must never approve.
- End-to-end tests against a real D1 test database proving crash recovery, duplicate delivery, ownership isolation and no side effects before approval.

The current integration creates and resumes shared intake tasks only. It does not claim to resolve a destination, prepare a user deliverable, call a provider or execute a request.

## Required integration behavior

A free-form message must pass through the single AI Front Door. The returned proposal is untrusted and must be validated against the active capability catalogue before it can influence a task.

The deterministic Core creates or resumes the one task for that request, advances it using compare-and-set transitions, and persists the event history atomically. Clarification, preparation, review, approval, execution, verification, tracking, and recovery all remain states/actions of this shared lifecycle.

Authenticated structured protocol events may enter typed Core handlers only after cryptographic and ownership verification. A normal text reply, including “yes”, is never a structured approval event.

No provider call may be made by the interpreter, a domain pack, an operating workspace, or a task adapter. Consequential execution requires current consent, verified authority, an exact single-use approval bound to the task/action/target/payload/version/expiry/nonce, and a permitted provider operation. Unknown outcomes must be reconciled before any retry.

## Production boundary

The presence of the D1 repository is not proof that its schema has been applied or that production persistence is ready. No production database access, schema migration, deployment, or cutover is authorised by this contract.
