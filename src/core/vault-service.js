const MAX_BYTES=10*1024*1024;
const TYPES=new Set(["application/pdf","image/jpeg","image/png"]);
const NSFAS_MEDIA_STORAGE_PURPOSE_HASH="sha256:3b5e2c4c31dad26dd22b9e518b6371b557813f5faea50efe12cb6850ab6262f5";
const valid=v=>typeof v==="string"&&v.trim().length>0&&v.length<=500;
const hash=v=>typeof v==="string"&&/^sha256:[a-f0-9]{64}$/i.test(v);
const hex=v=>typeof v==="string"&&/^[a-f0-9]{64}$/i.test(v);
const toHex=b=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
async function digest(bytes){return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)));}
function sniff(bytes,type){
 if(type==="application/pdf")return bytes.length>=5&&new TextDecoder().decode(bytes.slice(0,5))==="%PDF-";
 if(type==="image/png")return bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v);
 if(type==="image/jpeg")return bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
 return false;
}
const ACCESS_SCOPES=Object.freeze({
 write:new Set(["vault:write","nsfas:appeal:prepare","professional-work:write","trades:write"]),
 read:new Set(["vault:read","nsfas:case:read","nsfas:appeal:prepare","professional-work:read","trades:read"]),
 delete:new Set(["vault:delete","nsfas:appeal:prepare","professional-work:write","trades:write"])
});
function validAuthorization(v,actorId,operation){
 return !!v&&ACCESS_SCOPES[operation]?.has(v.scope)&&valid(v.taskId)&&valid(v.consentId)&&hash(v.purposeHash)&&v.actorId===actorId;
}
export function createVaultService({bucket,repository,consentRepository,vaultAccessVerifier=null,malwareScanner=null,keyHex,keyVersion="v1",clock=()=>new Date().toISOString(),randomUUID=()=>crypto.randomUUID()}){
 if(!bucket||typeof bucket.put!=="function"||typeof bucket.get!=="function"||typeof bucket.delete!=="function")throw new TypeError("Private object storage binding is required");
 if(!repository||typeof repository.get!=="function"||typeof repository.put!=="function"||typeof repository.softDelete!=="function"||typeof repository.reserveUpload!=="function"||typeof repository.completeUpload!=="function")throw new TypeError("Vault repository with upload idempotency is required");
 if(!consentRepository||typeof consentRepository.getActiveGrantForTask!=="function")throw new TypeError("Task-bound consent repository is required");
 if(!hex(keyHex))throw new TypeError("Vault encryption key must be 32-byte hex");
 const raw=Uint8Array.from(keyHex.match(/.{2}/g),x=>parseInt(x,16));
 let keyPromise;
 const key=()=>keyPromise??=(crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["encrypt","decrypt"]));
 async function encrypt(bytes,aad){const iv=crypto.getRandomValues(new Uint8Array(12));const data=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:new TextEncoder().encode(aad)},await key(),bytes));const out=new Uint8Array(12+data.length);out.set(iv);out.set(data,12);return out;}
 async function decrypt(bytes,aad){if(!(bytes instanceof Uint8Array)||bytes.length<28)throw new Error("Invalid encrypted Vault object");return new Uint8Array(await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(0,12),additionalData:new TextEncoder().encode(aad)},await key(),bytes.slice(12)));}
 async function hasVaultAccess(actorId,operation,accessGrant){
  if(typeof vaultAccessVerifier?.verify!=="function"||!valid(accessGrant))return false;
  let result;try{result=await vaultAccessVerifier.verify({actorId,accessGrant,operation,now:clock()});}catch{return false;}
  return result?.valid===true&&result.actorId===actorId&&valid(result.sessionId)&&Number.isFinite(Date.parse(result.expiresAt))&&Date.parse(result.expiresAt)>Date.parse(clock());
 }
 async function allowed(actorId,operation,authorization){
  if(!validAuthorization(authorization,actorId,operation))return false;
  try{return !!await consentRepository.getActiveGrantForTask({actorId,taskId:authorization.taskId,consentId:authorization.consentId,scope:authorization.scope,purposeHash:authorization.purposeHash,now:clock()});}catch{return false;}
 }
 function publicMetadata(metadata){return{fileName:metadata.fileName,contentType:metadata.contentType,size:metadata.size,sha256:metadata.sha256};}
 async function replayResult(reservation,actorId){
  const row=await repository.get({itemId:reservation.itemId,ownerActorId:actorId});
  if(!row||row.deletedAt||row.ciphertextObjectKey!==reservation.ciphertextObjectKey||row.encryptionKeyVersion!==keyVersion)return{ok:false,code:"VAULT_UPLOAD_EVENT_ALREADY_CONSUMED"};
  try{
   const metadata=JSON.parse(new TextDecoder().decode(await decrypt(row.encryptedMetadata,"mrai-vault:"+row.itemId+":metadata")));
   return{ok:true,itemRef:row.itemId,metadata:publicMetadata(metadata),verificationStatus:"CONTENT_HASHED_NOT_REVIEWED",replayed:true};
  }catch{return{ok:false,code:"VAULT_UPLOAD_RECOVERY_REQUIRED"};}
 }
 return Object.freeze({
  readiness:typeof vaultAccessVerifier?.verify!=="function"?"BLOCKED_VAULT_ACCESS_VERIFIER_NOT_CONFIGURED":malwareScanner&&typeof malwareScanner.scan==="function"?"CONFIGURED":"BLOCKED_MALWARE_SCANNER_NOT_CONFIGURED",
  async upload({actorId,eventId,fileName,contentType,bytes,consentAuthorization,vaultAccessGrant}){
   if(!valid(actorId)||!valid(eventId)||!valid(fileName)||fileName.length>180||!TYPES.has(contentType)||!(bytes instanceof Uint8Array)||bytes.length<1||bytes.length>MAX_BYTES||!sniff(bytes,contentType))return{ok:false,code:"VAULT_FILE_INVALID"};
   if(!await allowed(actorId,"write",consentAuthorization))return{ok:false,code:"VAULT_WRITE_EXACT_CONSENT_REQUIRED"};
   // Only the separate NSFAS document-storage consent removes the Vault PIN
   // session for this upload. Ordinary appeal-preparation consent is insufficient.
   const consentOnlyNsfasUpload=consentAuthorization?.scope==="nsfas:appeal:prepare"&&consentAuthorization?.purposeHash===NSFAS_MEDIA_STORAGE_PURPOSE_HASH;
   if(!consentOnlyNsfasUpload&&!await hasVaultAccess(actorId,"write",vaultAccessGrant))return{ok:false,code:"VAULT_ACCESS_AUTHENTICATION_REQUIRED"};
   if(!malwareScanner||typeof malwareScanner.scan!=="function")return{ok:false,code:"VAULT_MALWARE_SCANNER_NOT_CONFIGURED"};
   const expectedSha256=await digest(bytes);
   let scan;try{scan=await malwareScanner.scan({bytes:bytes.slice(),contentType,fileName});}catch{return{ok:false,code:"VAULT_MALWARE_SCAN_UNAVAILABLE"};}
   if(scan?.outcome==="infected")return{ok:false,code:"VAULT_MALWARE_DETECTED"};
   if(!scan||scan.outcome!=="clean"||!valid(scan.engine)||!valid(scan.signatureVersion)||!valid(scan.scannedAt)||Number.isNaN(Date.parse(scan.scannedAt))||!valid(scan.signatureUpdatedAt)||Number.isNaN(Date.parse(scan.signatureUpdatedAt))||Date.parse(clock())-Date.parse(scan.signatureUpdatedAt)<-5*60*1000||Date.parse(clock())-Date.parse(scan.signatureUpdatedAt)>48*60*60*1000||scan.sha256!==expectedSha256)return{ok:false,code:"VAULT_MALWARE_SCAN_UNAVAILABLE"};
   const safeFileName=fileName.replace(/[\/\\\\\x00-\x1F]/g,"_");
   const metadata={fileName:safeFileName,contentType,size:bytes.length,sha256:expectedSha256};
   const fingerprint=new TextEncoder().encode(JSON.stringify(metadata));
   const fingerprintAad="mrai-vault-upload:"+actorId+":"+eventId;
   const encryptedFingerprint=await encrypt(fingerprint,fingerprintAad);
   const proposedItemId="vault:"+randomUUID(),proposedObjectKey="private/"+randomUUID(),now=clock();
   let reservation;
   try{
    reservation=await repository.reserveUpload({ownerActorId:actorId,eventId,itemId:proposedItemId,ciphertextObjectKey:proposedObjectKey,encryptedRequestFingerprint:encryptedFingerprint,createdAt:now});
   }catch{return{ok:false,code:"VAULT_UPLOAD_RESERVATION_UNAVAILABLE"};}
   if(!reservation?.ok)return{ok:false,code:reservation?.code??"VAULT_UPLOAD_RESERVATION_UNAVAILABLE"};
   let previousFingerprint;
   try{previousFingerprint=await decrypt(reservation.encryptedRequestFingerprint,fingerprintAad);}catch{return{ok:false,code:"VAULT_UPLOAD_RESERVATION_INVALID"};}
   if(previousFingerprint.length!==fingerprint.length||previousFingerprint.some((v,i)=>v!==fingerprint[i]))return{ok:false,code:"VAULT_UPLOAD_EVENT_REPLAY_MISMATCH"};
   if(reservation.status==="STORED")return replayResult(reservation,actorId);
   if(reservation.status!=="PENDING")return{ok:false,code:"VAULT_UPLOAD_RESERVATION_INVALID"};
   const purpose="mrai-vault:"+reservation.itemId;
   const encryptedMetadata=await encrypt(new TextEncoder().encode(JSON.stringify(metadata)),purpose+":metadata");
   const encryptedObject=await encrypt(bytes,purpose+":content");
   try{
    await bucket.put(reservation.ciphertextObjectKey,encryptedObject,{httpMetadata:{contentType:"application/octet-stream"},customMetadata:{keyVersion}});
    const saved=await repository.put({itemId:reservation.itemId,ownerActorId:actorId,ciphertextObjectKey:reservation.ciphertextObjectKey,encryptedMetadata,encryptionKeyVersion:keyVersion,createdAt:reservation.createdAt??now});
    if(!saved)return{ok:false,code:"VAULT_UPLOAD_RECOVERY_REQUIRED"};
    const completed=await repository.completeUpload({ownerActorId:actorId,eventId,itemId:reservation.itemId,updatedAt:clock()});
    if(!completed)return{ok:false,code:"VAULT_UPLOAD_RECOVERY_REQUIRED"};
    return{ok:true,itemRef:reservation.itemId,metadata:publicMetadata(metadata),verificationStatus:"CONTENT_HASHED_NOT_REVIEWED"};
   }catch{return{ok:false,code:"VAULT_STORAGE_UNAVAILABLE"};}
  },
  async verifyReference({actorId,vaultItemRef}){
   if(!valid(actorId)||!valid(vaultItemRef))return{ok:false};
   const row=await repository.get({itemId:vaultItemRef,ownerActorId:actorId});
   return row&&!row.deletedAt&&row.encryptionKeyVersion===keyVersion?{ok:true,ownerActorId:row.ownerActorId,vaultItemRef}:{ok:false};
  },
  async download({actorId,itemRef,consentAuthorization,vaultAccessGrant}){
   if(!valid(actorId)||!valid(itemRef))return{ok:false,code:"VAULT_REFERENCE_INVALID"};
   if(!await hasVaultAccess(actorId,"read",vaultAccessGrant))return{ok:false,code:"VAULT_ACCESS_AUTHENTICATION_REQUIRED"};
   if(!await allowed(actorId,"read",consentAuthorization))return{ok:false,code:"VAULT_READ_EXACT_CONSENT_REQUIRED"};
   const row=await repository.get({itemId:itemRef,ownerActorId:actorId});
   if(!row||row.deletedAt||row.encryptionKeyVersion!==keyVersion)return{ok:false,code:"VAULT_ITEM_NOT_FOUND"};
   try{
    const object=await bucket.get(row.ciphertextObjectKey);if(!object)return{ok:false,code:"VAULT_OBJECT_NOT_FOUND"};
    const metadata=JSON.parse(new TextDecoder().decode(await decrypt(row.encryptedMetadata,"mrai-vault:"+itemRef+":metadata")));
    const content=await decrypt(new Uint8Array(await object.arrayBuffer()),"mrai-vault:"+itemRef+":content");
    if(content.length!==metadata.size||await digest(content)!==metadata.sha256)return{ok:false,code:"VAULT_INTEGRITY_CHECK_FAILED"};
    return{ok:true,metadata,bytes:content,verificationStatus:"CONTENT_HASHED_NOT_REVIEWED"};
   }catch{return{ok:false,code:"VAULT_DECRYPTION_FAILED"};}
  },
  async delete({actorId,itemRef,eventId,consentAuthorization,vaultAccessGrant}){
   if(!valid(actorId)||!valid(itemRef)||!valid(eventId))return{ok:false,code:"VAULT_DELETE_REQUEST_INVALID"};
   if(!await hasVaultAccess(actorId,"delete",vaultAccessGrant))return{ok:false,code:"VAULT_ACCESS_AUTHENTICATION_REQUIRED"};
   if(!await allowed(actorId,"delete",consentAuthorization))return{ok:false,code:"VAULT_DELETE_EXACT_CONSENT_REQUIRED"};
   const row=await repository.get({itemId:itemRef,ownerActorId:actorId});
   if(!row||row.deletedAt)return{ok:false,code:"VAULT_ITEM_NOT_FOUND"};
   const removed=await repository.softDelete({itemId:itemRef,ownerActorId:actorId,deletedAt:clock(),eventId});
   if(!removed)return{ok:false,code:"VAULT_DELETE_FAILED"};
   try{await bucket.delete(row.ciphertextObjectKey);}catch{return{ok:false,code:"VAULT_DELETE_STORAGE_PENDING"};}
   return{ok:true,deleted:true};
  }
 });
}
