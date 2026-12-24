import {CORE_INTAKE_CAPABILITY_REF} from "./default-capability-catalogue.js";
import {createRequestContinuityResolver} from "./request-continuity-resolver.js";

function isRecord(value){return value!==null&&typeof value==="object"&&!Array.isArray(value);}
function validText(value,max=1200){return typeof value==="string"&&value.trim().length>0&&value.length<=max;}

export function createRequestIntakeCoordinator({taskService,capabilityRegistry,contextRepository,artifactSealer,clock,continuityResolver=createRequestContinuityResolver()}){
 if(!taskService||typeof taskService.create!=="function"||typeof taskService.transition!=="function"||typeof taskService.listResumable!=="function")throw new TypeError("Shared task service with resumable context is required");
 if(!capabilityRegistry||typeof capabilityRegistry.resolveCapability!=="function"||!capabilityRegistry.resolveCapability(CORE_INTAKE_CAPABILITY_REF))throw new TypeError("Core intake capability is not registered");
 if(!contextRepository||typeof contextRepository.listForOwner!=="function"||typeof contextRepository.getByTask!=="function"||typeof contextRepository.save!=="function")throw new TypeError("Encrypted task context repository is required");
 if(!artifactSealer||typeof artifactSealer.seal!=="function"||typeof artifactSealer.open!=="function")throw new TypeError("Task context artifact sealer is required");
 if(!clock||typeof clock.now!=="function")throw new TypeError("Task context clock is required");
 if(!continuityResolver||typeof continuityResolver.resolve!=="function")throw new TypeError("Request continuity resolver is required");

 async function contextFor(actorId){
  const listed=await contextRepository.listForOwner({ownerActorId:actorId,limit:10});
  const tasks=[];
  for(const row of listed){
   if(row.ownerActorId!==actorId)throw new Error("Task context owner mismatch");
   let goalSummary=null,entities=[];
   if(row.contextCiphertext instanceof Uint8Array&&typeof row.contextHash==="string"){
    const opened=await artifactSealer.open({ciphertext:row.contextCiphertext,hash:row.contextHash},{ownerId:actorId,eventId:row.taskId,purpose:"task_context:v1:"+row.contextVersion});
    if(!isRecord(opened)||!validText(opened.goalSummary))throw new Error("Encrypted task context is invalid");
    goalSummary=opened.goalSummary;
    entities=Array.isArray(opened.entities)?opened.entities:[];
   }
   tasks.push(Object.freeze({taskId:row.taskId,ownerActorId:row.ownerActorId,status:row.status,version:row.taskVersion,capabilityRef:row.capabilityRef,correlationId:row.correlationId,createdAt:row.createdAt,updatedAt:row.updatedAt,goalSummary,entities:Object.freeze(entities)}));
  }
  return Object.freeze(tasks);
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
    if(outcome==="clarification_required"&&["UNDERSTANDING","PREPARING"].includes(task.status)){
     const waiting=await taskService.transition({task,actorId,expectedVersion:task.version,nextStatus:"NEEDS_INPUT"});
     if(waiting?.outcome!=="transitioned")return Object.freeze({outcome:"rejected",code:waiting?.code??"INTAKE_TASK_TRANSITION_FAILED"});
     task=waiting.task;
    }
    return Object.freeze({outcome:"recorded",taskId:task.taskId,taskStatus:task.status,requestDisposition:"continue"});
   }
   const needsInput=outcome==="clarification_required"||resolved.outcome==="clarification_required";
   return createIntakeTask(actorId,eventId,needsInput);
  },
  async recordContext({actorId,taskId,eventId,proposal}){
   if(!isRecord(proposal)||!validText(proposal.summary))return true;
   const current=await contextRepository.getByTask({ownerActorId:actorId,taskId});
   if(!current||current.ownerActorId!==actorId||!["NEEDS_INPUT","UNDERSTANDING","PREPARING"].includes(current.status))return false;
   const context={goalSummary:proposal.summary.trim(),entities:Array.isArray(proposal.entities)?proposal.entities.slice(0,30):[],clarificationRequired:proposal.clarificationRequired===true};
   const nextContextVersion=current.contextVersion+1;
   const sealed=await artifactSealer.seal(context,{ownerId:actorId,eventId:taskId,purpose:"task_context:v1:"+nextContextVersion});
   if(!sealed||!(sealed.ciphertext instanceof Uint8Array)||sealed.ciphertext.byteLength===0||!validText(sealed.hash,256))return false;
   return contextRepository.save({ownerActorId:actorId,taskId,expectedContextVersion:current.contextVersion,eventId,ciphertext:sealed.ciphertext,hash:sealed.hash,updatedAt:clock.now()})===true;
  }
 });
}
