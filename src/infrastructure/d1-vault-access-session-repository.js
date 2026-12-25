function changed(result){return result!==null&&typeof result==="object"&&result.success!==false&&result.meta?.changes===1;}
export function createD1VaultAccessSessionRepository(db){
 if(!db||typeof db.prepare!=="function")throw new TypeError("A Cloudflare D1 database binding is required");
 return Object.freeze({
  async create({sessionId,identityId,tokenHash,deviceHash,createdAt,expiresAt}){
   const result=await db.prepare("INSERT INTO identity_vault_sessions(session_id,identity_id,actor_id,token_hash,device_hash,created_at,expires_at,revoked_at,last_event_id) SELECT ?,ci.identity_id,ci.actor_id,?,?,?, ?,NULL,'VAULT_SESSION_CREATED' FROM channel_identities ci JOIN identity_credentials ic ON ic.identity_id=ci.identity_id WHERE ci.identity_id=? AND ci.revoked_at IS NULL AND ic.status='ACTIVE'").bind(sessionId,tokenHash,deviceHash,createdAt,expiresAt,identityId).run();
   if(!changed(result))return{ok:false};
   const row=await db.prepare("SELECT actor_id AS actorId FROM identity_vault_sessions WHERE session_id=?").bind(sessionId).first();
   return row?.actorId?{ok:true,actorId:row.actorId}:{ok:false};
  },
  async findByTokenHash({tokenHash}){
   return await db.prepare("SELECT s.session_id AS sessionId,s.actor_id AS actorId,s.expires_at AS expiresAt,s.revoked_at AS revokedAt FROM identity_vault_sessions s JOIN channel_identities ci ON ci.identity_id=s.identity_id JOIN identity_credentials ic ON ic.identity_id=s.identity_id WHERE s.token_hash=? AND ci.revoked_at IS NULL AND ic.status='ACTIVE' LIMIT 1").bind(tokenHash).first();
  },
  async revoke({actorId,sessionId,eventId,revokedAt}){
   const result=await db.prepare("UPDATE identity_vault_sessions SET revoked_at=?,last_event_id=? WHERE actor_id=? AND session_id=? AND revoked_at IS NULL").bind(revokedAt,eventId,actorId,sessionId).run();
   return changed(result);
  },
  async revokeDevice({identityId,deviceHash,eventId,revokedAt}){
   const result=await db.prepare("UPDATE identity_vault_sessions SET revoked_at=?,last_event_id=? WHERE identity_id=? AND device_hash=? AND revoked_at IS NULL").bind(revokedAt,eventId,identityId,deviceHash).run();
   return Number.isSafeInteger(result?.meta?.changes)?result.meta.changes:0;
  }
 });
}
