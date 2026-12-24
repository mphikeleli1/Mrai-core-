import test from "node:test";
import assert from "node:assert/strict";
import {createD1ExecutionRepository} from "../src/infrastructure/d1-execution-repository.js";
function harness(changes=[1,1,1],row={intent_id:"intent-1",lease_owner:"worker-1",fencing_token:1}){const batches=[],queries=[];const db={prepare(sql){return{sql,bind(...values){queries.push({sql,values});return{sql,values,async all(){return{results:[{intent_id:"intent-1",provider_ref:"official.portal",task_id:"task-1"}]};},async first(){return row;},async run(){return{success:true,meta:{changes:1}};}};}};},async batch(stmts){batches.push(stmts);return changes.map(n=>({success:true,meta:{changes:n}}));}};return{repository:createD1ExecutionRepository(db),batches,queries};}
test("lists only READY execution intents",async()=>{const{repository,queries}=harness();const rows=await repository.listReady({limit:10});assert.equal(rows[0].provider_ref,"official.portal");assert.match(queries[0].sql,/status='READY'/);});
test("claim atomically binds task transition, consent, lease and fencing token",async()=>{const{repository,batches,queries}=harness();const r=await repository.claim({intentId:"intent-1",workerId:"worker-1",now:"2026-12-24T06:00:00.000Z",leaseExpiresAt:"2026-12-24T06:00:30.000Z",eventId:"event-1"});assert.equal(r.fencing_token,1);assert.equal(batches[0].length,3);assert.match(batches[0][0].sql,/status='APPROVED'/);assert.match(batches[0][0].sql,/consent_grants/);assert.match(batches[0][1].sql,/fencing_token=fencing_token\+1/);assert.match(batches[0][2].sql,/TASK_EXECUTION_CLAIMED/);assert.match(queries.at(-1).sql,/action_snapshot_ciphertext/);});
test("finish requires the current fencing token and persists verified evidence atomically",async()=>{const{repository,batches}=harness([1,1,1,1,1,1]);const ok=await repository.finish({intentId:"intent-1",workerId:"worker-1",fencingToken:1,outcome:"VERIFIED",now:"2026-12-24T06:00:10.000Z",eventId:"event-2",completionEventId:"event-3",evidence:{evidenceId:"evidence-1",evidenceType:"receipt",evidenceHash:"sha256:"+"a".repeat(64),evidenceRef:"receipt:1"}});assert.equal(ok,true);assert.equal(batches[0].length,6);assert.match(batches[0][0].sql,/fencing_token=\?/);assert.match(batches[0][1].sql,/status='EXECUTING'/);assert.match(batches[0][2].sql,/TASK_EXECUTION_VERIFIED/);assert.match(batches[0][3].sql,/SUCCEEDED/);assert.match(batches[0][5].sql,/INSERT INTO provider_evidence/);});
test("uncertain outcomes clear the lease but retain UNKNOWN",async()=>{const{repository,batches}=harness();assert.equal(await repository.finish({intentId:"intent-1",workerId:"worker-1",fencingToken:1,outcome:"UNKNOWN",now:"2026-12-24T06:00:10.000Z",eventId:"event-3"}),true);assert.match(batches[0][0].sql,/lease_owner=NULL/);assert.match(batches[0][0].sql,/status=\?/);});
test("rejects invalid lease and fencing requests",async()=>{const{repository,batches}=harness();assert.equal(await repository.claim({intentId:"i",workerId:"w",now:"bad",leaseExpiresAt:"also-bad",eventId:"e"}),null);assert.equal(await repository.finish({intentId:"i",workerId:"w",fencingToken:0,outcome:"VERIFIED",now:"2026-12-24T06:00:00.000Z",eventId:"e"}),false);assert.equal(batches.length,0);});
test("requires a D1 batch binding",()=>assert.throws(()=>createD1ExecutionRepository({prepare(){}}),/Cloudflare D1/));

test("expired dispatch leases are atomically moved to UNKNOWN",async()=>{
 const{repository,batches,queries}=harness();
 const rows=await repository.listExpiredDispatching({now:"2026-12-24T06:01:00.000Z",limit:10});
 assert.equal(rows[0].intent_id,"intent-1");
 assert.match(queries[0].sql,/lease_expires_at<=\?/);
 assert.equal(await repository.recoverExpired({intentId:"intent-1",now:"2026-12-24T06:01:00.000Z",eventId:"event-expired"}),true);
 assert.equal(batches[0].length,3);
 assert.match(batches[0][0].sql,/status='UNKNOWN'/);
 assert.match(batches[0][1].sql,/status='EXECUTING'/);
 assert.match(batches[0][2].sql,/TASK_EXECUTION_LEASE_EXPIRED/);
});

test("UNKNOWN reconciliation requires authoritative evidence before success",async()=>{
 const{repository,batches,queries}=harness([1,1,1,1,1,1]);
 const unknown=await repository.listUnknown({limit:10});
 assert.equal(unknown[0].provider_ref,"official.portal");assert.match(queries[0].sql,/x\.approval_id/);
 assert.match(queries[0].sql,/status='UNKNOWN'/);
 const ok=await repository.resolveUnknown({intentId:"intent-1",outcome:"VERIFIED",now:"2026-12-24T06:02:00.000Z",eventId:"event-verify",completionEventId:"event-success",evidence:{evidenceId:"evidence-2",evidenceType:"receipt",evidenceHash:"sha256:"+"b".repeat(64),evidenceRef:"receipt:2"}});
 assert.equal(ok,true);
 assert.equal(batches[0].length,6);
 assert.match(batches[0][1].sql,/status='UNKNOWN'/);
 assert.match(batches[0][2].sql,/TASK_RECONCILIATION_VERIFIED/);
 assert.match(batches[0][3].sql,/SUCCEEDED/);
});
test("authoritative final non-delivery resolves UNKNOWN to FAILED without retry",async()=>{
 const{repository,batches}=harness([1,1,1]);
 assert.equal(await repository.resolveUnknown({intentId:"intent-1",outcome:"FAILED",now:"2026-12-24T06:02:00.000Z",eventId:"event-failed"}),true);
 assert.equal(batches[0].length,3);
 assert.match(batches[0][0].sql,/status=\?/);
 assert.match(batches[0][1].sql,/status='UNKNOWN'/);
});
