function valid(v,max=500){return typeof v==="string"&&v.trim().length>0&&v.length<=max;}
function record(v){return v!==null&&typeof v==="object"&&!Array.isArray(v);}
function hex(v){return Array.from(v,b=>b.toString(16).padStart(2,"0")).join("");}
async function digest(v){return "sha256:"+hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v))));}
function token(){const b=new Uint8Array(32);crypto.getRandomValues(b);return hex(b);}
const TYPES=new Set(["application/pdf","image/jpeg","image/png"]);

/**
 * Durable, one-use confirmation for one exact WhatsApp attachment.
 * Metadata (including provider download URL) is encrypted; only its hash,
 * owner/task binding, expiry and decision state remain queryable.
 */
export function createNsfasMediaConfirmationService({repository,artifactSealer,clock,idGenerator,ttlMs=10*60*1000}={}){
 if(!repository||typeof repository.createPending!=="function"||typeof repository.consume!=="function"||typeof artifactSealer?.seal!=="function"||typeof artifactSealer?.open!=="function"||typeof clock?.now!=="function"||typeof idGenerator?.next!=="function")throw new TypeError("Media confirmation persistence dependencies are required");
 if(!Number.isSafeInteger(ttlMs)||ttlMs<60000||ttlMs>30*60*1000)throw new TypeError("Media confirmation lifetime is invalid");
 return Object.freeze({
  async prepare({actorId,identityId,taskId,eventId,providerEventId,downloadUrl,fileName,contentType,consentId,consentScope,consentPurposeHash,nsfasEvidence}={}){
   if(![actorId,identityId,taskId,eventId,providerEventId,fileName,downloadUrl].every(value=>valid(value))||fileName.length>180||!TYPES.has(contentType)||!valid(consentId)||consentScope!=="nsfas:appeal:prepare"||consentPurposeHash!=="sha256:3b5e2c4c31dad26dd22b9e518b6371b557813f5faea50efe12cb6850ab6262f5"||!record(nsfasEvidence)||![nsfasEvidence.caseId,nsfasEvidence.evidenceId,nsfasEvidence.evidenceType,nsfasEvidence.description,nsfasEvidence.appealGround].every(value=>valid(value))||nsfasEvidence.evidenceEventId!==providerEventId)return{outcome:"rejected",code:"MEDIA_CONFIRMATION_INVALID"};
   let url;try{url=new URL(downloadUrl);}catch{return{outcome:"rejected",code:"MEDIA_CONFIRMATION_INVALID"};}
   const host=url.hostname.toLowerCase(),parts=url.pathname.split("/");const trusted=(host==="api.greenapi.com"&&parts.length===4&&/^waInstance[0-9]+$/.test(parts[1])&&parts[2]==="downloadFile"&&/^[A-Za-z0-9_-]+$/.test(parts[3]))||(host.endsWith(".storage.greenapi.net")&&host.length>".storage.greenapi.net".length&&parts.length>=2&&parts.slice(1,-1).every(part=>/^[A-Za-z0-9_-]+$/.test(part)));if(url.protocol!=="https:"||url.username||url.password||url.port&&url.port!=="443"||url.search||url.hash||!trusted)return{outcome:"rejected",code:"MEDIA_CONFIRMATION_INVALID"};
   const confirmationId=idGenerator.next({kind:"media_confirmation",taskId});
   const selectionToken=token(),selectionHash=await digest(selectionToken),now=clock.now();
   if(!valid(confirmationId)||!valid(now)||Number.isNaN(Date.parse(now)))return{outcome:"unavailable",code:"MEDIA_CONFIRMATION_CLOCK_UNAVAILABLE"};
   const expiresAt=new Date(Date.parse(now)+ttlMs).toISOString();
   const metadata={actorId,identityId,taskId,downloadUrl,fileName,contentType,providerEventId,eventId,consentId,consentScope,consentPurposeHash,nsfasEvidence,selectionToken};
   const sealed=await artifactSealer.seal(metadata,{ownerId:actorId,eventId:confirmationId,purpose:"nsfas_media_confirmation:v1"});
   if(!sealed||!(sealed.ciphertext instanceof Uint8Array)||!sealed.ciphertext.length||!valid(sealed.hash,256))return{outcome:"unavailable",code:"MEDIA_CONFIRMATION_SEAL_FAILED"};
   let saved;try{saved=await repository.createPending({confirmationId,actorId,identityId,taskId,providerEventId,selectionHash,metadataCiphertext:sealed.ciphertext,metadataHash:sealed.hash,createdAt:now,expiresAt});}catch{return{outcome:"unavailable",code:"MEDIA_CONFIRMATION_PERSISTENCE_UNAVAILABLE"};}
   if(saved?.outcome==="existing"){
    let existing;try{existing=await artifactSealer.open({ciphertext:saved.metadataCiphertext,hash:saved.metadataHash},{ownerId:actorId,eventId:saved.confirmationId,purpose:"nsfas_media_confirmation:v1"});}catch{return{outcome:"unavailable",code:"MEDIA_CONFIRMATION_RECOVERY_UNAVAILABLE"};}
    const same=record(existing)&&existing.actorId===actorId&&existing.identityId===identityId&&existing.taskId===taskId&&existing.eventId===eventId&&existing.providerEventId===providerEventId&&existing.downloadUrl===downloadUrl&&existing.fileName===fileName&&existing.contentType===contentType&&existing.consentId===consentId&&existing.consentScope===consentScope&&existing.consentPurposeHash===consentPurposeHash&&JSON.stringify(existing.nsfasEvidence)===JSON.stringify(nsfasEvidence)&&/^[a-f0-9]{64}$/.test(existing.selectionToken||"")&&await digest(existing.selectionToken)===saved.selectionHash;
    if(!same)return{outcome:"rejected",code:"MEDIA_CONFIRMATION_ALREADY_EXISTS"};
    return{outcome:"pending",confirmationId:saved.confirmationId,allowSelectionId:"media:confirm:"+existing.selectionToken,declineSelectionId:"media:decline:"+existing.selectionToken,expiresAt:saved.expiresAt,sideEffects:false,reused:true};
   }
   if(saved?.outcome!=="created")return{outcome:"rejected",code:saved?.code??"MEDIA_CONFIRMATION_ALREADY_EXISTS"};
   return{outcome:"pending",confirmationId,allowSelectionId:"media:confirm:"+selectionToken,declineSelectionId:"media:decline:"+selectionToken,expiresAt,sideEffects:false};
  },
  async decide({actorId,identityId,selectionId,eventId}={}){
   if(![actorId,identityId,eventId,selectionId].every(value=>valid(value))||selectionId.length>256)return{outcome:"rejected",code:"MEDIA_CONFIRMATION_DECISION_INVALID"};
   const match=/^media:(confirm|decline):([a-f0-9]{64})$/.exec(selectionId);
   if(!match)return{outcome:"rejected",code:"MEDIA_CONFIRMATION_SELECTION_INVALID"};
   const selectionHash=await digest(match[2]),decision=match[1]==="confirm"?"CONFIRMED":"DECLINED";
   let consumed;try{consumed=await repository.consume({actorId,identityId,selectionHash,eventId,decision,decidedAt:clock.now()});}catch{return{outcome:"unavailable",code:"MEDIA_CONFIRMATION_PERSISTENCE_UNAVAILABLE"};}
   if(consumed?.outcome!=="consumed")return{outcome:consumed?.outcome==="unavailable"?"unavailable":"rejected",code:consumed?.code??"MEDIA_CONFIRMATION_NOT_ACTIVE"};
   if(decision==="DECLINED")return{outcome:"declined",taskId:consumed.taskId,sideEffects:false};
   let metadata;try{metadata=await artifactSealer.open({ciphertext:consumed.metadataCiphertext,hash:consumed.metadataHash},{ownerId:actorId,eventId:consumed.confirmationId,purpose:"nsfas_media_confirmation:v1"});}catch{return{outcome:"unavailable",code:"MEDIA_CONFIRMATION_METADATA_UNAVAILABLE"};}
   if(!record(metadata)||metadata.actorId!==actorId||metadata.identityId!==identityId||metadata.taskId!==consumed.taskId||metadata.providerEventId!==consumed.providerEventId||!/^([a-f0-9]{64})$/.test(metadata.selectionToken||"")||await digest(metadata.selectionToken)!==selectionHash||!valid(metadata.downloadUrl)||!valid(metadata.fileName)||!TYPES.has(metadata.contentType)||!valid(metadata.consentId)||metadata.consentScope!=="nsfas:appeal:prepare"||metadata.consentPurposeHash!=="sha256:3b5e2c4c31dad26dd22b9e518b6371b557813f5faea50efe12cb6850ab6262f5")return{outcome:"unavailable",code:"MEDIA_CONFIRMATION_METADATA_INVALID"};
   if(!record(metadata.nsfasEvidence)||![metadata.nsfasEvidence.caseId,metadata.nsfasEvidence.evidenceId,metadata.nsfasEvidence.evidenceType,metadata.nsfasEvidence.description,metadata.nsfasEvidence.appealGround].every(value=>valid(value))||metadata.nsfasEvidence.evidenceEventId!==metadata.providerEventId)return{outcome:"unavailable",code:"MEDIA_CONFIRMATION_EVIDENCE_INVALID"};
   return{outcome:"confirmed",confirmationId:consumed.confirmationId,taskId:consumed.taskId,providerEventId:consumed.providerEventId,consentId:metadata.consentId,consentScope:metadata.consentScope,consentPurposeHash:metadata.consentPurposeHash,metadata,sideEffects:false};
  }
 });
}
