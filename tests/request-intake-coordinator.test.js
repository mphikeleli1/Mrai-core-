import test from "node:test";
import assert from "node:assert/strict";
import {createCapabilityRegistry} from "../src/core/capability-registry.js";
import {createDefaultCapabilityCatalogue,CORE_INTAKE_CAPABILITY_REF} from "../src/core/default-capability-catalogue.js";
import {createRequestIntakeCoordinator} from "../src/core/request-intake-coordinator.js";

function harness(){
 const registry=createDefaultCapabilityCatalogue(createCapabilityRegistry),tasks=new Map(),transitions=[];
 const taskService={
  async listResumable({actorId,limit}){return [...tasks.values()].filter(t=>t.ownerActorId===actorId&&["NEEDS_INPUT","UNDERSTANDING","PREPARING"].includes(t.status)).slice(0,limit).map(t=>({...t}));},
  async create(input){if(tasks.has(input.correlationId))return{outcome:"existing",task:tasks.get(input.correlationId)};const task={taskId:"task-"+input.correlationId,ownerActorId:input.actorId,capabilityRef:input.capabilityRef,correlationId:input.correlationId,status:"RECEIVED",version:0};tasks.set(input.correlationId,task);return{outcome:"created",task};},
  async transition({task,nextStatus,expectedVersion}){assert.equal(task.version,expectedVersion);const next={...task,status:nextStatus,version:expectedVersion+1};tasks.set(task.correlationId,next);transitions.push(nextStatus);return{outcome:"transitioned",task:next};}
 };
 return{coordinator:createRequestIntakeCoordinator({taskService,capabilityRegistry:registry}),tasks,transitions};
}

test("new requests use the one shared non-executing intake capability",async()=>{
 const{coordinator,tasks,transitions}=harness();
 const result=await coordinator.coordinate({actorId:"actor-1",eventId:"event-1",outcome:"proposal_ready",requestDisposition:"new"});
 assert.equal(result.outcome,"recorded");assert.equal(result.taskStatus,"UNDERSTANDING");
 assert.equal(tasks.get("event-1").capabilityRef,CORE_INTAKE_CAPABILITY_REF);assert.deepEqual(transitions,["UNDERSTANDING"]);
});

test("unclear requests enter NEEDS_INPUT without authorising execution",async()=>{
 const{coordinator,tasks,transitions}=harness();
 const result=await coordinator.coordinate({actorId:"actor-1",eventId:"event-2",outcome:"clarification_required",requestDisposition:"new"});
 assert.equal(result.taskStatus,"NEEDS_INPUT");assert.deepEqual(transitions,["UNDERSTANDING","NEEDS_INPUT"]);
 assert.equal(tasks.get("event-2").status,"NEEDS_INPUT");
});

test("a clear follow-up resumes the exact existing task instead of creating another",async()=>{
 const{coordinator,tasks,transitions}=harness();
 const first=await coordinator.coordinate({actorId:"actor-1",eventId:"event-3",outcome:"clarification_required",requestDisposition:"new"});
 const follow=await coordinator.coordinate({actorId:"actor-1",eventId:"event-4",outcome:"proposal_ready",requestDisposition:"continue",taskId:first.taskId});
 assert.equal(follow.taskId,first.taskId);assert.equal(follow.taskStatus,"UNDERSTANDING");
 assert.equal(tasks.size,1);assert.deepEqual(transitions,["UNDERSTANDING","NEEDS_INPUT","UNDERSTANDING"]);
});

test("ambiguous continuation is isolated in a clarification task, never attached to a candidate",async()=>{
 const{coordinator,tasks}=harness();
 const first=await coordinator.coordinate({actorId:"actor-1",eventId:"event-5",outcome:"clarification_required",requestDisposition:"new"});
 const result=await coordinator.coordinate({actorId:"actor-1",eventId:"event-6",outcome:"proposal_ready",requestDisposition:"ambiguous",taskId:null});
 assert.notEqual(result.taskId,first.taskId);assert.equal(tasks.size,2);assert.equal(result.taskStatus,"NEEDS_INPUT");
});

test("reprocessing the same inbound event reuses its task",async()=>{
 const{coordinator,tasks,transitions}=harness();
 await coordinator.coordinate({actorId:"actor-1",eventId:"event-7",outcome:"proposal_ready",requestDisposition:"new"});
 const result=await coordinator.coordinate({actorId:"actor-1",eventId:"event-7",outcome:"proposal_ready",requestDisposition:"new"});
 assert.equal(result.taskId,"task-event-7");assert.equal(tasks.size,1);assert.deepEqual(transitions,["UNDERSTANDING"]);
});
