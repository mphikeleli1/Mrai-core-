function changedExactlyOnce(result){return result!==null&&typeof result==="object"&&result.success!==false&&result.meta!==null&&typeof result.meta==="object"&&result.meta.changes===1;}
function statement(db,sql,values){return db.prepare(sql).bind(...values);}

/** Atomic persistence for one shared task lifecycle and its owner-bound request thread. */
export function createD1TaskRepository(db){
 if(!db||typeof db.prepare!=="function"||typeof db.batch!=="function")throw new TypeError("A Cloudflare D1 database binding is required");
 return Object.freeze({
  async getTaskByCorrelation({ownerActorId,correlationId}){
   const row=await db.prepare("SELECT task_id,thread_id,owner_actor_id,capability_ref,correlation_id,status,paused_from_status,version,created_at,updated_at FROM tasks WHERE owner_actor_id=? AND correlation_id=? LIMIT 1").bind(ownerActorId,correlationId).first();
   if(!row)return null;
   return{taskId:row.task_id,threadId:row.thread_id,ownerActorId:row.owner_actor_id,capabilityRef:row.capability_ref,correlationId:row.correlation_id,status:row.status,pausedFromStatus:row.paused_from_status??null,version:row.version,createdAt:row.created_at,updatedAt:row.updated_at};
  },
  async createTask(task,thread,event){
   const results=await db.batch([
    statement(db,"INSERT INTO request_threads (thread_id,owner_actor_id,status,version,created_at,updated_at,last_event_id) VALUES (?,?,?,0,?,?,?)",[thread.threadId,thread.ownerActorId,thread.status,thread.createdAt,thread.updatedAt,thread.lastEventId]),
    statement(db,"INSERT INTO tasks (task_id,thread_id,owner_actor_id,capability_ref,correlation_id,status,paused_from_status,version,created_at,updated_at,last_event_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)",[task.taskId,task.threadId,task.ownerActorId,task.capabilityRef,task.correlationId,task.status,task.pausedFromStatus??null,task.version,task.createdAt,task.updatedAt,event.eventId]),
    statement(db,"INSERT INTO task_events (event_id,task_id,thread_id,actor_id,event_type,from_status,to_status,from_version,to_version,occurred_at) SELECT ?,?,?,?,?,?,?,?,?,? FROM tasks WHERE task_id=? AND thread_id=? AND last_event_id=?",[event.eventId,event.taskId,event.threadId,event.actorId,event.type,event.fromStatus??null,event.toStatus??task.status,event.fromVersion,event.toVersion,event.occurredAt,task.taskId,thread.threadId,event.eventId])
   ]);
   return Array.isArray(results)&&results.length===3&&results.every(changedExactlyOnce);
  },
  async compareAndSetTask({taskId,threadId,ownerActorId,expectedVersion,expectedStatus,expectedPausedFromStatus,expectedCapabilityRef,expectedCorrelationId,expectedCreatedAt,nextTask,event}){
   const results=await db.batch([
    statement(db,"UPDATE tasks SET status=?,paused_from_status=?,version=?,updated_at=?,last_event_id=? WHERE task_id=? AND thread_id=? AND owner_actor_id=? AND version=? AND status=? AND paused_from_status IS ? AND capability_ref=? AND correlation_id=? AND created_at=?",[nextTask.status,nextTask.pausedFromStatus??null,nextTask.version,nextTask.updatedAt,event.eventId,taskId,threadId,ownerActorId,expectedVersion,expectedStatus,expectedPausedFromStatus??null,expectedCapabilityRef,expectedCorrelationId,expectedCreatedAt]),
    statement(db,"INSERT INTO task_events (event_id,task_id,thread_id,actor_id,event_type,from_status,to_status,from_version,to_version,occurred_at) SELECT ?,?,?,?,?,?,?,?,?,? FROM tasks WHERE task_id=? AND thread_id=? AND last_event_id=? AND version=?",[event.eventId,event.taskId,event.threadId,event.actorId,event.type,event.fromStatus,event.toStatus,event.fromVersion,event.toVersion,event.occurredAt,taskId,threadId,event.eventId,nextTask.version]),
    statement(db,"UPDATE request_threads SET version=version+1,updated_at=?,last_event_id=? WHERE thread_id=? AND owner_actor_id=? AND status='OPEN' AND EXISTS (SELECT 1 FROM tasks WHERE task_id=? AND thread_id=? AND last_event_id=? AND version=?)",[nextTask.updatedAt,event.eventId,threadId,ownerActorId,taskId,threadId,event.eventId,nextTask.version])
   ]);
   return Array.isArray(results)&&results.length===3&&results.every(changedExactlyOnce);
  }
 });
}
