function changed(result){return result!==null&&typeof result==="object"&&result.success!==false&&result.meta?.changes===1;}
function stmt(db,sql,values){return db.prepare(sql).bind(...values);}

/** D1 persistence for identity enrolment and PIN lifecycle; only Argon2id hashes are stored. */
export function createD1IdentityAccountRepository(db){
 if(!db||typeof db.prepare!=="function"||typeof db.batch!=="function")throw new TypeError("A Cloudflare D1 database binding is required");
 return Object.freeze({
  async createPendingIdentity({actorId,identityId,channel,subjectHash,verifiedAt,eventId}){
   const results=await db.batch([
    stmt(db,"INSERT INTO actors(actor_id,created_at) VALUES(?,?)",[actorId,verifiedAt]),
    stmt(db,"INSERT INTO channel_identities(identity_id,actor_id,channel,subject_hash,verified_at,revoked_at) VALUES(?,?,?,?,?,NULL)",[identityId,actorId,channel,subjectHash,verifiedAt]),
    stmt(db,"INSERT INTO identity_credentials(identity_id,status,pin_hash,failed_attempts,locked_until,version,last_event_id,updated_at) VALUES(?,'PENDING_PIN',NULL,0,NULL,0,?,?)",[identityId,eventId,verifiedAt]),
    stmt(db,"INSERT INTO identity_security_events(event_id,identity_id,event_type,challenge_id,occurred_at) SELECT ?,?,'IDENTITY_ENROLLED',NULL,? WHERE EXISTS(SELECT 1 FROM identity_credentials WHERE identity_id=? AND last_event_id=?)",[eventId,identityId,verifiedAt,identityId,eventId])
   ]);
   return Array.isArray(results)&&results.length===4&&results.every(changed);
  },
  async getCredential({identityId}){
   return await db.prepare("SELECT identity_id AS identityId,status,pin_hash AS pinHash,failed_attempts AS failedAttempts,locked_until AS lockedUntil,version,last_event_id AS lastEventId FROM identity_credentials WHERE identity_id=? LIMIT 1").bind(identityId).first();
  },
  async setPin({identityId,pinHash,expectedVersion,eventId,challengeId,now}){
   const results=await db.batch([
    stmt(db,"UPDATE identity_credentials SET status='ACTIVE',pin_hash=?,failed_attempts=0,locked_until=NULL,version=version+1,last_event_id=?,updated_at=? WHERE identity_id=? AND status='PENDING_PIN' AND version=? AND last_event_id<>?",[pinHash,eventId,now,identityId,expectedVersion,eventId]),
    stmt(db,"INSERT INTO identity_security_events(event_id,identity_id,event_type,challenge_id,occurred_at) SELECT ?,?,'PIN_CONFIGURED',?,? FROM identity_credentials WHERE identity_id=? AND last_event_id=?",[eventId,identityId,challengeId,now,identityId,eventId])
   ]);
   return Array.isArray(results)&&results.length===2&&results.every(changed);
  },
  async recordPinFailure({identityId,eventId,challengeId,now}){
   const results=await db.batch([
    stmt(db,"UPDATE identity_credentials SET failed_attempts=CASE WHEN locked_until IS NOT NULL AND locked_until<=? THEN 1 ELSE failed_attempts+1 END,locked_until=CASE WHEN (CASE WHEN locked_until IS NOT NULL AND locked_until<=? THEN 1 ELSE failed_attempts+1 END)>=5 THEN datetime(?,'+15 minutes') ELSE NULL END,last_event_id=?,updated_at=? WHERE identity_id=? AND status='ACTIVE' AND last_event_id<>? AND (locked_until IS NULL OR locked_until<=?)",[now,now,now,eventId,now,identityId,eventId,now]),
    stmt(db,"INSERT INTO identity_security_events(event_id,identity_id,event_type,challenge_id,occurred_at) SELECT ?,?,'PIN_FAILED',?,? FROM identity_credentials WHERE identity_id=? AND last_event_id=?",[eventId,identityId,challengeId,now,identityId,eventId])
   ]);
   const state=await this.getCredential({identityId});
   if(Array.isArray(results)&&results.length===2&&results.every(changed)&&state&&Number.isSafeInteger(state.failedAttempts)){
    return Object.freeze({recorded:true,failedAttempts:state.failedAttempts,lockedUntil:state.lockedUntil??null});
   }
   if(state&&typeof state.lockedUntil==="string"&&Date.parse(state.lockedUntil)>Date.parse(now))return Object.freeze({recorded:false,locked:true,lockedUntil:state.lockedUntil});
   return false;
  },
  async clearPinFailures({identityId,eventId,challengeId,now}){
   const results=await db.batch([
    stmt(db,"UPDATE identity_credentials SET failed_attempts=0,locked_until=NULL,last_event_id=?,updated_at=? WHERE identity_id=? AND status='ACTIVE' AND last_event_id<>?",[eventId,now,identityId,eventId]),
    stmt(db,"INSERT INTO identity_security_events(event_id,identity_id,event_type,challenge_id,occurred_at) SELECT ?,?,'PIN_VERIFIED',?,? FROM identity_credentials WHERE identity_id=? AND last_event_id=?",[eventId,identityId,challengeId,now,identityId,eventId])
   ]);
   return Array.isArray(results)&&results.length===2&&results.every(changed);
  },
  async recoverPin({identityId,pinHash,eventId,challengeId,now}){
   const results=await db.batch([
    stmt(db,"UPDATE identity_credentials SET status='ACTIVE',pin_hash=?,failed_attempts=0,locked_until=NULL,version=version+1,last_event_id=?,updated_at=? WHERE identity_id=? AND status='ACTIVE' AND last_event_id<>?",[pinHash,eventId,now,identityId,eventId]),
    stmt(db,"INSERT INTO identity_security_events(event_id,identity_id,event_type,challenge_id,occurred_at) SELECT ?,?,'PIN_RECOVERED',?,? FROM identity_credentials WHERE identity_id=? AND last_event_id=?",[eventId,identityId,challengeId,now,identityId,eventId])
   ]);
   return Array.isArray(results)&&results.length===2&&results.every(changed);
  }
 });
}
