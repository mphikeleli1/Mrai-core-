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
 assert.equal(r.deadline.deadlineAt,"2027-01-05T10:00:00.000Z");
 assert.equal(r.deadline.deadlinePassed,false);
});
test("continuing-student deadline is not guessed when the current official notice is not supplied",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"CONTINUING_UNIVERSITY",outcomeReceivedAt:"2026-12-24T10:00:00.000Z",checkedAt:"2026-12-25T10:00:00.000Z",appealGround:"INCORRECT_ACADEMIC_RESULTS"});
 assert.equal(r.deadline,undefined);
 assert.equal(r.route,"VERIFY_APPLICABLE_YEAR_AND_STUDENT_CATEGORY_RULE");
});
test("no portal appeal button means no appeal submission is represented as available",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:false});
 assert.equal(r.appeal,"NOT_CONFIRMED");
});
test("N+ appeals identify the institution propensity form as required evidence",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"CONTINUING_UNIVERSITY",outcomeReceivedAt:"2026-12-24T10:00:00.000Z",checkedAt:"2026-12-25T10:00:00.000Z",appealGround:"N_PLUS_RULE"});
 assert.deepEqual(r.evidenceRequired,["institution-completed-and-signed-propensity-form"]);
});
test("unknown student category does not produce an invented deadline",()=>{
 const r=assessNsfasFundingCase({portalStatus:"REJECTED",appealButtonVisible:true,academicYear:2027,studentCategory:"UNKNOWN",outcomeReceivedAt:"2026-12-24T10:00:00.000Z",appealGround:"SASSA_GRANT_RECIPIENT"});
 assert.equal(r.deadline,undefined);
 assert.equal(r.route,"VERIFY_APPLICABLE_YEAR_AND_STUDENT_CATEGORY_RULE");
});
