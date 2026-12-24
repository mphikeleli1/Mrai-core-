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
