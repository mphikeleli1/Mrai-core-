const FREE_FORM_TYPES = new Set(["text", "voice_transcript"]);
const STRUCTURED_TYPES = new Set(["button", "list", "flow", "payment_callback", "delivery_callback"]);

function reject(code) {
  return Object.freeze({ outcome: "rejected", code, sideEffects: false });
}
function clarify(code) {
  return Object.freeze({ outcome: "clarification_required", code, sideEffects: false });
}
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function validText(value, max = 200) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

export function validateEnvelope(envelope) {
  if (!isRecord(envelope)) return "INVALID_ENVELOPE";
  if (!validText(envelope.eventId)) return "INVALID_EVENT_ID";
  if (typeof envelope.eventType !== "string") return "INVALID_EVENT_TYPE";
  // The transport supplies opaque proof, never an actorId to be trusted.
  if (!isRecord(envelope.identityProof)) return "MISSING_CHANNEL_IDENTITY_PROOF";
  if (typeof envelope.receivedAt !== "string" || Number.isNaN(Date.parse(envelope.receivedAt))) return "INVALID_RECEIVED_AT";
  if (FREE_FORM_TYPES.has(envelope.eventType)) {
    if (typeof envelope.content !== "string" || envelope.content.length === 0 || envelope.content.length > 12000) return "INVALID_FREE_FORM_CONTENT";
    return null;
  }
  if (STRUCTURED_TYPES.has(envelope.eventType)) {
    if (!isRecord(envelope.payload) || !isRecord(envelope.providerProof)) return "INVALID_STRUCTURED_EVENT";
    return null;
  }
  return "UNSUPPORTED_EVENT_TYPE";
}

function validVerifiedIdentity(identity) {
  return isRecord(identity) &&
    validText(identity.actorId) &&
    validText(identity.identityId) &&
    validText(identity.channel, 80) &&
    typeof identity.verifiedAt === "string" &&
    !Number.isNaN(Date.parse(identity.verifiedAt));
}

/**
 * Sole ingress into Core. Actor ownership is derived only from the trusted
 * IdentityVerificationPort; caller-supplied actor identifiers are ignored.
 * Interpretation and verified callbacks remain non-executing in this slice.
 */
export function createCore({ interpreter, identityVerifier, protocolVerifier, audit }) {
  if (!interpreter || typeof interpreter.interpret !== "function") throw new TypeError("interpreter.interpret is required");
  if (!identityVerifier || typeof identityVerifier.verify !== "function") throw new TypeError("identityVerifier.verify is required");
  if (!protocolVerifier || typeof protocolVerifier.verify !== "function") throw new TypeError("protocolVerifier.verify is required");
  if (!audit || typeof audit.record !== "function") throw new TypeError("audit.record is required");

  return Object.freeze({
    async handle(envelope) {
      const invalid = validateEnvelope(envelope);
      if (invalid) return reject(invalid);

      let identity;
      try {
        identity = await identityVerifier.verify(envelope);
      } catch {
        return reject("CHANNEL_IDENTITY_VERIFICATION_FAILED");
      }
      if (!validVerifiedIdentity(identity)) return reject("CHANNEL_IDENTITY_UNVERIFIED");

      try {
        await audit.record({
          kind: "INGRESS_ACCEPTED",
          eventId: envelope.eventId,
          actorId: identity.actorId,
          identityId: identity.identityId,
          eventType: envelope.eventType
        });
      } catch {
        return reject("AUDIT_UNAVAILABLE");
      }

      if (FREE_FORM_TYPES.has(envelope.eventType)) {
        let proposal;
        try {
          proposal = await interpreter.interpret({
            actorId: identity.actorId,
            identityId: identity.identityId,
            channel: identity.channel,
            modality: envelope.eventType,
            content: envelope.content
          });
        } catch {
          try { await audit.record({ kind: "INTERPRETATION_FAILED", eventId: envelope.eventId, actorId: identity.actorId }); } catch {}
          return clarify("INTERPRETATION_UNAVAILABLE");
        }

        if (!isRecord(proposal) || typeof proposal.summary !== "string" ||
            typeof proposal.confidence !== "number" || !Number.isFinite(proposal.confidence)) {
          try { await audit.record({ kind: "INTERPRETATION_INVALID", eventId: envelope.eventId, actorId: identity.actorId }); } catch {}
          return clarify("INTERPRETATION_INVALID");
        }

        try { await audit.record({ kind: "INTERPRETATION_PROPOSED", eventId: envelope.eventId, actorId: identity.actorId }); }
        catch { return reject("AUDIT_UNAVAILABLE"); }

        return Object.freeze({
          outcome: proposal.confidence >= 0.75 && proposal.clarificationRequired !== true ? "proposal_ready" : "clarification_required",
          proposal: Object.freeze({
            summary: proposal.summary,
            entities: Array.isArray(proposal.entities) ? proposal.entities : [],
            clarificationRequired: proposal.clarificationRequired === true
          }),
          sideEffects: false
        });
      }

      let verified;
      try {
        verified = await protocolVerifier.verify(envelope, identity);
      } catch {
        return reject("STRUCTURED_EVENT_VERIFICATION_FAILED");
      }
      if (verified !== true) return reject("STRUCTURED_EVENT_UNVERIFIED");

      try {
        await audit.record({ kind: "STRUCTURED_EVENT_VERIFIED", eventId: envelope.eventId, actorId: identity.actorId, identityId: identity.identityId });
      } catch {
        return reject("AUDIT_UNAVAILABLE");
      }
      return Object.freeze({ outcome: "verified_event_received", sideEffects: false });
    }
  });
}
