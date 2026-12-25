function valid(value){return typeof value==="string"&&value.trim().length>0;}
const HASH=/^sha256:[a-f0-9]{64}$/i;
export function createD1ConsentRepository(db){
 if(!db||typeof db.prepare!=="function")throw new TypeError("A Cloudflare D1 database binding is required");
 return Object.freeze({
  async hasActiveGrant({actorId,scope,now}){if(!valid(actorId)||!valid(scope)||!valid(now))return false;const row=await db.prepare("SELECT consent_id FROM consent_grants WHERE actor_id=? AND scope=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?) ORDER BY granted_at DESC LIMIT 1").bind(actorId,scope,now).first();return Boolean(row?.consent_id);},
  async getActiveGrant({actorId,consentId,scope,purposeHash,now}){if(!valid(actorId)||!valid(consentId)||!valid(scope)||!HASH.test(purposeHash||"")||!valid(now))return null;const row=await db.prepare("SELECT consent_id,actor_id,scope,purpose_hash,version,granted_at,expires_at FROM consent_grants WHERE consent_id=? AND actor_id=? AND scope=? AND purpose_hash=? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?) LIMIT 1").bind(consentId,actorId,scope,purposeHash,now).first();return row?{consentId:row.consent_id,actorId:row.actor_id,scope:row.scope,purposeHash:row.purpose_hash,version:row.version,grantedAt:row.granted_at,expiresAt:row.expires_at??null}:null;},
  async getActiveGrantForTask({actorId,taskId,identityId=null,consentId=null,scope,purposeHash,now}){
   if(![actorId,taskId,scope,now].every(valid)||(identityId!==null&&!valid(identityId))||(consentId!==null&&!valid(consentId))||!HASH.test(purposeHash||""))return null;
   const exact=valid(consentId), identityBound=valid(identityId);
   const sql="SELECT g.consent_id,g.actor_id,g.scope,g.purpose_hash,g.version,g.granted_at,g.expires_at,r.identity_id,r.task_id FROM consent_grants g JOIN consent_requests r ON r.request_id=substr(g.consent_id,9) WHERE "+(exact?"g.consent_id=? AND ":"")+(identityBound?"r.identity_id=? AND ":"")+"r.actor_id=? AND r.task_id=? AND r.scope=? AND r.purpose_hash=? AND r.status='GRANTED' AND g.actor_id=? AND g.scope=? AND g.purpose_hash=? AND g.revoked_at IS NULL AND (g.expires_at IS NULL OR g.expires_at>?) ORDER BY g.granted_at DESC LIMIT 1";
   const params=[...(exact?[consentId]:[]),...(identityBound?[identityId]:[]),actorId,taskId,scope,purposeHash,actorId,scope,purposeHash,now];
   const row=await db.prepare(sql).bind(...params).first();
   return row?{consentId:row.consent_id,actorId:row.actor_id,identityId:row.identity_id,taskId:row.task_id,scope:row.scope,purposeHash:row.purpose_hash,version:row.version,grantedAt:row.granted_at,expiresAt:row.expires_at??null}:null;
  },
  async getPendingRequest(v){if(![v.actorId,v.identityId,v.taskId,v.scope,v.now].every(valid)||!HASH.test(v.purposeHash||""))return null;const row=await db.prepare("SELECT request_id,expires_at FROM consent_requests WHERE actor_id=? AND identity_id=? AND task_id=? AND scope=? AND purpose_hash=? AND status='PENDING' AND expires_at>? ORDER BY created_at DESC LIMIT 1").bind(v.actorId,v.identityId,v.taskId,v.scope,v.purposeHash,v.now).first();return row?{requestId:row.request_id,expiresAt:row.expires_at}:null;},
  async createRequest(v){
   if(!valid(v.requestId)||!valid(v.actorId)||!valid(v.identityId)||!valid(v.taskId)||!valid(v.scope)||!HASH.test(v.purposeHash||"")||!valid(v.createdAt)||!valid(v.expiresAt)||!valid(v.eventId))return false;
   const sql="INSERT INTO consent_requests(request_id,actor_id,identity_id,task_id,scope,purpose_hash,created_at,expires_at,created_event_id,status) SELECT ?,?,?,?,?,?,?,?,?, 'PENDING' WHERE NOT EXISTS (SELECT 1 FROM consent_requests WHERE actor_id=? AND identity_id=? AND task_id=? AND scope=? AND purpose_hash=? AND status='PENDING' AND expires_at>?) ON CONFLICT(request_id) DO NOTHING";
   const r=await db.prepare(sql).bind(v.requestId,v.actorId,v.identityId,v.taskId,v.scope,v.purposeHash,v.createdAt,v.expiresAt,v.eventId,v.actorId,v.identityId,v.taskId,v.scope,v.purposeHash,v.createdAt).run();
   return (r?.meta?.changes??0)===1;
  },
  async consumeRequest(v){
   if(!valid(v.requestId)||!valid(v.actorId)||!valid(v.identityId)||!["GRANTED","DENIED"].includes(v.decision)||!valid(v.eventId)||!valid(v.decidedAt))return {outcome:"rejected",code:"CONSENT_DECISION_INVALID"};
   const existing=await db.prepare("SELECT request_id,actor_id,identity_id,task_id,scope,purpose_hash,status,decision_event_id,expires_at FROM consent_requests WHERE request_id=? AND actor_id=? AND identity_id=? LIMIT 1").bind(v.requestId,v.actorId,v.identityId).first();
   if(existing?.status===v.decision&&existing.decision_event_id===v.eventId){
    if(v.decision==="DENIED")return {outcome:"denied",taskId:existing.task_id};
    const grant=await db.prepare("SELECT consent_id FROM consent_grants WHERE consent_id=? AND actor_id=? AND scope=? AND purpose_hash=? AND revoked_at IS NULL").bind("consent:"+v.requestId,v.actorId,existing.scope,existing.purpose_hash).first();
    return grant?{outcome:"granted",consentId:grant.consent_id,taskId:existing.task_id,scope:existing.scope,purposeHash:existing.purpose_hash}:{outcome:"unavailable",code:"CONSENT_GRANT_RECOVERY_UNAVAILABLE"};
   }
   const update=db.prepare("UPDATE consent_requests SET status=?,decision_event_id=?,decided_at=? WHERE request_id=? AND actor_id=? AND identity_id=? AND status='PENDING' AND expires_at>? RETURNING request_id,actor_id,task_id,scope,purpose_hash,expires_at").bind(v.decision,v.eventId,v.decidedAt,v.requestId,v.actorId,v.identityId,v.decidedAt);
   if(v.decision==="DENIED"){const rows=await update.all();return rows?.results?.length?{outcome:"denied",taskId:rows.results[0].task_id}:{outcome:"rejected",code:"CONSENT_REQUEST_NOT_ACTIVE"};}
   if(typeof db.batch!=="function")return {outcome:"unavailable",code:"CONSENT_ATOMIC_BATCH_UNAVAILABLE"};
   const insert=db.prepare("INSERT INTO consent_grants(consent_id,actor_id,scope,purpose_hash,granted_at,expires_at,version) SELECT ?,actor_id,scope,purpose_hash,?,expires_at,1 FROM consent_requests WHERE request_id=? AND actor_id=? AND identity_id=? AND status='GRANTED' AND decision_event_id=? ON CONFLICT(consent_id) DO NOTHING").bind("consent:"+v.requestId,v.decidedAt,v.requestId,v.actorId,v.identityId,v.eventId);
   const results=await db.batch([update,insert]);
   if(!Array.isArray(results)||results.length!==2||results.some(result=>result?.success===false))return {outcome:"unavailable",code:"CONSENT_ATOMIC_BATCH_UNAVAILABLE"};
   const row=await db.prepare("SELECT task_id,scope,purpose_hash,status,decision_event_id FROM consent_requests WHERE request_id=? AND actor_id=? AND identity_id=? LIMIT 1").bind(v.requestId,v.actorId,v.identityId).first();
   const grant=await db.prepare("SELECT consent_id FROM consent_grants WHERE consent_id=? AND actor_id=? AND scope=? AND purpose_hash=? AND revoked_at IS NULL").bind("consent:"+v.requestId,v.actorId,row?.scope??"",row?.purpose_hash??"").first();
   if(row?.status!=="GRANTED"||row.decision_event_id!==v.eventId||!grant)return {outcome:"rejected",code:"CONSENT_REQUEST_NOT_ACTIVE"};
   return {outcome:"granted",consentId:grant.consent_id,taskId:row.task_id,scope:row.scope,purposeHash:row.purpose_hash};
  }
 });
}
