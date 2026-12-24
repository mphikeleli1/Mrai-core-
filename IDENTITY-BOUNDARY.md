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
- The Worker composes the shared Core with the AI interpreter, identity verifier, D1 inbox/audit adapters, artifact sealer, reply composer, encrypted route ports, dispatcher and reconciler when all required bindings are present.
- Structured events remain fail-closed: the current Worker composition uses a verifier that rejects every structured event until an authenticated protocol verifier is explicitly supplied.

## Core identity account and PIN lifecycle foundation

The shared Core now has an identity-account service contract and D1 persistence adapter for:
- structured-event-only identity enrolment into a PENDING_PIN state;
- PIN setup using an injected Argon2id hashing adapter (only the hash is persisted);
- PIN verification with five-failure / fifteen-minute lockout;
- PIN recovery only after a separately verified recovery interaction;
- event-ID replay protection and atomic credential/audit writes.

This is a foundation, not a live onboarding flow. The single composition root can expose the service only when both a verified secure-interaction adapter and a production Argon2id runtime adapter are injected. The Worker does not supply either adapter, so the deployed request path does not expose or invoke these operations. The current Green API text webhook must not be used to collect a PIN. The service deliberately rejects ordinary text envelopes. Until those adapters and a verified structured interaction path exist, new identity enrolment, PIN setup, PIN verification and recovery remain unavailable and must not be represented as active.

## Explicitly not implemented yet

- New actor/channel onboarding and account recovery. Current identity verification resolves only identities that already exist in D1; no public or implicit identity creation path exists.
- Secure PIN setup, PIN verification, throttling and recovery.
- Runtime provisioning, rotation and operational validation for the three independent Green API/identity secrets.
- Voice, image, document and audio media ingestion through the Vault.
- A production-ready structured callback verifier and typed approval interaction.

A PIN must never be requested through ordinary free-form chat, sent to the language model, or stored in plaintext. A future PIN setup path must use a specifically authenticated secure interaction, a memory-hard password hashing adapter, rate limiting, and a recovery process. Until that exists, no PIN authentication is claimed.

## Verification status

The Core identity verifier, D1 lookup adapter, Green API HMAC proof issuer/verifier, text normalizer, conditional Worker composition and focused tests have been authored. Tests are not yet executed. D1 behavior, cryptographic runtime behavior, structured-event verification, identity onboarding and full Worker-to-Core composition still require validation before production use.
