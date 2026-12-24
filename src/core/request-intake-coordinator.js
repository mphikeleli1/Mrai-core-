import { CORE_INTAKE_CAPABILITY_REF } from "./default-capability-catalogue.js";
import { createRequestContinuityResolver } from "./request-continuity-resolver.js";

/**
 * Shared intake coordinator. It creates a task only for a new/ambiguous request;
 * a validated follow-up resumes the exact owner-scoped task selected from the
 * bounded context supplied to the AI Front Door.
 */
export function createRequestIntakeCoordinator({taskService,capabilityRegistry,continuityResolver=createRequestContinuityResolver()}){
 if(!taskService||typeof taskService.create!=="function"||typeof taskService.transition!=="function"||typeof taskService.listResumable!=="function")throw new TypeError("Shared task service with resumable context is required");
 if(!capabilityRegistry||typeof capabilityRegistry.resolveCapability!=="function"||!capabilityRegistry.resolveCapability(CORE_INTAKE_CAPABILITY_REF))throw new TypeError("Core intake capability is not registered");
 if(!continuityResolver||typeof continuityResolver.resolve!=="function")throw new TypeError("Request continuity resolver is required");

 async function contextFor(actorId){
  const listed=await taskService.listResumable({actorId,limit:10});
  if(listed?.outcome!=="listed"||!Array.isArray(listed.tasks))throw new Error("Owner-scoped request context unavailable");
  return Object.freeze(listed.tasks.map(task=>Object.freeze({taskId:task.taskId,ownerActorId:task.ownerActorId,status:task.status,version:task.version,capabilityRef:task.capabilityRef,updatedAt:task.updatedAt})));
 }

 async function createIntakeTask(actorId,eventId,needsInput){
  const created=await taskService.create({actorId,capabilityRef:CORE_INTAKE_CAPABILITY_REF,correlationId:eventId});
  if(!created||!["created","existing"].includes(created.outcome)||!created.task)return Object.freeze({outcome:"rejected",code:created?.code??"INTAKE_TASK_UNAVAILABLE"});
  let task=created.task;
  if(task.status==="RECEIVED"){
   const understood=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"UNDERSTANDING"});
   if(understood?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:understood?.code??"INTAKE_TASK_TRANSITION_FAILED"});
   task=understood.task;
  }
  if(needsInput&&task.status==="UNDERSTANDING"){
   const waiting=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"NEEDS_INPUT"});
   if(waiting?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:waiting?.code??"INTAKE_TASK_TRANSITION_FAILED"});
   task=waiting.task;
  }
  return Object.freeze({outcome:"recorded",taskId:task.taskId,taskStatus:task.status,requestDisposition:"new"});
 }

 return Object.freeze({
  contextFor,
  async coordinate({actorId,eventId,outcome,requestDisposition,taskId}){
   const candidates=await contextFor(actorId);
   const resolved=continuityResolver.resolve({actorId,proposal:{requestDisposition,taskId},candidates});
   if(resolved.outcome==="continue_request"){
    let task=resolved.task;
    if(task.status==="NEEDS_INPUT"){
     const resumed=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"UNDERSTANDING"});
     if(resumed?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:resumed?.code??"REQUEST_RESUME_FAILED"});
     task=resumed.task;
    }
    if(outcome==="clarification_required"&&task.status==="UNDERSTANDING"){
     const waiting=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"NEEDS_INPUT"});
     if(waiting?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:waiting?.code??"INTAKE_TASK_TRANSITION_FAILED"});
     task=waiting.task;
    }
    return Object.freeze({outcome:"recorded",taskId:task.taskId,taskStatus:task.status,requestDisposition:"continue"});
   }
   const needsInput=outcome==="clarification_required"||resolved.outcome==="clarification_required";
   return createIntakeTask(actorId,eventId,needsInput);
  }
 });
}
