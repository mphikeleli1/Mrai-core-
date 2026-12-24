function valid(value,max=200){return typeof value==="string"&&value.trim().length>0&&value.length<=max;}
function validCiphertext(value){return value instanceof Uint8Array&&value.byteLength>0;}
function changedExactlyOnce(result){return result!==null&&typeof result==="object"&&result.success!==false&&result.meta!==null&&typeof result.meta==="object"&&result.meta.changes===1;}

function mapRow(row){
 if(!row)return null;
 return {taskId:row.task_id,threadId:row.thread_id,ownerActorId:row.owner_actor_id,status:row.status,pausedFromStatus:row.paused_from_status??null,taskVersion:row.version,version:row.version,capabilityRef:row.capability_ref,correlationId:row.correlation_id,createdAt:row.created_at,contextCiphertext:row.context_ciphertext??null,contextHash:row.context_hash??null,contextVersion:row.context_version??0,lastEventId:row.last_event_id??null,updatedAt:row.context_updated_at??row.updated_at};
}

/** Stores only encrypted request-goal context; task metadata remains non-sensitive. */
export function createD1TaskContextRepository(db){
 if(!db||typeof db.prepare!=="function")throw new TypeError("A Cloudflare D1 database binding is required");
 async function getByTask({ownerActorId,taskId}){
  if(!valid(ownerActorId)||!valid(taskId))return null;
  const row=await db.prepare("SELECT t.task_id,t.thread_id,t.owner_actor_id,t.status,t.paused_from_status,t.version,t.capability_ref,t.correlation_id,t.created_at,t.updated_at,c.context_ciphertext,c.context_hash,c.context_version,c.last_event_id,c.updated_at AS context_updated_at FROM tasks t JOIN request_threads rt ON rt.thread_id=t.thread_id AND rt.owner_actor_id=t.owner_actor_id AND rt.status='OPEN' LEFT JOIN task_contexts c ON c.task_id=t.task_id AND c.owner_actor_id=t.owner_actor_id WHERE t.owner_actor_id=? AND t.task_id=? LIMIT 1").bind(ownerActorId,taskId).first();
  return mapRow(row);
 }
 return Object.freeze({
  async listForOwner({ownerActorId,limit=10}){
   if(!valid(ownerActorId)||!Number.isSafeInteger(limit)||limit<1||limit>10)throw new TypeError("Invalid owner-scoped context query");
   const result=await db.prepare("SELECT t.task_id,t.thread_id,t.owner_actor_id,t.status,t.paused_from_status,t.version,t.capability_ref,t.correlation_id,t.created_at,t.updated_at,c.context_ciphertext,c.context_hash,c.context_version,c.last_event_id,c.updated_at AS context_updated_at FROM tasks t JOIN request_threads rt ON rt.thread_id=t.thread_id AND rt.owner_actor_id=t.owner_actor_id AND rt.status='OPEN' LEFT JOIN task_contexts c ON c.task_id=t.task_id AND c.owner_actor_id=t.owner_actor_id WHERE t.owner_actor_id=? AND t.status IN ('NEEDS_INPUT','UNDERSTANDING','PREPARING','PAUSED') ORDER BY COALESCE(c.updated_at,t.updated_at) DESC,t.task_id LIMIT ?").bind(ownerActorId,limit).all();
   if(result?.success===false||!Array.isArray(result?.results))throw new Error("D1 task context query failed or was ambiguous");
   return result.results.map(mapRow);
  },
  getByTask,
  async save({ownerActorId,taskId,expectedContextVersion,eventId,ciphertext,hash,updatedAt}){
   if(!valid(ownerActorId)||!valid(taskId)||!Number.isSafeInteger(expectedContextVersion)||expectedContextVersion<0||!valid(eventId)||!validCiphertext(ciphertext)||!valid(hash,256)||!valid(updatedAt))return false;
   const current=await getByTask({ownerActorId,taskId});
   if(!current)return false;
   if(current.lastEventId===eventId)return true;
   if(current.contextVersion!==expectedContextVersion)return false;
   const nextVersion=expectedContextVersion+1;
   const result=await db.prepare("INSERT INTO task_contexts (task_id,owner_actor_id,context_ciphertext,context_hash,context_version,last_event_id,updated_at) SELECT ?,?,?,?,?,?,? FROM tasks WHERE task_id=? AND owner_actor_id=? ON CONFLICT(task_id) DO UPDATE SET context_ciphertext=excluded.context_ciphertext,context_hash=excluded.context_hash,context_version=excluded.context_version,last_event_id=excluded.last_event_id,updated_at=excluded.updated_at WHERE task_contexts.owner_actor_id=excluded.owner_actor_id AND task_contexts.context_version=? AND task_contexts.last_event_id<>excluded.last_event_id").bind(taskId,ownerActorId,ciphertext,hash,nextVersion,eventId,updatedAt,taskId,ownerActorId,expectedContextVersion).run();
   if(changedExactlyOnce(result))return true;
   const raced=await getByTask({ownerActorId,taskId});
   return raced?.lastEventId===eventId;
  }
 });
}
