import test from "node:test";
import assert from "node:assert/strict";
import {createD1IdentityAccountRepository} from "../src/infrastructure/d1-identity-account-repository.js";
function harness(changes=[1,1,1,1],credential=null){
 const batches=[];
 const db={prepare(sql){return{sql,bind(...values){return{sql,values,first:async()=>credential};}};},async batch(stmts){batches.push(stmts);return changes.map(n=>({success:true,meta:{changes:n}}));}};
 return{repository:createD1IdentityAccountRepository(db),batches};
}
test("creates actor, channel identity, pending credential and audit atomically",async()=>{
 const{repository,batches}=harness();
 assert.equal(await repository.createPendingIdentity({actorId:"actor",identityId:"identity",channel:"whatsapp",subjectHash:"a".repeat(64),verifiedAt:"2026-12-24T12:00:00.000Z",eventId:"evt"}),true);
 assert.equal(batches[0].length,4);assert.match(batches[0][2].sql,/PENDING_PIN/);assert.match(batches[0][3].sql,/IDENTITY_ENROLLED/);
});
test("does not report partial identity enrolment as success",async()=>{
 const{repository}=harness([1,1,0,0]);
 assert.equal(await repository.createPendingIdentity({actorId:"actor",identityId:"identity",channel:"whatsapp",subjectHash:"a".repeat(64),verifiedAt:"2026-12-24T12:00:00.000Z",eventId:"evt"}),false);
});
test("PIN setup updates only pending credentials and records the exact event",async()=>{
 const{repository,batches}=harness([1,1]);
 assert.equal(await repository.setPin({identityId:"identity",pinHash:"$argon2id$hash",expectedVersion:0,eventId:"evt",challengeId:"challenge",now:"2026-12-24T12:00:00.000Z"}),true);
 assert.match(batches[0][0].sql,/status='PENDING_PIN'/);assert.match(batches[0][1].sql,/PIN_CONFIGURED/);
});

test("PIN failure persistence returns the database counter after the atomic update",async()=>{
 const state={identityId:"identity",status:"ACTIVE",failedAttempts:5,lockedUntil:"2026-12-24T12:15:00.000Z"};
 const{repository,batches}=harness([1,1],state);
 const result=await repository.recordPinFailure({identityId:"identity",eventId:"evt",challengeId:"challenge",now:"2026-12-24T12:00:00.000Z"});
 assert.deepEqual(result,{recorded:true,failedAttempts:5,lockedUntil:state.lockedUntil});
 assert.equal(batches[0].length,2);
 assert.doesNotMatch(batches[0][0].sql,/COALESCE/);
});
test("a concurrent failure that arrives after lockout is reported as locked, not as a replay",async()=>{
 const state={identityId:"identity",status:"ACTIVE",failedAttempts:5,lockedUntil:"2026-12-24T12:15:00.000Z"};
 const{repository}=harness([0,0],state);
 const result=await repository.recordPinFailure({identityId:"identity",eventId:"late",challengeId:"late-challenge",now:"2026-12-24T12:01:00.000Z"});
 assert.deepEqual(result,{recorded:false,locked:true,lockedUntil:state.lockedUntil});
});
test("requires D1 batch support",()=>assert.throws(()=>createD1IdentityAccountRepository({prepare(){}}),/D1 database binding/));
