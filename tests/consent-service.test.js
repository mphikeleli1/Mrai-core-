import test from "node:test";
import assert from "node:assert/strict";
import {createConsentService} from "../src/core/consent-service.js";
const purposeHash="sha256:"+"a".repeat(64);
function setup(repository){return createConsentService({repository,clock:{now:()=>"2026-12-24T12:00:00.000Z"},idGenerator:{next:()=>"consent-request-1"}});}
test("consent request binds actor, identity, task, scope, purpose and expiry",async()=>{let saved;const service=setup({async createRequest(v){saved=v;return true;},async consumeRequest(){}});const result=await service.request({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",scope:"nsfas:case:write",purposeHash,eventId:"event-1"});assert.equal(result.outcome,"pending");assert.equal(saved.actorId,"actor-1");assert.equal(saved.identityId,"identity-1");assert.equal(saved.taskId,"task-1");assert.equal(saved.purposeHash,purposeHash);assert.equal(saved.expiresAt,"2026-12-24T12:10:00.000Z");});
test("invalid requests fail closed without persistence",async()=>{let called=false;const service=setup({async createRequest(){called=true;return true;},async consumeRequest(){}});const r=await service.request({actorId:"a",identityId:"i",taskId:"t",scope:"nsfas:case:write",purposeHash:"bad",eventId:"e"});assert.equal(r.outcome,"rejected");assert.equal(called,false);});
test("only a verified structured grant/deny selection can decide a request",async()=>{let input;const service=setup({async createRequest(){return true;},async consumeRequest(v){input=v;return {outcome:"granted",consentId:"c",scope:"nsfas:case:write",purposeHash};}});const r=await service.decide({requestId:"r",actorId:"a",identityId:"i",selectionId:"consent:grant",eventId:"evt"});assert.equal(r.outcome,"granted");assert.equal(input.decision,"GRANTED");assert.equal(input.identityId,"i");assert.equal((await service.decide({requestId:"r",actorId:"a",identityId:"i",selectionId:"yes",eventId:"evt"})).outcome,"rejected");});

test("an active consent prompt is reused for the same actor, identity, task and purpose",async()=>{
 let created=0;
 const service=createConsentService({repository:{async getPendingRequest(){return{requestId:"existing-request",expiresAt:"2026-12-24T12:05:00.000Z"};},async createRequest(){created++;return true;},async consumeRequest(){}},clock:{now:()=>"2026-12-24T12:00:00.000Z"},idGenerator:{next(){throw new Error("must reuse pending request");}}});
 const result=await service.request({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",scope:"nsfas:case:write",purposeHash,eventId:"event-2"});
 assert.equal(result.requestId,"existing-request");
 assert.equal(result.reused,true);
 assert.equal(created,0);
});

test("active grant lookup remains bound to the originating task and scope",async()=>{
 let lookup;
 const service=setup({async createRequest(){return true;},async consumeRequest(){},async getActiveGrantForTask(input){lookup=input;return{consentId:"consent:r1",...input};}});
 const result=await service.activeGrantForTask({actorId:"actor-1",taskId:"task-1",scope:"nsfas:appeal:prepare",purposeHash});
 assert.equal(result.consentId,"consent:r1");
 assert.equal(lookup.taskId,"task-1");
 assert.equal(lookup.scope,"nsfas:appeal:prepare");
});

test("active grant lookup can require one exact consent grant ID",async()=>{
 let lookup;const service=setup({async createRequest(){return true;},async consumeRequest(){},async getActiveGrantForTask(input){lookup=input;return{consentId:input.consentId,...input};}});
 const result=await service.activeGrantForTask({actorId:"actor-1",taskId:"task-1",consentId:"consent:exact-1",scope:"government:portal:handoff",purposeHash});
 assert.equal(result.consentId,"consent:exact-1");assert.equal(lookup.consentId,"consent:exact-1");
});
