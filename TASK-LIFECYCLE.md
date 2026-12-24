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

## Enforced in this slice

- One task shape across capabilities and destinations.
- Actor ownership checked before every transition.
- Every transition is denied unless the injected Core policy explicitly authorises it.
- Exact current version required for state changes.
- Explicit transition graph; terminal states cannot reopen.
- `UNKNOWN` moves only to verification or definitive failure, never blind retry.
- Task and audit event persistence are one atomic repository operation.
- No provider execution port; this service cannot cause external effects.

## Deliberate limits

This is lifecycle policy/service code, not production persistence. Authenticated WhatsApp identity, durable D1 transactions, approval grants, consent, provider execution, leases and recovery reconciliation remain to be implemented and tested before live integration.
