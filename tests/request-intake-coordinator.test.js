import test from "node:test";
import assert from "node:assert/strict";
import {createCapabilityRegistry} from "../src/core/capability-registry.js";
import {createDefaultCapabilityCatalogue,CORE_INTAKE_CAPABILITY_REF} from "../src/core/default-capability-catalogue.js";
import {createRequestIntakeCoordinator} from "../src/core/request-intake-coordinator.js";
import {PROFESSIONAL_WORK_CAPABILITIES,PROFESSIONAL_WORK_DOMAIN_PACK} from "../src/core/professional-work-os.js";
import {TRADES_OS_CAPABILITIES,TRADES_OS_DOMAIN_PACK} from "../src/core/trades-os.js";
import {NSFAS_CAPABILITY,NSFAS_DOMAIN_PACK} from "../src/core/nsfas-student-support.js";
import {GOVERNMENT_SERVICE_CAPABILITY,SOUTH_AFRICAN_GOVERNMENT_DOMAIN_PACK} from "../src/core/government-services.js";

function harness(){
 const registry=createDefaultCapabilityCatalogue(createCapabilityRegistry,{
  capabilities:[...PROFESSIONAL_WORK_CAPABILITIES,...TRADES_OS_CAPABILITIES,NSFAS_CAPABILITY,GOVERNMENT_SERVICE_CAPABILITY],
  domainPacks:[PROFESSIONAL_WORK_DOMAIN_PACK,TRADES_OS_DOMAIN_PACK,NSFAS_DOMAIN_PACK,SOUTH_AFRICAN_GOVERNMENT_DOMAIN_PACK]
 }),tasks=new Map(),contexts=new Map(),transitions=[];
 let failCreateFor=null;
 const taskService={
  async create(input){if(input.correlationId===failCreateFor)return{outcome:"rejected",code:"TASK_CREATE_UNAVAILABLE"};if(tasks.has(input.correlationId))return{outcome:"existing",task:tasks.get(input.correlationId)};const task={taskId:"task-"+input.correlationId,threadId:"thread-"+input.correlationId,ownerActorId:input.actorId,capabilityRef:input.capabilityRef,correlationId:input.correlationId,status:"RECEIVED",version:0};tasks.set(input.correlationId,task);return{outcome:"created",task};},
  async transition({task,nextStatus,expectedVersion}){assert.equal(task.version,expectedVersion);const next={...task,status:nextStatus,pausedFromStatus:nextStatus==="PAUSED"?task.status:(task.status==="PAUSED"?null:task.pausedFromStatus??null),version:expectedVersion+1};tasks.set(task.correlationId,next);transitions.push(nextStatus);return{outcome:"transitioned",task:next};}
 };
 const contextRepository={
  async listForOwner({ownerActorId,limit}){return [...tasks.values()].filter(t=>t.ownerActorId===ownerActorId&&["NEEDS_INPUT","UNDERSTANDING","PREPARING","PAUSED"].includes(t.status)).slice(0,limit).map(t=>({taskId:t.taskId,threadId:t.threadId,ownerActorId:t.ownerActorId,status:t.status,pausedFromStatus:t.pausedFromStatus??null,taskVersion:t.version,capabilityRef:t.capabilityRef,correlationId:t.correlationId,createdAt:"2026-12-24T09:00:00Z",updatedAt:"2026-12-24T10:00:00Z",...(contexts.get(t.taskId)??{})}));},
  async getByTask({ownerActorId,taskId}){const t=[...tasks.values()].find(x=>x.taskId===taskId&&x.ownerActorId===ownerActorId);return t?{taskId,threadId:t.threadId,ownerActorId,status:t.status,contextVersion:contexts.get(taskId)?.contextVersion??0,lastEventId:contexts.get(taskId)?.lastEventId??null,contextCiphertext:contexts.get(taskId)?.contextCiphertext??null,contextHash:contexts.get(taskId)?.contextHash??null}:null;},
  async save(input){contexts.set(input.taskId,{contextCiphertext:input.ciphertext,contextHash:input.hash,contextVersion:(contexts.get(input.taskId)?.contextVersion??0)+1,lastEventId:input.eventId});return true;}
 };
 const artifactSealer={
  async seal(value){return{ciphertext:new TextEncoder().encode(JSON.stringify(value)),hash:"sha256:context"};},
  async open(value){return JSON.parse(new TextDecoder().decode(value.ciphertext));}
 };
 const coordinator=createRequestIntakeCoordinator({taskService,capabilityRegistry:registry,contextRepository,artifactSealer,clock:{now:()=>"2026-12-24T10:00:00Z"}});
 return{coordinator,tasks,contexts,transitions,setFailCreateFor(value){failCreateFor=value;}};
}

test("new requests use the one shared non-executing intake capability",async()=>{
 const{coordinator,tasks,transitions}=harness();
 const result=await coordinator.coordinate({actorId:"actor-1",eventId:"event-1",outcome:"proposal_ready",requestDisposition:"new"});
 assert.equal(result.outcome,"recorded");assert.equal(result.taskStatus,"PREPARING");assert.ok(result.threadId);
 assert.equal(tasks.get("event-1").capabilityRef,CORE_INTAKE_CAPABILITY_REF);assert.deepEqual(transitions,["UNDERSTANDING","PREPARING"]);
});

test("unclear requests enter NEEDS_INPUT without authorising execution",async()=>{
 const{coordinator,tasks,transitions}=harness();
 const result=await coordinator.coordinate({actorId:"actor-1",eventId:"event-2",outcome:"clarification_required",requestDisposition:"new"});
 assert.equal(result.taskStatus,"NEEDS_INPUT");assert.deepEqual(transitions,["UNDERSTANDING","NEEDS_INPUT"]);
 assert.equal(tasks.get("event-2").status,"NEEDS_INPUT");
});

test("encrypted goal context lets a clear follow-up resume the exact task",async()=>{
 const{coordinator,tasks,contexts,transitions}=harness();
 const first=await coordinator.coordinate({actorId:"actor-1",eventId:"event-3",outcome:"clarification_required",requestDisposition:"new"});
 assert.equal(await coordinator.recordContext({actorId:"actor-1",taskId:first.taskId,eventId:"event-3",proposal:{summary:"Prepare my drone pilot job application",entities:[{type:"role",value:"drone pilot"}]}}),true);
 const candidates=await coordinator.contextFor("actor-1");
 assert.equal(candidates[0].goalSummary,"Prepare my drone pilot job application");
 const follow=await coordinator.coordinate({actorId:"actor-1",eventId:"event-4",outcome:"proposal_ready",requestDisposition:"continue",taskId:first.taskId});
 assert.equal(follow.taskId,first.taskId);assert.equal(follow.threadId,first.threadId);assert.equal(follow.taskStatus,"PREPARING");
 assert.equal(tasks.size,1);assert.ok(contexts.has(first.taskId));
 assert.deepEqual(transitions,["UNDERSTANDING","NEEDS_INPUT","UNDERSTANDING","PREPARING"]);
});

test("pause and resume preserve the same request task and prior state",async()=>{
 const {coordinator,tasks,contexts}=harness();
 const first=await coordinator.coordinate({actorId:"actor-1",eventId:"event-pause",outcome:"clarification_required",requestDisposition:"new"});
 await coordinator.recordContext({actorId:"actor-1",taskId:first.taskId,eventId:"event-pause",proposal:{summary:"Prepare my CV",entities:[]}});
 const paused=await coordinator.coordinate({actorId:"actor-1",eventId:"event-pause-2",outcome:"proposal_ready",requestDisposition:"pause",taskId:first.taskId});
 assert.equal(paused.taskStatus,"PAUSED");assert.equal(tasks.get("event-pause").pausedFromStatus,"NEEDS_INPUT");
 const resumed=await coordinator.coordinate({actorId:"actor-1",eventId:"event-pause-3",outcome:"proposal_ready",requestDisposition:"resume",taskId:first.taskId});
 assert.equal(resumed.taskId,first.taskId);assert.equal(resumed.threadId,first.threadId);assert.equal(resumed.taskStatus,"PREPARING");
 assert.equal(tasks.size,1);assert.ok(contexts.has(first.taskId));
});
test("a new request can pause the exact current task without mixing its context",async()=>{
 const {coordinator,tasks,contexts}=harness();
 const cv=await coordinator.coordinate({actorId:"actor-1",eventId:"event-cv",outcome:"clarification_required",requestDisposition:"new"});
 await coordinator.recordContext({actorId:"actor-1",taskId:cv.taskId,eventId:"event-cv",proposal:{summary:"Prepare my CV",entities:[]}});
 const food=await coordinator.coordinate({actorId:"actor-1",eventId:"event-food",outcome:"proposal_ready",requestDisposition:"new",pauseTaskId:cv.taskId});
 assert.notEqual(food.taskId,cv.taskId);assert.equal(tasks.size,2);
 assert.equal(tasks.get("event-cv").status,"PAUSED");
 assert.equal(tasks.get("event-food").status,"PREPARING");
 const cvContext=await coordinator.contextFor("actor-1");
 const pausedCv=cvContext.find(t=>t.taskId===cv.taskId);
 assert.equal(pausedCv.goalSummary,"Prepare my CV");
});
test("failed new-task creation never pauses the existing request",async()=>{
 const {coordinator,tasks,setFailCreateFor}=harness();
 const existing=await coordinator.coordinate({actorId:"actor-1",eventId:"event-existing",outcome:"clarification_required",requestDisposition:"new"});
 assert.equal(existing.taskStatus,"NEEDS_INPUT");
 setFailCreateFor("event-new");
 const result=await coordinator.coordinate({actorId:"actor-1",eventId:"event-new",outcome:"proposal_ready",requestDisposition:"new",pauseTaskId:existing.taskId});
 assert.equal(result.outcome,"rejected");
 assert.equal(tasks.size,1);
 assert.equal(tasks.get("event-existing").status,"NEEDS_INPUT");
});

test("ambiguous continuation stays unassigned and does not create a duplicate task",async()=>{
 const{coordinator,tasks}=harness();
 const first=await coordinator.coordinate({actorId:"actor-1",eventId:"event-5",outcome:"clarification_required",requestDisposition:"new"});
 await coordinator.recordContext({actorId:"actor-1",taskId:first.taskId,eventId:"event-5",proposal:{summary:"Prepare my drone pilot job application",entities:[]}});
 const result=await coordinator.coordinate({actorId:"actor-1",eventId:"event-6",outcome:"proposal_ready",requestDisposition:"ambiguous",taskId:null});
 assert.equal(result.outcome,"clarification_required");
 assert.equal(result.taskId,null);assert.equal(result.threadId,null);
 assert.equal(tasks.size,1);assert.equal(tasks.get("event-5").status,"NEEDS_INPUT");
});

test("reprocessing the same inbound event reuses its task",async()=>{
 const{coordinator,tasks,transitions}=harness();
 await coordinator.coordinate({actorId:"actor-1",eventId:"event-7",outcome:"proposal_ready",requestDisposition:"new"});
 const result=await coordinator.coordinate({actorId:"actor-1",eventId:"event-7",outcome:"proposal_ready",requestDisposition:"new"});
 assert.equal(result.taskId,"task-event-7");assert.equal(tasks.size,1);assert.deepEqual(transitions,["UNDERSTANDING","PREPARING"]);
});

test("NSFAS domain and previously collected facts survive later follow-up turns",async()=>{
 const{coordinator}=harness();
 const first=await coordinator.coordinate({actorId:"actor-1",eventId:"event-nsfas-1",outcome:"clarification_required",requestDisposition:"new"});
 await coordinator.recordContext({actorId:"actor-1",taskId:first.taskId,eventId:"event-nsfas-1",proposal:{summary:"Help with stopped NSFAS funding",domainRef:"nsfas.student-funding-support",entities:[{type:"nsfas_portal_status",value:"REJECTED"},{type:"nsfas_rejection_reason",value:"Academic progression"}]}});
 await coordinator.recordContext({actorId:"actor-1",taskId:first.taskId,eventId:"event-nsfas-2",proposal:{summary:"Help with stopped NSFAS funding",entities:[{type:"nsfas_student_category",value:"CONTINUING_UNIVERSITY"}]}});
 const contexts=await coordinator.contextFor("actor-1");
 assert.equal(contexts[0].domainRef,"nsfas.student-funding-support");
 assert.deepEqual(contexts[0].entities,[{type:"nsfas_portal_status",value:"REJECTED"},{type:"nsfas_rejection_reason",value:"Academic progression"},{type:"nsfas_student_category",value:"CONTINUING_UNIVERSITY"}]);
});

test("registered government destination survives follow-up turns in the same encrypted task context",async()=>{
 const{coordinator}=harness();
 const first=await coordinator.coordinate({actorId:"actor-1",eventId:"event-gov-1",outcome:"clarification_required",requestDisposition:"new"});
 assert.equal(coordinator.isRegisteredDomainRef("government.service-assistance"),true);
 await coordinator.recordContext({actorId:"actor-1",taskId:first.taskId,eventId:"event-gov-1",proposal:{summary:"Help me renew an official document",domainRef:"government.service-assistance",entities:[{type:"service",value:"document renewal"}]}});
 await coordinator.recordContext({actorId:"actor-1",taskId:first.taskId,eventId:"event-gov-2",proposal:{summary:"Help me renew an official document",entities:[{type:"jurisdiction",value:"South Africa"}]}});
 const contexts=await coordinator.contextFor("actor-1");
 assert.equal(contexts[0].domainRef,"government.service-assistance");
 assert.deepEqual(contexts[0].entities,[{type:"service",value:"document renewal"},{type:"jurisdiction",value:"South Africa"}]);
});

test("the exact destination reference survives encrypted task context and follow-up turns",async()=>{
 const {coordinator}=harness();
 const first=await coordinator.coordinate({actorId:"actor-1",eventId:"event-destination",outcome:"clarification_required",requestDisposition:"new"});
 await coordinator.recordContext({actorId:"actor-1",taskId:first.taskId,eventId:"event-destination",proposal:{summary:"Help with student funding",domainRef:"nsfas.student-funding-support",destinationRef:"nsfas.student-funding",entities:[]}});
 const firstContext=await coordinator.contextFor("actor-1");
 assert.equal(firstContext[0].destinationRef,"nsfas.student-funding");
 const exact=await coordinator.contextForTask("actor-1",first.taskId);
 assert.equal(exact.destinationRef,"nsfas.student-funding");
 await coordinator.recordContext({actorId:"actor-1",taskId:first.taskId,eventId:"event-destination-followup",proposal:{summary:"Help with student funding",entities:[{type:"nsfas_portal_status",value:"REJECTED"}]}});
 const follow=await coordinator.contextFor("actor-1");
 assert.equal(follow[0].destinationRef,"nsfas.student-funding");
 assert.equal(follow[0].domainRef,"nsfas.student-funding-support");
});
