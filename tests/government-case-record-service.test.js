import test from "node:test";
import assert from "node:assert/strict";
import {createGovernmentCaseRecordService} from "../src/core/government-case-record-service.js";
const purposeHash="sha256:"+"c".repeat(64);
const consentAuthorization={scope:"government:case:report",taskId:"task-1",identityId:"identity-1",consentId:"consent-1",purposeHash};
function setup({taskOverrides={},grantOverrides={},save={ok:true,version:1}}={}){
 const calls=[],grantLookups=[];const task={taskId:"task-1",ownerActorId:"actor-1",version:4,status:"PREPARING",domainRef:"government.service-assistance",...taskOverrides};
 const service=createGovernmentCaseRecordService({requestIntakeCoordinator:{async contextForTask(){return task;}},workRecordService:{async put(args){calls.push(args);return save;}},consentService:{async activeGrantForTask(args){grantLookups.push(args);return{actorId:"actor-1",identityId:args.identityId,consentId:"consent-1",scope:"government:case:report",purposeHash,...grantOverrides};}},clock:{now:()=>"2026-12-25T09:00:00.000Z"}});
 return{service,calls,grantLookups};
}
test("stores an explicit submitted report as unverified receipt evidence",async()=>{
 const h=setup();const result=await h.service.recordUserReport({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:4,eventId:"event-1",status:"SUBMITTED",portalRef:"sassa.services",reportedAt:"2026-12-25",receiptReference:"SASSA-123",consentAuthorization});
 assert.equal(result.outcome,"reported_saved");assert.equal(result.recordType,"government-submission-receipt");
 const saved=h.calls[0];assert.equal(saved.record.source,"USER_REPORTED");assert.equal(saved.record.verificationStatus,"NOT_INDEPENDENTLY_VERIFIED");assert.equal(saved.record.receiptReference,"SASSA-123");assert.equal(saved.record.portalRef,"sassa.services");assert.equal(saved.record.confirmed,true);assert.deepEqual(h.grantLookups[0],{actorId:"actor-1",taskId:"task-1",identityId:"identity-1",consentId:"consent-1",scope:"government:case:report",purposeHash});
});
test("stores a non-submission status in the shared government case record",async()=>{
 const h=setup();const result=await h.service.recordUserReport({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:4,eventId:"event-2",status:"PENDING",description:"The portal says it is still being processed.",consentAuthorization});
 assert.equal(result.recordType,"government-case-status");assert.equal(h.calls[0].record.reportedStatus,"PENDING");assert.equal(h.calls[0].record.verificationStatus,"NOT_INDEPENDENTLY_VERIFIED");
});
test("rejects a stale task before writing a government report",async()=>{
 const h=setup({taskOverrides:{version:3}});const result=await h.service.recordUserReport({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:4,eventId:"event-3",status:"APPROVED",consentAuthorization});
 assert.equal(result.code,"GOVERNMENT_TASK_NOT_CURRENT");assert.equal(h.calls.length,0);
});
test("rejects a missing or mismatched exact case-write grant",async()=>{
 const h=setup({grantOverrides:{consentId:"another-consent"}});const result=await h.service.recordUserReport({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:4,eventId:"event-4",status:"DECLINED",consentAuthorization});
 assert.equal(result.code,"GOVERNMENT_REPORT_CONSENT_REQUIRED");assert.equal(h.calls.length,0);
});
test("rejects statuses outside the government report vocabulary",async()=>{
 const h=setup();const result=await h.service.recordUserReport({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:4,eventId:"event-5",status:"MAYBE",consentAuthorization});
 assert.equal(result.code,"GOVERNMENT_REPORT_REQUEST_INVALID");assert.equal(h.calls.length,0);
});
test("uses the original inbound event timestamp so report retries remain idempotent",async()=>{
 const h=setup();const result=await h.service.recordUserReport({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:4,eventId:"event-stable",status:"PENDING",recordedAt:"2026-12-25T08:15:00.000Z",consentAuthorization});
 assert.equal(result.outcome,"reported_saved");assert.equal(h.calls[0].record.recordedAt,"2026-12-25T08:15:00.000Z");
});

test("a government case report cannot be saved with consent granted to another WhatsApp identity",async()=>{
 const h=setup({grantOverrides:{identityId:"identity-other"}});
 const result=await h.service.recordUserReport({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:4,eventId:"event-wrong-identity",status:"PENDING",consentAuthorization});
 assert.equal(result.code,"GOVERNMENT_REPORT_CONSENT_REQUIRED");
 assert.equal(h.calls.length,0);
});

test("government report authorization must explicitly name the reporting WhatsApp identity",async()=>{
 const h=setup();
 const result=await h.service.recordUserReport({actorId:"actor-1",identityId:"identity-1",taskId:"task-1",taskVersion:4,eventId:"event-auth-identity",status:"PENDING",consentAuthorization:{...consentAuthorization,identityId:"identity-other"}});
 assert.equal(result.code,"GOVERNMENT_REPORT_REQUEST_INVALID");
 assert.equal(h.grantLookups.length,0);
 assert.equal(h.calls.length,0);
});
