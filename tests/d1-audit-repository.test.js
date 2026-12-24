import test from "node:test";
import assert from "node:assert/strict";
import {createD1AuditRepository} from "../src/infrastructure/d1-audit-repository.js";
function harness(){const calls=[];let stored;const db={prepare(sql){return{bind(...values){return{async run(){calls.push({sql,values});stored={audit_id:values[0],event_id:values[1],actor_id:values[2],identity_id:values[3],event_type:values[4],kind:values[5]};return{success:true,meta:{changes:1}};},async first(){return stored;}};}};}};return{calls,repository:createD1AuditRepository(db,{idFactory:{create:({eventId,kind})=>eventId+":"+kind},clock:{now:()=>"2026-12-24T00:00:00.000Z"}})};}
test("persists minimal audit evidence without message content",async()=>{const {repository,calls}=harness();assert.equal(await repository.record({kind:"INGRESS_ACCEPTED",eventId:"event-1",actorId:"actor-1",identityId:"identity-1",eventType:"text"}),true);assert.equal(calls.length,1);assert.equal(calls[0].values.includes("message body"),false);});
test("supports audit events whose optional identity metadata is omitted",async()=>{const {repository}=harness();assert.equal(await repository.record({kind:"INTERPRETATION_PERSISTED",eventId:"event-1",actorId:"actor-1"}),true);});
test("requires deterministic audit identifiers and valid clock",()=>{const db={prepare(){return {bind(){return {};}}};};assert.throws(()=>createD1AuditRepository(db));});
