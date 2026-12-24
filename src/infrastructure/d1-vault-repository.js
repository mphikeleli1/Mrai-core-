const valid=v=>typeof v==="string"&&v.trim().length>0&&v.length<=500;
function map(r){return r?{itemId:r.item_id,ownerActorId:r.owner_actor_id,ciphertextObjectKey:r.ciphertext_object_key,encryptedMetadata:r.encrypted_metadata,encryptionKeyVersion:r.encryption_key_version,createdAt:r.created_at,deletedAt:r.deleted_at}:null;}
export function createD1VaultRepository(db){
 if(!db||typeof db.prepare!=="function")throw new TypeError("D1 database binding is required");
 return Object.freeze({
  async get({itemId,ownerActorId}){if(![itemId,ownerActorId].every(valid))return null;return map(await db.prepare("SELECT * FROM vault_items WHERE item_id=? AND owner_actor_id=? LIMIT 1").bind(itemId,ownerActorId).first());},
  async put(v){if(![v.itemId,v.ownerActorId,v.ciphertextObjectKey,v.encryptionKeyVersion,v.createdAt].every(valid)||!(v.encryptedMetadata instanceof Uint8Array)||!v.encryptedMetadata.length)return false;const r=await db.prepare("INSERT INTO vault_items(item_id,owner_actor_id,ciphertext_object_key,encrypted_metadata,encryption_key_version,created_at,deleted_at) SELECT ?,?,?,?,?,?,NULL WHERE EXISTS(SELECT 1 FROM actors WHERE actor_id=?)").bind(v.itemId,v.ownerActorId,v.ciphertextObjectKey,v.encryptedMetadata,v.encryptionKeyVersion,v.createdAt,v.ownerActorId).run();return r?.success!==false&&r?.meta?.changes===1;},
  async softDelete({itemId,ownerActorId,deletedAt}){if(![itemId,ownerActorId,deletedAt].every(valid))return false;const r=await db.prepare("UPDATE vault_items SET deleted_at=? WHERE item_id=? AND owner_actor_id=? AND deleted_at IS NULL").bind(deletedAt,itemId,ownerActorId).run();return r?.success!==false&&r?.meta?.changes===1;}
 });
}
