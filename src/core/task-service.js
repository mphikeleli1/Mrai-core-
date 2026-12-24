const STATES = Object.freeze(["RECEIVED","UNDERSTANDING","NEEDS_INPUT","PREPARING","PAUSED","AWAITING_APPROVAL","APPROVED","EXECUTING","VERIFYING","SUCCEEDED","CANCELLED","REJECTED","FAILED","UNKNOWN"]);
const TERMINAL = new Set(["SUCCEEDED","CANCELLED","REJECTED","FAILED"]);
const TRANSITIONS = Object.freeze({
 RECEIVED:new Set(["UNDERSTANDING","CANCELLED"]),UNDERSTANDING:new Set(["NEEDS_INPUT","PREPARING","PAUSED","CANCELLED","FAILED"]),
 NEEDS_INPUT:new Set(["UNDERSTANDING","PAUSED","CANCELLED"]),PREPARING:new Set(["NEEDS_INPUT","PAUSED","AWAITING_APPROVAL","CANCELLED","FAILED"]),PAUSED:new Set(["UNDERSTANDING","NEEDS_INPUT","PREPARING"]),
 AWAITING_APPROVAL:new Set(["APPROVED","REJECTED","CANCELLED","NEEDS_INPUT"]),APPROVED:new Set(["EXECUTING","CANCELLED"]),
 EXECUTING:new Set(["VERIFYING","UNKNOWN","FAILED"]),VERIFYING:new Set(["SUCCEEDED","FAILED","UNKNOWN"]),UNKNOWN:new Set(["VERIFYING","FAILED"]),
 SUCCEEDED:new Set(),CANCELLED:new Set(),REJECTED:new Set(),FAILED:new Set()
});
function nonEmpty(v){return typeof v==="string"&&v.trim().length>0&&v.length<=200;}
function frozen(v){return Object.freeze({...v});}
function reject(code){return Object.freeze({outcome:"rejected",code,sideEffects:false});}

/** One owner-bound request thread is created atomically with its first task. */
export function createTaskService({repository,clock,idGenerator,transitionPolicy}){
 if(!repository||typeof repository.createTask!=="function"||typeof repository.getTaskByCorrelation!=="function"||typeof repository.compareAndSetTask!=="function")throw new TypeError("Atomic task and request-thread repository is required");
 if(!clock||typeof clock.now!=="function"||!idGenerator||typeof idGenerator.next!=="function"||!transitionPolicy||typeof transitionPolicy.authorize!=="function")throw new TypeError("Core task dependencies are required");
 return Object.freeze({
  async create({actorId,capabilityRef,correlationId}){
   if(!nonEmpty(actorId))return reject("INVALID_ACTOR");
   if(!nonEmpty(capabilityRef))return reject("INVALID_CAPABILITY_REFERENCE");
   if(!nonEmpty(correlationId))return reject("INVALID_CORRELATION_ID");
   let existing;try{existing=await repository.getTaskByCorrelation({ownerActorId:actorId,correlationId});}catch{return reject("TASK_LOOKUP_UNAVAILABLE");}
   if(existing){if(existing.ownerActorId!==actorId||existing.correlationId!==correlationId||existing.capabilityRef!==capabilityRef||!nonEmpty(existing.threadId))return reject("TASK_CORRELATION_CONFLICT");return Object.freeze({outcome:"existing",task:frozen(existing),sideEffects:false});}
   let taskId,threadId,now,eventId;
   try{taskId=idGenerator.next({kind:"task",correlationId});threadId=idGenerator.next({kind:"request_thread",correlationId});now=clock.now();eventId=idGenerator.next({kind:"task_event",correlationId});}catch{return reject("CORE_ID_OR_CLOCK_UNAVAILABLE");}
   if(!nonEmpty(taskId)||!nonEmpty(threadId)||!nonEmpty(eventId)||typeof now!=="string"||Number.isNaN(Date.parse(now)))return reject("CORE_ID_OR_CLOCK_UNAVAILABLE");
   const task=frozen({taskId,threadId,ownerActorId:actorId,capabilityRef,correlationId,status:"RECEIVED",pausedFromStatus:null,version:0,createdAt:now,updatedAt:now});
   const thread=frozen({threadId,ownerActorId:actorId,status:"OPEN",version:0,createdAt:now,updatedAt:now,lastEventId:eventId});
   const event=frozen({eventId,taskId,threadId,actorId,type:"TASK_CREATED",fromStatus:null,toStatus:"RECEIVED",fromVersion:null,toVersion:0,occurredAt:now});
   try{
    if(await repository.createTask(task,thread,event)!==true){
     const raced=await repository.getTaskByCorrelation({ownerActorId:actorId,correlationId});
     if(raced&&raced.ownerActorId===actorId&&raced.capabilityRef===capabilityRef&&raced.correlationId===correlationId&&nonEmpty(raced.threadId))return Object.freeze({outcome:"existing",task:frozen(raced),sideEffects:false});
     return reject("TASK_CREATE_NOT_CONFIRMED");
    }
   }catch{
    try{const raced=await repository.getTaskByCorrelation({ownerActorId:actorId,correlationId});if(raced&&raced.ownerActorId===actorId&&raced.capabilityRef===capabilityRef&&raced.correlationId===correlationId&&nonEmpty(raced.threadId))return Object.freeze({outcome:"existing",task:frozen(raced),sideEffects:false});}catch{}
    return reject("TASK_CREATE_UNAVAILABLE");
   }
   return Object.freeze({outcome:"created",task,sideEffects:false});
  },
  async transition({task,actorId,expectedVersion,nextStatus,evidence=null}){
   if(!task||!nonEmpty(task.taskId)||!nonEmpty(task.threadId)||!nonEmpty(actorId))return reject("INVALID_TASK_REFERENCE");
   if(task.ownerActorId!==actorId)return reject("TASK_OWNER_MISMATCH");
   if(!Number.isSafeInteger(expectedVersion)||expectedVersion<0||task.version!==expectedVersion)return reject("TASK_VERSION_MISMATCH");
   if(!STATES.includes(nextStatus))return reject("UNKNOWN_TASK_STATUS");
   if(TERMINAL.has(task.status)||!TRANSITIONS[task.status]?.has(nextStatus))return reject("TASK_TRANSITION_NOT_ALLOWED");
   if(nextStatus==="PAUSED"&&!["NEEDS_INPUT","UNDERSTANDING","PREPARING"].includes(task.status))return reject("TASK_PAUSE_NOT_SAFE");
   if(task.status==="PAUSED"&&!["NEEDS_INPUT","UNDERSTANDING","PREPARING"].includes(task.pausedFromStatus))return reject("TASK_PAUSE_ORIGIN_INVALID");
   if(task.status==="PAUSED"&&nextStatus!==task.pausedFromStatus)return reject("TASK_RESUME_TARGET_MISMATCH");
   let permitted;try{permitted=await transitionPolicy.authorize({task,actorId,expectedVersion,nextStatus,evidence});}catch{return reject("TASK_TRANSITION_POLICY_UNAVAILABLE");}
   if(permitted!==true)return reject("TASK_TRANSITION_NOT_AUTHORIZED");
   let now,eventId;try{now=clock.now();eventId=idGenerator.next({kind:"task_event",taskId:task.taskId});}catch{return reject("CORE_RUNTIME_UNAVAILABLE");}
   if(typeof now!=="string"||Number.isNaN(Date.parse(now)))return reject("CORE_CLOCK_UNAVAILABLE");
   if(!nonEmpty(eventId))return reject("CORE_ID_UNAVAILABLE");
   const nextTask=frozen({...task,status:nextStatus,pausedFromStatus:nextStatus==="PAUSED"?task.status:(task.status==="PAUSED"?null:task.pausedFromStatus),version:expectedVersion+1,updatedAt:now});
   const event=frozen({eventId,taskId:task.taskId,threadId:task.threadId,actorId,type:"TASK_STATUS_CHANGED",fromStatus:task.status,toStatus:nextStatus,fromVersion:expectedVersion,toVersion:expectedVersion+1,occurredAt:now});
   try{const changed=await repository.compareAndSetTask({taskId:task.taskId,threadId:task.threadId,ownerActorId:actorId,expectedVersion,expectedStatus:task.status,expectedPausedFromStatus:task.pausedFromStatus??null,expectedCapabilityRef:task.capabilityRef,expectedCorrelationId:task.correlationId,expectedCreatedAt:task.createdAt,nextTask,event});if(changed!==true)return reject("TASK_CONCURRENCY_CONFLICT");}
   catch{return reject("TASK_TRANSITION_UNAVAILABLE");}
   return Object.freeze({outcome:"transitioned",task:nextTask,sideEffects:false});
  }
 });
}
export const TASK_STATES=STATES;
export const TASK_TRANSITIONS=Object.freeze(Object.fromEntries(Object.entries(TRANSITIONS).map(([s,n])=>[s,Object.freeze([...n])])));
