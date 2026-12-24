const STATES = Object.freeze(["RECEIVED","UNDERSTANDING","NEEDS_INPUT","PREPARING","AWAITING_APPROVAL","APPROVED","EXECUTING","VERIFYING","SUCCEEDED","CANCELLED","REJECTED","FAILED","UNKNOWN"]);
const TERMINAL = new Set(["SUCCEEDED","CANCELLED","REJECTED","FAILED"]);
const RESUMABLE = new Set(["NEEDS_INPUT","UNDERSTANDING","PREPARING"]);
const TRANSITIONS = Object.freeze({
  RECEIVED:new Set(["UNDERSTANDING","CANCELLED"]),
  UNDERSTANDING:new Set(["NEEDS_INPUT","PREPARING","CANCELLED","FAILED"]),
  NEEDS_INPUT:new Set(["UNDERSTANDING","CANCELLED"]),
  PREPARING:new Set(["NEEDS_INPUT","AWAITING_APPROVAL","CANCELLED","FAILED"]),
  AWAITING_APPROVAL:new Set(["APPROVED","REJECTED","CANCELLED","NEEDS_INPUT"]),
  APPROVED:new Set(["EXECUTING","CANCELLED"]),
  EXECUTING:new Set(["VERIFYING","UNKNOWN","FAILED"]),
  VERIFYING:new Set(["SUCCEEDED","FAILED","UNKNOWN"]),
  UNKNOWN:new Set(["VERIFYING","FAILED"]),
  SUCCEEDED:new Set(),CANCELLED:new Set(),REJECTED:new Set(),FAILED:new Set()
});
function nonEmpty(v){return typeof v==="string"&&v.trim().length>0&&v.length<=200;}
function frozen(v){return Object.freeze({...v});}
function reject(code){return Object.freeze({outcome:"rejected",code,sideEffects:false});}

/** Repository methods must atomically persist task + event and return true only after commit. */
export function createTaskService({repository,clock,idGenerator,transitionPolicy}){
  if(!repository||typeof repository.createTask!=="function"||typeof repository.getTaskByCorrelation!=="function"||typeof repository.listResumableTasks!=="function"||typeof repository.compareAndSetTask!=="function")throw new TypeError("Atomic, idempotent task repository is required");
  if(!clock||typeof clock.now!=="function")throw new TypeError("clock.now is required");
  if(!idGenerator||typeof idGenerator.next!=="function")throw new TypeError("idGenerator.next is required");
  if(!transitionPolicy||typeof transitionPolicy.authorize!=="function")throw new TypeError("transitionPolicy.authorize is required");
  return Object.freeze({
    async listResumable({actorId,limit=10}){
      if(!nonEmpty(actorId)||!Number.isSafeInteger(limit)||limit<1||limit>10)return reject("INVALID_REQUEST_CONTEXT_QUERY");
      try{
        const tasks=await repository.listResumableTasks({ownerActorId:actorId,limit});
        if(!Array.isArray(tasks)||tasks.some(task=>task.ownerActorId!==actorId||!RESUMABLE.has(task.status)))return reject("REQUEST_CONTEXT_UNTRUSTED");
        return Object.freeze({outcome:"listed",tasks:Object.freeze(tasks.map(frozen)),sideEffects:false});
      }catch{return reject("TASK_CONTEXT_UNAVAILABLE");}
    },
    async create({actorId,capabilityRef,correlationId}){
      if(!nonEmpty(actorId))return reject("INVALID_ACTOR");
      if(!nonEmpty(capabilityRef))return reject("INVALID_CAPABILITY_REFERENCE");
      if(!nonEmpty(correlationId))return reject("INVALID_CORRELATION_ID");
      let existing;
      try{existing=await repository.getTaskByCorrelation({ownerActorId:actorId,correlationId});}
      catch{return reject("TASK_LOOKUP_UNAVAILABLE");}
      if(existing){
        if(existing.ownerActorId!==actorId||existing.correlationId!==correlationId||existing.capabilityRef!==capabilityRef)return reject("TASK_CORRELATION_CONFLICT");
        return Object.freeze({outcome:"existing",task:frozen(existing),sideEffects:false});
      }
      let taskId,now,eventId;
      try{taskId=idGenerator.next({kind:"task",correlationId});now=clock.now();eventId=idGenerator.next({kind:"task_event",correlationId});}
      catch{return reject("CORE_ID_OR_CLOCK_UNAVAILABLE");}
      if(!nonEmpty(taskId)||!nonEmpty(eventId)||typeof now!=="string"||Number.isNaN(Date.parse(now)))return reject("CORE_ID_OR_CLOCK_UNAVAILABLE");
      const task=frozen({taskId,ownerActorId:actorId,capabilityRef,correlationId,status:"RECEIVED",version:0,createdAt:now,updatedAt:now});
      const event=frozen({eventId,taskId,actorId,type:"TASK_CREATED",fromStatus:null,toStatus:"RECEIVED",fromVersion:null,toVersion:0,occurredAt:now});
      try{
        if(await repository.createTask(task,event)!==true){
          const raced=await repository.getTaskByCorrelation({ownerActorId:actorId,correlationId});
          if(raced&&raced.ownerActorId===actorId&&raced.capabilityRef===capabilityRef&&raced.correlationId===correlationId)return Object.freeze({outcome:"existing",task:frozen(raced),sideEffects:false});
          return reject("TASK_CREATE_NOT_CONFIRMED");
        }
      }catch{
        try{
          const raced=await repository.getTaskByCorrelation({ownerActorId:actorId,correlationId});
          if(raced&&raced.ownerActorId===actorId&&raced.capabilityRef===capabilityRef&&raced.correlationId===correlationId)return Object.freeze({outcome:"existing",task:frozen(raced),sideEffects:false});
        }catch{}
        return reject("TASK_CREATE_UNAVAILABLE");
      }
      return Object.freeze({outcome:"created",task,sideEffects:false});
    },
    async transition({task,actorId,expectedVersion,nextStatus,evidence=null}){
      if(!task||!nonEmpty(task.taskId)||!nonEmpty(actorId))return reject("INVALID_TASK_REFERENCE");
      if(task.ownerActorId!==actorId)return reject("TASK_OWNER_MISMATCH");
      if(!Number.isSafeInteger(expectedVersion)||expectedVersion<0||task.version!==expectedVersion)return reject("TASK_VERSION_MISMATCH");
      if(!STATES.includes(nextStatus))return reject("UNKNOWN_TASK_STATUS");
      if(TERMINAL.has(task.status)||!TRANSITIONS[task.status]?.has(nextStatus))return reject("TASK_TRANSITION_NOT_ALLOWED");
      let permitted;
      try{permitted=await transitionPolicy.authorize({task,actorId,expectedVersion,nextStatus,evidence});}
      catch{return reject("TASK_TRANSITION_POLICY_UNAVAILABLE");}
      if(permitted!==true)return reject("TASK_TRANSITION_NOT_AUTHORIZED");
      let now,eventId;
      try{now=clock.now();eventId=idGenerator.next({kind:"task_event",taskId:task.taskId});}
      catch{return reject("CORE_RUNTIME_UNAVAILABLE");}
      if(typeof now!=="string"||Number.isNaN(Date.parse(now)))return reject("CORE_CLOCK_UNAVAILABLE");
      if(!nonEmpty(eventId))return reject("CORE_ID_UNAVAILABLE");
      const nextTask=frozen({...task,status:nextStatus,version:expectedVersion+1,updatedAt:now});
      const event=frozen({eventId,taskId:task.taskId,actorId,type:"TASK_STATUS_CHANGED",fromStatus:task.status,toStatus:nextStatus,fromVersion:expectedVersion,toVersion:expectedVersion+1,occurredAt:now});
      try{
        const changed=await repository.compareAndSetTask({taskId:task.taskId,ownerActorId:actorId,expectedVersion,expectedStatus:task.status,expectedCapabilityRef:task.capabilityRef,expectedCorrelationId:task.correlationId,expectedCreatedAt:task.createdAt,nextTask,event});
        if(changed!==true)return reject("TASK_CONCURRENCY_CONFLICT");
      }catch{return reject("TASK_TRANSITION_UNAVAILABLE");}
      return Object.freeze({outcome:"transitioned",task:nextTask,sideEffects:false});
    }
  });
}
export const TASK_STATES=STATES;
export const TASK_TRANSITIONS=Object.freeze(Object.fromEntries(Object.entries(TRANSITIONS).map(([s,n])=>[s,Object.freeze([...n])])));
