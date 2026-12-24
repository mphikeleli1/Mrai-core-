# Green API runtime boundary

## Webhook

The Worker route is `POST /api/v25/webhook/greenapi`. Configure this exact URL in the Green API instance only after the new Worker has been separately reviewed and explicitly approved for activation.

The handler expects Green API's configured bearer token in the `Authorization` header and checks `instanceData.idInstance` against the configured instance. It does not use a challenge handshake or request-body HMAC.

## Runtime bindings

The Worker expects these runtime-only bindings/secrets:

| Name | Purpose |
| --- | --- |
| `MRAI_DB` | Core D1 binding |
| `AI` | Cloudflare AI binding used only for intent interpretation |
| `MRAI_INTERPRETER_MODEL` | Explicit model identifier |
| `GREEN_API_WEBHOOK_TOKEN` | Exact bearer token configured for this webhook |
| `GREEN_API_INSTANCE_ID` | Green API instance identifier |
| `MRAI_SUBJECT_HASH_KEY` | Independent secret used to derive pseudonymous WhatsApp subject hashes |
| `MRAI_PROOF_SIGNING_KEY` | Separate secret used to sign event-bound identity proofs |
| `MRAI_ARTIFACT_KEY_HEX` | 32-byte AES-GCM artifact key encoded as 64 hexadecimal characters |

No values or credentials belong in source control. Do not copy credentials into chat, issues, commits or logs. The three cryptographic/provider secrets have separate purposes and must be independently generated and rotated.

## Inbound acceptance requirements

A direct personal WhatsApp text message is normalized and passed to the shared Core. The Core verifies the event-bound identity proof and resolves it to an existing active `channel_identities` record. The record must already exist; the webhook does not auto-register a sender or grant consent.

Only after the inbox claim, interpretation persistence and durable reply outbox composition succeed does the webhook return HTTP 200. Missing runtime configuration, identity, persistence, or Core acceptance remains retryable. Group chats and unsupported media are not treated as accepted text.

The interpreter extracts intent only. It cannot execute tools, approve actions or perform side effects. The deterministic Core remains responsible for state, permissions, approvals and execution.

## Current operational limits

- No runtime secrets or Cloudflare bindings have been created or changed by this work.
- The Core schema has been edited in source only; it has not been applied to any D1 database.
- No deployment or live Green API webhook setting has been changed.
- The outbox is durably composed, but the complete recipient-route resolver and scheduled delivery dispatcher are not yet wired into the Worker. A queued reply is not proof that a user received it.
- Identity enrollment, secure PIN setup, consent lifecycle and account recovery are not yet implemented.
- Voice, image, document and audio payloads remain unsupported by this initial text ingress.
- All tests are authored but have not been executed in a full Node/D1/Cloudflare runtime.

Do not activate this route for live users until schema validation, recipient-route protection, outbound dispatch/reconciliation, identity onboarding, complete end-to-end tests and an explicit production approval are complete.
