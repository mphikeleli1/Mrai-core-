const valid=v=>typeof v==="string"&&v.trim().length>0&&v.length<=500;
const bytes=v=>v instanceof Uint8Array?v:v instanceof ArrayBuffer?new Uint8Array(v):ArrayBuffer.isView(v)?new Uint8Array(v.buffer,v.byteOffset,v.byteLength):null;
function map(r){return r?{itemId:r.item_id,ownerActorId:r.owner_actor_id,ciphertextObjectKey:r.ciphertext_object_key,encryptedMetadata:bytes(r.encrypted_metadata),encryptionKeyVersion:r.encryption_key_version,createdAt:r.created_at,deletedAt:r.deleted_at}:null;}
function mapReservation(r){return r?{itemId:r.item_id,ownerActorId:r.owner_actor_id,eventId:r.event_id,ciphertextObjectKey:r.ciphertext_object_key,encryptedRequestFingerprint:bytes(r.encrypted_request_fingerprint),status:r.status,createdAt:r.created_at,updatedAt:r.updated_at}:null;}
export function createD1VaultRepository(db){
 if(!db||typeof db.prepare!=="function")throw new TypeError("D1 database binding is required");
 return Object.freeze({
  async get({itemId,ownerActorId}){if(![itemId,ownerActorId].every(valid))return null;return map(await db.prepare("SELECT * FROM vault_items WHERE item_id=? AND owner_actor_id=? LIMIT 1").bind(itemId,ownerActorId).first());},
  async reserveUpload(v){
   if(![v.eventId,v.itemId,v.ownerActorId,v.ciphertextObjectKey,v.createdAt].every(valid)||!(v.encryptedRequestFingerprint instanceof Uint8Array)||!v.encryptedRequestFingerprint.length)return{ok:false,code:"VAULT_UPLOAD_RESERVATION_INVALID"};
   const sql="INSERT INTO vault_upload_events(owner_actor_id,event_id,item_id,ciphertext_object_key,encrypted_request_fingerprint,status,created_at,updated_at) SELECT ?,?,?,?,?, 'PENDING',?,? WHERE EXISTS(SELECT 1 FROM actors WHERE actor_id=?) ON CONFLICT(owner_actor_id,event_id) DO NOTHING";
   await db.prepare(sql).bind(v.ownerActorId,v.eventId,v.itemId,v.ciphertextObjectKey,v.encryptedRequestFingerprint,v.createdAt,v.createdAt,v.ownerActorId).run();
   const row=mapReservation(await db.prepare("SELECT * FROM vault_upload_events WHERE owner_actor_id=? AND event_id=? LIMIT 1").bind(v.ownerActorId,v.eventId).first());
   return row?{ok:true,...row}:{ok:false,code:"VAULT_UPLOAD_RESERVATION_FAILED"};
  },
  async completeUpload({eventId,ownerActorId,itemId,updatedAt}){
   if(![eventId,ownerActorId,itemId,updatedAt].every(valid))return false;
   await db.prepare("UPDATE vault_upload_events SET status='STORED',updated_at=? WHERE owner_actor_id=? AND event_id=? AND item_id=? AND status='PENDING'").bind(updatedAt,ownerActorId,eventId,itemId).run();
   const row=await db.prepare("SELECT status FROM vault_upload_events WHERE owner_actor_id=? AND event_id=? AND item_id=? LIMIT 1").bind(ownerActorId,eventId,itemId).first();
   return row?.status==="STORED";
  },
  async put(v){if(![v.itemId,v.ownerActorId,v.ciphertextObjectKey,v.encryptionKeyVersion,v.createdAt].every(valid)||!(v.encryptedMetadata instanceof Uint8Array)||!v.encryptedMetadata.length)return false;const r=await db.prepare("INSERT INTO vault_items(item_id,owner_actor_id,ciphertext_object_key,encrypted_metadata,encryption_key_version,created_at,deleted_at) SELECT ?,?,?,?,?,?,NULL WHERE EXISTS(SELECT 1 FROM actors WHERE actor_id=?) ON CONFLICT(item_id) DO NOTHING").bind(v.itemId,v.ownerActorId,v.ciphertextObjectKey,v.encryptedMetadata,v.encryptionKeyVersion,v.createdAt,v.ownerActorId).run();if(r?.success===false)return false;if(r?.meta?.changes===1)return true;const existing=await db.prepare("SELECT owner_actor_id,ciphertext_object_key,encryption_key_version FROM vault_items WHERE item_id=? LIMIT 1").bind(v.itemId).first();return existing?.owner_actor_id===v.ownerActorId&&existing?.ciphertext_object_key===v.ciphertextObjectKey&&existing?.encryption_key_version===v.encryptionKeyVersion;},
  async softDelete({itemId,ownerActorId,deletedAt}){if(![itemId,ownerActorId,deletedAt].every(valid))return false;const r=await db.prepare("UPDATE vault_items SET deleted_at=? WHERE item_id=? AND owner_actor_id=? AND deleted_at IS NULL").bind(deletedAt,itemId,ownerActorId).run();return r?.success!==false&&r?.meta?.changes===1;}
 });
}
