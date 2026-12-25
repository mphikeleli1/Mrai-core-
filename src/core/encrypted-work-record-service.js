const TYPES=Object.freeze({
 "professional-work":new Set(["project","engagement","client","work-package","work-item","deliverable","meeting","action","dependency","decision","assumption","risk","issue","control","knowledge-source","evidence","review","approval","change-request","handover","time-entry","capacity-plan","communication","practice-report"]),
 trades:new Set(["trade-business-profile","trade-customer","trade-site","trade-job","trade-work-order","trade-boq","trade-quote","trade-variation","trade-procurement","trade-invoice","trade-payment","trade-compliance-check","trade-inspection","trade-completion","trade-dispute"]),
 nsfas:new Set(["nsfas-case","nsfas-evidence","nsfas-appeal-draft","nsfas-submission","nsfas-outcome"]),
 government:new Set(["government-application","government-evidence","government-submission-receipt","government-case-status","government-decision","government-appeal","government-renewal","government-correction","government-portal-session"])
});
const valid=v=>typeof v==="string"&&v.trim().length>0&&v.length<=200;
const safeRecord=v=>{try{return!!v&&typeof v==="object"&&!Array.isArray(v)&&JSON.stringify(v).length<=200000;}catch{return false;}};
export function createEncryptedWorkRecordService({repository,consentRepository,artifactSealer,clock=()=>new Date().toISOString()}){
 if(!repository||typeof repository.get!=="function"||typeof repository.list!=="function"||typeof repository.put!=="function")throw new TypeError("Work-record repository is required");
 if(!consentRepository||typeof consentRepository.hasActiveGrant!=="function")throw new TypeError("Consent repository is required");
 if(!artifactSealer||typeof artifactSealer.seal!=="function"||typeof artifactSealer.open!=="function")throw new TypeError("Artifact sealer is required");
 const scope=(domain,mode)=>domain==="professional-work"?(mode==="read"?"professional-work:read":"professional-work:write"):domain==="trades"?(mode==="read"?"trades:read":"trades:write"):domain==="government"?(mode==="read"?"government:case:read":"government:case:write"):(mode==="read"?"nsfas:case:read":"nsfas:case:write");
 async function allowed(actorId,domain,mode){return consentRepository.hasActiveGrant({actorId,scope:scope(domain,mode),now:clock()});}
 async function allowedRead(actorId,domain,recordType=null,recordId=null,consentAuthorization=null){
  if(domain==="government"&&["government-case-status","government-submission-receipt"].includes(recordType)&&consentAuthorization?.scope!=="government:case:report")return false;
  if(domain==="government"&&["government-case-status","government-submission-receipt"].includes(recordType)&&consentAuthorization?.scope==="government:case:report"){
   if(!valid(consentAuthorization.taskId)||!valid(consentAuthorization.identityId)||!valid(consentAuthorization.consentId)||typeof consentAuthorization.purposeHash!=="string"||!/^sha256:[a-f0-9]{64}$/i.test(consentAuthorization.purposeHash)||typeof consentRepository.getActiveGrantForTask!=="function")return false;
   const grant=await consentRepository.getActiveGrantForTask({actorId,taskId:consentAuthorization.taskId,identityId:consentAuthorization.identityId,consentId:consentAuthorization.consentId,scope:"government:case:report",purposeHash:consentAuthorization.purposeHash,now:clock()});
   return !!grant&&grant.actorId===actorId&&grant.taskId===consentAuthorization.taskId&&grant.identityId===consentAuthorization.identityId&&grant.consentId===consentAuthorization.consentId&&grant.scope==="government:case:report"&&grant.purposeHash===consentAuthorization.purposeHash;
  }
  if(domain==="government"&&recordType==="government-portal-session"){
   if(consentAuthorization?.scope!=="government:portal:handoff"||consentAuthorization.taskId!==recordId||!valid(consentAuthorization.taskId)||!valid(consentAuthorization.identityId)||!valid(consentAuthorization.consentId)||typeof consentAuthorization.purposeHash!=="string"||!/^sha256:[a-f0-9]{64}$/i.test(consentAuthorization.purposeHash)||typeof consentRepository.getActiveGrantForTask!=="function")return false;
   const grant=await consentRepository.getActiveGrantForTask({actorId,taskId:consentAuthorization.taskId,identityId:consentAuthorization.identityId,consentId:consentAuthorization.consentId,scope:"government:portal:handoff",purposeHash:consentAuthorization.purposeHash,now:clock()});
   return !!grant&&grant.actorId===actorId&&grant.taskId===consentAuthorization.taskId&&grant.identityId===consentAuthorization.identityId&&grant.consentId===consentAuthorization.consentId&&grant.scope==="government:portal:handoff"&&grant.purposeHash===consentAuthorization.purposeHash;
  }
  if(domain!=="nsfas"&&domain!=="government")return allowed(actorId,domain,"read");
  const readScope=scope(domain,"read"),writeScope=scope(domain,"write");
  if(await consentRepository.hasActiveGrant({actorId,scope:readScope,now:clock()}))return true;
  if(domain==="nsfas"&&await consentRepository.hasActiveGrant({actorId,scope:"nsfas:appeal:prepare",now:clock()}))return true;
  if(consentAuthorization?.scope!==writeScope||!valid(consentAuthorization.taskId)||!valid(consentAuthorization.consentId)||typeof consentAuthorization.purposeHash!=="string"||!/^sha256:[a-f0-9]{64}$/i.test(consentAuthorization.purposeHash)||typeof consentRepository.getActiveGrantForTask!=="function")return false;
  const grant=await consentRepository.getActiveGrantForTask({actorId,taskId:consentAuthorization.taskId,consentId:consentAuthorization.consentId,scope:writeScope,purposeHash:consentAuthorization.purposeHash,now:clock()});
  return !!grant&&grant.actorId===actorId&&grant.taskId===consentAuthorization.taskId&&grant.consentId===consentAuthorization.consentId&&grant.scope===writeScope&&grant.purposeHash===consentAuthorization.purposeHash;
 } return Object.freeze({
  async get({actorId,domain,recordType,recordId,consentAuthorization=null}){
   if(!valid(actorId)||!TYPES[domain]?.has(recordType)||!valid(recordId))return{ok:false,code:"WORK_RECORD_REFERENCE_INVALID"};
   if(!await allowedRead(actorId,domain,recordType,recordId,consentAuthorization))return{ok:false,code:"CONSENT_REQUIRED",scope:scope(domain,"read")};
   const row=await repository.get({ownerActorId:actorId,domain,recordType,recordId});
   if(!row)return{ok:false,code:"WORK_RECORD_NOT_FOUND"};
   const record=await artifactSealer.open({ciphertext:row.ciphertext,hash:row.hash},{ownerId:actorId,eventId:row.lastEventId,purpose:"work-record:"+domain+":"+recordType+":"+recordId});
   if(domain==="government"&&["government-case-status","government-submission-receipt"].includes(recordType)&&consentAuthorization?.scope==="government:case:report"&&(record?.taskId!==consentAuthorization.taskId||record?.identityId!==consentAuthorization.identityId))return{ok:false,code:"CONSENT_REQUIRED",scope:"government:case:report"};
   return{ok:true,record,version:row.version};
  },
  async list({actorId,domain,consentAuthorization=null}){
   if(!valid(actorId)||!TYPES[domain])return{ok:false,code:"WORK_RECORD_DOMAIN_INVALID"};
   if(!await allowedRead(actorId,domain,null,null,consentAuthorization))return{ok:false,code:"CONSENT_REQUIRED",scope:scope(domain,"read")};
   const rows=await repository.list({ownerActorId:actorId,domain});
   const records=[];
   for(const row of rows){if(domain==="government"&&["government-portal-session","government-case-status","government-submission-receipt"].includes(row.recordType))continue;const record=await artifactSealer.open({ciphertext:row.ciphertext,hash:row.hash},{ownerId:actorId,eventId:row.lastEventId,purpose:"work-record:"+domain+":"+row.recordType+":"+row.recordId});records.push({recordType:row.recordType,recordId:row.recordId,version:row.version,updatedAt:row.updatedAt,record});}
   return{ok:true,records};
  },
  async put({actorId,eventId,domain,recordType,recordId,expectedVersion=0,record,consentAuthorization=null}){
   if(!valid(actorId)||!valid(eventId)||!TYPES[domain]?.has(recordType)||!valid(recordId)||!Number.isSafeInteger(expectedVersion)||expectedVersion<0||!safeRecord(record))return{ok:false,code:"WORK_RECORD_REQUEST_INVALID"};
   if(record.confirmed!==true)return{ok:false,code:"WORK_RECORD_REQUIRES_OWNER_CONFIRMATION"};
   const purpose="work-record:"+domain+":"+recordType+":"+recordId;
   const current=await repository.get({ownerActorId:actorId,domain,recordType,recordId});
   if(domain==="nsfas"||domain==="government") {
    const requiredScope=domain==="government"?(recordType==="government-portal-session"?"government:portal:handoff":(["government-case-status","government-submission-receipt"].includes(recordType)?"government:case:report":"government:case:write")):recordType==="nsfas-case"?"nsfas:case:write":"nsfas:appeal:prepare";
    if(!consentAuthorization||consentAuthorization.scope!==requiredScope||(domain==="government"&&recordType==="government-portal-session"&&(consentAuthorization.taskId!==recordId||!valid(consentAuthorization.identityId)))||(domain==="government"&&["government-case-status","government-submission-receipt"].includes(recordType)&&(record?.taskId!==consentAuthorization.taskId||record?.identityId!==consentAuthorization.identityId))||!valid(consentAuthorization.taskId)||!valid(consentAuthorization.consentId)||typeof consentAuthorization.purposeHash!=="string"||!/^sha256:[a-f0-9]{64}$/i.test(consentAuthorization.purposeHash)||typeof consentRepository.getActiveGrantForTask!=="function")return{ok:false,code:"EXACT_CONSENT_REQUIRED",scope:requiredScope};
    const grant=await consentRepository.getActiveGrantForTask({actorId,taskId:consentAuthorization.taskId,identityId:(["government-portal-session","government-case-status","government-submission-receipt"].includes(recordType)?consentAuthorization.identityId:null),consentId:consentAuthorization.consentId,scope:requiredScope,purposeHash:consentAuthorization.purposeHash,now:clock()});
    if(!grant||grant.actorId!==actorId||grant.taskId!==consentAuthorization.taskId||grant.consentId!==consentAuthorization.consentId||grant.scope!==requiredScope||grant.purposeHash!==consentAuthorization.purposeHash||(["government-portal-session","government-case-status","government-submission-receipt"].includes(recordType)&&grant.identityId!==consentAuthorization.identityId))return{ok:false,code:"EXACT_CONSENT_REQUIRED",scope:requiredScope};
   } else if(!await allowed(actorId,domain,"write"))return{ok:false,code:"CONSENT_REQUIRED",scope:scope(domain,"write")};
   if(current?.lastEventId===eventId){
    const previous=await artifactSealer.open({ciphertext:current.ciphertext,hash:current.hash},{ownerId:actorId,eventId,purpose});
    const comparable=value=>{const copy={...value};delete copy.updatedAt;delete copy.createdAt;delete copy.addedAt;return JSON.stringify(copy);};
    return comparable(previous)===comparable(record)?{ok:true,version:current.version,replayed:true}:{ok:false,code:"WORK_RECORD_EVENT_REPLAY_MISMATCH"};
   }
   const sealed=await artifactSealer.seal(record,{ownerId:actorId,eventId,purpose});
   const saved=await repository.put({ownerActorId:actorId,domain,recordType,recordId,expectedVersion,eventId,ciphertext:sealed.ciphertext,hash:sealed.hash,updatedAt:clock()});
   return saved?{ok:true,version:expectedVersion+1}:{ok:false,code:"WORK_RECORD_VERSION_CONFLICT"};
  }
 });
}
