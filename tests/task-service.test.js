import test from "node:test";
import assert from "node:assert/strict";
import {createTaskService} from "../src/core/task-service.js";
function harness({createResult=true,casResult=true,policyResult=true}={}){
 const stored=new Map(),events=[];let id=0;
 const repository={
  async getTaskByCorrelation({ownerActorId,correlationId}){return [...stored.values()].find(t=>t.ownerActorId===ownerActorId&&t.correlationId===correlationId)??null;},
  async createTask(task,thread,event){if(!createResult||stored.has(task.taskId)||[...stored.values()].some(t=>t.ownerActorId===task.ownerActorId&&t.correlationId===task.correlationId))return false;stored.set(task.taskId,task);events.push(event);return true;},
  async compareAndSetTask({taskId,threadId,ownerActorId,expectedVersion,expectedStatus,expectedCapabilityRef,expectedCorrelationId,expectedCreatedAt,nextTask,event}){
   const current=stored.get(taskId);
   if(!casResult||!current||current.ownerActorId!==ownerActorId||current.threadId!==threadId||current.version!==expectedVersion||current.status!==expectedStatus||current.capabilityRef!==expectedCapabilityRef||current.correlationId!==expectedCorrelationId||current.createdAt!==expectedCreatedAt)return false;
   stored.set(taskId,nextTask);events.push(event);return true;
  }
 };
 const service=createTaskService({repository,clock:{now:()=> "2026-12-24T06:00:00.000Z"},idGenerator:{next:()=> "id-"+(++id)},transitionPolicy:{async authorize(){return policyResult;}}});
 return {service,stored,events};
}
test("every destination creates the same owned task shape",async()=>{
 const {service,stored,events}=harness();
 const r=await service.create({actorId:"actor-1",capabilityRef:"public-services.home-affairs.prepare",correlationId:"corr-1"});
 assert.equal(r.outcome,"created");assert.equal(r.task.status,"RECEIVED");assert.ok(r.task.threadId);assert.equal(r.task.version,0);
 assert.equal(stored.size,1);assert.equal(events[0].type,"TASK_CREATED");
});
test("transitions use versioned atomic compare-and-set",async()=>{
 const {service,stored,events}=harness();
 const c=await service.create({actorId:"actor-1",capabilityRef:"tenders.discover",correlationId:"corr-2"});
 const r=await service.transition({task:c.task,actorId:"actor-1",expectedVersion:0,nextStatus:"UNDERSTANDING"});
 assert.equal(r.outcome,"transitioned");assert.equal(r.task.version,1);
 assert.equal(stored.get(c.task.taskId).status,"UNDERSTANDING");
 assert.equal(events.at(-1).fromVersion,0);assert.equal(events.at(-1).toVersion,1);
});
test("rejects cross-owner transitions before persistence",async()=>{
 const {service,events}=harness();
 const c=await service.create({actorId:"actor-1",capabilityRef:"trades.quote.prepare",correlationId:"corr-3"});
 const r=await service.transition({task:c.task,actorId:"actor-2",expectedVersion:0,nextStatus:"UNDERSTANDING"});
 assert.equal(r.code,"TASK_OWNER_MISMATCH");assert.equal(events.length,1);
});
test("rejects stale versions and illegal state jumps",async()=>{
 const {service,events}=harness();
 const c=await service.create({actorId:"actor-1",capabilityRef:"professional-work.create",correlationId:"corr-4"});
 const stale=await service.transition({task:c.task,actorId:"actor-1",expectedVersion:1,nextStatus:"UNDERSTANDING"});
 const jump=await service.transition({task:c.task,actorId:"actor-1",expectedVersion:0,nextStatus:"EXECUTING"});
 assert.equal(stale.code,"TASK_VERSION_MISMATCH");assert.equal(jump.code,"TASK_TRANSITION_NOT_ALLOWED");assert.equal(events.length,1);
});
test("ambiguous atomic persistence is never reported as success",async()=>{
 const {service}=harness({casResult:false});
 const c=await service.create({actorId:"actor-1",capabilityRef:"jobs.discover",correlationId:"corr-5"});
 const r=await service.transition({task:c.task,actorId:"actor-1",expectedVersion:0,nextStatus:"UNDERSTANDING"});
 assert.equal(r.code,"TASK_CONCURRENCY_CONFLICT");
});
test("task creation failure is fail-closed",async()=>{
 const {service}=harness({createResult:false});
 const r=await service.create({actorId:"actor-1",capabilityRef:"education.funding.discover",correlationId:"corr-6"});
 assert.equal(r.code,"TASK_CREATE_NOT_CONFIRMED");
});
test("repository CAS rejects a forged task snapshot",async()=>{
 const {service,stored}=harness();
 const created=await service.create({actorId:"actor-1",capabilityRef:"jobs.discover",correlationId:"corr-forged"});
 const forged={...created.task,status:"APPROVED",capabilityRef:"payments.send"};
 const result=await service.transition({task:forged,actorId:"actor-1",expectedVersion:0,nextStatus:"EXECUTING"});
 assert.equal(result.code,"TASK_CONCURRENCY_CONFLICT");
 assert.equal(stored.get(created.task.taskId).status,"RECEIVED");
});
test("Core transition policy can deny approval or execution transitions",async()=>{
 const {service,events}=harness({policyResult:false});
 const created=await service.create({actorId:"actor-1",capabilityRef:"tenders.submit",correlationId:"corr-policy"});
 const result=await service.transition({task:{...created.task,status:"AWAITING_APPROVAL"},actorId:"actor-1",expectedVersion:0,nextStatus:"APPROVED",evidence:null});
 assert.equal(result.code,"TASK_TRANSITION_NOT_AUTHORIZED");assert.equal(events.length,1);
});
test("safe tasks pause and resume to their exact previous state",async()=>{
 const {service}=harness();
 const created=await service.create({actorId:"actor-1",capabilityRef:"core.request.intake",correlationId:"pause-resume"});
 const understanding=await service.transition({task:created.task,actorId:"actor-1",expectedVersion:0,nextStatus:"UNDERSTANDING"});
 const preparing=await service.transition({task:understanding.task,actorId:"actor-1",expectedVersion:1,nextStatus:"PREPARING"});
 const paused=await service.transition({task:preparing.task,actorId:"actor-1",expectedVersion:2,nextStatus:"PAUSED"});
 assert.equal(paused.task.status,"PAUSED");assert.equal(paused.task.pausedFromStatus,"PREPARING");
 const resumed=await service.transition({task:paused.task,actorId:"actor-1",expectedVersion:3,nextStatus:"PREPARING"});
 assert.equal(resumed.task.status,"PREPARING");assert.equal(resumed.task.pausedFromStatus,null);
});
test("paused tasks with an invalid saved origin cannot resume",async()=>{
 const {service}=harness();
 const created=await service.create({actorId:"actor-1",capabilityRef:"core.request.intake",correlationId:"invalid-pause-origin"});
 const forged={...created.task,status:"PAUSED",pausedFromStatus:"EXECUTING"};
 const result=await service.transition({task:forged,actorId:"actor-1",expectedVersion:0,nextStatus:"PREPARING"});
 assert.equal(result.code,"TASK_PAUSE_ORIGIN_INVALID");
});
test("unsafe execution states cannot be paused",async()=>{
 const {service}=harness();
 const created=await service.create({actorId:"actor-1",capabilityRef:"core.request.intake",correlationId:"unsafe-pause"});
 const forged={...created.task,status:"EXECUTING"};
 const result=await service.transition({task:forged,actorId:"actor-1",expectedVersion:0,nextStatus:"PAUSED"});
 assert.equal(result.code,"TASK_TRANSITION_NOT_ALLOWED");
});
test("task creation is idempotent for the same owner and correlation",async()=>{
 const {service,stored,events}=harness();
 const first=await service.create({actorId:"actor-1",capabilityRef:"core.request.intake",correlationId:"same-event"});
 const second=await service.create({actorId:"actor-1",capabilityRef:"core.request.intake",correlationId:"same-event"});
 assert.equal(first.outcome,"created");assert.equal(second.outcome,"existing");
 assert.equal(second.task.taskId,first.task.taskId);assert.equal(stored.size,1);assert.equal(events.length,1);
});
test("separate goals receive separate owner-bound request threads",async()=>{
 const {service}=harness();
 const first=await service.create({actorId:"actor-1",capabilityRef:"core.request.intake",correlationId:"goal-one"});
 const second=await service.create({actorId:"actor-1",capabilityRef:"core.request.intake",correlationId:"goal-two"});
 assert.notEqual(first.task.threadId,second.task.threadId);
 assert.equal(first.task.ownerActorId,second.task.ownerActorId);
});
test("task correlation cannot be reused for another capability",async()=>{
 const {service}=harness();
 await service.create({actorId:"actor-1",capabilityRef:"core.request.intake",correlationId:"same-event"});
 const second=await service.create({actorId:"actor-1",capabilityRef:"other.capability",correlationId:"same-event"});
 assert.equal(second.code,"TASK_CORRELATION_CONFLICT");
});
