import {CORE_INTAKE_CAPABILITY_REF} from "./default-capability-catalogue.js";
import {createRequestContinuityResolver} from "./request-continuity-resolver.js";
function isRecord(v){return v!==null&&typeof v==="object"&&!Array.isArray(v);}
function validText(v,max=1200){return typeof v==="string"&&v.trim().length>0&&v.length<=max;}

export function createRequestIntakeCoordinator({taskService,capabilityRegistry,contextRepository,artifactSealer,clock,continuityResolver=createRequestContinuityResolver()}){
 if(!taskService||typeof taskService.create!=="function"||typeof taskService.transition!=="function")throw new TypeError("Shared task service with request threads is required");
 if(!capabilityRegistry||typeof capabilityRegistry.resolveCapability!=="function"||!capabilityRegistry.resolveCapability(CORE_INTAKE_CAPABILITY_REF))throw new TypeError("Core intake capability is not registered");
 if(!contextRepository||typeof contextRepository.listForOwner!=="function"||typeof contextRepository.getByTask!=="function"||typeof contextRepository.save!=="function")throw new TypeError("Encrypted task context repository is required");
 if(!artifactSealer||typeof artifactSealer.seal!=="function"||typeof artifactSealer.open!=="function")throw new TypeError("Task context artifact sealer is required");
 if(!clock||typeof clock.now!=="function"||!continuityResolver||typeof continuityResolver.resolve!=="function")throw new TypeError("Core request-thread dependencies are required");
 async function contextFor(actorId){
  const listed=await contextRepository.listForOwner({ownerActorId:actorId,limit:10}),tasks=[];
  for(const row of listed){
   if(row.ownerActorId!==actorId||!validText(row.threadId))throw new Error("Request thread ownership or identity mismatch");
   let goalSummary=null,entities=[],domainRef=null,destinationRef=null;
   if(row.contextCiphertext instanceof Uint8Array&&typeof row.contextHash==="string"){
    const opened=await artifactSealer.open({ciphertext:row.contextCiphertext,hash:row.contextHash},{ownerId:actorId,eventId:row.taskId,purpose:"task_context:v1:"+row.contextVersion});
    if(!isRecord(opened)||!validText(opened.goalSummary))throw new Error("Encrypted task context is invalid");
    goalSummary=opened.goalSummary;entities=Array.isArray(opened.entities)?opened.entities:[];domainRef=validText(opened.domainRef,200)&&capabilityRegistry.resolveCapability(opened.domainRef)?opened.domainRef:null;destinationRef=validText(opened.destinationRef,200)&&capabilityRegistry.resolveDestination(opened.destinationRef)?opened.destinationRef:null;
   }
   tasks.push(Object.freeze({taskId:row.taskId,threadId:row.threadId,ownerActorId:row.ownerActorId,status:row.status,pausedFromStatus:row.pausedFromStatus??null,version:row.taskVersion,capabilityRef:row.capabilityRef,correlationId:row.correlationId,createdAt:row.createdAt,updatedAt:row.updatedAt,goalSummary,domainRef,destinationRef,entities:Object.freeze(entities)}));
  }
  return Object.freeze(tasks);
 }
 async function contextForTask(actorId,taskId){
  if(!validText(actorId)||!validText(taskId))return null;
  const row=await contextRepository.getByTask({ownerActorId:actorId,taskId});
  if(!row)return null;
  if(row.ownerActorId!==actorId||!validText(row.threadId))throw new Error("Request task ownership or identity mismatch");
  let goalSummary=null,entities=[],domainRef=null,destinationRef=null;
  if(row.contextCiphertext instanceof Uint8Array&&typeof row.contextHash==="string"){
   const opened=await artifactSealer.open({ciphertext:row.contextCiphertext,hash:row.contextHash},{ownerId:actorId,eventId:row.taskId,purpose:"task_context:v1:"+row.contextVersion});
   if(!isRecord(opened)||!validText(opened.goalSummary))throw new Error("Encrypted task context is invalid");
   goalSummary=opened.goalSummary;entities=Array.isArray(opened.entities)?opened.entities:[];domainRef=validText(opened.domainRef,200)&&capabilityRegistry.resolveCapability(opened.domainRef)?opened.domainRef:null;destinationRef=validText(opened.destinationRef,200)&&capabilityRegistry.resolveDestination(opened.destinationRef)?opened.destinationRef:null;
  }
  return Object.freeze({taskId:row.taskId,threadId:row.threadId,ownerActorId:row.ownerActorId,status:row.status,pausedFromStatus:row.pausedFromStatus??null,version:row.taskVersion,capabilityRef:row.capabilityRef,correlationId:row.correlationId,createdAt:row.createdAt,updatedAt:row.updatedAt,goalSummary,domainRef,destinationRef,entities:Object.freeze(entities)});
 }
 async function createIntakeTask(actorId,eventId,needsInput,prepare){
  const created=await taskService.create({actorId,capabilityRef:CORE_INTAKE_CAPABILITY_REF,correlationId:eventId});
  if(!created||!["created","existing"].includes(created.outcome)||!created.task||!validText(created.task.threadId))return Object.freeze({outcome:"rejected",code:created?.code??"INTAKE_TASK_UNAVAILABLE"});
  let task=created.task;
  if(task.status==="RECEIVED"){const r=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"UNDERSTANDING"});if(r?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:r?.code??"INTAKE_TASK_TRANSITION_FAILED"});task=r.task;}
  if(needsInput&&task.status==="UNDERSTANDING"){const r=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"NEEDS_INPUT"});if(r?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:r?.code??"INTAKE_TASK_TRANSITION_FAILED"});task=r.task;}
  if(prepare&&task.status==="UNDERSTANDING"){const r=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"PREPARING"});if(r?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:r?.code??"INTAKE_TASK_PREPARATION_FAILED"});task=r.task;}
  return Object.freeze({outcome:"recorded",taskId:task.taskId,threadId:task.threadId,taskStatus:task.status,requestDisposition:"new"});
 }
 return Object.freeze({
  contextFor,
  contextForTask,
  isRegisteredDomainRef(ref){return validText(ref,200)&&!!capabilityRegistry.resolveCapability(ref);},
  async coordinate({actorId,eventId,outcome,requestDisposition,taskId,pauseTaskId}){
   const candidates=await contextFor(actorId);
   if(pauseTaskId&&requestDisposition!=="new")return Object.freeze({outcome:"rejected",code:"INVALID_COMPOUND_TASK_SWITCH"});

   // Validate both decisions before changing either task. Create the new task
   // first: if creation fails, the existing request must remain untouched.
   let pauseCandidate=null;
   if(pauseTaskId){
    const pause=continuityResolver.resolve({actorId,proposal:{requestDisposition:"pause",taskId:pauseTaskId},candidates});
    if(pause.outcome!=="pause_request")return Object.freeze({outcome:"rejected",code:pause.code??"REQUEST_PAUSE_NOT_SAFE"});
    pauseCandidate=pause.task;
   }

   const resolved=continuityResolver.resolve({actorId,proposal:{requestDisposition,taskId},candidates});
   if(resolved.outcome==="pause_request"){
    const task=resolved.task;
    if(task.status==="PAUSED")return Object.freeze({outcome:"recorded",taskId:task.taskId,threadId:task.threadId,taskStatus:task.status,requestDisposition:"pause"});
    const r=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"PAUSED"});
    if(r?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:r?.code??"REQUEST_PAUSE_FAILED"});
    return Object.freeze({outcome:"recorded",taskId:r.task.taskId,threadId:r.task.threadId,taskStatus:r.task.status,requestDisposition:"pause"});
   }
   if(resolved.outcome==="resume_request"){
    let task=resolved.task;const r=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:task.pausedFromStatus});
    if(r?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:r?.code??"REQUEST_RESUME_FAILED"});task=r.task;
    if(outcome==="proposal_ready"&&task.status==="NEEDS_INPUT"){const resumed=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"UNDERSTANDING"});if(resumed?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:resumed?.code??"REQUEST_RESUME_FAILED"});task=resumed.task;}
    if(outcome==="proposal_ready"&&task.status==="UNDERSTANDING"){const prepared=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"PREPARING"});if(prepared?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:prepared?.code??"INTAKE_TASK_PREPARATION_FAILED"});task=prepared.task;}
    return Object.freeze({outcome:"recorded",taskId:task.taskId,threadId:task.threadId,taskStatus:task.status,requestDisposition:"resume"});
   }
   if(resolved.outcome==="continue_request"){
    let task=resolved.task;
    if(task.status==="NEEDS_INPUT"){const r=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"UNDERSTANDING"});if(r?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:r?.code??"REQUEST_RESUME_FAILED"});task=r.task;}
    if(outcome==="clarification_required"&&["UNDERSTANDING","PREPARING"].includes(task.status)){const r=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"NEEDS_INPUT"});if(r?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:r?.code??"INTAKE_TASK_TRANSITION_FAILED"});task=r.task;}
    if(outcome==="proposal_ready"&&task.status==="UNDERSTANDING"){const r=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"PREPARING"});if(r?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:r?.code??"INTAKE_TASK_PREPARATION_FAILED"});task=r.task;}
    return Object.freeze({outcome:"recorded",taskId:task.taskId,threadId:task.threadId,taskStatus:task.status,requestDisposition:"continue"});
   }
   if(resolved.outcome!=="new_request"){
    return Object.freeze({outcome:"clarification_required",code:resolved.code??"REQUEST_CONTINUATION_AMBIGUOUS",taskId:null,threadId:null,taskStatus:null,requestDisposition:"ambiguous",sideEffects:false});
   }

   const created=await createIntakeTask(actorId,eventId,outcome==="clarification_required",outcome==="proposal_ready");
   if(created.outcome!=="recorded")return created;

   // If pausing the previous task loses a race or fails, the new task is
   // durable and idempotently reusable on retry; the old task is never paused
   // before the new task has been safely created.
   if(pauseCandidate&&pauseCandidate.status!=="PAUSED"){
    const paused=await taskService.transition({task:pauseCandidate,actorId,expectedVersion:pauseCandidate.version,nextStatus:"PAUSED"});
    if(paused?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:paused?.code??"REQUEST_PAUSE_FAILED"});
   }
   return created;
  },
  async recordContext({actorId,taskId,eventId,proposal}){
   if(!isRecord(proposal)||!validText(proposal.summary))return true;
   if(proposal.requestDisposition==="pause"||proposal.requestDisposition==="resume")return true;
   const current=await contextRepository.getByTask({ownerActorId:actorId,taskId});
   if(!current||current.ownerActorId!==actorId||!validText(current.threadId)||!["NEEDS_INPUT","UNDERSTANDING","PREPARING"].includes(current.status))return false;
   let previous={entities:[],domainRef:null,destinationRef:null};
   if(current.contextCiphertext instanceof Uint8Array&&validText(current.contextHash,256)){
    previous=await artifactSealer.open({ciphertext:current.contextCiphertext,hash:current.contextHash},{ownerId:actorId,eventId:taskId,purpose:"task_context:v1:"+current.contextVersion});
    if(!isRecord(previous)||!Array.isArray(previous.entities))return false;
   }
   const merged=new Map();
   for(const entity of previous.entities){if(isRecord(entity)&&validText(entity.type,100)&&validText(entity.value,1200))merged.set(entity.type,entity);}
   for(const entity of (Array.isArray(proposal.entities)?proposal.entities:[])){if(isRecord(entity)&&validText(entity.type,100)&&validText(entity.value,1200))merged.set(entity.type,entity);}
   const proposedDomain=validText(proposal.domainRef,200)&&capabilityRegistry.resolveCapability(proposal.domainRef)?proposal.domainRef:null;
   const previousDomain=validText(previous.domainRef,200)&&capabilityRegistry.resolveCapability(previous.domainRef)?previous.domainRef:null;
   const proposedDestination=validText(proposal.destinationRef,200)&&capabilityRegistry.resolveDestination(proposal.destinationRef)?proposal.destinationRef:null;
   const previousDestination=validText(previous.destinationRef,200)&&capabilityRegistry.resolveDestination(previous.destinationRef)?previous.destinationRef:null;
   const context={goalSummary:proposal.summary.trim(),entities:[...merged.values()].slice(-30),clarificationRequired:proposal.clarificationRequired===true,domainRef:proposedDomain??previousDomain,destinationRef:proposedDestination??previousDestination};
   const nextContextVersion=current.contextVersion+1,sealed=await artifactSealer.seal(context,{ownerId:actorId,eventId:taskId,purpose:"task_context:v1:"+nextContextVersion});
   if(!sealed||!(sealed.ciphertext instanceof Uint8Array)||sealed.ciphertext.byteLength===0||!validText(sealed.hash,256))return false;
   return await contextRepository.save({ownerActorId:actorId,taskId,expectedContextVersion:current.contextVersion,eventId,ciphertext:sealed.ciphertext,hash:sealed.hash,updatedAt:clock.now()})===true;
  }
 });
}
