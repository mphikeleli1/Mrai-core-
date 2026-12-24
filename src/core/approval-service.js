function valid(v,max=200){return typeof v==="string"&&v.trim().length>0&&v.length<=max;}
function hex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
async function sha256(value){return "sha256:"+hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))));}
function randomToken(){const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
function record(v){return v!==null&&typeof v==="object"&&!Array.isArray(v);}
function stable(value){if(value===null||typeof value!=="object")return JSON.stringify(value);if(Array.isArray(value))return "["+value.map(stable).join(",")+"]";return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+stable(value[k])).join(",")+"}";}

/** Exact one-use approvals bind encrypted immutable action data to one live consent grant. */
export function createApprovalService({repository,consentRepository,artifactSealer,capabilityRegistry,clock,idGenerator}){
 if(!repository||typeof repository.issue!=="function"||typeof repository.bindStanza!=="function"||typeof repository.consumeAndApprove!=="function")throw new TypeError("Approval repository is required");
 if(!consentRepository||typeof consentRepository.getActiveGrant!=="function")throw new TypeError("Exact consent repository is required");
 if(!artifactSealer||typeof artifactSealer.seal!=="function")throw new TypeError("Action snapshot sealer is required");
 if(!capabilityRegistry||typeof capabilityRegistry.isExecutableAction!=="function")throw new TypeError("Verified capability provider registry is required");
 if(!clock||typeof clock.now!=="function"||!idGenerator||typeof idGenerator.next!=="function")throw new TypeError("Approval clock and ID generator are required");
 return Object.freeze({
  async issue({task,identity,actionRef,providerRef,targetRef,actionPayload,consent,selectionKind="button",expiresAt}){
   const now=clock.now();
   if(!task||task.status!=="AWAITING_APPROVAL"||!Number.isSafeInteger(task.version)||!valid(task.taskId)||!valid(task.ownerActorId)||!valid(task.capabilityRef)||!identity||identity.actorId!==task.ownerActorId||!valid(identity.identityId)||identity.channel!=="whatsapp"||!valid(actionRef)||!valid(providerRef)||!valid(targetRef)||!record(actionPayload)||!consent||!valid(consent.consentId)||!valid(consent.scope)||!/^sha256:[a-f0-9]{64}$/i.test(consent.purposeHash||"")||!["button","list"].includes(selectionKind)||!valid(now)||Number.isNaN(Date.parse(now))||!valid(expiresAt)||Number.isNaN(Date.parse(expiresAt))||Date.parse(expiresAt)<=Date.parse(now)||Date.parse(expiresAt)-Date.parse(now)>15*60*1000)return Object.freeze({outcome:"rejected",code:"INVALID_APPROVAL_REQUEST",sideEffects:false});
   let payloadBytes;try{payloadBytes=new TextEncoder().encode(JSON.stringify(actionPayload));}catch{return Object.freeze({outcome:"rejected",code:"ACTION_PAYLOAD_INVALID",sideEffects:false});}
   if(payloadBytes.length===0||payloadBytes.length>65536)return Object.freeze({outcome:"rejected",code:"ACTION_PAYLOAD_SIZE_INVALID",sideEffects:false});
   if(!capabilityRegistry.isExecutableAction({capabilityRef:task.capabilityRef,actionRef,providerRef}))return Object.freeze({outcome:"rejected",code:"ACTION_PROVIDER_NOT_AUTHORIZED",sideEffects:false});
   let approvalId;try{approvalId=idGenerator.next({kind:"approval",taskId:task.taskId});}catch{return Object.freeze({outcome:"rejected",code:"APPROVAL_ID_UNAVAILABLE",sideEffects:false});}
   let activeConsent;try{activeConsent=await consentRepository.getActiveGrant({actorId:task.ownerActorId,consentId:consent.consentId,scope:consent.scope,purposeHash:consent.purposeHash,now});}catch{return Object.freeze({outcome:"rejected",code:"CONSENT_UNAVAILABLE",sideEffects:false});}
   if(!activeConsent||activeConsent.consentId!==consent.consentId||activeConsent.actorId!==task.ownerActorId||activeConsent.scope!==consent.scope||activeConsent.purposeHash!==consent.purposeHash||!Number.isSafeInteger(activeConsent.version)||activeConsent.version<1)return Object.freeze({outcome:"rejected",code:"CONSENT_REQUIRED",sideEffects:false});
   const snapshot={taskId:task.taskId,taskVersion:task.version,actorId:task.ownerActorId,capabilityRef:task.capabilityRef,actionRef,providerRef,targetRef,payload:actionPayload,consent:{consentId:activeConsent.consentId,scope:activeConsent.scope,purposeHash:activeConsent.purposeHash,version:activeConsent.version}};
   let sealed;try{sealed=await artifactSealer.seal(snapshot,{ownerId:task.ownerActorId,eventId:approvalId,purpose:"approved_action_snapshot"});}catch{return Object.freeze({outcome:"rejected",code:"ACTION_SNAPSHOT_SEAL_FAILED",sideEffects:false});}
   if(!sealed||!(sealed.ciphertext instanceof Uint8Array)||sealed.ciphertext.length===0||!/^sha256:[a-f0-9]{64}$/i.test(sealed.hash||""))return Object.freeze({outcome:"rejected",code:"ACTION_SNAPSHOT_INVALID",sideEffects:false});
   const selectionId=randomToken(),nonceHash=await sha256(selectionId);
   const grant={approvalId,actorId:identity.actorId,identityId:identity.identityId,taskId:task.taskId,taskVersion:task.version,capabilityRef:task.capabilityRef,actionRef,providerRef,targetRef,payloadHash:sealed.hash,actionSnapshotCiphertext:sealed.ciphertext,snapshotHash:sealed.hash,consentId:activeConsent.consentId,consentScope:activeConsent.scope,consentPurposeHash:activeConsent.purposeHash,consentVersion:activeConsent.version,nonceHash,selectionKind,stanzaId:null,issuedAt:now,expiresAt};
   let saved;try{saved=await repository.issue(grant);}catch{return Object.freeze({outcome:"rejected",code:"APPROVAL_PERSISTENCE_UNAVAILABLE",sideEffects:false});}
   if(saved!==true)return Object.freeze({outcome:"rejected",code:"APPROVAL_NOT_ISSUED",sideEffects:false});
   return Object.freeze({outcome:"issued",approvalId,selectionId,selectionKind,expiresAt,sideEffects:false});
  },
  async verifyExactApproval({actorId,approvalRef,action,targetRef,expectedPayload}){
   if(!valid(actorId)||!valid(approvalRef)||!valid(action)||!valid(targetRef)||!record(expectedPayload)||typeof repository.getConsumedApproval!=="function")return Object.freeze({valid:false,code:"EXACT_APPROVAL_UNAVAILABLE"});
   let grant;try{grant=await repository.getConsumedApproval({actorId,approvalId:approvalRef,now:clock.now()});}catch{return Object.freeze({valid:false,code:"EXACT_APPROVAL_LOOKUP_FAILED"});}
   if(!grant||grant.actorId!==actorId||grant.approvalId!==approvalRef||grant.actionRef!==action||grant.targetRef!==targetRef||!((grant.taskStatus==="APPROVED"&&grant.executionStatus==="READY")||(grant.taskStatus==="EXECUTING"&&grant.executionStatus==="DISPATCHING"))||grant.payloadHash!==grant.snapshotHash)return Object.freeze({valid:false,code:"EXACT_APPROVAL_NOT_CURRENT"});
   let snapshot;try{snapshot=await artifactSealer.open({ciphertext:grant.actionSnapshotCiphertext,hash:grant.snapshotHash},{ownerId:actorId,eventId:approvalRef,purpose:"approved_action_snapshot"});}catch{return Object.freeze({valid:false,code:"EXACT_APPROVAL_SNAPSHOT_UNAVAILABLE"});}
   if(!record(snapshot)||snapshot.taskId!==grant.taskId||snapshot.taskVersion!==grant.taskVersion||snapshot.actorId!==actorId||snapshot.actionRef!==action||snapshot.providerRef!==grant.providerRef||snapshot.targetRef!==targetRef||!record(snapshot.consent)||snapshot.consent.consentId!==grant.consentId||snapshot.consent.scope!==grant.consentScope||snapshot.consent.purposeHash!==grant.consentPurposeHash||snapshot.consent.version!==grant.consentVersion||!record(snapshot.payload)||stable(snapshot.payload)!==stable(expectedPayload))return Object.freeze({valid:false,code:"EXACT_APPROVAL_PAYLOAD_MISMATCH"});
   return Object.freeze({valid:true,payloadHash:grant.snapshotHash,approvalRef:grant.approvalId,taskId:grant.taskId,taskVersion:grant.taskVersion});
  },
  async bindStanza({approvalId,identity,stanzaId}){
   if(!identity||!valid(identity.actorId)||!valid(identity.identityId)||identity.channel!=="whatsapp"||!valid(stanzaId))return false;
   try{return await repository.bindStanza({approvalId,actorId:identity.actorId,identityId:identity.identityId,stanzaId,now:clock.now()})===true;}catch{return false;}
  },
  async consumeSelection({identity,payload,eventId}){
   if(!identity||!valid(identity.actorId)||!valid(identity.identityId)||identity.channel!=="whatsapp"||!payload||!["button","list"].includes(payload.selectionKind)||!valid(payload.selectionId,256)||!valid(payload.stanzaId)||!valid(eventId))return false;
   let selectionHash;try{selectionHash=await sha256(payload.selectionId);}catch{return false;}
   try{const consumed=await repository.consumeAndApprove({actorId:identity.actorId,identityId:identity.identityId,selectionKind:payload.selectionKind,selectionHash,stanzaId:payload.stanzaId,now:clock.now(),eventId:idGenerator.next({kind:"approval_event",inboundEventId:eventId}),inboundEventId:eventId});return consumed===true?"consumed":"rejected";}catch{return "unavailable";}
  }
 });
}
