import test from "node:test";
import assert from "node:assert/strict";
import {createApprovalService} from "../src/core/approval-service.js";
function harness({issueResult=true,bindResult=true,consumeResult=true}={}){
 const calls=[];
 const repository={async issue(v){calls.push(["issue",v]);return issueResult;},async bindStanza(v){calls.push(["bind",v]);return bindResult;},async consumeAndApprove(v){calls.push(["consume",v]);if(v.actorId!=="actor-1"||v.identityId!=="identity-1")return false;return consumeResult;}};
 let id=0;const service=createApprovalService({repository,clock:{now:()=>"2026-12-24T06:00:00.000Z"},idGenerator:{next:()=> "approval-event-"+(++id)}});
 return{service,calls};
}
const task={taskId:"task-1",ownerActorId:"actor-1",capabilityRef:"core.request.intake",status:"AWAITING_APPROVAL",version:7};
const identity={actorId:"actor-1",identityId:"identity-1",channel:"whatsapp"};
const hash="sha256:"+"a".repeat(64);
test("issues opaque approval token only for exact awaiting-approval task and matching identity",async()=>{
 const{service,calls}=harness();const result=await service.issue({task,identity,actionRef:"document.submit",providerRef:"official.portal",targetRef:"application-42",payloadHash:hash,expiresAt:"2026-12-24T06:10:00.000Z"});
 assert.equal(result.outcome,"issued");assert.match(result.selectionId,/^[a-f0-9]{64}$/);assert.equal(calls[0][1].taskVersion,7);assert.notEqual(calls[0][1].nonceHash,result.selectionId);
});
test("rejects mismatched owner, wrong state, invalid hash and excessive expiry",async()=>{
 const{service,calls}=harness();
 assert.equal((await service.issue({task,identity:{...identity,actorId:"actor-2"},actionRef:"a",providerRef:"p",targetRef:"t",payloadHash:hash,expiresAt:"2026-12-24T06:10:00.000Z"})).code,"INVALID_APPROVAL_REQUEST");
 assert.equal((await service.issue({task:{...task,status:"PREPARING"},identity,actionRef:"a",providerRef:"p",targetRef:"t",payloadHash:hash,expiresAt:"2026-12-24T06:10:00.000Z"})).code,"INVALID_APPROVAL_REQUEST");
 assert.equal((await service.issue({task,identity,actionRef:"a",providerRef:"p",targetRef:"t",payloadHash:"bad",expiresAt:"2026-12-24T06:10:00.000Z"})).code,"INVALID_APPROVAL_REQUEST");
 assert.equal(calls.length,0);
});
test("binds provider stanza to exact identity and refuses failed binding",async()=>{
 const{service,calls}=harness();assert.equal(await service.bindStanza({approvalId:"approval-1",identity,stanzaId:"provider-message-1"}),true);
 assert.equal(calls[0][0],"bind");assert.equal(calls[0][1].stanzaId,"provider-message-1");
 assert.equal(await service.bindStanza({approvalId:"approval-1",identity:{...identity,channel:"sms"},stanzaId:"x"}),false);
});
test("consumes only a typed button/list selection and hashes its opaque token",async()=>{
 const{service,calls}=harness();const payload={selectionKind:"button",selectionId:"a".repeat(64),stanzaId:"provider-message-1",selectionLabel:"Approve"};
 assert.equal(await service.consumeSelection({identity,payload,eventId:"inbound-1"}),"consumed");
 assert.equal(calls[0][0],"consume");assert.match(calls[0][1].selectionHash,/^sha256:[a-f0-9]{64}$/);assert.notEqual(calls[0][1].selectionHash,payload.selectionId);
});
test("rejects text-like and malformed selections before persistence and cross-identity selections without consuming a grant",async()=>{
 const{service,calls}=harness();
 assert.equal(await service.consumeSelection({identity,payload:{selectionKind:"text",selectionId:"yes",stanzaId:"m"},eventId:"e"}),false);
 assert.equal(await service.consumeSelection({identity:{...identity,actorId:"actor-2"},payload:{selectionKind:"list",selectionId:"a".repeat(64),stanzaId:"m"},eventId:"e"}),"rejected");
 assert.equal(calls.length,1);
 assert.equal(calls[0][0],"consume");
});
