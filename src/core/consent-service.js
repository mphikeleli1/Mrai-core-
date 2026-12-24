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
   const requestId=idGenerator.next({kind:"consent_request"}),expiresAt=new Date(Date.parse(now)+ttlMs).toISOString();
   if(!valid(requestId))return {outcome:"unavailable",code:"CONSENT_ID_UNAVAILABLE"};
   try{const created=await repository.createRequest({requestId,actorId,identityId,taskId,scope,purposeHash,createdAt:now,expiresAt,eventId});return created===true?{outcome:"pending",requestId,expiresAt}:{outcome:"unavailable",code:"CONSENT_REQUEST_NOT_RECORDED"};}catch{return {outcome:"unavailable",code:"CONSENT_PERSISTENCE_UNAVAILABLE"};}
  },
  async decide({requestId,actorId,identityId,selectionId,eventId}){
   const now=clock.now();if(!valid(requestId)||!valid(actorId)||!valid(identityId)||!["consent:grant","consent:deny"].includes(selectionId)||!valid(eventId)||!time(now))return {outcome:"rejected",code:"CONSENT_DECISION_INVALID"};
   try{const result=await repository.consumeRequest({requestId,actorId,identityId,decision:selectionId==="consent:grant"?"GRANTED":"DENIED",eventId,decidedAt:now});return result?.outcome==="granted"?{outcome:"granted",consentId:result.consentId,scope:result.scope,purposeHash:result.purposeHash}:result?.outcome==="denied"?{outcome:"denied"}:{outcome:"rejected",code:result?.code??"CONSENT_REQUEST_NOT_ACTIVE"};}catch{return {outcome:"unavailable",code:"CONSENT_PERSISTENCE_UNAVAILABLE"};}
  }
 });
}
