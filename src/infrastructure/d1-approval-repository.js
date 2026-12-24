function valid(v,max=200){return typeof v==="string"&&v.trim().length>0&&v.length<=max;}
function changed(result){return result!==null&&typeof result==="object"&&result.success!==false&&result.meta?.changes===1;}
function statement(db,sql,values){return db.prepare(sql).bind(...values);}

/** Owner-, task-, action- and provider-bound approval persistence. */
export function createD1ApprovalRepository(db){
 if(!db||typeof db.prepare!=="function"||typeof db.batch!=="function")throw new TypeError("A Cloudflare D1 database binding is required");
 return Object.freeze({
  async issue(grant){
   if(!grant||!valid(grant.approvalId)||!valid(grant.actorId)||!valid(grant.identityId)||!valid(grant.taskId)||!Number.isSafeInteger(grant.taskVersion)||grant.taskVersion<0||!valid(grant.capabilityRef)||!valid(grant.actionRef)||!valid(grant.providerRef)||!valid(grant.targetRef)||!/^sha256:[a-f0-9]{64}$/i.test(grant.payloadHash||"")||!/^sha256:[a-f0-9]{64}$/i.test(grant.nonceHash||"")||!["button","list"].includes(grant.selectionKind)||!valid(grant.issuedAt)||!valid(grant.expiresAt)||Date.parse(grant.expiresAt)<=Date.parse(grant.issuedAt))return false;
   const result=await statement(db,"INSERT INTO approval_grants (approval_id,actor_id,identity_id,task_id,task_version,capability_ref,action_ref,provider_ref,target_ref,payload_hash,nonce_hash,selection_kind,stanza_id,issued_at,expires_at,consumed_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL FROM tasks t JOIN channel_identities i ON i.identity_id=? AND i.actor_id=t.owner_actor_id WHERE t.task_id=? AND t.owner_actor_id=? AND t.version=? AND t.status='AWAITING_APPROVAL' AND t.capability_ref=? AND i.channel='whatsapp' AND i.revoked_at IS NULL",[grant.approvalId,grant.actorId,grant.identityId,grant.taskId,grant.taskVersion,grant.capabilityRef,grant.actionRef,grant.providerRef,grant.targetRef,grant.payloadHash,grant.nonceHash,grant.selectionKind,grant.stanzaId??null,grant.issuedAt,grant.expiresAt,grant.identityId,grant.taskId,grant.actorId,grant.taskVersion,grant.capabilityRef]).run();
   return changed(result);
  },
  async bindStanza({approvalId,actorId,identityId,stanzaId,now}){
   if(!valid(approvalId)||!valid(actorId)||!valid(identityId)||!valid(stanzaId)||!valid(now))return false;
   const result=await statement(db,"UPDATE approval_grants SET stanza_id=? WHERE approval_id=? AND actor_id=? AND identity_id=? AND stanza_id IS NULL AND consumed_at IS NULL AND expires_at>? AND EXISTS (SELECT 1 FROM tasks WHERE task_id=approval_grants.task_id AND owner_actor_id=? AND version=approval_grants.task_version AND status='AWAITING_APPROVAL') AND EXISTS (SELECT 1 FROM channel_identities WHERE identity_id=? AND actor_id=? AND channel='whatsapp' AND revoked_at IS NULL)",[stanzaId,approvalId,actorId,identityId,now,actorId,identityId,actorId]).run();
   return changed(result);
  },
  async consumeAndApprove({actorId,identityId,selectionKind,selectionHash,stanzaId,now,eventId,inboundEventId}){
   if(!valid(actorId)||!valid(identityId)||!["button","list"].includes(selectionKind)||!/^sha256:[a-f0-9]{64}$/i.test(selectionHash||"")||!valid(stanzaId)||!valid(now)||!valid(eventId)||!valid(inboundEventId))return false;
   const prior=await statement(db,"SELECT consumed_event_id FROM approval_grants WHERE actor_id=? AND identity_id=? AND selection_kind=? AND nonce_hash=? AND stanza_id=?",[actorId,identityId,selectionKind,selectionHash,stanzaId]).first();
   if(prior?.consumed_event_id)return prior.consumed_event_id===inboundEventId;
   const match="approval_grants g WHERE g.actor_id=? AND g.identity_id=? AND g.selection_kind=? AND g.nonce_hash=? AND g.stanza_id=? AND g.consumed_at IS NULL AND g.expires_at>?";
   const updateTask=statement(db,"UPDATE tasks SET status='APPROVED',version=version+1,updated_at=?,last_event_id=? WHERE owner_actor_id=? AND status='AWAITING_APPROVAL' AND EXISTS (SELECT 1 FROM "+match+" AND g.task_id=tasks.task_id AND g.task_version=tasks.version AND g.capability_ref=tasks.capability_ref) AND EXISTS (SELECT 1 FROM channel_identities ci WHERE ci.identity_id=? AND ci.actor_id=? AND ci.channel='whatsapp' AND ci.revoked_at IS NULL) AND EXISTS (SELECT 1 FROM request_threads rt WHERE rt.thread_id=tasks.thread_id AND rt.owner_actor_id=tasks.owner_actor_id AND rt.status='OPEN')",[now,eventId,actorId,actorId,identityId,selectionKind,selectionHash,stanzaId,now,identityId,actorId]);
   const consume=statement(db,"UPDATE approval_grants SET consumed_at=?,consumed_event_id=? WHERE actor_id=? AND identity_id=? AND selection_kind=? AND nonce_hash=? AND stanza_id=? AND consumed_at IS NULL AND expires_at>? AND EXISTS (SELECT 1 FROM tasks WHERE task_id=approval_grants.task_id AND owner_actor_id=? AND status='APPROVED' AND version=approval_grants.task_version+1 AND last_event_id=?)",[now,inboundEventId,actorId,identityId,selectionKind,selectionHash,stanzaId,now,actorId,eventId]);
   const event=statement(db,"INSERT INTO task_events (event_id,task_id,thread_id,actor_id,event_type,from_status,to_status,from_version,to_version,occurred_at) SELECT ?,task_id,thread_id,owner_actor_id,'TASK_APPROVED_BY_SELECTION','AWAITING_APPROVAL','APPROVED',version-1,version,? FROM tasks WHERE last_event_id=? AND status='APPROVED'",[eventId,now,eventId]);
   const thread=statement(db,"UPDATE request_threads SET version=version+1,updated_at=?,last_event_id=? WHERE owner_actor_id=? AND status='OPEN' AND EXISTS (SELECT 1 FROM tasks WHERE last_event_id=? AND thread_id=request_threads.thread_id AND owner_actor_id=request_threads.owner_actor_id AND status='APPROVED')",[now,eventId,actorId,eventId]);
   // Approval creates one immutable, idempotent execution intent in the same
   // D1 batch. This prepares work; it does not call a provider or claim success.
   const execution=statement(db,"INSERT INTO execution_intents (intent_id,task_id,approval_id,provider_ref,action_ref,target_ref,payload_hash,idempotency_key,status,created_at,updated_at) SELECT ?,g.task_id,g.approval_id,g.provider_ref,g.action_ref,g.target_ref,g.payload_hash,g.approval_id,'PREPARED',?,? FROM approval_grants g JOIN tasks t ON t.task_id=g.task_id AND t.owner_actor_id=g.actor_id WHERE g.actor_id=? AND g.identity_id=? AND g.selection_kind=? AND g.nonce_hash=? AND g.stanza_id=? AND g.consumed_event_id=? AND t.status='APPROVED' AND t.last_event_id=? AND NOT EXISTS (SELECT 1 FROM execution_intents x WHERE x.approval_id=g.approval_id)",[eventId+":execution",now,now,actorId,identityId,selectionKind,selectionHash,stanzaId,inboundEventId,eventId]);
   const results=await db.batch([updateTask,consume,event,thread,execution]);
   return Array.isArray(results)&&results.length===5&&results.every(changed);
  }
 });
}
