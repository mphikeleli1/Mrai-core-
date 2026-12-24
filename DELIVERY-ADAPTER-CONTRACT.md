# Outbound delivery adapter contract

This contract applies to every channel delivery adapter. It does not own Core state, task policy, interpretation, consent or approvals.

## Readiness

`readiness()` returns one of the declared provider readiness states:

- `VERIFIED`: credentials, destination ownership, send operation, acknowledgement parsing and reconciliation lookup have been exercised against the provider's supported environment. This is the only state that permits dispatch or reconciliation.
- `CONFIGURED`: configuration exists but the complete operational contract has not been verified.
- `PREPARATION_ONLY`: preparation is possible; no outbound send is authorised.
- `NOT_CONFIGURED`, `UNAVAILABLE`, `RETIRED`: no send or reconciliation is permitted.

An adapter must never report VERIFIED merely because credentials or an endpoint exist.

## Send

`send({ channel, recipientIdentityId, body, idempotencyKey })` returns exactly one of:

- `{ outcome: "accepted", providerMessageId }`: provider acknowledgement has been parsed and bound to this send.
- `{ outcome: "definitely_not_sent", definitive: true, code }`: provider evidence proves the request was rejected before message acceptance.
- Any timeout, transport error, malformed response, missing receipt or ambiguous result is treated as UNKNOWN by the dispatcher.

The adapter must pass the stable idempotency key to the provider whenever supported. It must not retry internally after an ambiguous send. It must not convert a timeout into a definitive failure.

## Reconciliation

`reconcile({ channel, recipientIdentityId, idempotencyKey, payloadHash, priorAttemptCount })` is lookup-only. It must not send, enqueue or mutate provider state.

It returns exactly one of:

- `{ outcome: "delivered", authoritative: true, providerMessageId }`: authoritative provider evidence binds an accepted message to the stable idempotency key or equivalent provider reference.
- `{ outcome: "not_delivered", authoritative: true, final: true }`: provider lookup is complete and final for the relevant request window, and proves no message was accepted. Only this result permits the Core repository to return the same outbox record to READY.
- Any eventual-consistency gap, incomplete search window, unavailable lookup, unrecognised state, or uncertainty is inconclusive and remains UNKNOWN.

A plain not-found response is not proof of non-delivery. The adapter must account for provider indexing delays, pagination, time windows, account scope and any provider idempotency retention period. If it cannot prove final non-delivery, it must return an inconclusive result.

## Security and evidence

- Bind every lookup to the exact configured provider account and recipient identity.
- Do not accept user-supplied provider message IDs, receipts or lookup URLs as authoritative evidence.
- Validate response signatures where the provider supports them.
- Store only opaque provider message IDs and evidence references in Core records; do not log message bodies, tokens or raw provider responses.
- Provider adapters cannot transition tasks, issue approvals, grant consent or mark business actions successful.
- A provider's message-delivery receipt proves message transport only. It does not prove that a downstream business action succeeded.

## Current implementation boundary

The Core dispatcher and reconciler implement this port contract. The WhatsApp Cloud API adapter attaches the stable outbox idempotency key as `biz_opaque_callback_data`; the signed status-webhook handler validates `X-Hub-Signature-256` over the exact raw bytes, checks the expected WhatsApp Business Account and phone-number IDs, and persists minimal account-scoped status evidence. Reconciliation uses only captured status evidence. If no matching status arrives, the record remains UNKNOWN; absence of a webhook is never treated as proof of non-delivery. The adapter must pass contract tests and a live account verification before readiness may become VERIFIED. The Worker route is wired but requires dedicated runtime secrets and a D1 binding. The schema is not applied, user ingress remains closed, and live account verification is outstanding.
