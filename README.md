# mrAI Core

A genuinely independent foundation for mrAI: a WhatsApp-native personal agent built around one authoritative Core and one durable task lifecycle.

## Status

Early foundation. No production deployment, production database connection, migration, or cutover is authorised or configured by this repository.

## Architectural invariants

- One Core owns task state, identity, consent, policy, approvals, execution, audit and recovery.
- AI interprets user language and asks clarifying questions. It never authorises or executes actions.
- Every free-form text message and voice transcript enters the same interpretation boundary after verified identity resolution.
- Authenticated structured protocol events enter typed handlers under the same Core.
- Approvals bind an authenticated actor, channel identity, task, action, target, immutable payload hash, state version and expiry.
- External effects require deterministic validation, exact approval, idempotency and provider verification.
- Ambiguous provider outcomes remain UNKNOWN until reconciled; never blindly replay.
- Provider adapters contain provider-specific API details, not business lifecycle authority.
- Personal documents and secrets stay behind an encrypted, owner-scoped Vault boundary.
- This repository is the sole implementation source. No external legacy repository, runtime, orchestration, session engine, workflow engine or database schema is a source or dependency.

## Development rule

Build from the approved product requirements, independently implemented Core contracts, and current authoritative provider documentation. Every rule and integration must carry its own evidence and readiness status. Do not import historical implementation assumptions.

See [ARCHITECTURE.md](ARCHITECTURE.md), [TASK-LIFECYCLE.md](TASK-LIFECYCLE.md), and [PERSISTENCE.md](PERSISTENCE.md).
