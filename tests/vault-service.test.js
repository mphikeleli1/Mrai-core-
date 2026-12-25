import test from "node:test";
import assert from "node:assert/strict";
import {createVaultService} from "../src/core/vault-service.js";
const keyHex="0123456789abcdef".repeat(4);
async function sha256(bytes){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),v=>v.toString(16).padStart(2,"0")).join("");}

const purposeHash="sha256:"+"a".repeat(64);
const nsfasMediaStoragePurposeHash="sha256:3b5e2c4c31dad26dd22b9e518b6371b557813f5faea50efe12cb6850ab6262f5";
const vaultAccessGrant="test-vault-access-grant";
const authorization=(scope,overrides={})=>({actorId:"student-1",taskId:"task-1",consentId:"consent:"+scope,purposeHash,scope,...overrides});
function setup(){
 const objects=new Map(),rows=new Map(),events=new Map();
 const bucket={async put(k,v){objects.set(k,new Uint8Array(v));},async get(k){const v=objects.get(k);return v?{async arrayBuffer(){return v.slice().buffer;}}:null;},async delete(k){objects.delete(k);}};
 const repository={async get({itemId,ownerActorId}){const r=rows.get(itemId);return r?.ownerActorId===ownerActorId?r:null;},async reserveUpload(v){const k=v.ownerActorId+"|"+v.eventId;let r=events.get(k);if(!r){r={...v,status:"PENDING"};events.set(k,r);}return{ok:true,...r};},async completeUpload({ownerActorId,eventId,itemId}){const r=events.get(ownerActorId+"|"+eventId);if(!r||r.itemId!==itemId)return false;r.status="STORED";return true;},async put(v){if(rows.has(v.itemId))return false;rows.set(v.itemId,{...v,deletedAt:null});return true;},async softDelete({itemId,ownerActorId,deletedAt}){const r=rows.get(itemId);if(!r||r.ownerActorId!==ownerActorId||r.deletedAt)return false;r.deletedAt=deletedAt;return true;}};
 const consentRepository={async getActiveGrantForTask(v){return v.actorId==="student-1"&&v.taskId==="task-1"&&v.consentId==="consent:"+v.scope&&(v.purposeHash===purposeHash||(v.scope==="nsfas:appeal:prepare"&&v.purposeHash===nsfasMediaStoragePurposeHash))?{consentId:v.consentId,actorId:v.actorId,scope:v.scope,purposeHash:v.purposeHash}:null;}};
 const vaultAccessVerifier={async verify({actorId,accessGrant}){return accessGrant===vaultAccessGrant?{valid:true,actorId,sessionId:"session-1",expiresAt:"2026-12-24T13:00:00.000Z"}:{valid:false};}};
 const dependencies={bucket,repository,consentRepository,vaultAccessVerifier,malwareScanner:{async scan({bytes}){return{outcome:"clean",engine:"test-scanner",signatureVersion:"test-v1",signatureUpdatedAt:"2026-12-24T10:00:00.000Z",scannedAt:"2026-12-24T12:00:00.000Z",sha256:await sha256(bytes)};}},keyHex,clock:()=>"2026-12-24T12:00:00.000Z",randomUUID:(()=>{let n=0;return()=>String(++n).padStart(8,"0");})()};
 return{dependencies,service:createVaultService({bucket,repository,consentRepository,vaultAccessVerifier,malwareScanner:{async scan({bytes}){return{outcome:"clean",engine:"test-scanner",signatureVersion:"test-v1",signatureUpdatedAt:"2026-12-24T10:00:00.000Z",scannedAt:"2026-12-24T12:00:00.000Z",sha256:await sha256(bytes)};}},keyHex,clock:()=>"2026-12-24T12:00:00.000Z",randomUUID:(()=>{let n=0;return()=>String(++n).padStart(8,"0");})()}),objects,rows};
}
const pdf=new TextEncoder().encode("%PDF-1.7\nprivate student document");
const write=authorization("nsfas:appeal:prepare"),read=authorization("nsfas:case:read"),remove=authorization("nsfas:appeal:prepare");
test("Vault encrypts document bytes and metadata, then verifies owner and integrity on read",async()=>{
 const h=setup();const saved=await h.service.upload({actorId:"student-1",eventId:"evt-1",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:write});
 assert.equal(saved.ok,true);assert.equal(saved.verificationStatus,"CONTENT_HASHED_NOT_REVIEWED");
 const row=h.rows.get(saved.itemRef);const object=[...h.objects.values()][0];
 assert.equal(new TextDecoder().decode(object).includes("private student document"),false);
 assert.equal(new TextDecoder().decode(row.encryptedMetadata).includes("proof.pdf"),false);
 assert.equal((await h.service.verifyReference({actorId:"student-1",vaultItemRef:saved.itemRef})).ok,true);
 assert.equal((await h.service.verifyReference({actorId:"student-2",vaultItemRef:saved.itemRef})).ok,false);
 const result=await h.service.download({actorId:"student-1",itemRef:saved.itemRef,vaultAccessGrant,consentAuthorization:read});
 assert.equal(result.ok,true);assert.deepEqual(result.bytes,pdf);assert.equal(result.metadata.fileName,"proof.pdf");
});
test("only separate NSFAS document-storage consent removes the Vault PIN requirement",async()=>{
 const h=setup();
 assert.equal((await h.service.upload({actorId:"student-1",eventId:"no-consent",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf})).code,"VAULT_WRITE_EXACT_CONSENT_REQUIRED");
 const wrongTask=authorization("nsfas:appeal:prepare",{taskId:"another-task",purposeHash:nsfasMediaStoragePurposeHash});
 assert.equal((await h.service.upload({actorId:"student-1",eventId:"wrong-task",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,consentAuthorization:wrongTask})).code,"VAULT_WRITE_EXACT_CONSENT_REQUIRED");
 const ordinaryAppeal=authorization("nsfas:appeal:prepare");
 assert.equal((await h.service.upload({actorId:"student-1",eventId:"ordinary-appeal",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,consentAuthorization:ordinaryAppeal})).code,"VAULT_ACCESS_AUTHENTICATION_REQUIRED");
});
test("Vault upload retries return the same item and reject event reuse with different content",async()=>{
 const h=setup();
 const first=await h.service.upload({actorId:"student-1",eventId:"same-event",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:write});
 const retry=await h.service.upload({actorId:"student-1",eventId:"same-event",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:write});
 assert.equal(first.ok,true);assert.equal(retry.ok,true);assert.equal(retry.replayed,true);assert.equal(retry.itemRef,first.itemRef);assert.equal(h.rows.size,1);assert.equal(h.objects.size,1);
 const changed=new TextEncoder().encode("%PDF-1.7\ndifferent document");
 assert.equal((await h.service.upload({actorId:"student-1",eventId:"same-event",fileName:"proof.pdf",contentType:"application/pdf",bytes:changed,vaultAccessGrant,consentAuthorization:write})).code,"VAULT_UPLOAD_EVENT_REPLAY_MISMATCH");
 assert.equal(h.rows.size,1);assert.equal(h.objects.size,1);
});
test("Vault rejects unsupported, oversized and content-type-spoofed documents",async()=>{
 const h=setup();
 assert.equal((await h.service.upload({actorId:"student-1",eventId:"e1",fileName:"x.exe",contentType:"application/pdf",bytes:new TextEncoder().encode("MZ"),vaultAccessGrant,consentAuthorization:write})).code,"VAULT_FILE_INVALID");
 assert.equal((await h.service.upload({actorId:"student-1",eventId:"e2",fileName:"x.txt",contentType:"text/plain",bytes:new TextEncoder().encode("hello"),vaultAccessGrant,consentAuthorization:write})).code,"VAULT_FILE_INVALID");
 assert.equal((await h.service.upload({actorId:"student-1",eventId:"e3",fileName:"x.pdf",contentType:"application/pdf",bytes:new Uint8Array(10*1024*1024+1),vaultAccessGrant,consentAuthorization:write})).code,"VAULT_FILE_INVALID");
});
test("Vault reuses exact task-bound NSFAS consent and never accepts a broad scope-only grant",async()=>{
 const h=setup();
 assert.equal((await h.service.upload({actorId:"student-1",eventId:"e1",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant})).code,"VAULT_WRITE_EXACT_CONSENT_REQUIRED");
 assert.equal((await h.service.upload({actorId:"student-1",eventId:"e2",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:authorization("nsfas:appeal:prepare",{taskId:"another-task"})})).code,"VAULT_WRITE_EXACT_CONSENT_REQUIRED");
 assert.equal((await h.service.upload({actorId:"student-1",eventId:"e3",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:authorization("nsfas:appeal:prepare",{purposeHash:"sha256:"+"b".repeat(64)})})).code,"VAULT_WRITE_EXACT_CONSENT_REQUIRED");
});
test("Vault does not reveal another owner's item",async()=>{
 const h=setup();const saved=await h.service.upload({actorId:"student-1",eventId:"e1",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:write});
 assert.equal((await h.service.download({actorId:"student-2",itemRef:saved.itemRef,vaultAccessGrant,consentAuthorization:authorization("nsfas:case:read",{actorId:"student-2"})})).code,"VAULT_READ_EXACT_CONSENT_REQUIRED");
 assert.equal((await h.service.verifyReference({actorId:"student-2",vaultItemRef:saved.itemRef})).ok,false);
});
test("Vault deletion soft-deletes the owner record and removes encrypted object",async()=>{
 const h=setup();const saved=await h.service.upload({actorId:"student-1",eventId:"e1",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:write});
 assert.equal((await h.service.delete({actorId:"student-1",itemRef:saved.itemRef,eventId:"e2",vaultAccessGrant,consentAuthorization:remove})).ok,true);
 assert.equal((await h.service.verifyReference({actorId:"student-1",vaultItemRef:saved.itemRef})).ok,false);
 assert.equal(h.objects.size,0);
});

test("Vault blocks uploads when malware scanning is missing, infected or unavailable",async()=>{
 const h=setup();
 const blocked=createVaultService({...h.dependencies,malwareScanner:null});
 assert.equal(blocked.readiness,"BLOCKED_MALWARE_SCANNER_NOT_CONFIGURED");
 assert.equal((await blocked.upload({actorId:"student-1",eventId:"no-scan",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:write})).code,"VAULT_MALWARE_SCANNER_NOT_CONFIGURED");
 const infected=createVaultService({...h.dependencies,malwareScanner:{async scan(){return{outcome:"infected",engine:"test-scanner",signatureVersion:"test-v1",signatureUpdatedAt:"2026-12-24T10:00:00.000Z",scannedAt:"2026-12-24T12:00:00.000Z"};}}});
 assert.equal((await infected.upload({actorId:"student-1",eventId:"infected",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:write})).code,"VAULT_MALWARE_DETECTED");
 const mismatch=createVaultService({...h.dependencies,malwareScanner:{async scan(){return{outcome:"clean",engine:"test-scanner",signatureVersion:"test-v1",signatureUpdatedAt:"2026-12-24T10:00:00.000Z",scannedAt:"2026-12-24T12:00:00.000Z",sha256:"0".repeat(64)};}}});
 assert.equal((await mismatch.upload({actorId:"student-1",eventId:"mismatch",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:write})).code,"VAULT_MALWARE_SCAN_UNAVAILABLE");
 const unavailable=createVaultService({...h.dependencies,malwareScanner:{async scan(){throw new Error("scanner offline");}}});
 assert.equal((await unavailable.upload({actorId:"student-1",eventId:"offline",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:write})).code,"VAULT_MALWARE_SCAN_UNAVAILABLE");
 assert.equal(h.rows.size,0);assert.equal(h.objects.size,0);
});

test("non-NSFAS Vault uploads still require an authenticated session",async()=>{
 const h=setup(),generalWrite=authorization("vault:write");
 assert.equal((await h.service.upload({actorId:"student-1",eventId:"no-session",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,consentAuthorization:generalWrite})).code,"VAULT_ACCESS_AUTHENTICATION_REQUIRED");
 const saved=await h.service.upload({actorId:"student-1",eventId:"auth-test",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:generalWrite});
 assert.equal(saved.ok,true);
 assert.equal((await h.service.download({actorId:"student-1",itemRef:saved.itemRef,vaultAccessGrant:"revoked-or-invalid",consentAuthorization:read})).code,"VAULT_ACCESS_AUTHENTICATION_REQUIRED");
 assert.equal((await h.service.delete({actorId:"student-1",itemRef:saved.itemRef,eventId:"delete-no-session",vaultAccessGrant:"",consentAuthorization:remove})).code,"VAULT_ACCESS_AUTHENTICATION_REQUIRED");
});
test("NSFAS uploads can use exact task consent without a Vault session verifier",async()=>{
 const h=setup(),unconfigured=createVaultService({...h.dependencies,vaultAccessVerifier:null});
 assert.equal(unconfigured.readiness,"BLOCKED_VAULT_ACCESS_VERIFIER_NOT_CONFIGURED");
 const mediaWrite=authorization("nsfas:appeal:prepare",{purposeHash:nsfasMediaStoragePurposeHash});
 const saved=await unconfigured.upload({actorId:"student-1",eventId:"no-verifier",fileName:"proof.pdf",contentType:"application/pdf",bytes:pdf,consentAuthorization:mediaWrite});
 assert.equal(saved.ok,true);
 assert.equal((await unconfigured.download({actorId:"student-1",itemRef:saved.itemRef,consentAuthorization:read})).code,"VAULT_ACCESS_AUTHENTICATION_REQUIRED");
});


test("CVs and professional documents use the same scan-before-storage Vault boundary",async()=>{
 const h=setup();
 const scans=[];
 const storage=[];
 const originalPut=h.dependencies.bucket.put;
 h.dependencies.bucket.put=async(...args)=>{storage.push("stored");return originalPut(...args);};
 const scanner={async scan({bytes,fileName}){scans.push(fileName);return{outcome:"clean",engine:"shared-test-scanner",signatureVersion:"test-v1",signatureUpdatedAt:"2026-12-24T10:00:00.000Z",scannedAt:"2026-12-24T12:00:00.000Z",sha256:await sha256(bytes)};}};
 const service=createVaultService({...h.dependencies,malwareScanner:scanner});
 for(const [eventId,fileName,scope] of [
  ["cv-upload","professional-cv.pdf","professional-work:write"],
  ["contract-upload","client-contract.pdf","trades:write"],
  ["invoice-upload","invoice.pdf","vault:write"]
 ]){
  const result=await service.upload({actorId:"student-1",eventId,fileName,contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:authorization(scope)});
  assert.equal(result.ok,true,result.code);
 }
 assert.deepEqual(scans,["professional-cv.pdf","client-contract.pdf","invoice.pdf"]);
 assert.deepEqual(storage,["stored","stored","stored"]);
});

test("infected files and scanner outages never reach object storage",async()=>{
 const h=setup();
 let writes=0;
 h.dependencies.bucket.put=async()=>{writes++;};
 const infected=createVaultService({...h.dependencies,malwareScanner:{async scan({bytes}){return{outcome:"infected",engine:"test",signatureVersion:"v1",signatureUpdatedAt:"2026-12-24T10:00:00.000Z",scannedAt:"2026-12-24T12:00:00.000Z",sha256:await sha256(bytes)};}}});
 const auth=authorization("professional-work:write");
 const blocked=await infected.upload({actorId:"student-1",eventId:"infected-cv",fileName:"cv.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:auth});
 assert.equal(blocked.code,"VAULT_MALWARE_DETECTED");
 const offline=createVaultService({...h.dependencies,malwareScanner:{async scan(){throw new Error("scanner offline");}}});
 const unavailable=await offline.upload({actorId:"student-1",eventId:"offline-cv",fileName:"cv.pdf",contentType:"application/pdf",bytes:pdf,vaultAccessGrant,consentAuthorization:auth});
 assert.equal(unavailable.code,"VAULT_MALWARE_SCAN_UNAVAILABLE");
 assert.equal(writes,0);
});
