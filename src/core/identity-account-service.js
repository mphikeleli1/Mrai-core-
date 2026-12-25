const HASH_PATTERN=/^[a-f0-9]{64}$/i;
const PIN_PATTERN=/^\d{4}$/;
const CHANNEL_PATTERN=/^[a-z][a-z0-9_-]{1,79}$/;
const MAX_FAILURES=5;
function record(v){return v!==null&&typeof v==="object"&&!Array.isArray(v);}
function validText(v,max=200){return typeof v==="string"&&v.trim().length>0&&v.length<=max;}
function validTime(v){return typeof v==="string"&&!Number.isNaN(Date.parse(v));}

/** Identity lifecycle for authenticated structured interactions only. */
export function createIdentityAccountService({repository,secureInteractionVerifier,pinHasher,vaultAccessSessionService=null,clock,idGenerator}){
 if(!repository||typeof repository.createPendingIdentity!=="function"||typeof repository.getCredential!=="function"||typeof repository.setPin!=="function"||typeof repository.recordPinFailure!=="function"||typeof repository.clearPinFailures!=="function"||typeof repository.recoverPin!=="function")throw new TypeError("Atomic identity account repository is required");
 if(!secureInteractionVerifier||typeof secureInteractionVerifier.verify!=="function")throw new TypeError("Authenticated structured interaction verifier is required");
 if(!pinHasher||pinHasher.algorithm!=="argon2id"||typeof pinHasher.hash!=="function"||typeof pinHasher.verify!=="function")throw new TypeError("A memory-hard Argon2id PIN adapter is required");
 if(!clock||typeof clock.now!=="function"||!idGenerator||typeof idGenerator.next!=="function")throw new TypeError("Identity account clock and ID generator are required");
 async function claimsFor(envelope,purpose,{identityRequired=true}={}){
  let claims;try{claims=await secureInteractionVerifier.verify(envelope,{purpose});}catch{return null;}
  if(!record(claims)||claims.verified!==true||claims.purpose!==purpose||!validText(claims.eventId)||(identityRequired&&!validText(claims.identityId)))return null;
  return claims;
 }
 async function hashPin(pin){
  if(typeof pin!=="string"||!PIN_PATTERN.test(pin))return null;
  try{const value=await pinHasher.hash(pin,{algorithm:"argon2id"});return typeof value==="string"&&value.startsWith("$argon2id$")&&value.length>=20&&value.length<=1024?value:null;}catch{return null;}
 }
 return Object.freeze({
  async enrol(envelope){
   const claims=await claimsFor(envelope,"IDENTITY_ENROLMENT",{identityRequired:false});
   if(!claims||claims.channel!=="whatsapp"||!CHANNEL_PATTERN.test(claims.channel)||typeof claims.subjectHash!=="string"||!HASH_PATTERN.test(claims.subjectHash))return Object.freeze({outcome:"rejected",code:"SECURE_ENROLMENT_REQUIRED"});
   let actorId,identityId,now;try{actorId=idGenerator.next({kind:"actor"});identityId=idGenerator.next({kind:"identity"});now=clock.now();}catch{return Object.freeze({outcome:"unavailable",code:"IDENTITY_RUNTIME_UNAVAILABLE"});}
   if(!validText(actorId)||!validText(identityId)||!validTime(now))return Object.freeze({outcome:"unavailable",code:"IDENTITY_RUNTIME_UNAVAILABLE"});
   let created;try{created=await repository.createPendingIdentity({actorId,identityId,channel:claims.channel,subjectHash:claims.subjectHash,verifiedAt:now,eventId:claims.eventId});}catch{return Object.freeze({outcome:"unavailable",code:"IDENTITY_PERSISTENCE_UNAVAILABLE"});}
   return created===true?Object.freeze({outcome:"pin_setup_required",actorId,identityId,sideEffects:true}):Object.freeze({outcome:"rejected",code:"IDENTITY_ALREADY_EXISTS_OR_NOT_CREATED"});
  },
  async setPin(envelope){
   const claims=await claimsFor(envelope,"PIN_SETUP");
   if(!claims||typeof claims.pin!=="string"||claims.pin!==claims.pinConfirmation||!validText(claims.challengeId))return Object.freeze({outcome:"rejected",code:"SECURE_PIN_SETUP_REQUIRED"});
   const pinHash=await hashPin(claims.pin);if(!pinHash)return Object.freeze({outcome:"rejected",code:"PIN_FORMAT_INVALID"});
   let now;try{now=clock.now();}catch{return Object.freeze({outcome:"unavailable",code:"CLOCK_UNAVAILABLE"});}
   if(!validTime(now))return Object.freeze({outcome:"unavailable",code:"CLOCK_UNAVAILABLE"});
   let saved;try{saved=await repository.setPin({identityId:claims.identityId,pinHash,expectedVersion:0,eventId:claims.eventId,challengeId:claims.challengeId,now});}catch{return Object.freeze({outcome:"unavailable",code:"PIN_PERSISTENCE_UNAVAILABLE"});}
   return saved===true?Object.freeze({outcome:"pin_configured",identityId:claims.identityId,sideEffects:true}):Object.freeze({outcome:"rejected",code:"PIN_SETUP_NOT_CONFIRMED"});
  },
  async verifyPin(envelope){
   const claims=await claimsFor(envelope,"PIN_VERIFY");
   if(!claims||typeof claims.pin!=="string"||!PIN_PATTERN.test(claims.pin)||!validText(claims.challengeId))return Object.freeze({outcome:"rejected",code:"SECURE_PIN_VERIFICATION_REQUIRED"});
   if(vaultAccessSessionService&&!validText(claims.deviceId))return Object.freeze({outcome:"rejected",code:"VAULT_SESSION_DEVICE_BINDING_REQUIRED"});
   const credential=await repository.getCredential({identityId:claims.identityId}).catch(()=>null);
   if(!credential||credential.status!=="ACTIVE"||typeof credential.pinHash!=="string")return Object.freeze({outcome:"rejected",code:"PIN_NOT_CONFIGURED"});
   let now;try{now=clock.now();}catch{return Object.freeze({outcome:"unavailable",code:"CLOCK_UNAVAILABLE"});}
   if(!validTime(now))return Object.freeze({outcome:"unavailable",code:"CLOCK_UNAVAILABLE"});
   if(credential.lockedUntil&&Date.parse(credential.lockedUntil)>Date.parse(now))return Object.freeze({outcome:"locked",retryAt:credential.lockedUntil});
   let valid=false;try{valid=await pinHasher.verify(claims.pin,credential.pinHash,{algorithm:"argon2id"});}catch{}
   if(valid===true){
    let cleared;try{cleared=await repository.clearPinFailures({identityId:claims.identityId,eventId:claims.eventId,challengeId:claims.challengeId,now});}catch{return Object.freeze({outcome:"unavailable",code:"PIN_STATE_UNAVAILABLE"});}
    if(cleared!==true)return Object.freeze({outcome:"rejected",code:"PIN_VERIFICATION_REPLAYED"});
    if(vaultAccessSessionService){
     if(!validText(claims.deviceId))return Object.freeze({outcome:"rejected",code:"VAULT_SESSION_DEVICE_BINDING_REQUIRED"});
     let session;try{session=await vaultAccessSessionService.issue({identityId:claims.identityId,deviceId:claims.deviceId});}catch{return Object.freeze({outcome:"unavailable",code:"VAULT_SESSION_ISSUANCE_UNAVAILABLE"});}
     if(session?.ok!==true||!validText(session.grant)||!validText(session.sessionId)||!validTime(session.expiresAt))return Object.freeze({outcome:"unavailable",code:"VAULT_SESSION_ISSUANCE_UNAVAILABLE"});
     return Object.freeze({outcome:"pin_verified",identityId:claims.identityId,vaultAccessGrant:session.grant,vaultSessionId:session.sessionId,vaultSessionExpiresAt:session.expiresAt,sideEffects:true});
    }
    return Object.freeze({outcome:"pin_verified",identityId:claims.identityId,sideEffects:true});
   }
   let recorded;try{recorded=await repository.recordPinFailure({identityId:claims.identityId,eventId:claims.eventId,challengeId:claims.challengeId,now});}catch{return Object.freeze({outcome:"unavailable",code:"PIN_ATTEMPT_STATE_UNAVAILABLE"});}
   if(recorded?.locked===true&&validTime(recorded.lockedUntil))return Object.freeze({outcome:"locked",retryAt:recorded.lockedUntil});
   if(recorded?.recorded!==true||!Number.isSafeInteger(recorded.failedAttempts)||recorded.failedAttempts<1)return Object.freeze({outcome:"rejected",code:"PIN_VERIFICATION_REPLAYED"});
   if(validTime(recorded.lockedUntil)&&Date.parse(recorded.lockedUntil)>Date.parse(now))return Object.freeze({outcome:"locked",retryAt:recorded.lockedUntil});
   return Object.freeze({outcome:"invalid_pin",attemptsRemaining:Math.max(0,MAX_FAILURES-recorded.failedAttempts)});
  },
  async recoverPin(envelope){
   const claims=await claimsFor(envelope,"PIN_RECOVERY");
   if(!claims||claims.recoveryVerified!==true||typeof claims.pin!=="string"||claims.pin!==claims.pinConfirmation||!validText(claims.challengeId))return Object.freeze({outcome:"rejected",code:"VERIFIED_RECOVERY_REQUIRED"});
   const pinHash=await hashPin(claims.pin);if(!pinHash)return Object.freeze({outcome:"rejected",code:"PIN_FORMAT_INVALID"});
   let now;try{now=clock.now();}catch{return Object.freeze({outcome:"unavailable",code:"CLOCK_UNAVAILABLE"});}
   if(!validTime(now))return Object.freeze({outcome:"unavailable",code:"CLOCK_UNAVAILABLE"});
   let recovered;try{recovered=await repository.recoverPin({identityId:claims.identityId,pinHash,eventId:claims.eventId,challengeId:claims.challengeId,now});}catch{return Object.freeze({outcome:"unavailable",code:"PIN_RECOVERY_UNAVAILABLE"});}
   return recovered===true?Object.freeze({outcome:"pin_reset",identityId:claims.identityId,sideEffects:true}):Object.freeze({outcome:"rejected",code:"PIN_RECOVERY_NOT_CONFIRMED"});
  }
 });
}
