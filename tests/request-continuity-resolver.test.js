import test from "node:test";
import assert from "node:assert/strict";
import {createRequestContinuityResolver} from "../src/core/request-continuity-resolver.js";

const task=(taskId,status="NEEDS_INPUT",ownerActorId="actor-1")=>({taskId,threadId:"thread-"+taskId,ownerActorId,status,version:2,capabilityRef:"core.request.intake",goalSummary:"Prepare a job application"});

test("accepts continuation only for an exact owner-scoped candidate",()=>{
 const resolver=createRequestContinuityResolver();
 const result=resolver.resolve({actorId:"actor-1",proposal:{requestDisposition:"continue",taskId:"task-a"},candidates:[task("task-a")]});
 assert.equal(result.outcome,"continue_request");
 assert.equal(result.task.taskId,"task-a");
 assert.equal(result.sideEffects,false);
});

test("starts a distinct request only when the proposal explicitly says new",()=>{
 const result=createRequestContinuityResolver().resolve({actorId:"actor-1",proposal:{requestDisposition:"new"},candidates:[task("task-a")]});
 assert.equal(result.outcome,"new_request");
});

test("refuses model-invented or unavailable task references",()=>{
 const result=createRequestContinuityResolver().resolve({actorId:"actor-1",proposal:{requestDisposition:"continue",taskId:"invented"},candidates:[task("task-a")]});
 assert.equal(result.outcome,"clarification_required");
 assert.equal(result.code,"REQUEST_CONTINUATION_NOT_AVAILABLE");
});

test("refuses cross-owner and non-resumable candidates",()=>{
 const resolver=createRequestContinuityResolver();
 const crossOwner=resolver.resolve({actorId:"actor-1",proposal:{requestDisposition:"continue",taskId:"task-a"},candidates:[task("task-a","NEEDS_INPUT","actor-2")]});
 const executing=resolver.resolve({actorId:"actor-1",proposal:{requestDisposition:"continue",taskId:"task-a"},candidates:[task("task-a","EXECUTING")]});
 assert.equal(crossOwner.code,"REQUEST_CONTEXT_UNTRUSTED");
 assert.equal(executing.code,"REQUEST_CONTEXT_UNTRUSTED");
});

test("rejects duplicate candidate task identities rather than choosing one",()=>{
 const candidate=task("task-a");
 const result=createRequestContinuityResolver().resolve({actorId:"actor-1",proposal:{requestDisposition:"continue",taskId:"task-a"},candidates:[candidate,candidate]});
 assert.equal(result.code,"REQUEST_CONTEXT_DUPLICATE_TASK");
});
test("pause and resume require exact task identity and valid state",()=>{
 const resolver=createRequestContinuityResolver();
 const active=task("task-a","PREPARING");
 const pause=resolver.resolve({actorId:"actor-1",proposal:{requestDisposition:"pause",taskId:"task-a"},candidates:[active]});
 assert.equal(pause.outcome,"pause_request");
 const paused={...task("task-b","PAUSED"),pausedFromStatus:"PREPARING"};
 const resume=resolver.resolve({actorId:"actor-1",proposal:{requestDisposition:"resume",taskId:"task-b"},candidates:[paused]});
 assert.equal(resume.outcome,"resume_request");
 assert.equal(resolver.resolve({actorId:"actor-1",proposal:{requestDisposition:"resume",taskId:"task-a"},candidates:[active]}).code,"REQUEST_NOT_PAUSED");
});
test("ambiguous disposition never attaches the message to an existing task",()=>{
 const result=createRequestContinuityResolver().resolve({actorId:"actor-1",proposal:{requestDisposition:"maybe",taskId:"task-a"},candidates:[task("task-a")]});
 assert.equal(result.outcome,"clarification_required");
 assert.equal(result.task,null);
});

test("refuses continuation when encrypted goal context is missing",()=>{
 const candidate={taskId:"task-a",threadId:"thread-a",ownerActorId:"actor-1",status:"NEEDS_INPUT"};
 const result=createRequestContinuityResolver().resolve({actorId:"actor-1",proposal:{requestDisposition:"continue",taskId:"task-a"},candidates:[candidate]});
 assert.equal(result.outcome,"clarification_required");
 assert.equal(result.code,"REQUEST_CONTEXT_SUMMARY_UNAVAILABLE");
});
