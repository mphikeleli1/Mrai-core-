function changed(result){return result!==null&&typeof result==="object"&&result.success!==false&&result.meta?.changes===1;}
function valid(value,max=200){return typeof value==="string"&&value.trim().length>0&&value.length<=max;}
function mapRow(row){return row?{ownerActorId:row.owner_actor_id,ciphertext:row.profile_ciphertext,hash:row.profile_hash,version:row.profile_version,lastEventId:row.last_event_id,updatedAt:row.updated_at}:null;}
export function createD1ProfessionalProfileRepository(db){
 if(!db||typeof db.prepare!=="function")throw new TypeError("A Cloudflare D1 database binding is required");
 return Object.freeze({
  async getByOwner({ownerActorId}){if(!valid(ownerActorId))return null;const row=await db.prepare("SELECT owner_actor_id,profile_ciphertext,profile_hash,profile_version,last_event_id,updated_at FROM professional_profiles WHERE owner_actor_id=? LIMIT 1").bind(ownerActorId).first();return mapRow(row);},
  async save({ownerActorId,expectedVersion,eventId,ciphertext,hash,updatedAt}){
   if(!valid(ownerActorId)||!Number.isSafeInteger(expectedVersion)||expectedVersion<0||!valid(eventId)||!(ciphertext instanceof Uint8Array)||!ciphertext.length||!valid(hash,256)||!valid(updatedAt))return false;
   const current=await this.getByOwner({ownerActorId});if(current?.lastEventId===eventId)return true;if((current?.version??0)!==expectedVersion)return false;
   const result=await db.prepare("INSERT INTO professional_profiles(owner_actor_id,profile_ciphertext,profile_hash,profile_version,last_event_id,updated_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM actors WHERE actor_id=?) ON CONFLICT(owner_actor_id) DO UPDATE SET profile_ciphertext=excluded.profile_ciphertext,profile_hash=excluded.profile_hash,profile_version=excluded.profile_version,last_event_id=excluded.last_event_id,updated_at=excluded.updated_at WHERE professional_profiles.profile_version=? AND professional_profiles.last_event_id<>excluded.last_event_id").bind(ownerActorId,ciphertext,hash,expectedVersion+1,eventId,updatedAt,ownerActorId,expectedVersion).run();
   if(changed(result))return true;return (await this.getByOwner({ownerActorId}))?.lastEventId===eventId;
  }
 });
}
