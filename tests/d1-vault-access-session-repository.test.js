import test from "node:test";
import assert from "node:assert/strict";
import {createD1VaultAccessSessionRepository} from "../src/infrastructure/d1-vault-access-session-repository.js";
function harness(changes=[1],row={actorId:"actor-1"}){
 const calls=[];
 const db={prepare(sql){return{sql,bind(...values){return{sql,values,async run(){calls.push({sql,values});return{success:true,meta:{changes:changes.shift()??0}};},async first(){calls.push({sql,values});return row;}};}};}};
 return{repository:createD1VaultAccessSessionRepository(db),calls};
}
test("creates sessions only for active, PIN-configured identities",async()=>{
 const{repository,calls}=harness([1]);
 assert.deepEqual(await repository.create({sessionId:"s1",identityId:"i1",tokenHash:"a".repeat(64),deviceHash:"b".repeat(64),createdAt:"2026-12-25T07:00:00.000Z",expiresAt:"2026-12-25T19:00:00.000Z"}),{ok:true,actorId:"actor-1"});
 assert.match(calls[0].sql,/ci\.revoked_at IS NULL AND ic\.status='ACTIVE'/);
});
test("does not issue a session when identity is inactive",async()=>{
 const{repository}=harness([0]);
 assert.deepEqual(await repository.create({sessionId:"s1",identityId:"i1",tokenHash:"a".repeat(64),deviceHash:"b".repeat(64),createdAt:"2026-12-25T07:00:00.000Z",expiresAt:"2026-12-25T19:00:00.000Z"}),{ok:false});
});
test("session lookup checks that identity and PIN credential remain active",async()=>{
 const{repository,calls}=harness([], {sessionId:"s1",actorId:"actor-1",expiresAt:"2026-12-25T19:00:00.000Z",revokedAt:null});
 assert.equal((await repository.findByTokenHash({tokenHash:"a".repeat(64)})).sessionId,"s1");
 assert.match(calls[0].sql,/ci\.revoked_at IS NULL AND ic\.status='ACTIVE'/);
});
test("revocation is owner-bound and only affects active sessions",async()=>{
 const{repository,calls}=harness([1]);
 assert.equal(await repository.revoke({actorId:"actor-1",sessionId:"s1",eventId:"revoke-1",revokedAt:"2026-12-25T08:00:00.000Z"}),true);
 assert.match(calls[0].sql,/actor_id=\? AND session_id=\? AND revoked_at IS NULL/);
});
test("device revocation is identity and device scoped",async()=>{
 const{repository,calls}=harness([2]);
 assert.equal(await repository.revokeDevice({identityId:"i1",deviceHash:"b".repeat(64),eventId:"revoke-device",revokedAt:"2026-12-25T08:00:00.000Z"}),2);
 assert.match(calls[0].sql,/identity_id=\? AND device_hash=\? AND revoked_at IS NULL/);
});
test("requires a D1 database binding",()=>assert.throws(()=>createD1VaultAccessSessionRepository({}),/D1 database binding/));
