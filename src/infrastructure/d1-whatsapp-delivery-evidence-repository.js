function valid(value, max = 200) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}
function validTime(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}
function statement(db, sql, values) {
  return db.prepare(sql).bind(...values);
}

/** Stores only verified, minimal provider status evidence; never raw webhooks. */
export function createD1WhatsAppDeliveryEvidenceRepository(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new TypeError("A Cloudflare D1 database binding is required");
  }
  return Object.freeze({
    async record({ evidenceId, idempotencyKey, providerAccountId, providerMessageId, status, providerTimestamp, receivedAt, evidenceHash }) {
      if (!valid(evidenceId) || !valid(idempotencyKey, 512) || !valid(providerAccountId, 200) || !valid(providerMessageId, 200) ||
          !["sent", "delivered", "read", "failed"].includes(status) ||
          !validTime(providerTimestamp) || !validTime(receivedAt) || !valid(evidenceHash, 256)) {
        return Object.freeze({ outcome: "rejected", code: "INVALID_DELIVERY_EVIDENCE" });
      }
      const known = await statement(db,
        "SELECT idempotency_key FROM outbound_messages WHERE idempotency_key=?",
        [idempotencyKey]
      ).first();
      if (!known) return Object.freeze({ outcome: "unmatched" });

      const result = await statement(db,
        "INSERT INTO outbound_delivery_evidence (evidence_id,idempotency_key,provider_account_id,provider_message_id,status,provider_timestamp,received_at,evidence_hash) " +
        "VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(idempotency_key,provider_account_id,provider_message_id,status,provider_timestamp) DO NOTHING",
        [evidenceId, idempotencyKey, providerAccountId, providerMessageId, status, providerTimestamp, receivedAt, evidenceHash]
      ).run();
      if (result?.success === false || ![0, 1].includes(result?.meta?.changes)) {
        throw new Error("D1 delivery evidence write failed or was ambiguous");
      }
      const stored = await statement(db,
        "SELECT evidence_hash FROM outbound_delivery_evidence " +
        "WHERE idempotency_key=? AND provider_account_id=? AND provider_message_id=? AND status=? AND provider_timestamp=?",
        [idempotencyKey, providerAccountId, providerMessageId, status, providerTimestamp]
      ).first();
      if (!stored || stored.evidence_hash !== evidenceHash) {
        return Object.freeze({ outcome: "rejected", code: "DELIVERY_EVIDENCE_CONFLICT" });
      }
      return Object.freeze({ outcome: result.meta.changes === 1 ? "recorded" : "duplicate" });
    },

    async findByIdempotencyKey({ idempotencyKey, providerAccountId }) {
      if (!valid(idempotencyKey, 512) || !valid(providerAccountId, 200)) return [];
      const result = await statement(db,
        "SELECT provider_message_id,status,provider_timestamp,evidence_hash " +
        "FROM outbound_delivery_evidence WHERE idempotency_key=? AND provider_account_id=? ORDER BY provider_timestamp",
        [idempotencyKey, providerAccountId]
      ).all();
      if (result?.success === false || !Array.isArray(result?.results)) {
        throw new Error("D1 delivery evidence lookup failed or was ambiguous");
      }
      return result.results;
    }
  });
}
