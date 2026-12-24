function valid(v,max=200){return typeof v==="string"&&v.trim().length>0&&v.length<=max;}
function record(v){return v!==null&&typeof v==="object"&&!Array.isArray(v);}
function reject(code){return Object.freeze({outcome:"rejected",code,attempted:0});}

/**
 * The single deterministic Core executor. It accepts no natural-language
 * authority, only persisted READY intents created by exact approval.
 */
export function createExecutionService({repository,consentRepository,artifactSealer,capabilityRegistry,adapters={},clock,idGenerator}){
 if(!repository||typeof repository.listReady!=="function"||typeof repository.claim!=="function"||typeof repository.finish!=="function"||typeof repository.listExpiredDispatching!=="function"||typeof repository.recoverExpired!=="function"||typeof repository.listUnknown!=="function"||typeof repository.resolveUnknown!=="function")throw new TypeError("Execution repository ports are required");
 if(!consentRepository||typeof consentRepository.getActiveGrant!=="function")throw new TypeError("Exact consent repository is required");
 if(!artifactSealer||typeof artifactSealer.open!=="function")throw new TypeError("Artifact opener is required");
 if(!capabilityRegistry||typeof capabilityRegistry.isExecutableAction!=="function")throw new TypeError("Verified capability provider registry is required");
 if(!record(adapters)||!clock||typeof clock.now!=="function"||!idGenerator||typeof idGenerator.next!=="function")throw new TypeError("Execution adapters, clock and ID generator are required");
 const adapterMap=new Map();
 for(const [ref,adapter] of Object.entries(adapters)){
  if(!valid(ref)||!adapter||typeof adapter.execute!=="function")throw new TypeError("Each execution adapter needs a stable provider ref and execute method");
  adapterMap.set(ref,adapter);
 }
 return Object.freeze({
  configuredProviders(){return Object.freeze([...adapterMap.keys()].sort());},
  async recoverExpiredBatch({limit=25}={}){
   if(!Number.isSafeInteger(limit)||limit<1||limit>100)return reject("INVALID_EXECUTION_RECOVERY_BATCH");
   const now=clock.now();let expired;try{expired=await repository.listExpiredDispatching({now,limit});}catch{return reject("EXECUTION_RECOVERY_QUEUE_UNAVAILABLE");}
   if(!Array.isArray(expired))return reject("EXECUTION_RECOVERY_QUEUE_INVALID");
   const counts={checked:0,recovered:0,leaseLost:0};
   for(const item of expired){if(!item||!valid(item.intent_id))continue;let eventId;try{eventId=idGenerator.next({kind:"execution_lease_expired",intentId:item.intent_id});}catch{continue;}counts.checked++;let saved=false;try{saved=await repository.recoverExpired({intentId:item.intent_id,now:clock.now(),eventId});}catch{}if(saved)counts.recovered++;else counts.leaseLost++;}
   return Object.freeze({outcome:"processed",...counts});
  },
  async reconcileUnknownBatch({limit=25}={}){
   if(!Number.isSafeInteger(limit)||limit<1||limit>100)return reject("INVALID_EXECUTION_RECONCILIATION_BATCH");
   let unknown;try{unknown=await repository.listUnknown({limit});}catch{return reject("EXECUTION_RECONCILIATION_QUEUE_UNAVAILABLE");}
   if(!Array.isArray(unknown))return reject("EXECUTION_RECONCILIATION_QUEUE_INVALID");
   const counts={checked:0,verified:0,confirmedNotDelivered:0,inconclusive:0,notConfigured:0,consentBlocked:0,leaseLost:0};
   for(const item of unknown){
    if(!item||!valid(item.intent_id)||!valid(item.provider_ref))continue;
    const adapter=adapterMap.get(item.provider_ref);
    if(!adapter||typeof adapter.reconcile!=="function"){counts.notConfigured++;continue;}
    let eventId,completionEventId,evidenceId;
    try{eventId=idGenerator.next({kind:"execution_reconciled",intentId:item.intent_id});completionEventId=idGenerator.next({kind:"execution_reconciliation_success",intentId:item.intent_id});evidenceId=idGenerator.next({kind:"execution_reconciliation_evidence",intentId:item.intent_id});}catch{continue;}
    let active;try{active=await consentRepository.getActiveGrant({actorId:item.actor_id,consentId:item.consent_id,scope:item.consent_scope,purposeHash:item.consent_purpose_hash,now:clock.now()});}catch{active=null;}
    if(!active||active.version!==item.consent_version){counts.consentBlocked++;continue;}
    let result;try{result=await adapter.reconcile({actionRef:item.action_ref,targetRef:item.target_ref,idempotencyKey:item.idempotency_key,payloadHash:item.payload_hash,actorId:item.actor_id,taskId:item.task_id,approvalRef:item.approval_id,intentRef:item.intent_id});}catch{result=null;}
    counts.checked++;
    let outcome=null,evidence;
    if(result?.outcome==="delivered"&&result.authoritative===true&&valid(result.evidenceType)&&/^sha256:[a-f0-9]{64}$/i.test(result.evidenceHash||"")&&valid(result.evidenceRef)){
     outcome="VERIFIED";evidence={evidenceId,evidenceType:result.evidenceType,evidenceHash:result.evidenceHash,evidenceRef:result.evidenceRef};
    }else if(result?.outcome==="not_delivered"&&result.authoritative===true&&result.final===true){outcome="FAILED";}
    if(!outcome){counts.inconclusive++;continue;}
    let saved=false;try{saved=await repository.resolveUnknown({intentId:item.intent_id,outcome,now:clock.now(),eventId,completionEventId,evidence});}catch{}
    if(!saved){counts.leaseLost++;continue;}
    if(outcome==="VERIFIED")counts.verified++;else counts.confirmedNotDelivered++;
   }
   return Object.freeze({outcome:"processed",...counts});
  },
  async dispatchBatch({workerId,limit=25}){
   if(!valid(workerId)||!Number.isSafeInteger(limit)||limit<1||limit>100)return reject("INVALID_EXECUTION_BATCH");
   let ready;try{ready=await repository.listReady({limit});}catch{return reject("EXECUTION_QUEUE_UNAVAILABLE");}
   if(!Array.isArray(ready))return reject("EXECUTION_QUEUE_INVALID");
   const counts={claimed:0,verified:0,unknown:0,failed:0,notConfigured:0,notAuthorized:0,leaseLost:0,consentRejected:0};
   for(const item of ready){
    if(!item||!valid(item.intent_id)||!valid(item.provider_ref))continue;
    const adapter=adapterMap.get(item.provider_ref);
    if(!adapter){counts.notConfigured++;continue;}
    if(!capabilityRegistry.isExecutableAction({capabilityRef:item.capability_ref,actionRef:item.action_ref,providerRef:item.provider_ref})){counts.notAuthorized++;continue;}
    const now=clock.now();let eventId,resultEventId,completionEventId,evidenceId,lease;
    try{eventId=idGenerator.next({kind:"execution_claim",intentId:item.intent_id});resultEventId=idGenerator.next({kind:"execution_result",intentId:item.intent_id});completionEventId=idGenerator.next({kind:"execution_success",intentId:item.intent_id});evidenceId=idGenerator.next({kind:"provider_evidence",intentId:item.intent_id});}catch{continue;}
    try{lease=await repository.claim({intentId:item.intent_id,workerId,now,leaseExpiresAt:new Date(Date.parse(now)+30000).toISOString(),eventId});}catch{continue;}
    if(!lease)continue;
    counts.claimed++;
    if(!capabilityRegistry.isExecutableAction({capabilityRef:lease.capability_ref,actionRef:lease.action_ref,providerRef:lease.provider_ref})){const saved=await repository.finish({intentId:lease.intent_id,workerId,fencingToken:lease.fencing_token,outcome:"FAILED",now:clock.now(),eventId:resultEventId});if(saved)counts.failed++;else counts.leaseLost++;continue;}
    let active;
    try{active=await consentRepository.getActiveGrant({actorId:lease.actor_id,consentId:lease.consent_id,scope:lease.consent_scope,purposeHash:lease.consent_purpose_hash,now:clock.now()});}catch{active=null;}
    if(!active||active.version!==lease.consent_version){const resultEvent=resultEventId;let saved=false;try{saved=await repository.finish({intentId:lease.intent_id,workerId,fencingToken:lease.fencing_token,outcome:"FAILED",now:clock.now(),eventId:resultEvent});}catch{}if(saved){counts.failed++;counts.consentRejected++;}else counts.leaseLost++;continue;}
    let snapshot;
    try{
     snapshot=await artifactSealer.open({ciphertext:lease.action_snapshot_ciphertext,hash:lease.snapshot_hash},{ownerId:lease.actor_id,eventId:lease.approval_id,purpose:"approved_action_snapshot"});
    }catch{snapshot=null;}
    const matches=record(snapshot)&&snapshot.taskId===lease.task_id&&snapshot.actorId===lease.actor_id&&snapshot.capabilityRef===lease.capability_ref&&snapshot.actionRef===lease.action_ref&&snapshot.providerRef===lease.provider_ref&&snapshot.targetRef===lease.target_ref&&snapshot.taskVersion===lease.task_version-2&&record(snapshot.consent)&&snapshot.consent.consentId===lease.consent_id&&snapshot.consent.scope===lease.consent_scope&&snapshot.consent.purposeHash===lease.consent_purpose_hash&&snapshot.consent.version===lease.consent_version&&record(snapshot.payload);
    if(!matches){const resultEvent=resultEventId;let saved=false;try{saved=await repository.finish({intentId:lease.intent_id,workerId,fencingToken:lease.fencing_token,outcome:"FAILED",now:clock.now(),eventId:resultEvent});}catch{}if(saved)counts.failed++;else counts.leaseLost++;continue;}
    let result;
    try{result=await adapter.execute({actionRef:lease.action_ref,targetRef:lease.target_ref,payload:snapshot.payload,idempotencyKey:lease.idempotency_key,actorId:lease.actor_id,taskId:lease.task_id,approvalRef:lease.approval_id,intentRef:lease.intent_id,fencingToken:lease.fencing_token});}catch{result=null;}
    let outcome="UNKNOWN",evidence;
    if(result?.outcome==="verified"&&result.authoritative===true&&valid(result.evidenceType)&&/^sha256:[a-f0-9]{64}$/i.test(result.evidenceHash||"")&&valid(result.evidenceRef)){
     outcome="VERIFIED";evidence={evidenceId,evidenceType:result.evidenceType,evidenceHash:result.evidenceHash,evidenceRef:result.evidenceRef};
    }else if(result?.outcome==="failed"&&result.definitive===true){outcome="FAILED";}
    let saved=false;
    try{saved=await repository.finish({intentId:lease.intent_id,workerId,fencingToken:lease.fencing_token,outcome,now:clock.now(),eventId:resultEventId,completionEventId,evidence});}catch{}
    if(!saved){counts.leaseLost++;continue;}
    if(outcome==="VERIFIED")counts.verified++;else if(outcome==="FAILED")counts.failed++;else counts.unknown++;
   }
   return Object.freeze({outcome:"processed",...counts});
  }
 });
}
