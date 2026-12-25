function valid(v,max=500){return typeof v==="string"&&v.trim().length>0&&v.length<=max;}
function changed(result){return result&&result.success!==false&&result.meta?.changes===1;}
export function createD1NsfasMediaConfirmationRepository(db){
 if(!db||typeof db.prepare!=="function")throw new TypeError("Cloudflare D1 is required");
 return Object.freeze({
  async createPending(v){
   if(!v||![v.confirmationId,v.actorId,v.identityId,v.taskId,v.providerEventId,v.selectionHash,v.metadataHash,v.createdAt,v.expiresAt].every(value=>valid(value))||!(v.metadataCiphertext instanceof Uint8Array)||!v.metadataCiphertext.length)return{outcome:"rejected",code:"INVALID_MEDIA_CONFIRMATION"};
   const r=await db.prepare("INSERT INTO nsfas_media_confirmations (confirmation_id,actor_id,identity_id,task_id,provider_event_id,selection_hash,metadata_ciphertext,metadata_hash,status,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?,'PENDING',?,?) ON CONFLICT(actor_id,provider_event_id) DO NOTHING").bind(v.confirmationId,v.actorId,v.identityId,v.taskId,v.providerEventId,v.selectionHash,v.metadataCiphertext,v.metadataHash,v.createdAt,v.expiresAt).run();
   if(changed(r))return{outcome:"created"};
   if(r?.success===false)throw new Error("Media confirmation insert failed");
   const existing=await db.prepare("SELECT confirmation_id,selection_hash,metadata_ciphertext,metadata_hash,expires_at FROM nsfas_media_confirmations WHERE actor_id=? AND provider_event_id=? AND status='PENDING' AND expires_at>? LIMIT 1").bind(v.actorId,v.providerEventId,v.createdAt).first();
   return existing?{outcome:"existing",confirmationId:existing.confirmation_id,selectionHash:existing.selection_hash,metadataCiphertext:existing.metadata_ciphertext,metadataHash:existing.metadata_hash,expiresAt:existing.expires_at}:{outcome:"rejected",code:"MEDIA_CONFIRMATION_ALREADY_EXISTS"};
  },
  async consume(v){
   if(!v||![v.actorId,v.identityId,v.selectionHash,v.eventId,v.decidedAt].every(value=>valid(value))||!["CONFIRMED","DECLINED"].includes(v.decision))return{outcome:"rejected",code:"INVALID_MEDIA_CONFIRMATION_DECISION"};
   const existing=await db.prepare("SELECT confirmation_id,task_id,provider_event_id,metadata_ciphertext,metadata_hash,status,decision_event_id FROM nsfas_media_confirmations WHERE actor_id=? AND identity_id=? AND selection_hash=? LIMIT 1").bind(v.actorId,v.identityId,v.selectionHash).first();
   if(existing&&existing.status===v.decision&&existing.decision_event_id===v.eventId)return{outcome:"consumed",confirmationId:existing.confirmation_id,taskId:existing.task_id,providerEventId:existing.provider_event_id,metadataCiphertext:existing.metadata_ciphertext,metadataHash:existing.metadata_hash,replayed:true};
   if(existing)return{outcome:"rejected",code:"MEDIA_CONFIRMATION_NOT_ACTIVE"};
   const row=await db.prepare("UPDATE nsfas_media_confirmations SET status=?,decision_event_id=?,decided_at=? WHERE actor_id=? AND identity_id=? AND selection_hash=? AND status='PENDING' AND expires_at>? RETURNING confirmation_id,task_id,provider_event_id,metadata_ciphertext,metadata_hash").bind(v.decision,v.eventId,v.decidedAt,v.actorId,v.identityId,v.selectionHash,v.decidedAt).first();
   if(!row)return{outcome:"rejected",code:"MEDIA_CONFIRMATION_NOT_ACTIVE"};
   return{outcome:"consumed",confirmationId:row.confirmation_id,taskId:row.task_id,providerEventId:row.provider_event_id,metadataCiphertext:row.metadata_ciphertext,metadataHash:row.metadata_hash};
  }
 });
}
