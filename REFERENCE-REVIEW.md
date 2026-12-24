# Previous mrAI repository: reference review

This file records what has been inspected from `mphikeleli1/Zweepee-`. It is a research index, not an approval to copy code or inherit architecture.

## Reusable knowledge identified

| Area | Existing reference | What to extract and independently re-implement |
|---|---|---|
| Execution safety | `docs/universal-execution-layer.md` | Prepare/approve/execute/verify lifecycle; UNKNOWN state; lookup-before-retry; provider idempotency claims must be tested. |
| Food commerce | `docs/food-delivery-transaction-safety.md` | Integer-cent accounting, quote expiry, exact total approval, signed payment evidence, payout-vs-bank-settlement distinction, quarantine on ambiguity. Re-derive policies and validate current provider contracts before implementation. |
| Vault | `docs/mrai-user-vault.md` | AES-GCM, owner-bound AAD, encrypted metadata, opaque index, no public URLs, key separation and migration gates. Reassess key management, deletion and operational controls. |
| Employment sources | `docs/employment-source-acquisition.md` | DPSA, SA Youth partner route, ESSA access constraints, employer boards, permission/licensing gates, source freshness and truthful readiness reporting. Verify current terms before use. |
| Google | `docs/google-workspace-connector.md` | OAuth state binding, explicit scopes, token encryption, exact reply/action previews and provider read-back verification. New adapter must be independently reviewed and tested. |
| Deployment safety | `docs/production-deploy-safety.md` | Backups, reviewer gates, key-rotation discipline and fail-closed deployment sequence. New repo must not inherit old resource bindings or workflows. |

## Explicitly excluded from reuse

- Old Worker entrypoint and composition root.
- Legacy intent routers, session engines, journey engines, orchestration and command/regex paths.
- Old task/session state machines or service-specific execution authority.
- Old D1 schema and migration sequence.
- Old Wrangler configuration, account/database/KV/queue/R2 identifiers, production secrets and deployment workflows.
- Any test whose only purpose is to preserve legacy behavior or an old architectural exception.

## Review rules for code reuse

1. Read the complete source and its tests, not a snippet or commit message.
2. Identify external side effects, ownership assumptions, storage schema, secrets and retry semantics.
3. Verify provider documentation and current permission/terms independently.
4. Rewrite against the new port contracts; do not import old service orchestration.
5. Add isolated contract tests including malformed responses, timeouts, duplicate delivery and ambiguous outcomes.
6. Record provenance and any required licence/attribution.
7. Keep provider readiness honest; code presence is not live configuration.
8. Never copy production resource IDs or credentials.

## Initial inspection facts

- New repository: `mphikeleli1/Mrai-core-`, private, empty at start, separate repository ID from the old repository.
- Old repository: `mphikeleli1/Zweepee-`, main branch inspected for its root tree and selected documentation.
- The old root contains a large application, many migrations, service code, tests and production-oriented Wrangler configuration. This is useful as a reference inventory, but it is exactly why wholesale copying is prohibited.
- No source code has yet been copied into the new repository. The first commits establish the new contract and review boundary only.
