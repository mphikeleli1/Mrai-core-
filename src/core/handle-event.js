const FREE_FORM_TYPES = new Set(["text", "voice_transcript"]);
const STRUCTURED_TYPES = new Set(["button", "list", "flow", "payment_callback", "delivery_callback"]);

function reject(code) {
  return Object.freeze({ outcome: "rejected", code, sideEffects: false });
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function validateEnvelope(envelope) {
  if (!isRecord(envelope)) return "INVALID_ENVELOPE";
  if (typeof envelope.eventId !== "string" || envelope.eventId.length < 1 || envelope.eventId.length > 200) return "INVALID_EVENT_ID";
  if (typeof envelope.eventType !== "string") return "INVALID_EVENT_TYPE";
  if (!isRecord(envelope.identity) || typeof envelope.identity.actorId !== "string" || envelope.identity.actorId.length === 0) return "UNAUTHENTICATED_ACTOR";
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

/**
 * The sole ingress into the mrAI task Core.
 * This first vertical slice deliberately has no execution port: interpretation
 * can only result in a clarification or a non-authoritative proposal.
 */
export function createCore({ interpreter, protocolVerifier, audit }) {
  if (!interpreter || typeof interpreter.interpret !== "function") throw new TypeError("interpreter.interpret is required");
  if (!protocolVerifier || typeof protocolVerifier.verify !== "function") throw new TypeError("protocolVerifier.verify is required");
  if (!audit || typeof audit.record !== "function") throw new TypeError("audit.record is required");

  return Object.freeze({
    async handle(envelope) {
      const invalid = validateEnvelope(envelope);
      if (invalid) return reject(invalid);

      await audit.record({
        kind: "INGRESS_ACCEPTED",
        eventId: envelope.eventId,
        actorId: envelope.identity.actorId,
        eventType: envelope.eventType
      });

      if (FREE_FORM_TYPES.has(envelope.eventType)) {
        let proposal;
        try {
          proposal = await interpreter.interpret({
            actorId: envelope.identity.actorId,
            modality: envelope.eventType,
            content: envelope.content
          });
        } catch {
          await audit.record({ kind: "INTERPRETATION_FAILED", eventId: envelope.eventId, actorId: envelope.identity.actorId });
          return Object.freeze({ outcome: "clarification_required", code: "INTERPRETATION_UNAVAILABLE", sideEffects: false });
        }

        if (!isRecord(proposal) || typeof proposal.summary !== "string" || typeof proposal.confidence !== "number" || !Number.isFinite(proposal.confidence)) {
          await audit.record({ kind: "INTERPRETATION_INVALID", eventId: envelope.eventId, actorId: envelope.identity.actorId });
          return Object.freeze({ outcome: "clarification_required", code: "INTERPRETATION_INVALID", sideEffects: false });
        }

        await audit.record({ kind: "INTERPRETATION_PROPOSED", eventId: envelope.eventId, actorId: envelope.identity.actorId });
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
        verified = await protocolVerifier.verify(envelope);
      } catch {
        return reject("STRUCTURED_EVENT_VERIFICATION_FAILED");
      }
      if (verified !== true) return reject("STRUCTURED_EVENT_UNVERIFIED");

      // Structured events are verified here but cannot yet cause an action.
      // Approval/execution handlers will be introduced only with their full
      // actor/task/hash/version/expiry contracts and atomic persistence.
      await audit.record({ kind: "STRUCTURED_EVENT_VERIFIED", eventId: envelope.eventId, actorId: envelope.identity.actorId });
      return Object.freeze({ outcome: "verified_event_received", sideEffects: false });
    }
  });
}
