import test from "node:test";
import assert from "node:assert/strict";
import {createNsfasCaseService} from "../src/core/nsfas-case-service.js";
import {createEncryptedWorkRecordService} from "../src/core/encrypted-work-record-service.js";
import {createAesGcmArtifactSealer} from "../src/core/aes-gcm-artifact-sealer.js";

const keyHex="0123456789abcdef".repeat(4),now="2026-12-24T10:00:00.000Z",purposeHash="sha256:"+"a".repeat(64),consentId="consent:request-1",appealPurposeHash="sha256:"+"b".repeat(64),appealConsentId="consent:appeal-1";
function setup(grants=["nsfas:case:read","nsfas:case:write","nsfas:appeal:prepare"],vaultReferenceVerifier=async({actorId,vaultItemRef})=>({ok:true,ownerActorId:actorId,vaultItemRef})){
 const rows=new Map();
 const repository={
  async get(k){return rows.get([k.ownerActorId,k.domain,k.recordType,k.recordId].join("|"))??null;},
  async list({ownerActorId,domain}){return [...rows.entries()].filter(([k])=>k.startsWith(ownerActorId+"|"+domain+"|")).map(([,v])=>v);},
  async put(v){const k=[v.ownerActorId,v.domain,v.recordType,v.recordId].join("|"),old=rows.get(k);if((old?.version??0)!==v.expectedVersion)return false;rows.set(k,{...v,version:v.expectedVersion+1,lastEventId:v.eventId});return true;}
 };
 const consentRepository={async hasActiveGrant({scope}){return grants.includes(scope);},async getActiveGrantForTask({consentId:id,taskId,scope,purposeHash:hash}){const validCase=scope==="nsfas:case:write"&&id===consentId&&hash===purposeHash;const validAppeal=scope==="nsfas:appeal:prepare"&&id===appealConsentId&&hash===appealPurposeHash;return taskId==="task-1"&&grants.includes(scope)&&(validCase||validAppeal)?{consentId:id,scope,purposeHash:hash}:null;}};
 const workRecordService=createEncryptedWorkRecordService({repository,consentRepository,artifactSealer:createAesGcmArtifactSealer({keyHex}),clock:()=>now});
 return{service:createNsfasCaseService({workRecordService,vaultReferenceVerifier,clock:()=>now})};
}
const caseInput={actorId:"student-1",eventId:"event-1",taskId:"task-1",caseId:"case-1",academicYear:2027,studentCategory:"CONTINUING_UNIVERSITY",portalStatus:"REJECTED",reason:"Academic progression outcome",noticeDate:null,outcomeReceivedAt:"2026-12-20T10:00:00.000Z",appealButtonVisible:true,appealGround:"INCORRECT_ACADEMIC_RESULTS",ownerConfirmed:true,consentId,purposeHash};

test("NSFAS case is encrypted, consent-gated and owner-confirmed",async()=>{
 const h=setup();
 assert.equal((await h.service.saveCase({...caseInput,ownerConfirmed:false})).code,"NSFAS_CASE_DETAILS_OR_CONFIRMATION_INVALID");
 assert.deepEqual(await h.service.saveCase(caseInput),{ok:true,version:1});
 assert.equal((await h.service.getCase({actorId:"student-1",caseId:"case-1"})).record.reason,"Academic progression outcome");
});
test("NSFAS case cannot be read or written without dedicated consent",async()=>{
 const h=setup([]);
 assert.equal((await h.service.saveCase(caseInput)).code,"EXACT_CONSENT_REQUIRED");
});
test("NSFAS evidence fails closed when Vault ownership verification is not configured",async()=>{
 const h=setup(undefined,null);await h.service.saveCase(caseInput);
 const result=await h.service.addEvidenceReference({actorId:"student-1",eventId:"event-2",taskId:"task-1",caseId:"case-1",evidenceId:"evidence-1",vaultItemRef:"vault-item-1",evidenceType:"official-institutional-academic-record",description:"Official academic record",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 assert.equal(result.code,"NSFAS_VAULT_REFERENCE_VERIFIER_NOT_CONFIGURED");
});
test("NSFAS evidence rejects a Vault reference owned by another student",async()=>{
 const h=setup(undefined,async()=>({ok:true,ownerActorId:"another-student",vaultItemRef:"vault-item-1"}));await h.service.saveCase(caseInput);
 const result=await h.service.addEvidenceReference({actorId:"student-1",eventId:"event-2",taskId:"task-1",caseId:"case-1",evidenceId:"evidence-1",vaultItemRef:"vault-item-1",evidenceType:"official-institutional-academic-record",description:"Official academic record",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 assert.equal(result.code,"NSFAS_VAULT_REFERENCE_NOT_OWNED");
});
test("appeal evidence is linked to a case and stores a Vault reference, not raw document bytes",async()=>{
 const h=setup();await h.service.saveCase(caseInput);
 const result=await h.service.addEvidenceReference({actorId:"student-1",eventId:"event-2",taskId:"task-1",caseId:"case-1",evidenceId:"evidence-1",vaultItemRef:"vault-item-1",evidenceType:"official-institutional-academic-record",description:"Official academic record",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 assert.deepEqual(result,{ok:true,version:1});
 const list=await h.service.listCases({actorId:"student-1"});
 const evidence=list.records.find(x=>x.recordType==="nsfas-evidence");
 assert.equal(evidence.record.vaultItemRef,"vault-item-1");
});
test("appeal draft requires case-linked evidence and remains an unsubmitted draft",async()=>{
 const h=setup();await h.service.saveCase(caseInput);
 await h.service.addEvidenceReference({actorId:"student-1",eventId:"event-2",taskId:"task-1",caseId:"case-1",evidenceId:"evidence-1",vaultItemRef:"vault-item-1",evidenceType:"official-institutional-academic-record",description:"Official academic record",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 const result=await h.service.saveAppealDraft({actorId:"student-1",eventId:"event-3",taskId:"task-1",caseId:"case-1",draftId:"draft-1",appealGround:"INCORRECT_ACADEMIC_RESULTS",studentStatement:"I request a review of the academic result recorded in my funding outcome.",requestedOutcome:"Please reassess my eligibility using the attached official academic record.",evidenceRefs:["evidence-1"],ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash,consentScope:"nsfas:appeal:prepare"});
 assert.equal(result.ok,true);
 assert.equal(result.status,"DRAFT_EVIDENCE_REVIEW_REQUIRED");
 assert.equal(result.submissionStatus,"NOT_SUBMITTED");
 const list=await h.service.listCases({actorId:"student-1"});
 const draft=list.records.find(x=>x.recordType==="nsfas-appeal-draft").record;
 assert.equal(draft.status,"DRAFT_EVIDENCE_REVIEW_REQUIRED");
 assert.equal(draft.evidenceComplete,true);
 assert.deepEqual(draft.missingEvidence,[]);
 assert.equal(draft.submissionStatus,"NOT_SUBMITTED");
 assert.equal(draft.requiresStudentReview,true);
});
test("appeal draft rejects evidence references not linked to the student's case",async()=>{
 const h=setup();await h.service.saveCase(caseInput);
 const result=await h.service.saveAppealDraft({actorId:"student-1",eventId:"event-3",taskId:"task-1",caseId:"case-1",draftId:"draft-1",appealGround:"INCORRECT_ACADEMIC_RESULTS",studentStatement:"Statement",requestedOutcome:"Reassess",evidenceRefs:["missing-evidence"],ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash,consentScope:"nsfas:appeal:prepare"});
 assert.equal(result.code,"NSFAS_EVIDENCE_REFERENCE_NOT_LINKED");
});

test("appeal draft does not treat an unconfirmed notice date as the received date",async()=>{
 const h=setup();const {outcomeReceivedAt,...withoutReceivedDate}=caseInput;await h.service.saveCase(withoutReceivedDate);
 await h.service.addEvidenceReference({actorId:"student-1",eventId:"event-2",taskId:"task-1",caseId:"case-1",evidenceId:"evidence-1",vaultItemRef:"vault-item-1",evidenceType:"academic-record",description:"Official academic record",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 const result=await h.service.saveAppealDraft({actorId:"student-1",eventId:"event-3",taskId:"task-1",caseId:"case-1",draftId:"draft-1",appealGround:"INCORRECT_ACADEMIC_RESULTS",studentStatement:"Statement",requestedOutcome:"Reassess",evidenceRefs:["evidence-1"],ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash,consentScope:"nsfas:appeal:prepare"});
 assert.equal(result.code,"NSFAS_APPEAL_ROUTE_NOT_CONFIRMED");
 assert.equal(result.assessment.route,"CONFIRM_OUTCOME_DATE");
});

test("replaying the same NSFAS case-save event does not create a duplicate version",async()=>{
 const h=setup();
 assert.deepEqual(await h.service.saveCase(caseInput),{ok:true,version:1});
 assert.deepEqual(await h.service.saveCase({...caseInput,reason:"Academic progression outcome",eventId:"event-1"}),{ok:true,version:1,replayed:true});
 const changed=await h.service.saveCase({...caseInput,reason:"Different reason",eventId:"event-1"});
 assert.equal(changed.code,"WORK_RECORD_EVENT_REPLAY_MISMATCH");
});

test("an unrelated consent grant cannot authorize an NSFAS case write",async()=>{
 const h=setup();
 const result=await h.service.saveCase({...caseInput,consentId:"consent:other",purposeHash:"sha256:"+"b".repeat(64)});
 assert.equal(result.code,"EXACT_CONSENT_REQUIRED");
});

test("evidence checker reports required documents and does not claim a Vault file is verified",async()=>{
 const h=setup();await h.service.saveCase(caseInput);
 const missing=await h.service.checkEvidence({actorId:"student-1",caseId:"case-1",appealGround:"INCORRECT_ACADEMIC_RESULTS"});
 assert.equal(missing.evidenceComplete,false);
 assert.deepEqual(missing.missingEvidence,["official-institutional-academic-record"]);
 await h.service.addEvidenceReference({actorId:"student-1",eventId:"event-2",taskId:"task-1",caseId:"case-1",evidenceId:"evidence-1",vaultItemRef:"vault-item-1",evidenceType:"official-institutional-academic-record",description:"Official academic record",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 const checked=await h.service.checkEvidence({actorId:"student-1",caseId:"case-1",appealGround:"INCORRECT_ACADEMIC_RESULTS"});
 assert.equal(checked.evidenceComplete,true);
 assert.equal(checked.records[0].verificationStatus,"NOT_VERIFIED");
 assert.equal(checked.evidenceReviewRequired,true);
});
test("draft can be prepared with a visible missing-evidence checklist without claiming readiness",async()=>{
 const h=setup();await h.service.saveCase(caseInput);
 const result=await h.service.saveAppealDraft({actorId:"student-1",eventId:"event-3",taskId:"task-1",caseId:"case-1",draftId:"draft-missing",appealGround:"INCORRECT_ACADEMIC_RESULTS",studentStatement:"Statement",requestedOutcome:"Reassess",evidenceRefs:[],ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash,consentScope:"nsfas:appeal:prepare"});
 assert.equal(result.ok,true);
 assert.equal(result.status,"DRAFT_NEEDS_EVIDENCE");
 assert.deepEqual(result.missingEvidence,["official-institutional-academic-record"]);
 assert.equal(result.submissionStatus,"NOT_SUBMITTED");
 const draft=(await h.service.listCases({actorId:"student-1"})).records.find(x=>x.recordId==="draft-missing").record;
 assert.equal(draft.status,"DRAFT_NEEDS_EVIDENCE");
 assert.deepEqual(draft.missingEvidence,["official-institutional-academic-record"]);
 assert.equal(draft.submissionStatus,"NOT_SUBMITTED");
});

test("case-saving permission alone cannot authorize appeal-draft preparation",async()=>{
 const h=setup();
 await h.service.saveCase(caseInput);
 const result=await h.service.saveAppealDraft({actorId:"student-1",eventId:"event-3",taskId:"task-1",caseId:"case-1",draftId:"draft-unauthorized",appealGround:"INCORRECT_ACADEMIC_RESULTS",studentStatement:"Statement",requestedOutcome:"Reassess",evidenceRefs:[],ownerConfirmed:true,consentId,purposeHash});
 assert.equal(result.code,"NSFAS_APPEAL_DRAFT_INVALID");
});

test("a case-write grant from another task cannot authorize this NSFAS case",async()=>{
 const h=setup();
 const result=await h.service.saveCase({...caseInput,taskId:"task-other"});
 assert.equal(result.code,"EXACT_CONSENT_REQUIRED");
});

test("a funding-stopped case can be saved without pretending it is a rejection",async()=>{
 const h=setup();
 const result=await h.service.saveCase({...caseInput,eventId:"event-stopped",caseId:"case-stopped",portalStatus:"FUNDING_STOPPED",appealButtonVisible:null,appealGround:null});
 assert.deepEqual(result,{ok:true,version:1});
 const saved=await h.service.getCase({actorId:"student-1",caseId:"case-stopped"});
 assert.equal(saved.record.portalStatus,"FUNDING_STOPPED");
 assert.equal(saved.record.appealButtonVisible,null);
 assert.equal(saved.record.appealGround,null);
});


test("student-reported myNSFAS evidence is tracked separately from Vault-stored evidence",async()=>{
 const h=setup();await h.service.saveCase(caseInput);
 const recorded=await h.service.recordStudentReportedEvidence({actorId:"student-1",eventId:"external-evidence-event",taskId:"task-1",caseId:"case-1",evidenceId:"external-evidence-1",evidenceType:"official-institutional-academic-record",description:"Student says they uploaded the official academic record on myNSFAS",source:"MYNSFAS_STUDENT_REPORTED",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 assert.equal(recorded.ok,true);
 const history=await h.service.getCaseHistory({actorId:"student-1",caseId:"case-1"});
 const evidence=history.records.find(item=>item.recordId==="external-evidence-1");
 assert.equal(evidence.record.source,"MYNSFAS_STUDENT_REPORTED");
 assert.equal(evidence.record.verificationStatus,"STUDENT_REPORTED_NOT_INDEPENDENTLY_VERIFIED");
 assert.equal("vaultItemRef" in evidence.record,false);
 const wrongType=await h.service.recordStudentReportedEvidence({actorId:"student-1",eventId:"wrong-type",taskId:"task-1",caseId:"case-1",evidenceId:"wrong-type-evidence",evidenceType:"unrelated-document",description:"External",source:"MYNSFAS_STUDENT_REPORTED",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 assert.equal(wrongType.code,"NSFAS_EVIDENCE_NOT_CURRENTLY_REQUIRED");
 const invalid=await h.service.recordStudentReportedEvidence({actorId:"student-1",eventId:"bad-source",taskId:"task-1",caseId:"case-1",evidenceId:"bad-evidence",evidenceType:"official-institutional-academic-record",description:"External",source:"MR_AI",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 assert.equal(invalid.code,"NSFAS_EXTERNAL_EVIDENCE_INVALID");
});
test("NSFAS submission receipts and student-reported outcomes are recorded in the existing case history",async()=>{
 const h=setup();await h.service.saveCase(caseInput);
 await h.service.addEvidenceReference({actorId:"student-1",eventId:"event-2",taskId:"task-1",caseId:"case-1",evidenceId:"evidence-1",vaultItemRef:"vault-item-1",evidenceType:"official-institutional-academic-record",description:"Official academic record",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 await h.service.saveAppealDraft({actorId:"student-1",eventId:"event-3",taskId:"task-1",caseId:"case-1",draftId:"draft-1",appealGround:"INCORRECT_ACADEMIC_RESULTS",studentStatement:"I request a review.",requestedOutcome:"Please reassess.",evidenceRefs:["evidence-1"],ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash,consentScope:"nsfas:appeal:prepare"});
 const blocked=await h.service.recordSubmission({actorId:"student-1",eventId:"event-4",taskId:"task-1",caseId:"case-1",draftId:"draft-1",submissionId:"submission-1",submittedAt:now,channel:"myNSFAS",receiptReference:"receipt-123",ownerConfirmed:false,consentId:appealConsentId,purposeHash:appealPurposeHash});
 assert.equal(blocked.code,"NSFAS_SUBMISSION_RECORD_INVALID");
 const submitted=await h.service.recordSubmission({actorId:"student-1",eventId:"event-4",taskId:"task-1",caseId:"case-1",draftId:"draft-1",submissionId:"submission-1",submittedAt:now,channel:"myNSFAS",receiptReference:"receipt-123",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 assert.equal(submitted.ok,true);
 const outcome=await h.service.recordOutcome({actorId:"student-1",eventId:"event-5",taskId:"task-1",caseId:"case-1",submissionId:"submission-1",outcomeId:"outcome-1",decision:"MORE_INFORMATION_REQUIRED",decisionDate:now,reference:"notice-456",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 assert.equal(outcome.ok,true);
 const history=await h.service.getCaseHistory({actorId:"student-1",caseId:"case-1"});
 assert.equal(history.ok,true);
 assert.deepEqual(history.records.map(x=>x.recordType),["nsfas-case","nsfas-evidence","nsfas-appeal-draft","nsfas-submission","nsfas-outcome"]);
 assert.equal(history.records.at(-1).record.status,"STUDENT_REPORTED_NOT_INDEPENDENTLY_VERIFIED");
 assert.equal((await h.service.recordOutcome({actorId:"student-1",eventId:"event-6",taskId:"task-1",caseId:"case-1",submissionId:"missing-submission",outcomeId:"outcome-2",decision:"APPROVED",decisionDate:now,reference:"x",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash})).code,"NSFAS_SUBMISSION_NOT_FOUND");
});

test("adding Vault evidence refreshes the existing appeal draft checklist and readiness",async()=>{
 const h=setup();await h.service.saveCase(caseInput);
 await h.service.saveAppealDraft({actorId:"student-1",eventId:"event-2",taskId:"task-1",caseId:"case-1",draftId:"draft-1",appealGround:"INCORRECT_ACADEMIC_RESULTS",studentStatement:"I request a review.",requestedOutcome:"Please reassess.",evidenceRefs:[],ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash,consentScope:"nsfas:appeal:prepare"});
 await h.service.addEvidenceReference({actorId:"student-1",eventId:"event-3",taskId:"task-1",caseId:"case-1",evidenceId:"evidence-1",vaultItemRef:"vault-item-1",evidenceType:"official-institutional-academic-record",description:"Official academic record",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 const refreshed=await h.service.refreshAppealDraftEvidence({actorId:"student-1",eventId:"event-4",taskId:"task-1",caseId:"case-1",draftId:"draft-1",consentId:appealConsentId,purposeHash:appealPurposeHash});
 assert.equal(refreshed.ok,true);
 assert.equal(refreshed.status,"DRAFT_EVIDENCE_REVIEW_REQUIRED");
 assert.equal(refreshed.evidenceComplete,true);
 assert.deepEqual(refreshed.missingEvidence,[]);
 const repeated=await h.service.refreshAppealDraftEvidence({actorId:"student-1",eventId:"event-6",taskId:"task-1",caseId:"case-1",draftId:"draft-1",consentId:appealConsentId,purposeHash:appealPurposeHash});
 assert.equal(repeated.unchanged,true);
 assert.equal(repeated.version,refreshed.version);
 const receipt=await h.service.recordSubmission({actorId:"student-1",eventId:"event-5",taskId:"task-1",caseId:"case-1",draftId:"draft-1",submissionId:"submission-1",submittedAt:now,channel:"myNSFAS",receiptReference:"receipt-123",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 assert.equal(receipt.ok,true);
});

test("a student can record a myNSFAS receipt after submitting outside mrAI even when no file was stored in mrAI Vault",async()=>{
 const h=setup();await h.service.saveCase(caseInput);
 const draft=await h.service.saveAppealDraft({actorId:"student-1",eventId:"draft-event",taskId:"task-1",caseId:"case-1",draftId:"draft-external",appealGround:"INCORRECT_ACADEMIC_RESULTS",studentStatement:"My academic record is incorrect.",requestedOutcome:"Please reassess my funding.",evidenceRefs:[],ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash,consentScope:"nsfas:appeal:prepare"});
 assert.equal(draft.status,"DRAFT_NEEDS_EVIDENCE");
 const receipt=await h.service.recordSubmission({actorId:"student-1",eventId:"receipt-event",taskId:"task-1",caseId:"case-1",draftId:"draft-external",submissionId:"submission-external",submittedAt:now,channel:"myNSFAS",receiptReference:"NSFAS-RECEIPT-123",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 assert.equal(receipt.ok,true);
 const history=await h.service.getCaseHistory({actorId:"student-1",caseId:"case-1"});
 const saved=history.records.find(item=>item.recordType==="nsfas-submission");
 assert.equal(saved.record.status,"STUDENT_REPORTED_RECEIPT_RECORDED");
 assert.equal(saved.record.verificationStatus,"STUDENT_REPORTED_NOT_INDEPENDENTLY_VERIFIED");
 assert.equal(saved.record.evidenceChecklistStatus,"NOT_COMPLETED_IN_MRAI");
});


test("NSFAS case details can be updated with the current version and reject stale updates",async()=>{
 const h=setup();
 assert.equal((await h.service.saveCase(caseInput)).version,1);
 const updated=await h.service.saveCase({...caseInput,eventId:"event-update",expectedVersion:1,reason:"Corrected academic progression outcome"});
 assert.deepEqual(updated,{ok:true,version:2});
 const stale=await h.service.saveCase({...caseInput,eventId:"event-stale",expectedVersion:1,reason:"Stale overwrite"});
 assert.equal(stale.code,"WORK_RECORD_VERSION_CONFLICT");
 assert.equal((await h.service.getCase({actorId:"student-1",caseId:"case-1"})).record.reason,"Corrected academic progression outcome");
});

test("non-rejected NSFAS cases can be saved without an outcome-received date",async()=>{
 const h=setup();
 const result=await h.service.saveCase({...caseInput,eventId:"event-no-outcome",caseId:"case-no-outcome",portalStatus:"FUNDING_STOPPED",outcomeReceivedAt:null,appealButtonVisible:null,appealGround:null});
 assert.deepEqual(result,{ok:true,version:1});
 const saved=await h.service.getCase({actorId:"student-1",caseId:"case-no-outcome"});
 assert.equal(saved.record.outcomeReceivedAt,null);
});


test("NSFAS submission receipt retries are idempotent and conflicting receipts are preserved",async()=>{
 const h=setup();await h.service.saveCase(caseInput);
 await h.service.saveAppealDraft({actorId:"student-1",eventId:"draft-event",taskId:"task-1",caseId:"case-1",draftId:"draft-1",appealGround:"INCORRECT_ACADEMIC_RESULTS",studentStatement:"My academic record is incorrect.",requestedOutcome:"Please reassess.",evidenceRefs:[],ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash,consentScope:"nsfas:appeal:prepare"});
 const receipt={actorId:"student-1",taskId:"task-1",caseId:"case-1",draftId:"draft-1",submissionId:"submission-1",submittedAt:now,channel:"myNSFAS",receiptReference:"receipt-123",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash};
 const first=await h.service.recordSubmission({...receipt,eventId:"receipt-event-1"});
 const retry=await h.service.recordSubmission({...receipt,eventId:"receipt-event-2"});
 const conflict=await h.service.recordSubmission({...receipt,eventId:"receipt-event-3",receiptReference:"receipt-different",submissionId:"submission-2"});
 assert.equal(first.ok,true);
 assert.equal(retry.replayed,true);
 assert.equal(conflict.code,"NSFAS_SUBMISSION_RECEIPT_CONFLICT");
 const history=await h.service.getCaseHistory({actorId:"student-1",caseId:"case-1"});
 assert.equal(history.records.filter(item=>item.recordType==="nsfas-submission").length,1);
 assert.equal(history.records.find(item=>item.recordType==="nsfas-submission").record.receiptReference,"receipt-123");
});

test("NSFAS outcome retries are idempotent and conflicting same-date updates are not overwritten",async()=>{
 const h=setup();await h.service.saveCase(caseInput);
 await h.service.saveAppealDraft({actorId:"student-1",eventId:"draft-event",taskId:"task-1",caseId:"case-1",draftId:"draft-1",appealGround:"INCORRECT_ACADEMIC_RESULTS",studentStatement:"My academic record is incorrect.",requestedOutcome:"Please reassess.",evidenceRefs:[],ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash,consentScope:"nsfas:appeal:prepare"});
 await h.service.recordSubmission({actorId:"student-1",eventId:"receipt-event",taskId:"task-1",caseId:"case-1",draftId:"draft-1",submissionId:"submission-1",submittedAt:now,channel:"myNSFAS",receiptReference:"receipt-123",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash});
 const outcome={actorId:"student-1",taskId:"task-1",caseId:"case-1",submissionId:"submission-1",outcomeId:"outcome-1",decision:"APPROVED",decisionDate:"2026-12-25",reference:"notice-456",ownerConfirmed:true,consentId:appealConsentId,purposeHash:appealPurposeHash};
 const first=await h.service.recordOutcome({...outcome,eventId:"outcome-event-1"});
 const retry=await h.service.recordOutcome({...outcome,eventId:"outcome-event-2"});
 const conflict=await h.service.recordOutcome({...outcome,eventId:"outcome-event-3",outcomeId:"outcome-2",decision:"DECLINED",reference:"notice-different"});
 assert.equal(first.ok,true);
 assert.equal(retry.replayed,true);
 assert.equal(conflict.code,"NSFAS_OUTCOME_CONFLICT");
 const history=await h.service.getCaseHistory({actorId:"student-1",caseId:"case-1"});
 assert.equal(history.records.filter(item=>item.recordType==="nsfas-outcome").length,1);
 assert.equal(history.records.find(item=>item.recordType==="nsfas-outcome").record.decision,"APPROVED");
});
