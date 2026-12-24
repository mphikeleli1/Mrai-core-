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

## Implemented foundation

- One shared task shape and explicit transition graph in `src/core/task-service.js`.
- Actor ownership checked before every transition.
- Every transition is denied unless the injected deterministic Core policy explicitly authorises it.
- Exact current version required for state changes.
- Terminal states cannot reopen.
- `UNKNOWN` moves only to verification or definitive failure, never blind retry.
- Task and task event persistence are committed through one D1 batch operation in `src/infrastructure/d1-task-repository.js`.
- The D1 task repository stores task metadata only; user content, PII, document bytes, provider payloads, and secrets do not belong in task rows.

## Not yet integrated or proven

The task service and D1 repository currently exist as separate foundation components. They are not yet wired into `createCore` or the live Green API composition. The inbound handler currently interprets free-form messages, persists the encrypted interpretation result, and queues a reply; it does not yet create or advance a shared task.

The following are still required before a task journey can be called operational:
- Core-owned task creation and progression integrated with inbound event processing.
- A populated, versioned capability/domain registry used by runtime request validation.
- A deterministic transition policy connected to verified identity, consent, evidence, and exact approval grants.
- Durable retrieval and correlation of tasks with inbound conversations.
- Approval, execution, evidence, lease, reconciliation, and recovery services integrated through the same lifecycle.
- End-to-end tests proving that ordinary free text cannot bypass validation or cause side effects.

## Required integration behavior

A free-form message must pass through the single AI Front Door. The returned proposal is untrusted and must be validated against the active capability catalogue before it can influence a task.

The deterministic Core creates or resumes the one task for that request, advances it using compare-and-set transitions, and persists the event history atomically. Clarification, preparation, review, approval, execution, verification, tracking, and recovery all remain states/actions of this shared lifecycle.

Authenticated structured protocol events may enter typed Core handlers only after cryptographic and ownership verification. A normal text reply, including “yes”, is never a structured approval event.

No provider call may be made by the interpreter, a domain pack, an operating workspace, or a task adapter. Consequential execution requires current consent, verified authority, an exact single-use approval bound to the task/action/target/payload/version/expiry/nonce, and a permitted provider operation. Unknown outcomes must be reconciled before any retry.

## Production boundary

The presence of the D1 repository is not proof that its schema has been applied or that production persistence is ready. No production database access, schema migration, deployment, or cutover is authorised by this contract.
