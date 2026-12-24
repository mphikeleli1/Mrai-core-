import test from "node:test";
import assert from "node:assert/strict";
import {createNsfasMediaConfirmationService} from "../src/core/nsfas-media-confirmation-service.js";

const now="2026-12-24T06:00:00.000Z";
function harness(){
 const rows=new Map(),sealer={
  async seal(value){const text=JSON.stringify(value);return{ciphertext:new TextEncoder().encode(text),hash:"sha256:sealed"};},
  async open(value){return JSON.parse(new TextDecoder().decode(value.ciphertext));}
 };
 const repository={
  async createPending(v){const key=v.actorId+":"+v.providerEventId;if(rows.has(key))return{outcome:"rejected",code:"MEDIA_CONFIRMATION_ALREADY_EXISTS"};rows.set(key,{...v,status:"PENDING"});return{outcome:"created"};},
  async consume(v){for(const row of rows.values()){if(row.actorId===v.actorId&&row.identityId===v.identityId&&row.taskId===v.taskId&&row.selectionHash===v.selectionHash&&row.status==="PENDING"&&Date.parse(row.expiresAt)>Date.parse(v.decidedAt)){row.status=v.decision;row.decisionEventId=v.eventId;return{outcome:"consumed",confirmationId:row.confirmationId,providerEventId:row.providerEventId,metadataCiphertext:row.metadataCiphertext,metadataHash:row.metadataHash};}}return{outcome:"rejected",code:"MEDIA_CONFIRMATION_NOT_ACTIVE"};}
 };
 return{service:createNsfasMediaConfirmationService({repository,artifactSealer:sealer,clock:{now:()=>now},idGenerator:{next:()=>"confirmation-1"}}),rows};
}
const input={actorId:"actor-1",identityId:"identity-1",taskId:"task-1",eventId:"event-1",providerEventId:"green-message-1",downloadUrl:"https://api.greenapi.com/waInstance7103000000/downloadFile/opaque",fileName:"appeal.pdf",contentType:"application/pdf",consentId:"consent-1",consentScope:"nsfas:appeal:prepare",consentPurposeHash:"sha256:3b5e2c4c31dad26dd22b9e518b6371b557813f5faea50efe12cb6850ab6262f5"};
test("stores one exact attachment encrypted and returns one-use confirmation choices",async()=>{const h=harness(),r=await h.service.prepare(input);assert.equal(r.outcome,"pending");assert.match(r.allowSelectionId,/^media:confirm:[a-f0-9]{64}$/);assert.match(r.declineSelectionId,/^media:decline:[a-f0-9]{64}$/);const row=[...h.rows.values()][0];assert.equal(row.status,"PENDING");assert.equal(row.metadataCiphertext instanceof Uint8Array,true);assert.equal(JSON.stringify(row).includes(input.downloadUrl),false);});
test("only the same actor, WhatsApp identity and task can confirm the exact attachment",async()=>{const h=harness(),p=await h.service.prepare(input);const wrong=await h.service.decide({actorId:"other",identityId:input.identityId,taskId:input.taskId,selectionId:p.allowSelectionId,eventId:"decision-1"});assert.equal(wrong.outcome,"rejected");const ok=await h.service.decide({actorId:input.actorId,identityId:input.identityId,taskId:input.taskId,selectionId:p.allowSelectionId,eventId:"decision-2"});assert.equal(ok.outcome,"confirmed");assert.equal(ok.metadata.providerEventId,input.providerEventId);assert.equal(ok.consentId,input.consentId);assert.equal(ok.consentPurposeHash,input.consentPurposeHash);assert.equal(ok.metadata.downloadUrl,input.downloadUrl);});
test("declining consumes the one-use confirmation without revealing download metadata",async()=>{const h=harness(),p=await h.service.prepare(input);const r=await h.service.decide({actorId:input.actorId,identityId:input.identityId,taskId:input.taskId,selectionId:p.declineSelectionId,eventId:"decision-3"});assert.equal(r.outcome,"declined");assert.equal("metadata" in r,false);assert.equal((await h.service.decide({actorId:input.actorId,identityId:input.identityId,taskId:input.taskId,selectionId:p.allowSelectionId,eventId:"decision-4"})).outcome,"rejected");});
test("rejects untrusted URLs and non-document file types",async()=>{const h=harness();assert.equal((await h.service.prepare({...input,downloadUrl:"https://evil.example/file.pdf"})).outcome,"rejected");assert.equal((await h.service.prepare({...input,contentType:"application/zip"})).outcome,"rejected");assert.equal((await h.service.prepare({...input,consentId:""})).outcome,"rejected");assert.equal((await h.service.prepare({...input,consentPurposeHash:"sha256:"+"a".repeat(64)})).outcome,"rejected");});
