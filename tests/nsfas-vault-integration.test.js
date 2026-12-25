import test from "node:test";
async function sha256(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");}

import assert from "node:assert/strict";
import {createVaultService} from "../src/core/vault-service.js";
import {createNsfasCaseService} from "../src/core/nsfas-case-service.js";
import {createEncryptedWorkRecordService} from "../src/core/encrypted-work-record-service.js";
import {createAesGcmArtifactSealer} from "../src/core/aes-gcm-artifact-sealer.js";

const keyHex="0123456789abcdef".repeat(4);
const purposeHash="sha256:"+"a".repeat(64);
const appealPurposeHash="sha256:"+"b".repeat(64);
const now="2026-12-24T12:00:00.000Z";

function setup(){
 const grants=[
  {actorId:"student-1",taskId:"task-1",scope:"nsfas:case:write",consentId:"consent:case",purposeHash},
  {actorId:"student-1",taskId:"task-1",scope:"nsfas:case:read",consentId:"consent:read",purposeHash},
  {actorId:"student-1",taskId:"task-1",scope:"nsfas:appeal:prepare",consentId:"consent:appeal",purposeHash:appealPurposeHash}
 ];
 const consentRepository={
  async hasActiveGrant({actorId,scope}){return grants.some(g=>g.actorId===actorId&&g.scope===scope);},
  async getActiveGrantForTask(v){return grants.find(g=>g.actorId===v.actorId&&g.taskId===v.taskId&&g.scope===v.scope&&g.consentId===v.consentId&&g.purposeHash===v.purposeHash)??null;}
 };
 const workRows=new Map();
 const workRepository={
  async get(v){return workRows.get([v.ownerActorId,v.domain,v.recordType,v.recordId].join("|"))??null;},
  async list({ownerActorId,domain}){return [...workRows.entries()].filter(([k])=>k.startsWith(ownerActorId+"|"+domain+"|")).map(([,v])=>v);},
  async put(v){const k=[v.ownerActorId,v.domain,v.recordType,v.recordId].join("|"),old=workRows.get(k);if((old?.version??0)!==v.expectedVersion)return false;workRows.set(k,{...v,version:v.expectedVersion+1,lastEventId:v.eventId});return true;}
 };
 const objects=new Map(),vaultRows=new Map(),uploadEvents=new Map();
 const bucket={
  async put(k,v){objects.set(k,new Uint8Array(v));},
  async get(k){const v=objects.get(k);return v?{async arrayBuffer(){return v.slice().buffer;}}:null;},
  async delete(k){objects.delete(k);}
 };
 const vaultRepository={
  async get({itemId,ownerActorId}){const r=vaultRows.get(itemId);return r?.ownerActorId===ownerActorId?r:null;},
  async reserveUpload(v){const k=v.ownerActorId+"|"+v.eventId;let r=uploadEvents.get(k);if(!r){r={...v,status:"PENDING"};uploadEvents.set(k,r);}return{ok:true,...r};},
  async completeUpload({ownerActorId,eventId,itemId}){const r=uploadEvents.get(ownerActorId+"|"+eventId);if(!r||r.itemId!==itemId)return false;r.status="STORED";return true;},
  async put(v){if(vaultRows.has(v.itemId))return false;vaultRows.set(v.itemId,{...v,deletedAt:null});return true;},
  async softDelete({itemId,ownerActorId,deletedAt}){const r=vaultRows.get(itemId);if(!r||r.ownerActorId!==ownerActorId||r.deletedAt)return false;r.deletedAt=deletedAt;return true;}
 };
 const vaultAccessGrant="test-vault-access-grant";
 const vaultAccessVerifier={async verify({actorId,accessGrant}){return accessGrant===vaultAccessGrant?{valid:true,actorId,sessionId:"test-session",expiresAt:"2026-12-24T13:00:00.000Z"}:{valid:false};}};
 const vault=createVaultService({bucket,repository:vaultRepository,consentRepository,vaultAccessVerifier,malwareScanner:{async scan({bytes}){return{outcome:"clean",engine:"test-scanner",signatureVersion:"test-v1",signatureUpdatedAt:"2026-12-24T10:00:00.000Z",scannedAt:now,sha256:await sha256(bytes)};}},keyHex,clock:()=>now,randomUUID:(()=>{let n=0;return()=>String(++n).padStart(8,"0");})()});
 const workRecordService=createEncryptedWorkRecordService({repository:workRepository,consentRepository,artifactSealer:createAesGcmArtifactSealer({keyHex}),clock:()=>now});
 const nsfas=createNsfasCaseService({workRecordService,vaultReferenceVerifier:args=>vault.verifyReference(args),clock:()=>now});
 return{vault,nsfas,objects,vaultAccessGrant};
}

const caseInput={
 actorId:"student-1",eventId:"case-event",taskId:"task-1",caseId:"case-1",
 academicYear:2027,studentCategory:"CONTINUING_UNIVERSITY",portalStatus:"REJECTED",
 reason:"Academic progression outcome",noticeDate:null,outcomeReceivedAt:"2026-12-20T10:00:00.000Z",
 appealButtonVisible:true,appealGround:"INCORRECT_ACADEMIC_RESULTS",ownerConfirmed:true,
 consentId:"consent:case",purposeHash
};
const appealConsent={actorId:"student-1",taskId:"task-1",scope:"nsfas:appeal:prepare",consentId:"consent:appeal",purposeHash:appealPurposeHash};
const pdf=new TextEncoder().encode("%PDF-1.7\nstudent evidence");

test("one NSFAS task can store an encrypted Vault document and link its reference to the existing appeal case",async()=>{
 const h=setup();
 assert.deepEqual(await h.nsfas.saveCase(caseInput),{ok:true,version:1});
 const uploaded=await h.vault.upload({actorId:"student-1",eventId:"upload-event",fileName:"academic-record.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant:h.vaultAccessGrant,consentAuthorization:appealConsent});
 assert.equal(uploaded.ok,true);
 assert.equal(uploaded.verificationStatus,"CONTENT_HASHED_NOT_REVIEWED");
 assert.equal((await h.nsfas.addEvidenceReference({
  actorId:"student-1",eventId:"evidence-event",taskId:"task-1",caseId:"case-1",
  evidenceId:"evidence-1",vaultItemRef:uploaded.itemRef,evidenceType:"official-institutional-academic-record",
  description:"Official academic record",ownerConfirmed:true,consentId:"consent:appeal",purposeHash:appealPurposeHash
 })).ok,true);
 const checked=await h.nsfas.checkEvidence({actorId:"student-1",caseId:"case-1",appealGround:"INCORRECT_ACADEMIC_RESULTS"});
 assert.equal(checked.evidenceComplete,true);
 assert.equal(checked.records[0].verificationStatus,"NOT_VERIFIED");
 assert.equal(h.objects.size,1);
});

test("Vault rejects a grant from another task and NSFAS rejects a reference not owned by the student",async()=>{
 const h=setup();
 const wrongTask=await h.vault.upload({actorId:"student-1",eventId:"bad-upload",fileName:"academic-record.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant:h.vaultAccessGrant,consentAuthorization:{...appealConsent,taskId:"another-task"}});
 assert.equal(wrongTask.code,"VAULT_WRITE_EXACT_CONSENT_REQUIRED");
 assert.deepEqual(await h.nsfas.saveCase(caseInput),{ok:true,version:1});
 const result=await h.nsfas.addEvidenceReference({
  actorId:"student-1",eventId:"foreign-evidence",taskId:"task-1",caseId:"case-1",
  evidenceId:"evidence-foreign",vaultItemRef:"vault:does-not-exist",evidenceType:"official-institutional-academic-record",
  description:"Foreign document",ownerConfirmed:true,consentId:"consent:appeal",purposeHash:appealPurposeHash
 });
 assert.equal(result.code,"NSFAS_VAULT_REFERENCE_NOT_OWNED");
});
