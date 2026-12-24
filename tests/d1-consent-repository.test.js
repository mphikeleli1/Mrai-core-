import test from "node:test";
import assert from "node:assert/strict";
import {createD1ConsentRepository} from "../src/infrastructure/d1-consent-repository.js";
test("exact consent lookup requires owner, id, scope, purpose, version and active expiry",async()=>{
 const calls=[];const db={prepare(sql){return{sql,bind(...values){calls.push({sql,values});return{async first(){return{consent_id:"consent-1",actor_id:"actor-1",scope:"task.submit",purpose_hash:"sha256:"+"a".repeat(64),version:3,granted_at:"2026-12-24T00:00:00.000Z",expires_at:null};}};}};}};
 const repository=createD1ConsentRepository(db);
 const result=await repository.getActiveGrant({actorId:"actor-1",consentId:"consent-1",scope:"task.submit",purposeHash:"sha256:"+"a".repeat(64),now:"2026-12-24T06:00:00.000Z"});
 assert.equal(result.consentId,"consent-1");assert.equal(result.version,3);
 assert.match(calls[0].sql,/consent_id=\?/);assert.match(calls[0].sql,/purpose_hash=\?/);assert.match(calls[0].sql,/version/);assert.match(calls[0].sql,/revoked_at IS NULL/);
 assert.deepEqual(calls[0].values,["consent-1","actor-1","task.submit","sha256:"+"a".repeat(64),"2026-12-24T06:00:00.000Z"]);
});
test("invalid or malformed consent references fail closed",async()=>{
 const repository=createD1ConsentRepository({prepare(){throw new Error("must not query");}});
 assert.equal(await repository.getActiveGrant({actorId:"actor-1",consentId:"c",scope:"s",purposeHash:"bad",now:"2026-12-24T00:00:00.000Z"}),null);
});

test("pending consent lookup is bound to actor, identity, task, scope and purpose",async()=>{
 let query;
 const db={prepare(sql){query=sql;return{bind(...values){return{async first(){return{request_id:"request-1",expires_at:"2026-12-24T12:10:00.000Z"};}};}};}};
 const repository=createD1ConsentRepository(db);
 const result=await repository.getPendingRequest({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",scope:"nsfas:case:write",purposeHash:"sha256:"+"a".repeat(64),now:"2026-12-24T12:00:00.000Z"});
 assert.deepEqual(result,{requestId:"request-1",expiresAt:"2026-12-24T12:10:00.000Z"});
 assert.match(query,/identity_id=\?/);
 assert.match(query,/task_id=\?/);
 assert.match(query,/purpose_hash=\?/);
});
test("consent request insertion refuses a second active request for the same task and purpose",async()=>{
 let query,values;
 const db={prepare(sql){query=sql;return{bind(...args){values=args;return{async run(){return{meta:{changes:1}};}};}};}};
 const repository=createD1ConsentRepository(db);
 const result=await repository.createRequest({requestId:"request-1",actorId:"actor-1",identityId:"identity-1",taskId:"task-1",scope:"nsfas:case:write",purposeHash:"sha256:"+"a".repeat(64),createdAt:"2026-12-24T12:00:00.000Z",expiresAt:"2026-12-24T12:10:00.000Z",eventId:"event-1"});
 assert.equal(result,true);
 assert.match(query,/WHERE NOT EXISTS/);
 assert.equal(values.length,15);
});
