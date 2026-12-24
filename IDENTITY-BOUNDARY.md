# Authenticated identity boundary

## Green API ingress trust contract

The Green API webhook bearer token authenticates the configured provider callback. It does not identify the human sender.

The Green API ingress adapter:
1. Verifies the bearer token and exact configured Green API instance.
2. Accepts only a direct personal chat for this initial text path; group chats are not bound to a personal identity.
3. Derives a pseudonymous subject hash from the sender identifier using a dedicated server-held HMAC key.
4. Issues a second, separately keyed HMAC proof bound to the exact Core event ID, Green API provider event ID, event type and receive timestamp.
5. Passes only the channel, subject hash and signature to Core. The raw sender/chat identifier is used only by the provider adapter for recipient routing and is not placed in the Core envelope.

The Core identity verifier checks that proof and resolves the channel/hash pair to an existing active `channel_identities` row. It never trusts a caller-supplied actor ID. A valid proof does not itself create an identity, grant consent, approve an action or authorise task execution.

## Data boundaries

- Raw phone numbers and provider chat identifiers must not be passed into Core or stored in `channel_identities`.
- The subject hash must be generated with a server-held HMAC key, not an ordinary unsalted hash.
- The subject-hash key and proof-signing key are separate runtime secrets. The Green API webhook bearer token is a third, independent secret.
- The D1 adapter queries only active identities and returns opaque actor/identity IDs.
- Provider webhook authentication proves the callback came through the configured Green API secret boundary; the signed identity proof and active identity lookup separately establish which existing Core actor owns the channel identity.

## Inbound message handling

- The current adapter normalizes Green API `textMessage` and `extendedTextMessage` events to the shared Core `text` event type.
- Provider `idMessage` is the durable inbound deduplication key.
- The webhook returns HTTP 200 only after Core reports an accepted, already-completed or in-progress durable inbox outcome.
- Unsupported media and unconfigured Core composition remain retryable; they are not acknowledged and silently discarded.
- The initial personal text path rejects group chats. Voice, image, document and audio payloads require Vault-backed modality adapters before they can be accepted.

## Explicitly not implemented yet

- Complete Worker composition of the shared Core with production interpreter, authenticated identity verifier, protocol verifier, artifact encryption, reply composer and audit adapters.
- Runtime provisioning and rotation for the three independent Green API/identity secrets.
- New actor/channel onboarding and account recovery.
- Secure PIN setup, PIN verification, throttling and recovery.
- Voice, image, document and audio media ingestion through the Vault.

A PIN must never be requested through ordinary free-form chat, sent to the language model, or stored in plaintext. A future PIN setup path must use a specifically authenticated secure interaction, a memory-hard password hashing adapter, rate limiting, and a recovery process. Until that exists, no PIN authentication is claimed.

## Verification status

The Core identity verifier, D1 lookup adapter, Green API HMAC proof issuer/verifier, text normalizer and focused tests have been authored. Tests are not yet executed. D1 behavior, cryptographic runtime behavior, and full Worker-to-Core composition still require validation before production use.
