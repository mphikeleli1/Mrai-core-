function valid(value,max=200){return typeof value==="string"&&value.trim().length>0&&value.length<=max;}
function validTime(value){return typeof value==="string"&&!Number.isNaN(Date.parse(value));}
function hex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
function fromHex(value){if(typeof value!=="string"||!/^(?:[a-f0-9]{2})+$/i.test(value))return null;return Uint8Array.from(value.match(/.{2}/g),part=>parseInt(part,16));}
async function digest(value){const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return new Uint8Array(bytes);}
async function hmac(keyBytes,value){const key=await crypto.subtle.importKey("raw",keyBytes,{name:"HMAC",hash:"SHA-256"},false,["sign"]);return new Uint8Array(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(value)));}
function canonicalProof(claims,context){return JSON.stringify({channel:claims.channel,subjectHash:claims.subjectHash,eventId:context.eventId,providerEventId:context.providerEventId,eventType:context.eventType,receivedAt:context.receivedAt,payloadHash:context.payloadHash??null});}
function validKey(value){return typeof value==="string"&&value.length>=32&&value.length<=4096;}

/** Separate server-held HMAC keys derive pseudonymous subjects and bind proofs to one provider event. */
export function createGreenApiIdentityProofIssuer({subjectHashKey,proofSigningKey}){
 if(!validKey(subjectHashKey)||!validKey(proofSigningKey)||subjectHashKey===proofSigningKey)throw new TypeError("Separate Green API identity and proof keys are required");
 const subjectKey=new TextEncoder().encode(subjectHashKey),signingKey=new TextEncoder().encode(proofSigningKey);
 return Object.freeze({async issue({subject,context}){
  if(!valid(subject,160)||!context||!valid(context.eventId)||!valid(context.providerEventId)||!["text","button","list","media_document"].includes(context.eventType)||!validTime(context.receivedAt)||(context.eventType!=="text"&&!/^sha256:[a-f0-9]{64}$/i.test(context.payloadHash||"")))throw new TypeError("Invalid Green API identity proof input");
  const subjectHash=hex(await hmac(subjectKey,"whatsapp:"+subject));
  const claims={channel:"whatsapp",subjectHash};
  const signature=hex(await hmac(signingKey,canonicalProof(claims,context)));
  return Object.freeze({...claims,signature});
 }});
}

/** Verifies only proofs minted by the authenticated Green API ingress boundary. */
export function createGreenApiIdentityProofVerifier({proofSigningKey}){
 if(!validKey(proofSigningKey))throw new TypeError("Green API proof signing key is required");
 const keyBytes=new TextEncoder().encode(proofSigningKey);
 return Object.freeze({async verify(proof,context){
  if(!proof||proof.channel!=="whatsapp"||!/^[a-f0-9]{64}$/i.test(proof.subjectHash||"")||typeof proof.signature!=="string")return null;
  const supplied=fromHex(proof.signature);if(!supplied||supplied.length!==32)return null;
  const expected=await hmac(keyBytes,canonicalProof(proof,context));
  let mismatch=0;for(let i=0;i<expected.length;i++)mismatch|=expected[i]^supplied[i];
  return mismatch===0?{verified:true,channel:"whatsapp",subjectHash:proof.subjectHash}:null;
 }});
}


/** Cryptographically random event IDs; provider IDs remain the deduplication authority. */
export function createGreenApiEventIdFactory({randomUUID=()=>crypto.randomUUID()}={}){
 if(typeof randomUUID!=="function")throw new TypeError("Cryptographic UUID source is required");
 return Object.freeze({create(){const value=randomUUID();if(!valid(value,200))throw new TypeError("Invalid generated event ID");return value;}});
}

function textFromMessage(data){
 if(data?.typeMessage==="textMessage")return data.textMessageData?.textMessage;
 if(data?.typeMessage==="extendedTextMessage")return data.extendedTextMessageData?.text;
 return null;
}
function documentAttachment(data){
 if(data?.typeMessage!=="documentMessage")return null;
 const file=data.fileMessageData;
 if(!valid(file?.downloadUrl,2048)||!valid(file?.fileName,180)||/[\\/\\x00-\\x1F]/.test(file.fileName)||!["application/pdf","image/jpeg","image/png"].includes(file?.mimeType))return null;
 return {downloadUrl:file.downloadUrl,fileName:file.fileName,contentType:file.mimeType};
}
function structuredSelection(data){
 if(data?.typeMessage==="buttonsResponseMessage"){const v=data.buttonsResponseMessage;if(!valid(v?.selectedButtonId,256)||!valid(v?.stanzaId,200))return null;return {eventType:"button",payload:{selectionKind:"button",selectionId:v.selectedButtonId,selectionLabel:valid(v.selectedButtonText,256)?v.selectedButtonText:null,stanzaId:v.stanzaId}};}
 if(data?.typeMessage==="listResponseMessage"){const v=data.listResponseMessage;if(v?.listType!==1||!valid(v?.singleSelectReply,256)||!valid(v?.stanzaId,200))return null;return {eventType:"list",payload:{selectionKind:"list",selectionId:v.singleSelectReply,selectionLabel:valid(v.title,256)?v.title:null,stanzaId:v.stanzaId}};}
 // Green API's documented reply-button selection webhook uses templateButtonReplyMessage.
 if(data?.typeMessage==="templateButtonReplyMessage"){const v=data.templateButtonReplyMessage;if(!valid(v?.selectedId,256)||!valid(v?.stanzaId,200))return null;return {eventType:"button",payload:{selectionKind:"button",selectionId:v.selectedId,selectionLabel:valid(v.selectedDisplayText,256)?v.selectedDisplayText:null,stanzaId:v.stanzaId}};}
 return null;
}

/** Authenticated Green API webhook: persists status evidence or hands normalized text to the one Core ingress. */
export function createGreenApiWebhookHandler({webhookToken,expectedInstanceId,deliveryEvidence,inboundCore,identityProofIssuer,eventIdFactory,clock,hash=async value=>"sha256:"+hex(await digest(value))}){
 if(!valid(webhookToken,4096)||!valid(expectedInstanceId)||!deliveryEvidence||typeof deliveryEvidence.record!=="function"||!clock||typeof clock.now!=="function")throw new TypeError("Green API webhook dependencies are required");
 const hasInbound=!!inboundCore&&typeof inboundCore.handle==="function"&&identityProofIssuer&&typeof identityProofIssuer.issue==="function"&&eventIdFactory&&typeof eventIdFactory.create==="function";
 return Object.freeze({async handle({rawBody,authorization}){
  if(!(rawBody instanceof Uint8Array)||rawBody.byteLength===0||rawBody.byteLength>1024*1024)return {outcome:"rejected",code:"INVALID_WEBHOOK_BODY"};
  if(typeof authorization!=="string"||authorization.length!==("Bearer "+webhookToken).length)return {outcome:"unauthorized"};
  let mismatch=0;const expected="Bearer "+webhookToken;for(let i=0;i<expected.length;i++)mismatch|=expected.charCodeAt(i)^(authorization.charCodeAt(i)||0);
  if(mismatch!==0)return {outcome:"unauthorized"};
  let payload;try{payload=JSON.parse(new TextDecoder().decode(rawBody));}catch{return {outcome:"rejected",code:"INVALID_PROVIDER_JSON"};}
  if(payload?.instanceData?.idInstance!==expectedInstanceId)return {outcome:"rejected",code:"WRONG_GREEN_API_INSTANCE"};
  const type=payload?.typeWebhook;
  if(type==="incomingMessageReceived"){
   if(!hasInbound)return {outcome:"core_not_ready"};
   const message=payload.messageData,content=textFromMessage(message),selection=structuredSelection(message),attachment=documentAttachment(message);
   const chatId=payload.senderData?.chatId,sender=payload.senderData?.sender;
   if(!valid(payload.idMessage)||!valid(chatId,160)||!chatId.endsWith("@c.us")||!valid(sender,160)||sender!==chatId)return {outcome:"unsupported_inbound"};
   if((content==null&&!selection&&!attachment)||(content!=null&&(typeof content!=="string"||content.trim().length===0||content.length>12000))||(message?.typeMessage==="documentMessage"&&!attachment))return {outcome:"unsupported_inbound"};
   const receivedAt=clock.now();if(!validTime(receivedAt))return {outcome:"unavailable",code:"CLOCK_UNAVAILABLE"};
   let eventId;try{eventId=eventIdFactory.create();}catch{return {outcome:"unavailable",code:"EVENT_ID_UNAVAILABLE"};}
   if(!valid(eventId))return {outcome:"unavailable",code:"EVENT_ID_UNAVAILABLE"};
   const eventType=attachment?"media_document":selection?.eventType??"text",normalizedPayload=attachment??selection?.payload??{content};
   let payloadHash;try{payloadHash=await hash(JSON.stringify(normalizedPayload));}catch{return {outcome:"unavailable",code:"PAYLOAD_HASH_UNAVAILABLE"};}
   if(!/^sha256:[a-f0-9]{64}$/i.test(payloadHash||""))return {outcome:"unavailable",code:"PAYLOAD_HASH_INVALID"};
   const context={eventId,providerEventId:payload.idMessage,eventType,receivedAt,payloadHash};
   let identityProof;try{identityProof=await identityProofIssuer.issue({subject:sender,context});}catch{return {outcome:"unavailable",code:"IDENTITY_PROOF_UNAVAILABLE"};}
   let result;try{result=await inboundCore.handle({...context,eventType,identityProof,...((selection||attachment)?{payload:normalizedPayload,providerProof:{payloadHash}}:{content})});}catch{return {outcome:"unavailable",code:"CORE_INGRESS_UNAVAILABLE"};}
   if(result?.outcome==="rejected")return {outcome:"unavailable",code:result.code||"CORE_REJECTED_INBOUND"};
   if(result?.replyQueued===true||["proposal_ready","clarification_required","already_completed","in_progress","verified_event_received"].includes(result?.outcome))return {outcome:"accepted",coreOutcome:result.outcome};
   return {outcome:"unavailable",code:"CORE_OUTCOME_UNCONFIRMED"};
  }
  if(type!=="outgoingMessageStatus")return {outcome:"accepted",ignored:1};
  if(payload.sendByApi!==true||!valid(payload.idMessage)||!valid(payload.status)||!valid(payload.chatId))return {outcome:"rejected",code:"INVALID_GREEN_API_STATUS"};
  if(!["sent","delivered","read","failed","noAccount"].includes(payload.status))return {outcome:"accepted",ignored:1};
  const seconds=Number(payload.timestamp);if(!Number.isSafeInteger(seconds)||seconds<1||seconds>253402300799)return {outcome:"rejected",code:"INVALID_PROVIDER_TIMESTAMP"};
  const receivedAt=clock.now();if(!validTime(receivedAt))return {outcome:"unavailable",code:"CLOCK_UNAVAILABLE"};
  const providerTimestamp=new Date(seconds*1000).toISOString();
  const canonical=JSON.stringify({instanceId:expectedInstanceId,providerMessageId:payload.idMessage,status:payload.status,providerTimestamp});
  let evidenceHash;try{evidenceHash=await hash(canonical);}catch{return {outcome:"unavailable",code:"EVIDENCE_HASH_UNAVAILABLE"};}
  try{
   const result=await deliveryEvidence.record({evidenceId:"greenapi-status:"+evidenceHash.slice(7),providerAccountId:expectedInstanceId,providerMessageId:payload.idMessage,status:payload.status,providerTimestamp,receivedAt,evidenceHash});
   if(["recorded","duplicate"].includes(result?.outcome))return {...result,outcome:"accepted",evidenceOutcome:result.outcome};
   // Keep the callback retryable until the send receipt has linked idMessage to an outbox row.
   return {outcome:"unavailable",code:result?.outcome==="unmatched"?"STATUS_RECEIPT_NOT_YET_LINKED":result?.code||"EVIDENCE_REJECTED"};
  }catch{return {outcome:"unavailable",code:"EVIDENCE_PERSISTENCE_UNAVAILABLE"};}
 }});
}
