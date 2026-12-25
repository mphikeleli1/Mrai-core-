import test from "node:test";
import assert from "node:assert/strict";
import {createVaultAccessSessionService} from "../src/core/vault-access-session-service.js";
function setup(){
 const rows=new Map();let n=0;
 const repository={
  async create(v){rows.set(v.tokenHash,{sessionId:v.sessionId,actorId:"actor-1",expiresAt:v.expiresAt,revokedAt:null,identityId:v.identityId,deviceHash:v.deviceHash});return{ok:true,actorId:"actor-1"};},
  async findByTokenHash({tokenHash}){return rows.get(tokenHash)??null;},
  async revoke({actorId,sessionId,revokedAt}){const r=[...rows.values()].find(x=>x.actorId===actorId&&x.sessionId===sessionId&&!x.revokedAt);if(!r)return false;r.revokedAt=revokedAt;return true;},
  async revokeDevice({identityId,deviceHash,revokedAt}){let count=0;for(const r of rows.values())if(r.identityId===identityId&&r.deviceHash===deviceHash&&!r.revokedAt){r.revokedAt=revokedAt;count++;}return count;}
 };
 const service=createVaultAccessSessionService({repository,clock:()=> "2026-12-25T07:00:00.000Z",randomUUID:()=> "session-"+(++n)});
 return{service,rows};
}
test("issues opaque device-bound sessions and verifies only for the owning actor",async()=>{
 const{service}=setup(),issued=await service.issue({identityId:"identity-1",deviceId:"device-1"});
 assert.equal(issued.ok,true);assert.match(issued.grant,/^v1\\.[a-f0-9]{64}$/);
 assert.equal((await service.verify({actorId:"actor-1",accessGrant:issued.grant,operation:"read"})).valid,true);
 assert.equal((await service.verify({actorId:"actor-2",accessGrant:issued.grant,operation:"read"})).valid,false);
 assert.equal((await service.verify({actorId:"actor-1",accessGrant:issued.grant,operation:"admin"})).valid,false);
});
test("expired sessions fail closed",async()=>{
 const{service}=setup(),issued=await service.issue({identityId:"identity-1",deviceId:"device-1"});
 assert.equal((await service.verify({actorId:"actor-1",accessGrant:issued.grant,operation:"read",now:"2026-12-26T00:00:00.000Z"})).valid,false);
});
test("revoked sessions cannot be reused",async()=>{
 const{service}=setup(),issued=await service.issue({identityId:"identity-1",deviceId:"device-1"});
 assert.equal((await service.revoke({actorId:"actor-1",sessionId:issued.sessionId,eventId:"revoke-1"})).ok,true);
 assert.equal((await service.verify({actorId:"actor-1",accessGrant:issued.grant,operation:"read"})).valid,false);
});
test("device revocation invalidates every session on that device only",async()=>{
 const{service}=setup(),a=await service.issue({identityId:"identity-1",deviceId:"device-1"}),b=await service.issue({identityId:"identity-1",deviceId:"device-2"});
 assert.equal((await service.revokeDevice({identityId:"identity-1",deviceId:"device-1",eventId:"device-revoke"})).revokedCount,1);
 assert.equal((await service.verify({actorId:"actor-1",accessGrant:a.grant,operation:"read"})).valid,false);
 assert.equal((await service.verify({actorId:"actor-1",accessGrant:b.grant,operation:"read"})).valid,true);
});
test("requires an identity and device binding before issuing",async()=>{
 const{service}=setup();assert.equal((await service.issue({identityId:"identity-1"})).code,"VAULT_SESSION_DEVICE_BINDING_REQUIRED");
});
