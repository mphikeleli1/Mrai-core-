function valid(value,max=256){return typeof value==="string"&&value.trim().length>0&&value.length<=max;}
function hash(value){return typeof value==="string"&&/^sha256:[a-f0-9]{64}$/i.test(value);}
function time(value){return typeof value==="string"&&!Number.isNaN(Date.parse(value));}
const SCOPE=/^[a-z][a-z0-9:_-]{1,95}$/;

export function createConsentService({repository,clock,idGenerator,ttlMs=10*60*1000}){
 if(!repository||typeof repository.createRequest!=="function"||typeof repository.consumeRequest!=="function"||!clock||typeof clock.now!=="function"||!idGenerator||typeof idGenerator.next!=="function")throw new TypeError("Consent lifecycle dependencies are required");
 if(!Number.isSafeInteger(ttlMs)||ttlMs<1000||ttlMs>24*60*60*1000)throw new TypeError("Consent request lifetime is invalid");
 return Object.freeze({
  async request({actorId,identityId,taskId,scope,purposeHash,eventId}){
   const now=clock.now();if(!valid(actorId)||!valid(identityId)||!valid(taskId)||!SCOPE.test(scope||"")||!hash(purposeHash)||!valid(eventId)||!time(now))return {outcome:"rejected",code:"CONSENT_REQUEST_INVALID"};
   try{
    if(typeof repository.getPendingRequest==="function"){
     const existing=await repository.getPendingRequest({actorId,identityId,taskId,scope,purposeHash,now});
     if(existing?.requestId&&time(existing.expiresAt))return {outcome:"pending",requestId:existing.requestId,expiresAt:existing.expiresAt,reused:true};
    }
    const requestId=idGenerator.next({kind:"consent_request"}),expiresAt=new Date(Date.parse(now)+ttlMs).toISOString();
    if(!valid(requestId))return {outcome:"unavailable",code:"CONSENT_ID_UNAVAILABLE"};
    const created=await repository.createRequest({requestId,actorId,identityId,taskId,scope,purposeHash,createdAt:now,expiresAt,eventId});
    if(created===true)return {outcome:"pending",requestId,expiresAt,reused:false};
    if(typeof repository.getPendingRequest==="function"){
     const raced=await repository.getPendingRequest({actorId,identityId,taskId,scope,purposeHash,now});
     if(raced?.requestId&&time(raced.expiresAt))return {outcome:"pending",requestId:raced.requestId,expiresAt:raced.expiresAt,reused:true};
    }
    return {outcome:"unavailable",code:"CONSENT_REQUEST_NOT_RECORDED"};
   }catch{return {outcome:"unavailable",code:"CONSENT_PERSISTENCE_UNAVAILABLE"};}
  },
  async activeGrantForTask({actorId,taskId,identityId=null,consentId=null,scope,purposeHash}){
   if(!valid(actorId)||!valid(taskId)||(identityId!==null&&!valid(identityId))||(consentId!==null&&!valid(consentId))||!SCOPE.test(scope||"")||!hash(purposeHash)||typeof repository.getActiveGrantForTask!=="function")return null;
   try{return await repository.getActiveGrantForTask({actorId,taskId,identityId,consentId,scope,purposeHash,now:clock.now()});}catch{return null;}
  },
  async decide({requestId,actorId,identityId,selectionId,eventId}){
   const now=clock.now();if(!valid(requestId)||!valid(actorId)||!valid(identityId)||!["consent:grant","consent:deny"].includes(selectionId)||!valid(eventId)||!time(now))return {outcome:"rejected",code:"CONSENT_DECISION_INVALID"};
   try{const result=await repository.consumeRequest({requestId,actorId,identityId,decision:selectionId==="consent:grant"?"GRANTED":"DENIED",eventId,decidedAt:now});return result?.outcome==="granted"?{outcome:"granted",consentId:result.consentId,taskId:result.taskId,scope:result.scope,purposeHash:result.purposeHash}:result?.outcome==="denied"?{outcome:"denied",taskId:result.taskId}:{outcome:result?.outcome==="unavailable"?"unavailable":"rejected",code:result?.code??"CONSENT_REQUEST_NOT_ACTIVE"};}catch{return {outcome:"unavailable",code:"CONSENT_PERSISTENCE_UNAVAILABLE"};}
  }
 });
}
