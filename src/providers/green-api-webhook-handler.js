function valid(value,max=200){return typeof value==="string"&&value.trim().length>0&&value.length<=max;}
function validTime(value){return typeof value==="string"&&!Number.isNaN(Date.parse(value));}
function hex(bytes){return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");}
async function sha256(value){const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));return "sha256:"+hex(new Uint8Array(digest));}

/** Authenticated Green API outgoing status evidence. Incoming user events stay closed until Core composition exists. */
export function createGreenApiWebhookHandler({webhookToken,expectedInstanceId,deliveryEvidence,clock,hash=sha256}){
  if(!valid(webhookToken,4096)||!valid(expectedInstanceId)||!deliveryEvidence||typeof deliveryEvidence.record!=="function"||!clock||typeof clock.now!=="function") throw new TypeError("Green API webhook dependencies are required");
  return Object.freeze({async handle({rawBody,authorization}){
    if(!(rawBody instanceof Uint8Array)||rawBody.byteLength===0||rawBody.byteLength>1024*1024) return {outcome:"rejected",code:"INVALID_WEBHOOK_BODY"};
    if(typeof authorization!=="string"||authorization.length!==("Bearer "+webhookToken).length) return {outcome:"unauthorized"};
    let mismatch=0;const expected="Bearer "+webhookToken;for(let i=0;i<expected.length;i++) mismatch|=expected.charCodeAt(i)^(authorization.charCodeAt(i)||0);
    if(mismatch!==0) return {outcome:"unauthorized"};
    let payload;try{payload=JSON.parse(new TextDecoder().decode(rawBody));}catch{return {outcome:"rejected",code:"INVALID_PROVIDER_JSON"};}
    if(payload?.instanceData?.idInstance!==expectedInstanceId) return {outcome:"rejected",code:"WRONG_GREEN_API_INSTANCE"};
    const type=payload?.typeWebhook;
    if(type==="incomingMessageReceived") return {outcome:"core_not_ready"};
    if(type!=="outgoingMessageStatus") return {outcome:"accepted",ignored:1};
    if(payload.sendByApi!==true||!valid(payload.idMessage)||!valid(payload.status)||!valid(payload.chatId)) return {outcome:"rejected",code:"INVALID_GREEN_API_STATUS"};
    if(!["sent","delivered","read","failed","noAccount"].includes(payload.status)) return {outcome:"accepted",ignored:1};
    const seconds=Number(payload.timestamp);if(!Number.isSafeInteger(seconds)||seconds<1||seconds>253402300799) return {outcome:"rejected",code:"INVALID_PROVIDER_TIMESTAMP"};
    const receivedAt=clock.now();if(!validTime(receivedAt)) return {outcome:"unavailable",code:"CLOCK_UNAVAILABLE"};
    const providerTimestamp=new Date(seconds*1000).toISOString();
    const canonical=JSON.stringify({instanceId:expectedInstanceId,providerMessageId:payload.idMessage,status:payload.status,providerTimestamp});
    let evidenceHash;try{evidenceHash=await hash(canonical);}catch{return {outcome:"unavailable",code:"EVIDENCE_HASH_UNAVAILABLE"};}
    try{
      const result=await deliveryEvidence.record({evidenceId:"greenapi-status:"+evidenceHash.slice(7),providerAccountId:expectedInstanceId,providerMessageId:payload.idMessage,status:payload.status,providerTimestamp,receivedAt,evidenceHash});
      if(result?.outcome==="recorded"||result?.outcome==="duplicate"||result?.outcome==="unmatched") return {outcome:"accepted",...result};
      return {outcome:"unavailable",code:result?.code||"EVIDENCE_REJECTED"};
    }catch{return {outcome:"unavailable",code:"EVIDENCE_PERSISTENCE_UNAVAILABLE"};}
  }});
}
