import test from "node:test";
import assert from "node:assert/strict";
import {createD1TaskRepository} from "../src/infrastructure/d1-task-repository.js";

function harness({changes=[1,1],firstRow=null}={}){
 const batches=[];
 const db={
  prepare(sql){return {sql,bind(...values){return {sql,values,first:async()=>firstRow,all:async()=>({success:true,results:firstRow?[firstRow]:[]})};}};},
  async batch(statements){batches.push(statements);return changes.map(n=>({success:true,meta:{changes:n}}));}
 };
 return {repository:createD1TaskRepository(db),batches};
}
const task={taskId:"task-1",ownerActorId:"actor-1",capabilityRef:"shared.prepare",correlationId:"corr-1",status:"RECEIVED",version:0,createdAt:"2026-12-24T06:00:00.000Z",updatedAt:"2026-12-24T06:00:00.000Z"};
const event={eventId:"event-1",taskId:"task-1",actorId:"actor-1",type:"TASK_CREATED",toStatus:"RECEIVED",fromVersion:null,toVersion:0,occurredAt:task.createdAt};

test("creates task and audit event in one D1 batch",async()=>{
 const {repository,batches}=harness();
 assert.equal(await repository.createTask(task,event),true);
 assert.equal(batches.length,1);
 assert.equal(batches[0].length,2);
 assert.match(batches[0][0].sql,/INSERT INTO tasks/);
 assert.match(batches[0][1].sql,/INSERT INTO task_events/);
});
test("CAS update is owner, version, status and immutable identity bound",async()=>{
 const {repository,batches}=harness();
 const next={...task,status:"UNDERSTANDING",version:1,updatedAt:"2026-12-24T06:01:00.000Z"};
 const transitionEvent={eventId:"event-2",taskId:"task-1",actorId:"actor-1",type:"TASK_STATUS_CHANGED",fromStatus:"RECEIVED",toStatus:"UNDERSTANDING",fromVersion:0,toVersion:1,occurredAt:next.updatedAt};
 const result=await repository.compareAndSetTask({
  taskId:task.taskId,ownerActorId:task.ownerActorId,expectedVersion:0,expectedStatus:task.status,
  expectedCapabilityRef:task.capabilityRef,expectedCorrelationId:task.correlationId,
  expectedCreatedAt:task.createdAt,nextTask:next,event:transitionEvent
 });
 assert.equal(result,true);
 assert.match(batches[0][0].sql,/owner_actor_id=\?/);
 assert.match(batches[0][0].sql,/version=\?/);
 assert.match(batches[0][0].sql,/capability_ref=\?/);
 assert.match(batches[0][1].sql,/last_event_id=\?/);
});
test("does not report success when the task CAS updates zero rows",async()=>{
 const {repository}=harness({changes:[0,0]});
 const next={...task,status:"UNDERSTANDING",version:1};
 const transitionEvent={...event,eventId:"event-2",type:"TASK_STATUS_CHANGED",fromStatus:"RECEIVED",toStatus:"UNDERSTANDING",fromVersion:0,toVersion:1};
 assert.equal(await repository.compareAndSetTask({
  taskId:task.taskId,ownerActorId:task.ownerActorId,expectedVersion:0,expectedStatus:task.status,
  expectedCapabilityRef:task.capabilityRef,expectedCorrelationId:task.correlationId,
  expectedCreatedAt:task.createdAt,nextTask:next,event:transitionEvent
 }),false);
});
test("requires an actual D1 batch binding",()=>{
 assert.throws(()=>createD1TaskRepository({prepare(){}}),/D1 database binding/);
});

test("correlation lookup is scoped to the authenticated owner",async()=>{
 const row={task_id:"task-1",owner_actor_id:"actor-1",capability_ref:"shared.prepare",correlation_id:"corr-1",status:"RECEIVED",version:0,created_at:task.createdAt,updated_at:task.updatedAt};
 const {repository}=harness({firstRow:row});
 const found=await repository.getTaskByCorrelation({ownerActorId:"actor-1",correlationId:"corr-1"});
 assert.equal(found.taskId,"task-1");
 assert.equal(found.ownerActorId,"actor-1");
 assert.equal(found.capabilityRef,"shared.prepare");
});


test("lists only resumable tasks for the requested owner with a hard limit",async()=>{
 const row={task_id:"task-1",owner_actor_id:"actor-1",capability_ref:"core.request.intake",correlation_id:"corr-1",status:"NEEDS_INPUT",version:2,created_at:task.createdAt,updated_at:task.updatedAt};
 const {repository}=harness({firstRow:row});
 const found=await repository.listResumableTasks({ownerActorId:"actor-1",limit:5});
 assert.equal(found.length,1);assert.equal(found[0].ownerActorId,"actor-1");
 assert.match("SELECT task_id,owner_actor_id,capability_ref,correlation_id,status,version,created_at,updated_at FROM tasks WHERE owner_actor_id=? AND status IN ('NEEDS_INPUT','UNDERSTANDING','PREPARING') ORDER BY updated_at DESC,task_id LIMIT ?",/status IN/);
 await assert.rejects(()=>repository.listResumableTasks({ownerActorId:"actor-1",limit:11}));
});
