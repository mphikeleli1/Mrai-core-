function changed(r){return r!==null&&typeof r==="object"&&r.success!==false&&r.meta?.changes===1;}
const valid=v=>typeof v==="string"&&v.trim().length>0&&v.length<=200;
function map(row){return row?{ownerActorId:row.owner_actor_id,domain:row.domain,recordType:row.record_type,recordId:row.record_id,ciphertext:row.record_ciphertext,hash:row.record_hash,version:row.record_version,lastEventId:row.last_event_id,updatedAt:row.updated_at}:null;}
export function createD1WorkRecordRepository(db){
 if(!db||typeof db.prepare!=="function")throw new TypeError("A Cloudflare D1 database binding is required");
 return Object.freeze({
  async get({ownerActorId,domain,recordType,recordId}){
   if(![ownerActorId,domain,recordType,recordId].every(valid))return null;
   const row=await db.prepare("SELECT owner_actor_id,domain,record_type,record_id,record_ciphertext,record_hash,record_version,last_event_id,updated_at FROM work_records WHERE owner_actor_id=? AND domain=? AND record_type=? AND record_id=? LIMIT 1").bind(ownerActorId,domain,recordType,recordId).first();
   return map(row);
  },
  async list({ownerActorId,domain}){
   if(![ownerActorId,domain].every(valid))return[];
   const result=await db.prepare("SELECT owner_actor_id,domain,record_type,record_id,record_ciphertext,record_hash,record_version,last_event_id,updated_at FROM work_records WHERE owner_actor_id=? AND domain=? ORDER BY updated_at DESC,record_type,record_id").bind(ownerActorId,domain).all();
   return(result?.results??[]).map(map);
  },
  async put({ownerActorId,domain,recordType,recordId,expectedVersion,eventId,ciphertext,hash,updatedAt}){
   if(![ownerActorId,domain,recordType,recordId,eventId,hash,updatedAt].every(valid)||!Number.isSafeInteger(expectedVersion)||expectedVersion<0||!(ciphertext instanceof Uint8Array)||!ciphertext.length)return false;
   const current=await this.get({ownerActorId,domain,recordType,recordId});
   if(current?.lastEventId===eventId)return current.hash===hash&&current.version===expectedVersion+1;
   if((current?.version??0)!==expectedVersion)return false;
   const result=await db.prepare("INSERT INTO work_records(owner_actor_id,domain,record_type,record_id,record_ciphertext,record_hash,record_version,last_event_id,updated_at) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM actors WHERE actor_id=?) ON CONFLICT(owner_actor_id,domain,record_type,record_id) DO UPDATE SET record_ciphertext=excluded.record_ciphertext,record_hash=excluded.record_hash,record_version=excluded.record_version,last_event_id=excluded.last_event_id,updated_at=excluded.updated_at WHERE work_records.record_version=? AND work_records.last_event_id<>excluded.last_event_id").bind(ownerActorId,domain,recordType,recordId,ciphertext,hash,expectedVersion+1,eventId,updatedAt,ownerActorId,expectedVersion).run();
   if(changed(result))return true;
   const latest=await this.get({ownerActorId,domain,recordType,recordId});
   return latest?.lastEventId===eventId&&latest.hash===hash&&latest.version===expectedVersion+1;
  }
 });
}
