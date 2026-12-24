function changedExactlyOnce(result){
  return result!==null&&typeof result==="object"&&result.success!==false&&
    result.meta!==null&&typeof result.meta==="object"&&result.meta.changes===1;
}
function statement(db,sql,values){return db.prepare(sql).bind(...values);}

/**
 * Cloudflare D1 task repository.
 * Each task write and its audit event are committed in one D1 batch transaction.
 * No user content, PII, document bytes, provider payloads or secrets are stored here.
 */
export function createD1TaskRepository(db){
  if(!db||typeof db.prepare!=="function"||typeof db.batch!=="function")throw new TypeError("A Cloudflare D1 database binding is required");
  return Object.freeze({
    async getTaskByCorrelation({ownerActorId,correlationId}){
      const row=await db.prepare("SELECT task_id,owner_actor_id,capability_ref,correlation_id,status,version,created_at,updated_at FROM tasks WHERE owner_actor_id=? AND correlation_id=? LIMIT 1").bind(ownerActorId,correlationId).first();
      if(!row)return null;
      return {taskId:row.task_id,ownerActorId:row.owner_actor_id,capabilityRef:row.capability_ref,correlationId:row.correlation_id,status:row.status,version:row.version,createdAt:row.created_at,updatedAt:row.updated_at};
    },
    async listResumableTasks({ownerActorId,limit=10}){
      if(typeof ownerActorId!=="string"||!ownerActorId.trim()||!Number.isSafeInteger(limit)||limit<1||limit>10)throw new TypeError("Invalid owner-scoped task query");
      const result=await db.prepare("SELECT task_id,owner_actor_id,capability_ref,correlation_id,status,version,created_at,updated_at FROM tasks WHERE owner_actor_id=? AND status IN ('NEEDS_INPUT','UNDERSTANDING','PREPARING') ORDER BY updated_at DESC,task_id LIMIT ?").bind(ownerActorId,limit).all();
      if(result?.success===false||!Array.isArray(result?.results))throw new Error("D1 resumable task query failed or was ambiguous");
      return result.results.map(row=>({taskId:row.task_id,ownerActorId:row.owner_actor_id,capabilityRef:row.capability_ref,correlationId:row.correlation_id,status:row.status,version:row.version,createdAt:row.created_at,updatedAt:row.updated_at}));
    },
    async createTask(task,event){
      const results=await db.batch([
        statement(db,"INSERT INTO tasks (task_id,owner_actor_id,capability_ref,correlation_id,status,version,created_at,updated_at,last_event_id) VALUES (?,?,?,?,?,?,?,?,?)",[task.taskId,task.ownerActorId,task.capabilityRef,task.correlationId,task.status,task.version,task.createdAt,task.updatedAt,event.eventId]),
        statement(db,"INSERT INTO task_events (event_id,task_id,actor_id,event_type,from_status,to_status,from_version,to_version,occurred_at) SELECT ?,?,?,?,?,?,?,?,? FROM tasks WHERE task_id=? AND last_event_id=?",[event.eventId,event.taskId,event.actorId,event.type,event.fromStatus??null,event.toStatus??task.status,event.fromVersion,event.toVersion,event.occurredAt,task.taskId,event.eventId])
      ]);
      return Array.isArray(results)&&results.length===2&&changedExactlyOnce(results[0])&&changedExactlyOnce(results[1]);
    },
    async compareAndSetTask({taskId,ownerActorId,expectedVersion,expectedStatus,expectedCapabilityRef,expectedCorrelationId,expectedCreatedAt,nextTask,event}){
      const results=await db.batch([
        statement(db,"UPDATE tasks SET status=?,version=?,updated_at=?,last_event_id=? WHERE task_id=? AND owner_actor_id=? AND version=? AND status=? AND capability_ref=? AND correlation_id=? AND created_at=?",[nextTask.status,nextTask.version,nextTask.updatedAt,event.eventId,taskId,ownerActorId,expectedVersion,expectedStatus,expectedCapabilityRef,expectedCorrelationId,expectedCreatedAt]),
        statement(db,"INSERT INTO task_events (event_id,task_id,actor_id,event_type,from_status,to_status,from_version,to_version,occurred_at) SELECT ?,?,?,?,?,?,?,?,? FROM tasks WHERE task_id=? AND last_event_id=? AND version=?",[event.eventId,event.taskId,event.actorId,event.type,event.fromStatus,event.toStatus,event.fromVersion,event.toVersion,event.occurredAt,taskId,event.eventId,nextTask.version])
      ]);
      return Array.isArray(results)&&results.length===2&&changedExactlyOnce(results[0])&&changedExactlyOnce(results[1]);
    }
  });
}
