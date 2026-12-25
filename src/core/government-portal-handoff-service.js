import {GOVERNMENT_SERVICE_CAPABILITY_REF} from "./government-services.js";
const valid=(v,max=256)=>typeof v==="string"&&v.trim().length>0&&v.length<=max;
const hash=v=>typeof v==="string"&&/^sha256:[a-f0-9]{64}$/i.test(v);
function denied(code){return Object.freeze({outcome:"rejected",code,sideEffects:false});}
/** Persists a bearer Live View URL only inside the owner's encrypted government task record. */
export function createGovernmentPortalHandoffService({browserRunAdapter,requestIntakeCoordinator,workRecordService,consentService,clock}){
 if(!browserRunAdapter||typeof browserRunAdapter.openOfficialPortal!=="function")throw new TypeError("Browser Run adapter is required");
 if(!requestIntakeCoordinator||typeof requestIntakeCoordinator.contextForTask!=="function")throw new TypeError("Shared request task context is required");
 if(!workRecordService||typeof workRecordService.get!=="function"||typeof workRecordService.put!=="function")throw new TypeError("Shared encrypted work-record service is required");
 if(!clock||typeof clock.now!=="function")throw new TypeError("Clock is required");
 if(!consentService||typeof consentService.activeGrantForTask!=="function")throw new TypeError("Task-bound consent verification is required");
 return Object.freeze({
  async open({actorId,identityId,taskId,taskVersion,portalRef,eventId,consentAuthorization}){
   if(!valid(actorId)||!valid(identityId)||!valid(taskId)||!valid(eventId)||!Number.isSafeInteger(taskVersion)||taskVersion<0||!valid(portalRef)||consentAuthorization?.scope!=="government:portal:handoff"||consentAuthorization.taskId!==taskId||consentAuthorization.identityId!==identityId||!valid(consentAuthorization.consentId)||!hash(consentAuthorization.purposeHash))return denied("GOVERNMENT_HANDOFF_REQUEST_INVALID");
   let task;try{task=await requestIntakeCoordinator.contextForTask(actorId,taskId);}catch{return denied("GOVERNMENT_TASK_LOOKUP_UNAVAILABLE");}
   if(!task||task.ownerActorId!==actorId||task.taskId!==taskId||task.version!==taskVersion||task.domainRef!==GOVERNMENT_SERVICE_CAPABILITY_REF||!["UNDERSTANDING","NEEDS_INPUT","PREPARING"].includes(task.status))return denied("GOVERNMENT_TASK_NOT_CURRENT");
   let grant;try{grant=await consentService.activeGrantForTask({actorId,taskId,identityId,consentId:consentAuthorization.consentId,scope:consentAuthorization.scope,purposeHash:consentAuthorization.purposeHash});}catch{return denied("GOVERNMENT_HANDOFF_CONSENT_UNAVAILABLE");}
   if(!grant||grant.consentId!==consentAuthorization.consentId||grant.actorId!==actorId||grant.identityId!==identityId||grant.scope!==consentAuthorization.scope||grant.purposeHash!==consentAuthorization.purposeHash)return denied("GOVERNMENT_HANDOFF_CONSENT_REQUIRED");
   const authorization={scope:consentAuthorization.scope,taskId,identityId,consentId:consentAuthorization.consentId,purposeHash:consentAuthorization.purposeHash};
   let existing;try{existing=await workRecordService.get({actorId,domain:"government",recordType:"government-portal-session",recordId:taskId,consentAuthorization:authorization});}catch{return denied("GOVERNMENT_RECORD_LOOKUP_UNAVAILABLE");}
   if(existing?.ok===false&&existing.code!=="WORK_RECORD_NOT_FOUND")return denied(existing.code??"GOVERNMENT_RECORD_LOOKUP_FAILED");
   const prior=existing?.ok===true?existing.record:{};
   if(prior?.browserHandoff?.handoffUrl&&prior.taskId===taskId&&prior.taskVersion===taskVersion&&prior.identityId===identityId&&prior.browserHandoff.portalRef===portalRef&&prior.browserHandoff.submissionPerformed===false&&prior.browserHandoff.credentialsCollected===false&&Date.parse(prior.browserHandoff.handoffUrlExpiresAt)>Date.parse(clock.now())){
    let reuseTask,reuseGrant;
    try{
     reuseTask=await requestIntakeCoordinator.contextForTask(actorId,taskId);
     reuseGrant=await consentService.activeGrantForTask({actorId,taskId,identityId,consentId:consentAuthorization.consentId,scope:consentAuthorization.scope,purposeHash:consentAuthorization.purposeHash});
    }catch{return denied("GOVERNMENT_HANDOFF_REUSE_CHECK_UNAVAILABLE");}
    if(!reuseTask||reuseTask.ownerActorId!==actorId||reuseTask.taskId!==taskId||reuseTask.version!==taskVersion||reuseTask.domainRef!==GOVERNMENT_SERVICE_CAPABILITY_REF||!["UNDERSTANDING","NEEDS_INPUT","PREPARING"].includes(reuseTask.status))return denied("GOVERNMENT_TASK_CHANGED_BEFORE_HANDOFF_REUSE");
    if(!reuseGrant||reuseGrant.consentId!==consentAuthorization.consentId||reuseGrant.actorId!==actorId||reuseGrant.identityId!==identityId||reuseGrant.scope!==consentAuthorization.scope||reuseGrant.purposeHash!==consentAuthorization.purposeHash)return denied("GOVERNMENT_HANDOFF_CONSENT_REVOKED_BEFORE_REUSE");
    return Object.freeze({outcome:"handoff_ready",taskId,portalRef,handoffUrl:prior.browserHandoff.handoffUrl,handoffUrlExpiresAt:prior.browserHandoff.handoffUrlExpiresAt,reused:true,submissionPerformed:false,credentialsCollected:false});
   }
   let opened;try{opened=await browserRunAdapter.openOfficialPortal({actorId,taskId,portalRef});}catch{return denied("BROWSER_HANDOFF_UNAVAILABLE");}
   if(opened?.outcome!=="handoff_ready"||opened.actorId!==actorId||opened.taskId!==taskId||opened.portalRef!==portalRef||opened.submissionPerformed!==false||opened.credentialsCollected!==false||!valid(opened.handoffUrl,4096)||!opened.handoffUrl.startsWith("https://live.browser.run/")||!valid(opened.handoffUrlExpiresAt)||!valid(opened.officialUrl,2048)||!opened.officialUrl.startsWith("https://")||!Number.isSafeInteger(opened.sessionKeepAliveMs)||opened.sessionKeepAliveMs<60000||opened.sessionKeepAliveMs>1200000)return denied(opened?.code??"BROWSER_HANDOFF_NOT_READY");
   // Browser launch is asynchronous. Revalidate task version and the exact
   // identity-bound grant immediately before persisting the bearer URL.
   let currentTask,currentGrant;
   try {
    currentTask=await requestIntakeCoordinator.contextForTask(actorId,taskId);
    currentGrant=await consentService.activeGrantForTask({actorId,taskId,identityId,consentId:consentAuthorization.consentId,scope:consentAuthorization.scope,purposeHash:consentAuthorization.purposeHash});
   } catch { return denied("GOVERNMENT_HANDOFF_FINAL_CHECK_UNAVAILABLE"); }
   if(!currentTask||currentTask.ownerActorId!==actorId||currentTask.taskId!==taskId||currentTask.version!==taskVersion||currentTask.domainRef!==GOVERNMENT_SERVICE_CAPABILITY_REF||!["UNDERSTANDING","NEEDS_INPUT","PREPARING"].includes(currentTask.status))return denied("GOVERNMENT_TASK_CHANGED_DURING_HANDOFF");
   if(!currentGrant||currentGrant.consentId!==consentAuthorization.consentId||currentGrant.actorId!==actorId||currentGrant.identityId!==identityId||currentGrant.scope!==consentAuthorization.scope||currentGrant.purposeHash!==consentAuthorization.purposeHash)return denied("GOVERNMENT_HANDOFF_CONSENT_REVOKED_DURING_HANDOFF");
   const now=Date.parse(clock.now()),expires=Date.parse(opened.handoffUrlExpiresAt);
   if(!Number.isFinite(now)||!Number.isFinite(expires)||expires<=now||expires-now>10*60*1000)return denied("BROWSER_HANDOFF_EXPIRY_INVALID");
   const record={...prior,confirmed:true,taskId,taskVersion,identityId,browserHandoff:{portalRef,officialUrl:opened.officialUrl,handoffUrl:opened.handoffUrl,handoffUrlExpiresAt:opened.handoffUrlExpiresAt,sessionKeepAliveMs:opened.sessionKeepAliveMs,createdAt:clock.now(),submissionPerformed:false,credentialsCollected:false}};
   let saved;try{saved=await workRecordService.put({actorId,eventId,domain:"government",recordType:"government-portal-session",recordId:taskId,expectedVersion:existing?.version??0,record,consentAuthorization:authorization});}catch{return denied("GOVERNMENT_HANDOFF_PERSISTENCE_UNAVAILABLE");}
   if(saved?.ok!==true)return denied(saved?.code??"GOVERNMENT_HANDOFF_NOT_PERSISTED");
   return Object.freeze({outcome:"handoff_ready",taskId,portalRef,handoffUrl:opened.handoffUrl,handoffUrlExpiresAt:opened.handoffUrlExpiresAt,reused:false,submissionPerformed:false,credentialsCollected:false});
  },
  async recordReturn(args){
   const {actorId,identityId,taskId,taskVersion,eventId,portalRef,consentAuthorization}=args??{};
   if(!valid(actorId)||!valid(identityId)||!valid(taskId)||!valid(eventId)||!valid(portalRef)||!Number.isSafeInteger(taskVersion)||taskVersion<0||consentAuthorization?.scope!=="government:portal:handoff"||consentAuthorization.taskId!==taskId||consentAuthorization.identityId!==identityId||!valid(consentAuthorization.consentId)||!hash(consentAuthorization.purposeHash))return denied("GOVERNMENT_RETURN_REQUEST_INVALID");
   let task;try{task=await requestIntakeCoordinator.contextForTask(actorId,taskId);}catch{return denied("GOVERNMENT_TASK_LOOKUP_UNAVAILABLE");}
   if(!task||task.ownerActorId!==actorId||task.taskId!==taskId||task.version!==taskVersion||task.domainRef!==GOVERNMENT_SERVICE_CAPABILITY_REF||task.status!=="PREPARING")return denied("GOVERNMENT_TASK_NOT_CURRENT");
   let grant;try{grant=await consentService.activeGrantForTask({actorId,taskId,identityId,consentId:consentAuthorization.consentId,scope:consentAuthorization.scope,purposeHash:consentAuthorization.purposeHash});}catch{return denied("GOVERNMENT_RETURN_CONSENT_UNAVAILABLE");}
   if(!grant||grant.consentId!==consentAuthorization.consentId||grant.actorId!==actorId||grant.identityId!==identityId||grant.scope!==consentAuthorization.scope||grant.purposeHash!==consentAuthorization.purposeHash)return denied("GOVERNMENT_RETURN_CONSENT_REQUIRED");
   const authorization={scope:grant.scope,taskId,identityId,consentId:grant.consentId,purposeHash:grant.purposeHash};
   let existing;try{existing=await workRecordService.get({actorId,domain:"government",recordType:"government-portal-session",recordId:taskId,consentAuthorization:authorization});}catch{return denied("GOVERNMENT_RECORD_LOOKUP_UNAVAILABLE");}
   if(existing?.ok!==true)return denied(existing?.code??"GOVERNMENT_HANDOFF_NOT_FOUND");
   const prior=existing.record,hand=prior?.browserHandoff;
   if(prior?.taskId!==taskId||prior?.taskVersion!==taskVersion||prior?.identityId!==identityId||hand?.portalRef!==portalRef||hand?.submissionPerformed!==false||hand?.credentialsCollected!==false||!valid(hand?.handoffUrl,4096))return denied("GOVERNMENT_HANDOFF_NOT_MATCHED");
   let currentTask,currentGrant;
   try{
    currentTask=await requestIntakeCoordinator.contextForTask(actorId,taskId);
    currentGrant=await consentService.activeGrantForTask({actorId,taskId,identityId,consentId:consentAuthorization.consentId,scope:consentAuthorization.scope,purposeHash:consentAuthorization.purposeHash});
   }catch{return denied("GOVERNMENT_RETURN_FINAL_CHECK_UNAVAILABLE");}
   if(!currentTask||currentTask.ownerActorId!==actorId||currentTask.taskId!==taskId||currentTask.version!==taskVersion||currentTask.domainRef!==GOVERNMENT_SERVICE_CAPABILITY_REF||currentTask.status!=="PREPARING")return denied("GOVERNMENT_TASK_CHANGED_DURING_RETURN");
   if(!currentGrant||currentGrant.consentId!==consentAuthorization.consentId||currentGrant.actorId!==actorId||currentGrant.identityId!==identityId||currentGrant.scope!==consentAuthorization.scope||currentGrant.purposeHash!==consentAuthorization.purposeHash)return denied("GOVERNMENT_RETURN_CONSENT_REVOKED_DURING_RETURN");
   if(hand.returnedAt)return Object.freeze({outcome:"return_recorded",taskId,portalRef,returnedAt:hand.returnedAt,reused:true,submissionVerified:false});
   const returnedAt=clock.now();if(!valid(returnedAt)||Number.isNaN(Date.parse(returnedAt)))return denied("GOVERNMENT_RETURN_CLOCK_INVALID");
   const record={...prior,browserHandoff:{...hand,returnedAt,returnStatus:"USER_REPORTED_RETURN",userReportedReturn:true,submissionVerified:false}};
   let saved;try{saved=await workRecordService.put({actorId,eventId,domain:"government",recordType:"government-portal-session",recordId:taskId,expectedVersion:existing.version,record,consentAuthorization:authorization});}catch{return denied("GOVERNMENT_RETURN_PERSISTENCE_UNAVAILABLE");}
   if(saved?.ok!==true)return denied(saved?.code??"GOVERNMENT_RETURN_NOT_PERSISTED");
   return Object.freeze({outcome:"return_recorded",taskId,portalRef,returnedAt,reused:false,submissionVerified:false});
  }
 });
}
