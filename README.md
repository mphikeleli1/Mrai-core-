# mrAI Core

A genuinely independent foundation for mrAI: a WhatsApp-native personal agent built around one authoritative Core and one durable task lifecycle.

## Status

Early foundation. No production deployment, production migration, or cutover is authorised or configured by this repository.

## Architectural invariants

- One Core owns task state, identity, consent, policy, approvals, execution, audit and recovery.
- AI interprets user language and asks clarifying questions. It never authorises or executes actions.
- Every free-form text message and voice transcript enters the same interpretation boundary.
- Authenticated structured protocol events enter typed handlers under the same Core.
- Approvals bind an authenticated actor, task, action, target, immutable payload hash, state version and expiry.
- External effects require deterministic validation, exact approval, idempotency and provider verification.
- Ambiguous provider outcomes remain UNKNOWN until reconciled; never blindly replay.
- Provider adapters contain provider-specific API details, not business lifecycle authority.
- Personal documents and secrets stay behind an encrypted, owner-scoped Vault boundary.
- No legacy runtime, orchestration, session engine, workflow engine or database schema is imported.

## Development rule

The previous mrAI repository is a reference library only. Reuse requires a documented review and adaptation to the new contracts. No source file is copied wholesale merely because it previously worked.

See [ARCHITECTURE.md](ARCHITECTURE.md) and [REFERENCE-REVIEW.md](REFERENCE-REVIEW.md).
