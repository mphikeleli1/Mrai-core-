import test from "node:test";
import assert from "node:assert/strict";
import {createExecutionService} from "../src/core/execution-service.js";
const hash="sha256:"+"a".repeat(64);
function harness({active=true,snapshotOverrides={},adapterResult={outcome:"verified",authoritative:true,evidenceType:"official_receipt",evidenceHash:hash,evidenceRef:"receipt:123"},adapterPresent=true,reconcileResult={outcome:"inconclusive"},authorized=true}={}){
 const calls=[];let id=0;
 const lease={intent_id:"intent-1",task_id:"task-1",approval_id:"approval-1",provider_ref:"official.portal",action_ref:"application.submit",target_ref:"application-42",payload_hash:hash,idempotency_key:"approval-1",action_snapshot_ciphertext:new Uint8Array([1]),snapshot_hash:hash,consent_id:"consent-1",consent_scope:"application.submit",consent_purpose_hash:hash,consent_version:2,attempt_count:1,lease_owner:"worker-1",fencing_token:1,actor_id:"actor-1",identity_id:"identity-1",capability_ref:"employment.application",task_version:9};
 const snapshot={taskId:"task-1",taskVersion:7,actorId:"actor-1",capabilityRef:"employment.application",actionRef:"application.submit",providerRef:"official.portal",targetRef:"application-42",payload:{applicationRef:"app-1"},consent:{consentId:"consent-1",scope:"application.submit",purposeHash:hash,version:2},...snapshotOverrides};
 const repository={async listReady(v){calls.push(["list",v]);return[{intent_id:"intent-1",provider_ref:"official.portal",action_ref:"application.submit",capability_ref:"employment.application"}];},async claim(v){calls.push(["claim",v]);return lease;},async finish(v){calls.push(["finish",v]);return true;},async listExpiredDispatching(v){calls.push(["expired",v]);return[{intent_id:"expired-1"}];},async recoverExpired(v){calls.push(["recover",v]);return true;},async listUnknown(v){calls.push(["unknown",v]);return[{intent_id:"intent-unknown",approval_id:"approval-unknown",provider_ref:"official.portal",action_ref:"application.submit",target_ref:"application-42",payload_hash:hash,idempotency_key:"approval-unknown",consent_id:"consent-1",consent_scope:"application.submit",consent_purpose_hash:hash,consent_version:2,actor_id:"actor-1",identity_id:"identity-1",task_id:"task-unknown"}];},async resolveUnknown(v){calls.push(["resolve",v]);return true;}};
 const consentRepository={async getActiveGrant(v){calls.push(["consent",v]);return active?{consentId:"consent-1",version:2}:null;}};
 const artifactSealer={async open(v,context){calls.push(["open",context]);return snapshot;}};
 const adapters=adapterPresent?{"official.portal":{async execute(v){calls.push(["execute",v]);if(adapterResult instanceof Error)throw adapterResult;return adapterResult;},async reconcile(v){calls.push(["reconcile",v]);return reconcileResult;}}}:{};
 const service=createExecutionService({repository,consentRepository,artifactSealer,capabilityRegistry:{isExecutableAction:()=>authorized},adapters,clock:{now:()=>"2026-12-24T06:00:00.000Z"},idGenerator:{next:({kind})=>kind+":"+(++id)}});
 return{service,calls};
}
test("does not claim an action when its provider adapter is not configured",async()=>{const{service,calls}=harness({adapterPresent:false});const r=await service.dispatchBatch({workerId:"worker-1"});assert.equal(r.notConfigured,1);assert.equal(calls.some(x=>x[0]==="claim"),false);});
test("revalidates consent, decrypts exact snapshot and records verified receipt",async()=>{const{service,calls}=harness();const r=await service.dispatchBatch({workerId:"worker-1"});assert.equal(r.verified,1);const call=calls.find(x=>x[0]==="execute");assert.equal(call[1].idempotencyKey,"approval-1");assert.equal(call[1].payload.applicationRef,"app-1");assert.equal(call[1].approvalRef,"approval-1");assert.equal(call[1].intentRef,"intent-1");assert.equal(call[1].fencingToken,1);assert.equal(calls.find(x=>x[0]==="open")[1].purpose,"approved_action_snapshot");const finish=calls.find(x=>x[0]==="finish")[1];assert.equal(finish.outcome,"VERIFIED");assert.ok(finish.completionEventId);assert.equal(finish.evidence.evidenceRef,"receipt:123");});
test("revoked consent prevents provider invocation",async()=>{const{service,calls}=harness({active:false});const r=await service.dispatchBatch({workerId:"worker-1"});assert.equal(r.consentRejected,1);assert.equal(calls.some(x=>x[0]==="execute"),false);assert.equal(calls.find(x=>x[0]==="finish")[1].outcome,"FAILED");});
test("snapshot mismatch fails closed before provider invocation",async()=>{const{service,calls}=harness({snapshotOverrides:{targetRef:"different-target"}});const r=await service.dispatchBatch({workerId:"worker-1"});assert.equal(r.failed,1);assert.equal(calls.some(x=>x[0]==="execute"),false);});
test("ambiguous provider outcome is UNKNOWN and never reported as success",async()=>{const{service,calls}=harness({adapterResult:new Error("timeout")});const r=await service.dispatchBatch({workerId:"worker-1"});assert.equal(r.unknown,1);assert.equal(calls.find(x=>x[0]==="finish")[1].outcome,"UNKNOWN");});
test("provider rejection is terminal only when explicitly definitive",async()=>{const{service,calls}=harness({adapterResult:{outcome:"failed",definitive:true}});const r=await service.dispatchBatch({workerId:"worker-1"});assert.equal(r.failed,1);assert.equal(calls.find(x=>x[0]==="finish")[1].outcome,"FAILED");});
test("requires exact execution ports",()=>assert.throws(()=>createExecutionService({}),/Execution repository/));

test("recovers expired leases into UNKNOWN without dispatching",async()=>{
 const{service,calls}=harness({adapterPresent:false});
 const result=await service.recoverExpiredBatch();
 assert.equal(result.recovered,1);
 assert.equal(calls.some(x=>x[0]==="recover"),true);
 assert.equal(calls.some(x=>x[0]==="execute"),false);
});

test("UNKNOWN outcomes reconcile only from authoritative delivered evidence",async()=>{
 const{service,calls}=harness({reconcileResult:{outcome:"delivered",authoritative:true,evidenceType:"provider_receipt",evidenceHash:hash,evidenceRef:"receipt:reconciled"}});
 const result=await service.reconcileUnknownBatch();
 assert.equal(result.verified,1);
 assert.equal(calls.find(x=>x[0]==="resolve")[1].outcome,"VERIFIED");assert.equal(calls.find(x=>x[0]==="reconcile")[1].approvalRef,"approval-unknown");assert.equal(calls.find(x=>x[0]==="reconcile")[1].intentRef,"intent-unknown");
});
test("final authoritative non-delivery is failed, never blindly retried",async()=>{
 const{service,calls}=harness({reconcileResult:{outcome:"not_delivered",authoritative:true,final:true}});
 const result=await service.reconcileUnknownBatch();
 assert.equal(result.confirmedNotDelivered,1);
 assert.equal(calls.find(x=>x[0]==="resolve")[1].outcome,"FAILED");
});
test("inconclusive reconciliation leaves intent UNKNOWN",async()=>{
 const{service,calls}=harness({reconcileResult:{outcome:"inconclusive"}});
 const result=await service.reconcileUnknownBatch();
 assert.equal(result.inconclusive,1);
 assert.equal(calls.some(x=>x[0]==="resolve"),false);
});

test("refuses execution when capability or verified provider authority is absent",async()=>{
 const{service,calls}=harness({authorized:false});
 const result=await service.dispatchBatch({workerId:"worker-1"});
 assert.equal(result.notAuthorized,1);
 assert.equal(calls.some(x=>x[0]==="claim"),false);
 assert.equal(calls.some(x=>x[0]==="execute"),false);
});
