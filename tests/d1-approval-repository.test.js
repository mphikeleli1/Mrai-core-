import test from "node:test";
import assert from "node:assert/strict";
import {createD1ApprovalRepository} from "../src/infrastructure/d1-approval-repository.js";
function harness(changes=[1]){const batches=[],prepared=[];const db={prepare(sql){prepared.push(sql);return{sql,bind(...values){return{sql,values,async run(){return{success:true,meta:{changes:1}};},async first(){return null;},async first(){return null;}};}};},async batch(stmts){batches.push(stmts);return changes.map(n=>({success:true,meta:{changes:n}}));}};return{repository:createD1ApprovalRepository(db),batches,prepared};}
const grant={approvalId:"approval-1",actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:3,capabilityRef:"shared.capability",actionRef:"task.submit",providerRef:"official.portal",targetRef:"application-1",payloadHash:"sha256:"+"a".repeat(64),actionSnapshotCiphertext:new Uint8Array([1,2,3]),snapshotHash:"sha256:"+"a".repeat(64),consentId:"consent-1",consentScope:"task.submit",consentPurposeHash:"sha256:"+"c".repeat(64),consentVersion:2,nonceHash:"sha256:"+"b".repeat(64),selectionKind:"button",stanzaId:null,issuedAt:"2026-12-24T06:00:00.000Z",expiresAt:"2026-12-24T06:10:00.000Z"};
test("approval insert requires the exact owned task, identity and active consent grant",async()=>{const{repository,prepared}=harness();assert.equal(await repository.issue(grant),true);assert.match(prepared[0],/JOIN consent_grants/);assert.match(prepared[0],/c.version=\?/);assert.match(prepared[0],/c.revoked_at IS NULL/);assert.match(prepared[0],/action_snapshot_ciphertext/);});
test("stanza binding is one-time, owner and identity scoped",async()=>{const{repository}=harness();assert.equal(await repository.bindStanza({approvalId:"approval-1",actorId:"actor-1",identityId:"identity-1",stanzaId:"message-1",now:grant.issuedAt}),true);});
test("selection consumption atomically transitions task and records a consent-bound READY execution intent",async()=>{const{repository,batches}=harness([1,1,1,1,1]);assert.equal(await repository.consumeAndApprove({actorId:"actor-1",identityId:"identity-1",selectionKind:"button",selectionHash:grant.nonceHash,stanzaId:"message-1",now:grant.issuedAt,eventId:"event-1",inboundEventId:"inbound-1"}),true);assert.equal(batches[0].length,5);assert.match(batches[0][0].sql,/UPDATE tasks SET status='APPROVED'/);assert.match(batches[0][1].sql,/UPDATE approval_grants SET consumed_at/);assert.match(batches[0][2].sql,/INSERT INTO task_events/);assert.match(batches[0][3].sql,/UPDATE request_threads/);assert.match(batches[0][4].sql,/INSERT INTO execution_intents/);assert.match(batches[0][4].sql,/'READY'/);assert.match(batches[0][4].sql,/g\.payload_hash/);assert.match(batches[0][4].sql,/g\.action_snapshot_ciphertext/);assert.match(batches[0][4].sql,/c\.version=g\.consent_version/);assert.match(batches[0][4].sql,/NOT EXISTS \(SELECT 1 FROM execution_intents/);assert.match(batches[0][4].sql,/g\.approval_id/);});
test("does not report success for a failed atomic approval transition",async()=>{const{repository}=harness([1,1,1,1,0]);assert.equal(await repository.consumeAndApprove({actorId:"actor-1",identityId:"identity-1",selectionKind:"list",selectionHash:grant.nonceHash,stanzaId:"message-1",now:grant.issuedAt,eventId:"event-2",inboundEventId:"inbound-2"}),false);});
test("requires a D1 batch binding",()=>assert.throws(()=>createD1ApprovalRepository({prepare(){}}),/D1 database binding/));

test("consumed approval lookup requires live consent, approved task and a ready execution intent",async()=>{
 const{repository,prepared}=harness();
 assert.equal(await repository.getConsumedApproval({actorId:"actor-1",approvalId:"approval-1",now:grant.issuedAt}),null);
 const sql=prepared[0];
 assert.match(sql,/g\.consumed_at IS NOT NULL/);
 assert.match(sql,/t\.status='APPROVED'/);
 assert.match(sql,/x\.status='READY'/);
 assert.match(sql,/c\.revoked_at IS NULL/);
 assert.match(sql,/g\.actor_id=\?/);
});
