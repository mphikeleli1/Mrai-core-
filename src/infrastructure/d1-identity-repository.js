/**
 * D1 adapter for the Core identity lookup port.
 * The raw WhatsApp/channel subject is never stored or queried here; callers
 * provide only a server-derived HMAC-SHA256 subject hash.
 */
export function createD1IdentityRepository(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new TypeError("A Cloudflare D1 database binding is required");
  }

  return Object.freeze({
    async findIdentityById({ identityId }) {
      if (typeof identityId !== "string" || identityId.trim().length === 0) return null;
      return await db.prepare(
        "SELECT identity_id AS identityId, actor_id AS actorId, verified_at AS verifiedAt, revoked_at AS revokedAt " +
        "FROM channel_identities WHERE identity_id = ? LIMIT 1"
      ).bind(identityId).first();
    },

    async findActiveIdentityById({ identityId }) {
      if (typeof identityId !== "string" || identityId.trim().length === 0) return null;
      return await db.prepare(
        "SELECT identity_id AS identityId, actor_id AS actorId, verified_at AS verifiedAt, revoked_at AS revokedAt " +
        "FROM channel_identities WHERE identity_id = ? AND revoked_at IS NULL LIMIT 1"
      ).bind(identityId).first();
    },

    async findActiveIdentity({ channel, subjectHash }) {
      const statement = db.prepare(
        "SELECT identity_id AS identityId, actor_id AS actorId, verified_at AS verifiedAt, revoked_at AS revokedAt " +
        "FROM channel_identities WHERE channel = ? AND subject_hash = ? AND revoked_at IS NULL LIMIT 1"
      ).bind(channel, subjectHash);

      if (!statement || typeof statement.first !== "function") {
        throw new TypeError("D1 prepared statement must support first()");
      }
      return await statement.first();
    }
  });
}
