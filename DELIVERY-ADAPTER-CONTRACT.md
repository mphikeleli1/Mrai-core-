# Outbound delivery adapter contract

This contract applies to every channel delivery adapter. It does not own Core state, task policy, interpretation, consent or approvals.

## Readiness

`readiness()` returns CONFIGURED, VERIFIED, PREPARATION_ONLY, NOT_CONFIGURED, UNAVAILABLE or RETIRED. Only VERIFIED permits dispatch. Credentials or an endpoint alone never prove readiness.

## Send

`send({ channel, recipientIdentityId, body, idempotencyKey })` returns accepted with a provider message ID, definitely_not_sent only when non-acceptance is proven, or UNKNOWN for every ambiguous result. The adapter must not retry internally after an ambiguous send.

The Green API adapter resolves the Core identity to a provider `chatId` and calls `POST {apiUrl}/waInstance{idInstance}/sendMessage/{apiTokenInstance}` with `{ chatId, message }`. A successful response must contain `idMessage`; the outbox stores both `idMessage` and the exact provider account ID. The Core idempotency key remains internal: Green API's documented send contract does not accept an opaque callback-correlation field. A timeout or malformed response is UNKNOWN. Provider error responses are not automatically treated as safe-to-retry.

A returned `idMessage` proves provider acceptance, not WhatsApp delivery or downstream task success.

## Green API webhook evidence

The configured webhook endpoint is `/api/v25/webhook/greenapi`. Authenticate using the configured Green API webhook Authorization bearer token and verify `instanceData.idInstance` against the configured instance. No challenge-response handshake or body-signature scheme is used; authenticate with the configured webhook bearer token.

For `outgoingMessageStatus`, correlate `idMessage` to the provider message ID and exact provider account ID already persisted on the outbox row, then store minimal status evidence. Green API does not echo the Core idempotency key. An unmatched callback is not guessed or attached to another message; it receives a retryable non-200 response until the send receipt is persisted and the callback can be correlated.

`sent`, `delivered` and `read` are positive transport evidence. `failed` and `noAccount` are recorded but are not automatically treated as final proof permitting a retry. Unknown states remain inconclusive.

For `incomingMessageReceived`, the webhook must not return HTTP 200 until the authenticated event has been durably accepted by the shared Core inbox. While Core composition is incomplete, return a retryable non-200 response. Do not acknowledge and discard user messages.

## Reconciliation

Reconciliation is lookup-only and uses persisted status evidence correlated by provider instance and `idMessage`. Positive statuses can establish transport delivery. Missing evidence, unmatched callbacks, provider errors, or non-final failure states remain UNKNOWN. Never retry an ambiguous send merely because no callback has arrived.

## Security and privacy

- Keep API URL, instance ID, API token and webhook token in runtime secrets/configuration, never source control.
- Bind every lookup to the configured Green API instance and the exact outbox provider message ID.
- Do not log message bodies, tokens, raw webhook payloads or phone/chat identifiers.
- Provider receipts prove message transport only; they do not prove a business action succeeded.
- The adapter cannot transition tasks, issue approvals, grant consent or mark business actions successful.

## Current implementation boundary

The Green API send adapter, bearer-authenticated webhook handler, status evidence repository, text ingress normalizer, event-bound identity proof, encrypted identity-bound recipient resolver, live `getStateInstance` readiness probe and scheduled Core dispatcher/reconciler are authored. Verified identity-enrolment integration and the Cloudflare Cron Trigger are still outstanding. No live Green API settings or credentials have been changed. No schema has been applied and no production deployment has occurred.
