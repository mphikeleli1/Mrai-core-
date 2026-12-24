import test from "node:test";
import assert from "node:assert/strict";
import {assessNsfasFundingCase,NSFAS_CAPABILITY,NSFAS_DOMAIN_PACK} from "../src/core/nsfas-student-support.js";

test("NSFAS is registered as a preparation-only domain with official sources and no execution provider",()=>{
 assert.equal(NSFAS_CAPABILITY.ref,"nsfas.student-funding-support");
 assert.deepEqual(NSFAS_DOMAIN_PACK.providerRefs,[]);
 assert.ok(NSFAS_DOMAIN_PACK.authoritativeSources.some(s=>s.id==="nsfas-appeals"));
});
test("registration record errors route to the institution, not an appeal",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REGISTRATION_MISSING_OR_INCORRECT"});
 assert.equal(r.route,"CONTACT_INSTITUTION_FINANCIAL_AID");
 assert.equal(r.appeal,"NOT_YET");
});
test("application in progress and missing documents do not trigger an appeal",()=>{
 assert.equal(assessNsfasFundingCase({portalStatus:"APPLICATION_IN_PROGRESS"}).appeal,"NOT_YET");
 assert.equal(assessNsfasFundingCase({portalStatus:"MISSING_DOCUMENTS"}).appeal,"NOT_YET");
});
test("funding stopped alone cannot be misclassified as an appealable rejection",()=>{
 const r=assessNsfasFundingCase({portalStatus:"FUNDING_STOPPED"});
 assert.equal(r.appeal,"UNDETERMINED");
 assert.equal(r.route,"GET_EXACT_PORTAL_STATUS_AND_REASON");
});
test("cancelled applications are not treated as ordinary rejected appeals",()=>{
 assert.equal(assessNsfasFundingCase({portalStatus:"CANCELLED"}).appeal,"NOT_CONFIRMED");
});
test("new 2027 applicant appeal deadline is calculated from the outcome date",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"NEW_APPLICANT",outcomeReceivedAt:"2026-12-21T10:00:00.000Z",checkedAt:"2026-12-24T10:00:00.000Z",appealGround:"HOUSEHOLD_INCOME_DROPPED"});
 assert.equal(r.deadline.windowCalendarDays,15);
 assert.equal(r.deadline.deadlineAt,"2027-01-05T23:59:59.999Z");
 assert.equal(r.deadline.deadlinePassed,false);
});
test("2027 continuing university students receive the official 30-day appeal window",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"CONTINUING_UNIVERSITY",outcomeReceivedAt:"2026-12-24T10:00:00.000Z",checkedAt:"2026-12-25T10:00:00.000Z",appealGround:"INCORRECT_ACADEMIC_RESULTS"});
 assert.equal(r.deadline.windowCalendarDays,30);
 assert.equal(r.deadline.deadlineAt,"2027-01-23T23:59:59.999Z");
 assert.equal(r.route,"PREPARE_APPEAL_FOR_STUDENT_REVIEW");
});
test("2027 continuing TVET students receive the official 30-day appeal window",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"CONTINUING_TVET",outcomeReceivedAt:"2026-12-24T10:00:00.000Z",checkedAt:"2026-12-25T10:00:00.000Z",appealGround:"INCORRECT_ACADEMIC_RESULTS"});
 assert.equal(r.deadline.windowCalendarDays,30);
});
test("no portal appeal button means no appeal submission is represented as available",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:false});
 assert.equal(r.appeal,"NOT_CONFIRMED");
});
test("N+ appeals identify the institution propensity form as required evidence",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"CONTINUING_UNIVERSITY",outcomeReceivedAt:"2026-12-24T10:00:00.000Z",checkedAt:"2026-12-25T10:00:00.000Z",appealGround:"N_PLUS_RULE"});
 assert.deepEqual(r.evidenceRequired,["university-completed-and-signed-propensity-form"]);
});
test("unknown student category does not produce an invented deadline",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"UNKNOWN",outcomeReceivedAt:"2026-12-24T10:00:00.000Z",appealGround:"SASSA_GRANT_RECIPIENT"});
 assert.equal(r.deadline,undefined);
 assert.equal(r.route,"VERIFY_APPLICABLE_YEAR_AND_STUDENT_CATEGORY_RULE");
});

test("2027 first-time appeal deadline uses 15 calendar days through the end of the deadline date",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"NEW_APPLICANT",outcomeReceivedAt:"2026-12-21T10:00:00.000Z",checkedAt:"2027-01-05T12:00:00.000Z",appealGround:"HOUSEHOLD_INCOME_DROPPED"});
 assert.equal(r.deadline.deadlinePassed,false);
});
test("NSFAS non-appealable conditions route away from an appeal",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",disqualifier:"NSFAS_LOAN_DEFAULTER"});
 assert.equal(r.appeal,"NOT_AVAILABLE");
 assert.equal(r.route,"APPEAL_NOT_AVAILABLE_UNDER_CURRENT_RULES");
});
test("appeal evidence checker identifies a missing ground-specific document",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"NEW_APPLICANT",outcomeReceivedAt:"2026-12-24T10:00:00.000Z",checkedAt:"2026-12-25T10:00:00.000Z",appealGround:"PARENT_OR_GUARDIAN_DIED",evidenceTypes:[]});
 assert.deepEqual(r.missingEvidence,["death-certificate"]);
 assert.equal(r.evidenceComplete,false);
});
test("appeal evidence checker recognises the required ground-specific document",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"NEW_APPLICANT",outcomeReceivedAt:"2026-12-24T10:00:00.000Z",checkedAt:"2026-12-25T10:00:00.000Z",appealGround:"PARENT_OR_GUARDIAN_DIED",evidenceTypes:["death-certificate"]});
 assert.deepEqual(r.missingEvidence,[]);
 assert.equal(r.evidenceComplete,true);
});

test("academic appeal grounds are limited to continuing students",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"NEW_APPLICANT",outcomeReceivedAt:"2026-12-24T10:00:00.000Z",checkedAt:"2026-12-25T10:00:00.000Z",appealGround:"INCORRECT_ACADEMIC_RESULTS"});
 assert.equal(r.route,"ACADEMIC_GROUND_NOT_APPLICABLE_TO_NEW_APPLICANT");
 assert.equal(r.appeal,"NOT_CONFIRMED");
});
test("new applicants retain the financial appeal grounds",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"NEW_APPLICANT",outcomeReceivedAt:"2026-12-24T10:00:00.000Z",checkedAt:"2026-12-25T10:00:00.000Z",appealGround:"HOUSEHOLD_INCOME_DROPPED"});
 assert.equal(r.deadline.windowCalendarDays,15);
 assert.equal(r.route,"PREPARE_APPEAL_FOR_STUDENT_REVIEW");
});

test("TVET N+ appeals require the college propensity form",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"CONTINUING_TVET",outcomeReceivedAt:"2026-12-24T10:00:00.000Z",checkedAt:"2026-12-25T10:00:00.000Z",appealGround:"N_PLUS_RULE"});
 assert.deepEqual(r.evidenceRequired,["TVET-college-completed-and-signed-propensity-form"]);
});
test("few remaining TVET subjects is not applied to university students",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"CONTINUING_UNIVERSITY",outcomeReceivedAt:"2026-12-24T10:00:00.000Z",checkedAt:"2026-12-25T10:00:00.000Z",appealGround:"FEW_TVET_SUBJECTS_LEFT"});
 assert.equal(r.route,"TVET_GROUND_REQUIRES_TVET_STUDENT");
});
