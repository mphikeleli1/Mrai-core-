const MAX_BYTES=10*1024*1024;
const ALLOWED_TYPES=new Set(["application/pdf","image/jpeg","image/png"]);
const NSFAS_MEDIA_PURPOSE_HASH="sha256:3b5e2c4c31dad26dd22b9e518b6371b557813f5faea50efe12cb6850ab6262f5";
const valid=v=>typeof v==="string"&&v.trim().length>0&&v.length<=200;

function trustedDownloadUrl(value){
 if(typeof value!=="string"||value.length>2048)return false;
 let url;try{url=new URL(value);}catch{return false;}
 if(url.protocol!=="https:"||url.username||url.password||url.port&&url.port!=="443"||url.search||url.hash)return false;
 const host=url.hostname.toLowerCase(),parts=url.pathname.split("/");
 if(host==="api.greenapi.com")return parts.length===4&&/^waInstance[0-9]+$/.test(parts[1])&&parts[2]==="downloadFile"&&/^[A-Za-z0-9_-]+$/.test(parts[3]);
 const fileName=parts.at(-1),dot=fileName.lastIndexOf(".");
 return host.endsWith(".storage.greenapi.net")&&host.length>".storage.greenapi.net".length&&parts.length>=2&&parts.slice(1,-1).every(part=>/^[A-Za-z0-9_-]+$/.test(part))&&dot>0&&/^[A-Za-z0-9_-]+$/.test(fileName.slice(0,dot))&&/^[A-Za-z0-9]{2,8}$/.test(fileName.slice(dot+1));
}

async function boundedBody(response,maxBytes){
 const declared=Number(response.headers.get("content-length"));
 if(Number.isFinite(declared)&&declared>maxBytes)throw new Error("MEDIA_TOO_LARGE");
 if(!response.body||typeof response.body.getReader!=="function")throw new Error("MEDIA_BODY_UNAVAILABLE");
 const reader=response.body.getReader(),parts=[];let size=0;
 try{
  while(true){
   const {value,done}=await reader.read();if(done)break;
   if(!(value instanceof Uint8Array))throw new Error("MEDIA_BODY_INVALID");
   size+=value.length;if(size>maxBytes)throw new Error("MEDIA_TOO_LARGE");
   parts.push(value);
  }
 }catch(error){try{await reader.cancel();}catch{}throw error;}finally{reader.releaseLock();}
 if(size<1)throw new Error("MEDIA_EMPTY");
 const bytes=new Uint8Array(size);let offset=0;
 for(const part of parts){bytes.set(part,offset);offset+=part.length;}
 return bytes;
}

/**
 * Consent-gated Green API media intake. It never follows redirects, never
 * downloads before checking the exact active task grant, and delegates all
 * encryption and malware checks to the shared Vault service.
 */
export function createGreenApiMediaIntakeService({consentService,vaultService,nsfasCaseService,fetchImpl=fetch}={}){
 if(!consentService||typeof consentService.activeGrantForTask!=="function"||!vaultService||typeof vaultService.upload!=="function"||!nsfasCaseService||typeof nsfasCaseService.addEvidenceReference!=="function"||typeof fetchImpl!=="function")throw new TypeError("Consent, Vault and download ports are required");
 return Object.freeze({
  async ingest({actorId,taskId,eventId,downloadUrl,fileName,contentType,scope,purposeHash,consentId,vaultAccessGrant,nsfasEvidence}={}){
   if(!valid(actorId)||!valid(taskId)||!valid(eventId)||!valid(fileName)||fileName.length>180||!ALLOWED_TYPES.has(contentType)||scope!=="nsfas:appeal:prepare"||purposeHash!==NSFAS_MEDIA_PURPOSE_HASH||!valid(consentId)||!trustedDownloadUrl(downloadUrl)||!nsfasEvidence||!valid(nsfasEvidence.caseId)||!valid(nsfasEvidence.evidenceId)||!valid(nsfasEvidence.evidenceType)||!valid(nsfasEvidence.description)||nsfasEvidence.ownerConfirmed!==true||!valid(nsfasEvidence.evidenceEventId))return{ok:false,code:"MEDIA_INTAKE_REQUEST_INVALID"};
   let grant;
   try{grant=await consentService.activeGrantForTask({actorId,taskId,scope,purposeHash});}catch{return{ok:false,code:"MEDIA_CONSENT_CHECK_UNAVAILABLE"};}
   if(!grant||grant.actorId!==actorId||grant.scope!==scope||grant.purposeHash!==purposeHash||grant.consentId!==consentId)return{ok:false,code:"MEDIA_EXACT_TASK_CONSENT_REQUIRED"};
   if(!valid(vaultAccessGrant))return{ok:false,code:"VAULT_ACCESS_AUTHENTICATION_REQUIRED"};
   let response;
   try{response=await fetchImpl(downloadUrl,{method:"GET",redirect:"manual",headers:{accept:contentType},signal:AbortSignal.timeout(15000)});}catch{return{ok:false,code:"MEDIA_DOWNLOAD_UNAVAILABLE"};}
   if(response.status>=300&&response.status<400)return{ok:false,code:"MEDIA_REDIRECT_REJECTED"};
   if(!response.ok)return{ok:false,code:"MEDIA_DOWNLOAD_UNAVAILABLE"};
   const responseType=(response.headers.get("content-type")||"").split(";")[0].trim().toLowerCase();
   if(responseType!==contentType)return{ok:false,code:"MEDIA_CONTENT_TYPE_MISMATCH"};
   let bytes;try{bytes=await boundedBody(response,MAX_BYTES);}catch(error){return{ok:false,code:error?.message==="MEDIA_TOO_LARGE"?"MEDIA_TOO_LARGE":"MEDIA_BODY_INVALID"};}
   let stored;
   try{stored=await vaultService.upload({actorId,eventId,fileName,contentType,bytes,vaultAccessGrant,consentAuthorization:{actorId,taskId,consentId:grant.consentId,scope,purposeHash}});}catch{return{ok:false,code:"MEDIA_VAULT_UNAVAILABLE"};}
   if(!stored?.ok)return{ok:false,code:stored?.code??"MEDIA_VAULT_UNAVAILABLE"};
   let linked;try{linked=await nsfasCaseService.addEvidenceReference({actorId,eventId:nsfasEvidence.evidenceEventId,taskId,caseId:nsfasEvidence.caseId,evidenceId:nsfasEvidence.evidenceId,vaultItemRef:stored.itemRef,evidenceType:nsfasEvidence.evidenceType,description:nsfasEvidence.description,ownerConfirmed:true,consentId:grant.consentId,purposeHash});}catch{return{ok:false,code:"MEDIA_EVIDENCE_LINK_PENDING",itemRef:stored.itemRef};}
   if(!linked?.ok)return{ok:false,code:"MEDIA_EVIDENCE_LINK_PENDING",itemRef:stored.itemRef,linkCode:linked?.code??"NSFAS_EVIDENCE_LINK_FAILED"};
   return{ok:true,itemRef:stored.itemRef,metadata:stored.metadata,verificationStatus:stored.verificationStatus,evidenceId:nsfasEvidence.evidenceId};
  }
 });
}
