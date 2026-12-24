function changedExactlyOnce(result) {
  return result !== null && typeof result === "object" &&
    result.success !== false && result.meta !== null &&
    typeof result.meta === "object" && result.meta.changes === 1;
}

function valid(value, max = 200) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

/**
 * Durable provider-event deduplication.
 * Claim only after channel identity verification. The unique channel/provider
 * event key ensures webhook redelivery cannot be mistaken for a new event.
 */
export function createD1InboundEventRepository(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new TypeError("A Cloudflare D1 database binding is required");
  }

  return Object.freeze({
    async claim({ eventId, channel, providerEventId, actorId, identityId, eventType, receivedAt }) {
      if (!valid(eventId) || !valid(channel, 80) || !valid(providerEventId) ||
          !valid(actorId) || !valid(identityId) || !valid(eventType, 80) ||
          typeof receivedAt !== "string" || Number.isNaN(Date.parse(receivedAt))) {
        return Object.freeze({ outcome: "rejected", code: "INVALID_INBOUND_EVENT" });
      }

      const result = await db.prepare(
        "INSERT INTO inbound_events (event_id,channel,provider_event_id,actor_id,identity_id,event_type,received_at,status) " +
        "VALUES (?,?,?,?,?,?,?,'RECEIVED') ON CONFLICT(channel,provider_event_id) DO NOTHING"
      ).bind(eventId, channel, providerEventId, actorId, identityId, eventType, receivedAt).run();

      if (changedExactlyOnce(result)) return Object.freeze({ outcome: "claimed" });
      if (result?.success === false) throw new Error("D1 inbound event claim failed");
      if (result?.meta?.changes === 0) return Object.freeze({ outcome: "duplicate" });
      throw new Error("D1 inbound event claim outcome is ambiguous");
    },

    async markCompleted({ channel, providerEventId, outcomeCode, completedAt }) {
      if (!valid(channel, 80) || !valid(providerEventId) || !valid(outcomeCode, 120) ||
          typeof completedAt !== "string" || Number.isNaN(Date.parse(completedAt))) {
        return false;
      }

      const result = await db.prepare(
        "UPDATE inbound_events SET status='COMPLETED',outcome_code=?,completed_at=? " +
        "WHERE channel=? AND provider_event_id=? AND status IN ('RECEIVED','PROCESSING')"
      ).bind(outcomeCode, completedAt, channel, providerEventId).run();

      return changedExactlyOnce(result);
    }
  });
}
