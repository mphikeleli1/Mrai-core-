import test from "node:test";
import assert from "node:assert/strict";
import {createD1TaskContextRepository} from "../src/infrastructure/d1-task-context-repository.js";

function harness({row=null,changes=1}={}){
 const calls=[];
 const db={prepare(sql){return{sql,bind(...values){const call={sql,values};return{
  async all(){calls.push(call);return{success:true,results:row?[row]:[]};},
  async first(){calls.push(call);return row;},
  async run(){calls.push(call);return{success:true,meta:{changes}};}
 };}};}};
 return{repository:createD1TaskContextRepository(db),calls};
}
const row={task_id:"task-1",thread_id:"thread-1",owner_actor_id:"actor-1",status:"NEEDS_INPUT",version:2,capability_ref:"core.request.intake",correlation_id:"corr-1",created_at:"2026-12-24T09:00:00Z",updated_at:"2026-12-24T10:00:00Z",context_ciphertext:new Uint8Array([1,2]),context_hash:"sha256:context",context_version:3,last_event_id:"event-old",context_updated_at:"2026-12-24T10:00:00Z"};

test("lists only active tasks belonging to the authenticated owner and returns encrypted context",async()=>{
 const{repository,calls}=harness({row});
 const tasks=await repository.listForOwner({ownerActorId:"actor-1",limit:5});
 assert.equal(tasks.length,1);assert.equal(tasks[0].taskId,"task-1");assert.equal(tasks[0].threadId,"thread-1");assert.equal(tasks[0].contextVersion,3);assert.equal(tasks[0].correlationId,"corr-1");
 assert.match(calls[0].sql,/t.owner_actor_id=\?/);assert.match(calls[0].sql,/JOIN request_threads rt/);
});

test("context writes are versioned and owner-bound",async()=>{
 const{repository,calls}=harness({row});
 const ok=await repository.save({ownerActorId:"actor-1",taskId:"task-1",expectedContextVersion:3,eventId:"event-new",ciphertext:new Uint8Array([3,4]),hash:"sha256:new",updatedAt:"2026-12-24T10:01:00Z"});
 assert.equal(ok,true);assert.match(calls[1].sql,/context_version=\?/);assert.match(calls[1].sql,/task_contexts.owner_actor_id=excluded.owner_actor_id/);
});

test("same inbound event is idempotent and does not rewrite encrypted context",async()=>{
 const{repository,calls}=harness({row:{...row,last_event_id:"event-same"}});
 const ok=await repository.save({ownerActorId:"actor-1",taskId:"task-1",expectedContextVersion:2,eventId:"event-same",ciphertext:new Uint8Array([9]),hash:"sha256:retry",updatedAt:"2026-12-24T10:02:00Z"});
 assert.equal(ok,true);assert.equal(calls.length,1);
});

test("rejects stale context versions",async()=>{
 const{repository,calls}=harness({row});
 const ok=await repository.save({ownerActorId:"actor-1",taskId:"task-1",expectedContextVersion:2,eventId:"event-new",ciphertext:new Uint8Array([3]),hash:"sha256:new",updatedAt:"2026-12-24T10:01:00Z"});
 assert.equal(ok,false);assert.equal(calls.length,1);
});
