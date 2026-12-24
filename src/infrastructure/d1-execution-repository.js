function valid(v,max=200){return typeof v==="string"&&v.trim().length>0&&v.length<=max;}
function changed(r){return r!==null&&typeof r==="object"&&r.success!==false&&r.meta?.changes===1;}
function stmt(db,sql,values){return db.prepare(sql).bind(...values);}

/** D1 persistence for the one Core-owned execution lifecycle. */
export function createD1ExecutionRepository(db){
 if(!db||typeof db.prepare!=="function"||typeof db.batch!=="function")throw new TypeError("A Cloudflare D1 database binding is required");
 return Object.freeze({
  async listReady({limit=25}={}){
   if(!Number.isSafeInteger(limit)||limit<1||limit>100)return [];
   return await db.prepare("SELECT x.intent_id,x.provider_ref,x.action_ref,g.capability_ref FROM execution_intents x JOIN approval_grants g ON g.approval_id=x.approval_id WHERE x.status='READY' ORDER BY x.created_at,x.intent_id LIMIT ?").bind(limit).all().then(r=>Array.isArray(r?.results)?r.results:[]);
  },
  async listExpiredDispatching({now,limit=25}={}){
   if(!valid(now)||!Number.isSafeInteger(limit)||limit<1||limit>100)return [];
   return await db.prepare("SELECT intent_id FROM execution_intents WHERE status='DISPATCHING' AND lease_expires_at<=? ORDER BY lease_expires_at,intent_id LIMIT ?").bind(now,limit).all().then(r=>Array.isArray(r?.results)?r.results:[]);
  },
  async recoverExpired({intentId,now,eventId}){
   if(!valid(intentId)||!valid(now)||!valid(eventId))return false;
   const intent=stmt(db,"UPDATE execution_intents SET status='UNKNOWN',lease_owner=NULL,lease_expires_at=NULL,updated_at=? WHERE intent_id=? AND status='DISPATCHING' AND lease_expires_at<=?",[now,intentId,now]);
   const task=stmt(db,"UPDATE tasks SET status='UNKNOWN',version=version+1,updated_at=?,last_event_id=? WHERE status='EXECUTING' AND EXISTS (SELECT 1 FROM execution_intents x WHERE x.intent_id=? AND x.status='UNKNOWN' AND x.updated_at=?)",[now,eventId,intentId,now]);
   const event=stmt(db,"INSERT INTO task_events (event_id,task_id,thread_id,actor_id,event_type,from_status,to_status,from_version,to_version,occurred_at) SELECT ?,t.task_id,t.thread_id,t.owner_actor_id,'TASK_EXECUTION_LEASE_EXPIRED','EXECUTING','UNKNOWN',t.version-1,t.version,? FROM tasks t WHERE t.last_event_id=? AND t.status='UNKNOWN'",[eventId,now,eventId]);
   const results=await db.batch([intent,task,event]);
   return Array.isArray(results)&&results.length===3&&results.every(changed);
  },
  async listUnknown({limit=25}={}){
   if(!Number.isSafeInteger(limit)||limit<1||limit>100)return [];
   return await db.prepare("SELECT x.intent_id,x.task_id,x.approval_id,x.provider_ref,x.action_ref,x.target_ref,x.payload_hash,x.idempotency_key,x.consent_id,x.consent_scope,x.consent_purpose_hash,x.consent_version,g.actor_id,g.identity_id FROM execution_intents x JOIN approval_grants g ON g.approval_id=x.approval_id WHERE x.status='UNKNOWN' ORDER BY x.updated_at,x.intent_id LIMIT ?").bind(limit).all().then(r=>Array.isArray(r?.results)?r.results:[]);
  },
  async resolveUnknown({intentId,outcome,now,eventId,completionEventId,evidence}){
   if(!valid(intentId)||!["VERIFIED","FAILED"].includes(outcome)||!valid(now)||!valid(eventId))return false;
   if(outcome==="VERIFIED"&&(!valid(completionEventId)||completionEventId===eventId||!evidence||!valid(evidence.evidenceId)||!valid(evidence.evidenceType)||!/^sha256:[a-f0-9]{64}$/i.test(evidence.evidenceHash||"")||!valid(evidence.evidenceRef)))return false;
   const intent=stmt(db,"UPDATE execution_intents SET status=?,updated_at=? WHERE intent_id=? AND status='UNKNOWN' AND lease_owner IS NULL",[outcome,now,intentId]);
   let statements;
   if(outcome==="VERIFIED"){
    const verifying=stmt(db,"UPDATE tasks SET status='VERIFYING',version=version+1,updated_at=?,last_event_id=? WHERE status='UNKNOWN' AND EXISTS (SELECT 1 FROM execution_intents x WHERE x.intent_id=? AND x.status='VERIFIED' AND x.updated_at=?)",[now,eventId,intentId,now]);
    const verifyEvent=stmt(db,"INSERT INTO task_events (event_id,task_id,thread_id,actor_id,event_type,from_status,to_status,from_version,to_version,occurred_at) SELECT ?,t.task_id,t.thread_id,t.owner_actor_id,'TASK_RECONCILIATION_VERIFIED','UNKNOWN','VERIFYING',t.version-1,t.version,? FROM tasks t WHERE t.last_event_id=? AND t.status='VERIFYING'",[eventId,now,eventId]);
    const succeeded=stmt(db,"UPDATE tasks SET status='SUCCEEDED',version=version+1,updated_at=?,last_event_id=? WHERE status='VERIFYING' AND last_event_id=?",[now,completionEventId,eventId]);
    const successEvent=stmt(db,"INSERT INTO task_events (event_id,task_id,thread_id,actor_id,event_type,from_status,to_status,from_version,to_version,occurred_at) SELECT ?,t.task_id,t.thread_id,t.owner_actor_id,'TASK_RECONCILIATION_SUCCEEDED','VERIFYING','SUCCEEDED',t.version-1,t.version,? FROM tasks t WHERE t.last_event_id=? AND t.status='SUCCEEDED'",[completionEventId,now,completionEventId]);
    const evidenceInsert=stmt(db,"INSERT INTO provider_evidence (evidence_id,intent_id,evidence_type,evidence_hash,evidence_ref,verified_at) SELECT ?,intent_id,?,?,?,? FROM execution_intents WHERE intent_id=? AND status='VERIFIED'",[evidence.evidenceId,evidence.evidenceType,evidence.evidenceHash,evidence.evidenceRef,now,intentId]);
    statements=[intent,verifying,verifyEvent,succeeded,successEvent,evidenceInsert];
   }else{
    const task=stmt(db,"UPDATE tasks SET status='FAILED',version=version+1,updated_at=?,last_event_id=? WHERE status='UNKNOWN' AND EXISTS (SELECT 1 FROM execution_intents x WHERE x.intent_id=? AND x.status='FAILED' AND x.updated_at=?)",[now,eventId,intentId,now]);
    const event=stmt(db,"INSERT INTO task_events (event_id,task_id,thread_id,actor_id,event_type,from_status,to_status,from_version,to_version,occurred_at) SELECT ?,t.task_id,t.thread_id,t.owner_actor_id,'TASK_RECONCILIATION_NOT_DELIVERED','UNKNOWN','FAILED',t.version-1,t.version,? FROM tasks t WHERE t.last_event_id=? AND t.status='FAILED'",[eventId,now,eventId]);
    statements=[intent,task,event];
   }
   const results=await db.batch(statements);
   return Array.isArray(results)&&results.length===statements.length&&results.every(changed);
  },
  async claim({intentId,workerId,now,leaseExpiresAt,eventId}){
   const nowMs=Date.parse(now),expiresMs=Date.parse(leaseExpiresAt);
   if(!valid(intentId)||!valid(workerId)||!valid(now)||!valid(leaseExpiresAt)||!valid(eventId)||!Number.isFinite(nowMs)||!Number.isFinite(expiresMs)||expiresMs<=nowMs)return null;
   const task=stmt(db,"UPDATE tasks SET status='EXECUTING',version=version+1,updated_at=?,last_event_id=? WHERE status='APPROVED' AND EXISTS (SELECT 1 FROM execution_intents x JOIN approval_grants g ON g.approval_id=x.approval_id JOIN consent_grants c ON c.consent_id=x.consent_id AND c.actor_id=g.actor_id AND c.scope=x.consent_scope AND c.purpose_hash=x.consent_purpose_hash AND c.version=x.consent_version WHERE x.intent_id=? AND x.task_id=tasks.task_id AND x.status='READY' AND g.actor_id=tasks.owner_actor_id AND tasks.version=g.task_version+1 AND g.consumed_at IS NOT NULL AND EXISTS (SELECT 1 FROM channel_identities ci WHERE ci.identity_id=g.identity_id AND ci.actor_id=g.actor_id AND ci.channel='whatsapp' AND ci.revoked_at IS NULL) AND c.revoked_at IS NULL AND (c.expires_at IS NULL OR c.expires_at>?))",[now,eventId,intentId,now]);
   const intent=stmt(db,"UPDATE execution_intents SET status='DISPATCHING',attempt_count=attempt_count+1,lease_owner=?,fencing_token=fencing_token+1,lease_expires_at=?,updated_at=? WHERE intent_id=? AND status='READY' AND EXISTS (SELECT 1 FROM tasks t WHERE t.task_id=execution_intents.task_id AND t.status='EXECUTING' AND t.last_event_id=?)",[workerId,leaseExpiresAt,now,intentId,eventId]);
   const event=stmt(db,"INSERT INTO task_events (event_id,task_id,thread_id,actor_id,event_type,from_status,to_status,from_version,to_version,occurred_at) SELECT ?,t.task_id,t.thread_id,t.owner_actor_id,'TASK_EXECUTION_CLAIMED','APPROVED','EXECUTING',t.version-1,t.version,? FROM tasks t WHERE t.last_event_id=? AND t.status='EXECUTING'",[eventId,now,eventId]);
   const results=await db.batch([task,intent,event]);
   if(!Array.isArray(results)||results.length!==3||!results.every(changed))return null;
   return await db.prepare("SELECT x.intent_id,x.task_id,x.approval_id,x.provider_ref,x.action_ref,x.target_ref,x.payload_hash,g.capability_ref,x.idempotency_key,x.action_snapshot_ciphertext,x.snapshot_hash,x.consent_id,x.consent_scope,x.consent_purpose_hash,x.consent_version,x.attempt_count,x.lease_owner,x.fencing_token,g.actor_id,g.identity_id,t.version AS task_version FROM execution_intents x JOIN approval_grants g ON g.approval_id=x.approval_id JOIN tasks t ON t.task_id=x.task_id WHERE x.intent_id=? AND x.status='DISPATCHING' AND x.lease_owner=? AND x.fencing_token=(SELECT fencing_token FROM execution_intents WHERE intent_id=?)").bind(intentId,workerId,intentId).first();
  },
  async finish({intentId,workerId,fencingToken,outcome,now,eventId,completionEventId,evidence}){
   if(!valid(intentId)||!valid(workerId)||!Number.isSafeInteger(fencingToken)||fencingToken<1||!["VERIFIED","UNKNOWN","FAILED"].includes(outcome)||!valid(now)||!valid(eventId))return false;
   if(outcome==="VERIFIED"&&(!valid(completionEventId)||completionEventId===eventId||!evidence||!valid(evidence.evidenceId)||!valid(evidence.evidenceType)||!/^sha256:[a-f0-9]{64}$/i.test(evidence.evidenceHash||"")||!valid(evidence.evidenceRef)))return false;
   const intent=stmt(db,"UPDATE execution_intents SET status=?,lease_owner=NULL,lease_expires_at=NULL,updated_at=? WHERE intent_id=? AND status='DISPATCHING' AND lease_owner=? AND fencing_token=?",[outcome,now,intentId,workerId,fencingToken]);
   let statements;
   if(outcome==="VERIFIED"){
    const verifying=stmt(db,"UPDATE tasks SET status='VERIFYING',version=version+1,updated_at=?,last_event_id=? WHERE status='EXECUTING' AND EXISTS (SELECT 1 FROM execution_intents x WHERE x.intent_id=? AND x.status='VERIFIED' AND x.updated_at=? AND x.lease_owner IS NULL AND x.fencing_token=?)",[now,eventId,intentId,now,fencingToken]);
    const verifyEvent=stmt(db,"INSERT INTO task_events (event_id,task_id,thread_id,actor_id,event_type,from_status,to_status,from_version,to_version,occurred_at) SELECT ?,t.task_id,t.thread_id,t.owner_actor_id,'TASK_EXECUTION_VERIFIED','EXECUTING','VERIFYING',t.version-1,t.version,? FROM tasks t WHERE t.last_event_id=? AND t.status='VERIFYING'",[eventId,now,eventId]);
    const succeeded=stmt(db,"UPDATE tasks SET status='SUCCEEDED',version=version+1,updated_at=?,last_event_id=? WHERE status='VERIFYING' AND last_event_id=?",[now,completionEventId,eventId]);
    const successEvent=stmt(db,"INSERT INTO task_events (event_id,task_id,thread_id,actor_id,event_type,from_status,to_status,from_version,to_version,occurred_at) SELECT ?,t.task_id,t.thread_id,t.owner_actor_id,'TASK_EXECUTION_SUCCEEDED','VERIFYING','SUCCEEDED',t.version-1,t.version,? FROM tasks t WHERE t.last_event_id=? AND t.status='SUCCEEDED'",[completionEventId,now,completionEventId]);
    const evidenceInsert=stmt(db,"INSERT INTO provider_evidence (evidence_id,intent_id,evidence_type,evidence_hash,evidence_ref,verified_at) SELECT ?,intent_id,?,?,?,? FROM execution_intents WHERE intent_id=? AND status='VERIFIED' AND fencing_token=?",[evidence.evidenceId,evidence.evidenceType,evidence.evidenceHash,evidence.evidenceRef,now,intentId,fencingToken]);
    statements=[intent,verifying,verifyEvent,succeeded,successEvent,evidenceInsert];
   }else{
    const nextTask=outcome==="UNKNOWN"?"UNKNOWN":"FAILED";
    const task=stmt(db,"UPDATE tasks SET status=?,version=version+1,updated_at=?,last_event_id=? WHERE status='EXECUTING' AND EXISTS (SELECT 1 FROM execution_intents x WHERE x.intent_id=? AND x.status=? AND x.updated_at=? AND x.lease_owner IS NULL AND x.fencing_token=?)",[nextTask,now,eventId,intentId,outcome,now,fencingToken]);
    const event=stmt(db,"INSERT INTO task_events (event_id,task_id,thread_id,actor_id,event_type,from_status,to_status,from_version,to_version,occurred_at) SELECT ?,t.task_id,t.thread_id,t.owner_actor_id,'TASK_EXECUTION_' || ?, 'EXECUTING',?,t.version-1,t.version,? FROM tasks t WHERE t.last_event_id=? AND t.status=?",[eventId,outcome,nextTask,now,eventId,nextTask]);
    statements=[intent,task,event];
   }
   const results=await db.batch(statements);
   return Array.isArray(results)&&results.length===statements.length&&results.every(changed);
  }
 });
}
