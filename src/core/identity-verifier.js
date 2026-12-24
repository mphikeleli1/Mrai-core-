const CHANNEL_PATTERN = /^[a-z][a-z0-9_-]{1,79}$/;
const SUBJECT_HASH_PATTERN = /^[a-f0-9]{64}$/i;

function record(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function nonEmpty(value, max = 200) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

/**
 * Resolves an authenticated transport proof to an existing, active Core actor.
 * The proof adapter must verify the provider signature and derive subjectHash
 * using a server-held HMAC key. Raw channel identifiers never enter Core.
 */
export function createIdentityVerifier({ proofVerifier, identityRepository }) {
  if (!proofVerifier || typeof proofVerifier.verify !== "function") {
    throw new TypeError("proofVerifier.verify is required");
  }
  if (!identityRepository || typeof identityRepository.findActiveIdentity !== "function") {
    throw new TypeError("identityRepository.findActiveIdentity is required");
  }

  return Object.freeze({
    async verify(envelope) {
      if (!record(envelope) || !record(envelope.identityProof)) return null;

      let claims;
      try {
        claims = await proofVerifier.verify(envelope.identityProof, {
          eventId: envelope.eventId,
          providerEventId: envelope.providerEventId,
          eventType: envelope.eventType,
          receivedAt: envelope.receivedAt,
          payloadHash: envelope.payloadHash
        });
      } catch {
        return null;
      }

      if (!record(claims) || claims.verified !== true ||
          typeof claims.channel !== "string" || !CHANNEL_PATTERN.test(claims.channel) ||
          typeof claims.subjectHash !== "string" || !SUBJECT_HASH_PATTERN.test(claims.subjectHash)) {
        return null;
      }

      let identity;
      try {
        identity = await identityRepository.findActiveIdentity({
          channel: claims.channel,
          subjectHash: claims.subjectHash
        });
      } catch {
        return null;
      }

      if (!record(identity) || !nonEmpty(identity.actorId) ||
          !nonEmpty(identity.identityId) || identity.revokedAt !== null ||
          typeof identity.verifiedAt !== "string" ||
          Number.isNaN(Date.parse(identity.verifiedAt))) {
        return null;
      }

      return Object.freeze({
        actorId: identity.actorId,
        identityId: identity.identityId,
        channel: claims.channel,
        verifiedAt: identity.verifiedAt
      });
    }
  });
}
