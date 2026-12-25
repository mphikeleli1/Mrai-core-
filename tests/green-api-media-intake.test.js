import test from "node:test";
import assert from "node:assert/strict";
import {createGreenApiMediaIntakeService} from "../src/providers/green-api-media-intake.js";

const purposeHash="sha256:3b5e2c4c31dad26dd22b9e518b6371b557813f5faea50efe12cb6850ab6262f5";
const pdf=new TextEncoder().encode("%PDF-1.7\nfile");
function harness({grant=true,fetchImpl}={}){
 const calls=[];
 const service=createGreenApiMediaIntakeService({
  consentService:{async activeGrantForTask(v){calls.push(["consent",v]);return grant?{...v,consentId:"consent-1"}:null;}},
  vaultService:{async upload(v){calls.push(["vault",v]);return{ok:true,itemRef:"vault:1",metadata:{size:v.bytes.length},verificationStatus:"CONTENT_HASHED_NOT_REVIEWED"};}},
  nsfasCaseService:{async addEvidenceReference(v){calls.push(["evidence",v]);return{ok:true};}},
  fetchImpl:fetchImpl??(async()=>new Response(pdf,{status:200,headers:{"content-type":"application/pdf"}}))
 });
 return{service,calls};
}
const input={actorId:"student-1",taskId:"task-1",eventId:"event-1",downloadUrl:"https://api.greenapi.com/waInstance7103000000/downloadFile/opaque",fileName:"record.pdf",contentType:"application/pdf",scope:"nsfas:appeal:prepare",purposeHash,consentId:"consent-1",vaultAccessGrant:"vault-session-grant",nsfasEvidence:{caseId:"case-1",evidenceId:"evidence-1",evidenceType:"official-institutional-academic-record",description:"Academic record",ownerConfirmed:true,evidenceEventId:"evidence-event-1"}};

test("checks exact task consent before downloading and stores through shared Vault",async()=>{
 const h=harness();const result=await h.service.ingest(input);
 assert.equal(result.ok,true);assert.equal(result.itemRef,"vault:1");
 assert.equal(h.calls[0][0],"consent");assert.equal(h.calls[1][0],"vault");
 assert.equal(h.calls[1][1].consentAuthorization.consentId,"consent-1");
 assert.equal(h.calls[1][1].vaultAccessGrant,"vault-session-grant");
 assert.equal(h.calls[2][0],"evidence");assert.equal(h.calls[2][1].vaultItemRef,"vault:1");
 assert.deepEqual([...h.calls[1][1].bytes],[...pdf]);
});
test("does not download an attachment until the student has an authenticated Vault grant",async()=>{
 let downloads=0;
 const h=harness({fetchImpl:async()=>{downloads++;return new Response(pdf,{status:200,headers:{"content-type":"application/pdf"}});}});
 const {vaultAccessGrant,...withoutVaultGrant}=input;
 const result=await h.service.ingest(withoutVaultGrant);
 assert.equal(result.code,"VAULT_ACCESS_AUTHENTICATION_REQUIRED");
 assert.equal(downloads,0);
 assert.equal(h.calls.length,1);
});
test("does not download or store without exact active task consent",async()=>{
 const h=harness({grant:false});const result=await h.service.ingest(input);
 assert.equal(result.code,"MEDIA_EXACT_TASK_CONSENT_REQUIRED");assert.equal(h.calls.length,1);
});
test("rejects untrusted URLs, redirects, mismatched MIME and oversized media",async()=>{
 const bad=harness();assert.equal((await bad.service.ingest({...input,downloadUrl:"http://127.0.0.1/private"})).code,"MEDIA_INTAKE_REQUEST_INVALID");
 assert.equal((await bad.service.ingest({...input,downloadUrl:"https://evil.api.greenapi.com/waInstance1/downloadFile/x"})).code,"MEDIA_INTAKE_REQUEST_INVALID");
 assert.equal((await bad.service.ingest({...input,downloadUrl:"https://api.greenapi.com/waInstance1/downloadFile/x?redirect=https://evil.test"})).code,"MEDIA_INTAKE_REQUEST_INVALID");
 assert.equal((await bad.service.ingest({...input,downloadUrl:"https://sw-media.storage.greenapi.net/123/file.pdf"})).ok,true);
 const redirect=harness({fetchImpl:async()=>new Response(null,{status:302,headers:{location:"https://api.greenapi.com/elsewhere"}})});
 assert.equal((await redirect.service.ingest(input)).code,"MEDIA_REDIRECT_REJECTED");
 const mismatch=harness({fetchImpl:async()=>new Response(pdf,{status:200,headers:{"content-type":"image/png"}})});
 assert.equal((await mismatch.service.ingest(input)).code,"MEDIA_CONTENT_TYPE_MISMATCH");
 const large=harness({fetchImpl:async()=>new Response(new Uint8Array(10*1024*1024+1),{status:200,headers:{"content-type":"application/pdf"}})});
 assert.equal((await large.service.ingest(input)).code,"MEDIA_TOO_LARGE");
});
test("fails closed on download errors and invalid request metadata",async()=>{
 const offline=harness({fetchImpl:async()=>{throw new Error("offline");}});
 assert.equal((await offline.service.ingest(input)).code,"MEDIA_DOWNLOAD_UNAVAILABLE");
 const h=harness();assert.equal((await h.service.ingest({...input,scope:"vault:write"})).code,"MEDIA_INTAKE_REQUEST_INVALID");
 assert.equal((await h.service.ingest({...input,purposeHash:"sha256:"+"a".repeat(64)})).code,"MEDIA_INTAKE_REQUEST_INVALID");
 const mismatchedGrant=harness({grant:true});mismatchedGrant.service= createGreenApiMediaIntakeService({consentService:{async activeGrantForTask(v){return{...v,consentId:"different-consent"};}},vaultService:{async upload(){throw new Error("must not upload");}},nsfasCaseService:{async addEvidenceReference(){throw new Error("must not link");}},fetchImpl:async()=>{throw new Error("must not download");}});assert.equal((await mismatchedGrant.service.ingest(input)).code,"MEDIA_EXACT_TASK_CONSENT_REQUIRED");
 assert.equal((await h.service.ingest({...input,nsfasEvidence:{...input.nsfasEvidence,ownerConfirmed:false}})).code,"MEDIA_INTAKE_REQUEST_INVALID");
 const failedLink=createGreenApiMediaIntakeService({consentService:{async activeGrantForTask(v){return{...v,consentId:"consent-1"};}},vaultService:{async upload(){return{ok:true,itemRef:"vault:1"};}},nsfasCaseService:{async addEvidenceReference(){return{ok:false,code:"NSFAS_CASE_NOT_FOUND"};}},fetchImpl:async()=>new Response(pdf,{status:200,headers:{"content-type":"application/pdf"}})});
 const pending=await failedLink.ingest(input);assert.equal(pending.code,"MEDIA_EVIDENCE_LINK_PENDING");assert.equal(pending.itemRef,"vault:1");
});
