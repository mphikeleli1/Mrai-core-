# Authenticated identity boundary

## Trust contract

An inbound envelope carries `identityProof`, not a trusted actor ID. Core ignores any caller-supplied `identity.actorId` field.

`createIdentityVerifier` performs two checks:
1. An injected transport proof verifier validates the proof and returns only a verified channel plus a server-derived HMAC-SHA256 subject hash.
2. The identity repository resolves that channel/hash pair to an existing, active `channel_identities` row and returns the persisted actor and identity IDs.

If either check fails, the verifier returns no identity. Core then rejects the event before audit, interpretation or structured-event handling.

## Data boundaries

- Raw phone numbers and other channel subjects must not be passed into Core or stored in `channel_identities`.
- The subject hash must be generated with a server-held HMAC key, not an ordinary unsalted hash.
- The proof-signing key and subject-hash key are separate secrets. Provider webhook authentication credentials remain isolated from identity-proofing keys.
- The D1 adapter queries only active identities and returns opaque actor/identity IDs.
- A valid webhook signature proves the delivery came from the configured provider app; the identity lookup separately establishes which existing Core actor owns that channel identity.
- A valid provider signature does not itself authorise a task, approval or external action.

## Explicitly not implemented yet

- The production WhatsApp raw-body signature verifier and webhook normalizer.
- The transport-signed identity proof issuer/verifier and secret provisioning.
- New actor/channel onboarding and account recovery.
- Secure PIN setup, PIN verification, throttling and recovery.
- Durable inbound-event deduplication and replay handling.
- Worker composition and live WhatsApp wiring.

A PIN must never be requested through ordinary free-form chat, sent to the language model, or stored in plaintext. A future PIN setup path must use a specifically authenticated secure interaction, a memory-hard password hashing adapter, rate limiting, and a recovery process. Until that exists, no PIN authentication is claimed.

## Verification status

The Core identity verifier, D1 lookup adapter and unit tests have been added. Tests are authored but have not been executed in this environment. The D1 adapter and cryptographic proof adapter still require runtime-specific tests before production use.
