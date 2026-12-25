/**
 * NSFAS student-funding support rules.
 *
 * This module is deliberately preparation-only: it classifies the next safe
 * step from a student's verified portal status and current official guidance.
 * It never logs in, submits an appeal, changes a funding record or guarantees
 * an outcome. Official rules must be refreshed and reviewed before use.
 */
export const NSFAS_CAPABILITY_REF = "nsfas.student-funding-support";

export const NSFAS_CAPABILITY = Object.freeze({
  ref: NSFAS_CAPABILITY_REF,
  operation: "nsfas.student-funding-support",
  inputSchema: {
    type: "object",
    properties: {
      operation: { type: "string", enum: ["assess-funding-interruption", "prepare-appeal", "track-appeal"] },
      academicYear: { type: "integer" },
      studentCategory: { type: "string", enum: ["NEW_APPLICANT", "CONTINUING_UNIVERSITY", "CONTINUING_TVET", "UNKNOWN"] },
      portalStatus: { type: "string" },
      rejectionReason: { type: "string" }
    },
    required: ["operation"],
    additionalProperties: true
  },
  riskClasses: ["EDUCATION_FUNDING", "PERSONAL_DOCUMENTS", "EXTERNAL_SUBMISSION"],
  actions: ["assess-funding-status", "identify-correct-route", "prepare-appeal-draft", "check-supporting-evidence", "track-appeal"]
});

export const NSFAS_DOMAIN_PACK = Object.freeze({
  id: "nsfas-student-support",
  description: "Student funding status, appeal preparation and follow-through using current official NSFAS rules.",
  capabilityRefs: [NSFAS_CAPABILITY_REF],
  interpretationInstructions: [
    "For this destination, extract only facts the student explicitly provides, using these entity types: nsfas_student_category, nsfas_academic_year, nsfas_portal_status, nsfas_rejection_reason, nsfas_outcome_received_date, nsfas_appeal_option_visible, nsfas_appeal_ground. Preserve previously confirmed entities from the active task when the student answers a follow-up; update a field only when the student clearly corrects it. Do not treat the words funding stopped alone as an exact portal status.",
    "Ask one short question at a time, in this order when missing: student category (new applicant or continuing university/TVET), academic funding year, exact myNSFAS status, reason, date outcome received, whether the portal currently shows an appeal option, then circumstances that may match an official appeal ground. After separate permission to prepare an appeal, collect nsfas_student_statement and nsfas_requested_outcome from the student's own words, one at a time. Never invent either. Never state a deadline or eligibility from incomplete facts. Do not ask for passwords, ID numbers or bank details in chat.",
    "For an existing appeal draft, only when the student explicitly says they submitted it, extract nsfas_submission_status=SUBMITTED and stated nsfas_submission_date, nsfas_submission_channel and nsfas_receipt_reference. Ask for missing details one at a time; never infer them. When tracking is requested, set nsfas_tracking_request=YES. Extract nsfas_outcome_decision only when the student explicitly reports it, plus dates and references only when stated. Treat every outcome as student-reported, not independently verified. Never claim to submit an appeal or contact NSFAS."
  ],
  authoritativeSources: [
    { id: "nsfas-appeals", authority: "National Student Financial Aid Scheme", url: "https://www.nsfas.org.za/content/appeals.html" },
    { id: "nsfas-2027-outcomes", authority: "South African Government News Agency reporting NSFAS statements", url: "https://www.sanews.gov.za/node/86483" }
  ],
  providerRefs: [],
  consentScopes: ["nsfas:case:read", "nsfas:case:write", "nsfas:documents:read", "nsfas:appeal:prepare"],
  evidenceSchemas: ["nsfas-portal-status", "nsfas-outcome-notice", "nsfas-supporting-document", "nsfas-submission-receipt", "nsfas-appeal-outcome"],
  destinations: [{ref:"nsfas.student-funding",capabilityRef:NSFAS_CAPABILITY_REF,name:"Student financial aid",aliases:["NSFAS","student funding","bursary","student allowance"],discoveryTerms:["funding application","funding appeal","myNSFAS","university funding","TVET funding"],authority:"National Student Financial Aid Scheme",readiness:"PREPARATION_ONLY"}]
});

const KNOWN_STATUSES = new Set([
  "REJECTED", "CANCELLED", "APPLICATION_IN_PROGRESS", "MISSING_DOCUMENTS",
  "REGISTRATION_MISSING_OR_INCORRECT", "FUNDING_ELIGIBLE",
  "REGISTRATION_RECEIVED", "FUNDING_STOPPED", "UNKNOWN"
]);
const GROUNDS = new Set([
  "HOUSEHOLD_INCOME_DROPPED", "PARENT_OR_GUARDIAN_DIED", "CHILD_HEADED_HOUSEHOLD",
  "SASSA_GRANT_RECIPIENT", "COURT_DECLARED_INDEPENDENT", "ONE_PARENT_PAYS_AFTER_DIVORCE",
  "SERIOUS_ILLNESS", "GAVE_BIRTH_DURING_TERM", "DISABILITY_AFFECTED_STUDIES",
  "VIOLENT_CRIME", "N_PLUS_RULE", "FEW_TVET_SUBJECTS_LEFT", "INCORRECT_ACADEMIC_RESULTS",
  "OTHER"
]);
const validText = (v, max = 500) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
function validDate(v) { return typeof v === "string" && !Number.isNaN(Date.parse(v)); }
function addCalendarDays(iso, days) {
  const date = new Date(iso);
  date.setUTCHours(23,59,59,999);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString();
}
const EVIDENCE_BY_GROUND = Object.freeze({
  HOUSEHOLD_INCOME_DROPPED: ["latest-SARS-ITA34"],
  PARENT_OR_GUARDIAN_DIED: ["death-certificate"],
  CHILD_HEADED_HOUSEHOLD: ["NSFAS-vulnerable-child-form"],
  SASSA_GRANT_RECIPIENT: ["latest-SARS-ITA34"],
  COURT_DECLARED_INDEPENDENT: ["court-order-declaring-independence"],
  ONE_PARENT_PAYS_AFTER_DIVORCE: ["divorce-decree-showing-one-parent-responsibility"],
  N_PLUS_RULE: ["institution-completed-and-signed-propensity-form"],
  SERIOUS_ILLNESS: ["official-medical-evidence-covering-at-least-two-months"],
  GAVE_BIRTH_DURING_TERM: ["official-proof-of-childbirth"],
  DISABILITY_AFFECTED_STUDIES: ["official-disability-and-academic-impact-evidence"],
  VIOLENT_CRIME: ["official-crime-and-academic-impact-evidence"],
  FEW_TVET_SUBJECTS_LEFT: ["college-confirmation-and-propensity-evidence"],
  INCORRECT_ACADEMIC_RESULTS: ["official-institutional-academic-record"]
});
const NOT_APPEALABLE = new Set(["UNFUNDED_QUALIFICATION","N_PLUS_LIMIT_REACHED","GAP_YEAR_PREVIOUSLY_DECLINED","NSFAS_LOAN_DEFAULTER","REGISTRATION_RECORD_ERROR"]);
const CONTINUING_ONLY_GROUNDS = new Set(["SERIOUS_ILLNESS","GAVE_BIRTH_DURING_TERM","DISABILITY_AFFECTED_STUDIES","VIOLENT_CRIME","N_PLUS_RULE","FEW_TVET_SUBJECTS_LEFT","INCORRECT_ACADEMIC_RESULTS"]);


/**
 * Returns routing guidance only. appealButtonVisible must come from the
 * student's current myNSFAS portal; the service does not infer it.
 */
export function assessNsfasFundingCase(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { ok: false, code: "NSFAS_CASE_INVALID" };
  const status = typeof input.portalStatus === "string" ? input.portalStatus.trim().toUpperCase() : "UNKNOWN";
  if (!KNOWN_STATUSES.has(status)) return { ok: false, code: "NSFAS_STATUS_UNRECOGNISED" };

  if (status === "REGISTRATION_MISSING_OR_INCORRECT") {
    return { ok: true, route: "CONTACT_INSTITUTION_FINANCIAL_AID", appeal: "NOT_YET", sideEffects: false,
      explanation: "The institution must check or correct the registration information sent to NSFAS. Do this before treating it as an appeal." };
  }
  if (status === "APPLICATION_IN_PROGRESS" || status === "MISSING_DOCUMENTS") {
    return { ok: true, route: "COMPLETE_PORTAL_REQUEST_OR_WAIT_FOR_ASSESSMENT", appeal: "NOT_YET", sideEffects: false,
      explanation: "The application is not a confirmed appealable rejection. Check portal requests and their displayed deadlines." };
  }
  if (status === "CANCELLED") {
    return { ok: true, route: "CHECK_CANCELLATION_RULES_WITH_NSFAS", appeal: "NOT_CONFIRMED", sideEffects: false,
      explanation: "Cancelled applications are subject to separate rules; do not present this as an ordinary rejection appeal." };
  }
  if (status === "FUNDING_ELIGIBLE" || status === "REGISTRATION_RECEIVED") {
    return { ok: true, route: "CHECK_REGISTRATION_AND_FUNDING_CONFIRMATION", appeal: "NOT_INDICATED", sideEffects: false,
      explanation: "These statuses do not by themselves prove that funding has been stopped. Check the latest funding and registration notices." };
  }
  if (status === "FUNDING_STOPPED" || status === "UNKNOWN") {
    return { ok: true, route: "GET_EXACT_PORTAL_STATUS_AND_REASON", appeal: "UNDETERMINED", sideEffects: false,
      explanation: "A funding interruption alone is not enough to determine whether an appeal is available. Get the exact status, reason and notice date." };
  }

  const disqualifier = typeof input.disqualifier === "string" ? input.disqualifier.trim().toUpperCase() : null;
  if (disqualifier && NOT_APPEALABLE.has(disqualifier)) {
    return { ok: true, route: disqualifier === "REGISTRATION_RECORD_ERROR" ? "CONTACT_INSTITUTION_FINANCIAL_AID" : "APPEAL_NOT_AVAILABLE_UNDER_CURRENT_RULES",
      appeal: "NOT_AVAILABLE", disqualifier, sideEffects: false,
      explanation: "The current NSFAS guidance says this situation is not eligible for an ordinary appeal. Check the institution or NSFAS for the correct route." };
  }
  const category = input.studentCategory ?? "UNKNOWN";
  const academicYear = input.academicYear;
  const outcomeReceivedAt = input.outcomeReceivedAt;
  const ground = typeof input.appealGround === "string" ? input.appealGround.trim().toUpperCase() : null;
  const buttonVisible = input.appealButtonVisible === true;
  if (!buttonVisible) {
    return { ok: true, route: "VERIFY_APPEAL_BUTTON_OR_CONTACT_NSFAS", appeal: "NOT_CONFIRMED", sideEffects: false,
      explanation: "The portal must show that this rejection can be appealed. Do not assume every rejection is appealable." };
  }
  if (!validDate(outcomeReceivedAt)) {
    return { ok: true, route: "CONFIRM_OUTCOME_DATE", appeal: "POTENTIALLY_AVAILABLE", sideEffects: false,
      explanation: "The appeal deadline is counted from the date the outcome was received. Confirm the date on the notice." };
  }
  if (!ground || !GROUNDS.has(ground)) {
    return { ok: true, route: "IDENTIFY_EXACT_REJECTION_REASON_AND_GROUND", appeal: "POTENTIALLY_AVAILABLE", sideEffects: false,
      explanation: "Match the exact rejection reason to a recognised appeal ground before preparing the student's case." };
  }
  if (ground === "FEW_TVET_SUBJECTS_LEFT" && category !== "CONTINUING_TVET") {
    return { ok: true, route: "TVET_GROUND_REQUIRES_TVET_STUDENT", appeal: "NOT_CONFIRMED", sideEffects: false,
      explanation: "The remaining-subjects appeal ground is specifically for TVET students. Check the exact reason shown on myNSFAS." };
  }
  if (CONTINUING_ONLY_GROUNDS.has(ground) && !["CONTINUING_UNIVERSITY","CONTINUING_TVET"].includes(category)) {
    return { ok: true, route: "ACADEMIC_GROUND_NOT_APPLICABLE_TO_NEW_APPLICANT", appeal: "NOT_CONFIRMED", sideEffects: false,
      explanation: "This academic appeal ground is listed for continuing students. Check the exact rejection reason and available grounds on myNSFAS." };
  }
  if (ground === "OTHER") {
    return { ok: true, route: "CHECK_OFFICIAL_APPEAL_GROUNDS", appeal: "NOT_CONFIRMED", sideEffects: false,
      explanation: "The student's circumstances must match an appeal ground recognised by NSFAS." };
  }

  let windowDays = null;
  if (academicYear === 2027 && category === "NEW_APPLICANT") windowDays = 15;
  if (academicYear === 2027 && ["CONTINUING_UNIVERSITY","CONTINUING_TVET"].includes(category)) windowDays = 30;
  const evidenceRefs = Array.isArray(input.evidenceRefs) ? input.evidenceRefs.filter(v => validText(v, 300)) : [];
  const evidenceRequired = ground === "N_PLUS_RULE" && category === "CONTINUING_UNIVERSITY" ? ["university-completed-and-signed-propensity-form"] : ground === "N_PLUS_RULE" && category === "CONTINUING_TVET" ? ["TVET-college-completed-and-signed-propensity-form"] : EVIDENCE_BY_GROUND[ground] ?? ["official-document-matched-to-the-specific-appeal-ground"];
  const suppliedEvidenceTypes = Array.isArray(input.evidenceTypes) ? input.evidenceTypes.filter(v => validText(v, 120)) : [];
  const missingEvidence = evidenceRequired.filter(required => !suppliedEvidenceTypes.includes(required));
  if (windowDays === null) {
    return { ok: true, route: "VERIFY_APPLICABLE_YEAR_AND_STUDENT_CATEGORY_RULE", appeal: "POTENTIALLY_AVAILABLE",
      evidenceRequired, missingEvidence, evidenceComplete: missingEvidence.length === 0,
      evidenceProvidedCount: evidenceRefs.length, sideEffects: false,
      explanation: "The appeal can be prepared as a draft, but the deadline for this funding year and student category must be checked against the current official notice before submission." };
  }
  const deadlineAt = addCalendarDays(outcomeReceivedAt, windowDays);
  const now = validDate(input.checkedAt) ? new Date(input.checkedAt) : null;
  const deadlinePassed = now ? now.getTime() > Date.parse(deadlineAt) : null;
  return {
    ok: true,
    route: deadlinePassed === true ? "CONTACT_NSFAS_IMMEDIATELY_ABOUT_LATE_APPEAL" : "PREPARE_APPEAL_FOR_STUDENT_REVIEW",
    appeal: deadlinePassed === true ? "DEADLINE_MAY_HAVE_PASSED" : "PORTAL_APPEAL_INDICATED",
    deadline: { windowCalendarDays: windowDays, outcomeReceivedAt, deadlineAt, deadlinePassed },
    evidenceRequired,
    missingEvidence,
    evidenceComplete: missingEvidence.length === 0,
    evidenceProvidedCount: evidenceRefs.length,
    sideEffects: false
  };
}
