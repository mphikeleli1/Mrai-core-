export const PROFESSIONAL_WORK_CAPABILITIES = Object.freeze([
  { ref: "professional.work.discover", operation: "professional.work.discover", inputSchema: { type: "object", properties: { question: { type: "string" }, contextRef: { type: "string" } }, additionalProperties: false }, riskClasses: ["NON_EXECUTING_DISCOVERY"], actions: ["understand", "clarify", "locate"] },
  { ref: "professional.work.prepare", operation: "professional.work.prepare", inputSchema: { type: "object", properties: { workItemRef: { type: "string" }, deliverableType: { type: "string" }, evidenceRefs: { type: "array", items: { type: "string" } } }, additionalProperties: false }, riskClasses: ["PREPARATION_REQUIRES_REVIEW"], actions: ["prepare", "draft", "analyse"] },
  { ref: "professional.work.coordinate", operation: "professional.work.coordinate", inputSchema: { type: "object", properties: { projectRef: { type: "string" }, workItemRefs: { type: "array", items: { type: "string" } } }, additionalProperties: false }, riskClasses: ["WORK_COORDINATION"], actions: ["plan", "organise", "track-dependencies"] },
  { ref: "professional.work.review", operation: "professional.work.review", inputSchema: { type: "object", properties: { deliverableRef: { type: "string" }, reviewType: { type: "string" }, evidenceRefs: { type: "array", items: { type: "string" } } }, additionalProperties: false }, riskClasses: ["QUALITY_REVIEW_REQUIRED"], actions: ["check", "review", "record-findings"] },
  { ref: "professional.work.knowledge", operation: "professional.work.knowledge", inputSchema: { type: "object", properties: { query: { type: "string" }, sourceRefs: { type: "array", items: { type: "string" } } }, additionalProperties: false }, riskClasses: ["SOURCE_GROUNDED_RESEARCH"], actions: ["research", "compare-sources", "summarise"] },
  { ref: "professional.work.track", operation: "professional.work.track", inputSchema: { type: "object", properties: { projectRef: { type: "string" }, workItemRef: { type: "string" } }, additionalProperties: false }, riskClasses: ["READ_ONLY_STATUS"], actions: ["track", "report-progress", "surface-blockers"] }
,
  { ref: "professional.work.manage-record", operation: "professional.work.manage-record", inputSchema: { type: "object", properties: { recordType: { type: "string" }, recordRef: { type: "string" }, fields: { type: "object" }, evidenceRefs: { type: "array", items: { type: "string" } } }, additionalProperties: false }, riskClasses: ["OWNER_SCOPED_RECORD_CHANGE"], actions: ["create-record", "update-record", "link-evidence"] },
  { ref: "professional.work.manage-risk", operation: "professional.work.manage-risk", inputSchema: { type: "object", properties: { projectRef: { type: "string" }, riskRef: { type: "string" }, assessment: { type: "object" }, evidenceRefs: { type: "array", items: { type: "string" } } }, additionalProperties: false }, riskClasses: ["RISK_ASSESSMENT_REQUIRES_REVIEW"], actions: ["identify-risk", "assess-risk", "record-control"] },
  { ref: "professional.work.change-control", operation: "professional.work.change-control", inputSchema: { type: "object", properties: { workItemRef: { type: "string" }, changeDescription: { type: "string" }, impactRefs: { type: "array", items: { type: "string" } } }, additionalProperties: false }, riskClasses: ["CHANGE_CONTROL_REQUIRES_APPROVAL"], actions: ["propose-change", "assess-impact", "record-decision"] },
  { ref: "professional.work.handover", operation: "professional.work.handover", inputSchema: { type: "object", properties: { projectRef: { type: "string" }, recipientRef: { type: "string" }, workItemRefs: { type: "array", items: { type: "string" } }, evidenceRefs: { type: "array", items: { type: "string" } } }, additionalProperties: false }, riskClasses: ["HANDOVER_REQUIRES_OWNER_REVIEW"], actions: ["prepare-handover", "summarise-open-work", "record-acceptance"] }]);

export const PROFESSIONAL_WORK_DOMAIN_PACK = Object.freeze({
  id: "professional-work",
  description: "Adaptive professional operating system using shared Core work, evidence, review and lifecycle capabilities across professions and specialisations.",
  capabilityRefs: PROFESSIONAL_WORK_CAPABILITIES.map(capability => capability.ref),
  destinations: [{
    ref: "professional.workspace",
    name: "Professional work and projects",
    authority: "User-managed professional workspace",
    capabilityRef: "professional.work.discover",
    readiness: "PREPARATION_ONLY",
    aliases: ["professional work", "projects", "client work", "team work"],
    discoveryTerms: ["professional", "project", "deliverable", "work plan", "professional profile"]
  }],
  authoritativeSources: [],
  providerRefs: [],
  consentScopes: ["professional-profile:read", "professional-work:read", "professional-work:write", "professional-evidence:read"],
  evidenceSchemas: [
    { id: "professional-deliverable:v1", fields: ["type", "title", "version", "owner", "status", "sourceRefs", "evidenceRefs", "reviewState"] },
    { id: "professional-decision:v1", fields: ["decision", "rationale", "alternatives", "assumptions", "approver", "timestamp"] },
    { id: "professional-review:v1", fields: ["reviewer", "scope", "criteria", "findings", "disposition", "evidenceRefs"] }
  ],
  interpretationInstructions: [
    "Only propose a professional profile when the person explicitly states a profession and asks for help with their professional work or asks to establish a professional workspace. Never infer a profession from a job search, task, employer, document or subject matter. Include only facts explicitly stated or confirmed; do not invent standards, tools, qualifications or jurisdiction. A proposed profile is an untrusted draft only, not confirmed, consented to or saved."
  ],
  professionFamilies: [
    "government-public-services", "health-wellness", "property-real-estate", "employment-education",
    "business-management", "projects-operations", "finance-accounting-legal-insurance",
    "engineering-built-environment", "science-earth-science-technology", "teaching-research-media-creative",
    "construction-trades", "electrical-mechanical-automotive-home-services", "agriculture",
    "retail-transport-travel-logistics", "administration-back-office", "personal-family-lifestyle",
    "specialist-emerging-industries"
  ],
  workModel: [
    "professional-profile", "practice-areas", "clients-and-stakeholders", "projects-engagements", "work-packages", "work-items",
    "deliverables", "meetings", "decisions", "actions", "dependencies", "risks-issues",
    "knowledge-sources", "evidence", "quality-reviews", "approvals", "change-requests", "calendar-and-reminders", "time-and-capacity", "communications", "practice-performance", "handover"
  ],
  invariants: [
    "One shared Core task lifecycle; this pack owns no workflow, state machine, approval engine or execution handler.",
    "Profession and specialisation are open-ended profile data, not hardcoded job-title branches.",
    "Standards, regulations, calculations and technical claims require jurisdiction and traceable authoritative sources.",
    "AI drafts and analyses; qualified humans retain professional judgement, regulated acts and sign-off.",
    "No deliverable is marked approved or complete without required evidence and independent review where applicable.",
    "No external submission, communication, purchase or irreversible action without exact verified approval."
  ]
});

const ALLOWED_EXPERIENCE = new Set(["student", "graduate", "early-career", "experienced", "senior", "principal", "owner", "unknown"]);
const ALLOWED_WORK_MODES = new Set(["employee", "independent", "business-owner", "academic", "public-sector", "contractor", "other"]);

function text(value, max = 160) { return typeof value === "string" && value.trim().length > 0 && value.length <= max; }
function list(value, maxItems = 30) { return Array.isArray(value) && value.length <= maxItems && value.every(item => text(item, 160)); }

/** Validates a proposed professional profile; callers must still obtain consent and persist it encrypted. */
export function validateProfessionalProfile(profile) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) return { valid: false, code: "PROFILE_INVALID" };
  if (!text(profile.profession, 120) || !text(profile.specialisation, 160)) return { valid: false, code: "PROFESSION_AND_SPECIALISATION_REQUIRED" };
  if (!list(profile.practiceAreas) || !list(profile.responsibilities) || !list(profile.tools) || !list(profile.standards)) return { valid: false, code: "PROFILE_LIST_INVALID" };
  if (!ALLOWED_EXPERIENCE.has(profile.experienceLevel) || !ALLOWED_WORK_MODES.has(profile.workMode)) return { valid: false, code: "PROFILE_CONTEXT_INVALID" };
  if (profile.jurisdiction !== null && profile.jurisdiction !== undefined && !text(profile.jurisdiction, 120)) return { valid: false, code: "PROFILE_JURISDICTION_INVALID" };
  if (profile.confirmed !== true) return { valid: false, code: "PROFILE_REQUIRES_USER_CONFIRMATION" };
  return { valid: true, value: Object.freeze({
    profession: profile.profession.trim(), specialisation: profile.specialisation.trim(),
    practiceAreas: Object.freeze(profile.practiceAreas.map(v => v.trim())),
    responsibilities: Object.freeze(profile.responsibilities.map(v => v.trim())),
    tools: Object.freeze(profile.tools.map(v => v.trim())),
    standards: Object.freeze(profile.standards.map(v => v.trim())),
    experienceLevel: profile.experienceLevel, workMode: profile.workMode,
    jurisdiction: profile.jurisdiction?.trim() ?? null, confirmed: true
  }) };
}


/**
 * Validates an AI-discovered profile as an untrusted draft.
 * This never marks the profile confirmed, grants consent or persists it.
 */
export function validateProfessionalProfileProposal(profile) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
    return { valid: false, code: "PROFILE_PROPOSAL_INVALID" };
  }
  if (!text(profile.profession, 120)) {
    return { valid: false, code: "PROFILE_PROFESSION_NOT_EXPLICIT" };
  }
  const optionalText = (value, max) => value == null ? null : (text(value, max) ? value.trim() : false);
  const specialisation = optionalText(profile.specialisation, 160);
  const jurisdiction = optionalText(profile.jurisdiction, 120);
  if (specialisation === false || jurisdiction === false) return { valid: false, code: "PROFILE_PROPOSAL_FIELD_INVALID" };
  if (!list(profile.practiceAreas) || !list(profile.responsibilities) ||
      !list(profile.tools) || !list(profile.standards)) {
    return { valid: false, code: "PROFILE_PROPOSAL_LIST_INVALID" };
  }
  const experienceLevel = ALLOWED_EXPERIENCE.has(profile.experienceLevel) ? profile.experienceLevel : "unknown";
  const workMode = ALLOWED_WORK_MODES.has(profile.workMode) ? profile.workMode : "other";
  const value = Object.freeze({
    profession: profile.profession.trim(),
    specialisation,
    practiceAreas: Object.freeze(profile.practiceAreas.map(v => v.trim())),
    responsibilities: Object.freeze(profile.responsibilities.map(v => v.trim())),
    tools: Object.freeze(profile.tools.map(v => v.trim())),
    standards: Object.freeze(profile.standards.map(v => v.trim())),
    experienceLevel,
    workMode,
    jurisdiction,
    confirmed: false
  });
  const nextQuestion = !specialisation
    ? "What is your specialisation or main area of practice?"
    : value.practiceAreas.length === 0 && value.responsibilities.length === 0
      ? "Which areas of work or responsibilities do you handle most often?"
      : null;
  return { valid: true, value, nextQuestion };
}


/** Profession-neutral workspace blueprint; no records, consent or external effects are created. */
export const PROFESSIONAL_WORKSPACE_MODULES = Object.freeze([
  "overview-and-priorities", "projects-and-engagements", "work-packages-and-tasks",
  "deliverables-and-versioning", "calendar-and-meetings", "actions-and-dependencies",
  "decisions-and-assumptions", "risks-issues-and-controls", "knowledge-and-research",
  "documents-and-evidence", "quality-and-independent-review", "approvals-and-sign-off",
  "change-control", "stakeholders-and-communications", "time-and-capacity",
  "handover-and-continuity", "practice-and-performance"
]);
export const PROFESSIONAL_WORK_RECORD_TYPES = Object.freeze([
  "project", "engagement", "client", "work-package", "work-item", "deliverable", "meeting",
  "action", "dependency", "decision", "assumption", "risk", "issue", "control",
  "knowledge-source", "evidence", "review", "approval", "change-request", "handover", "time-entry", "capacity-plan", "communication", "practice-report"
]);
export const PROFESSIONAL_WORK_GUARDRAILS = Object.freeze([
  "Specialist claims, standards, regulations and calculations require traceable sources and applicable jurisdiction.",
  "AI-generated analysis and drafts remain proposals until reviewed by the responsible professional.",
  "Regulated work and professional sign-off remain with appropriately qualified and authorised humans.",
  "Material changes preserve prior versions, rationale, author, timestamp and linked evidence.",
  "Completion requires explicit acceptance criteria and evidence; approval is never inferred from a generic affirmative reply.",
  "External communication, submission, purchase or irreversible action requires exact Core approval."
]);
/** Open-ended profession and specialisation are context, never workflow branches. */
export function buildProfessionalWorkspaceBlueprint(profile) {
  const checked = validateProfessionalProfile(profile);
  if (!checked.valid) return checked;
  const p = checked.value;
  return {
    valid: true,
    value: Object.freeze({
      schema: "professional-workspace-blueprint:v1",
      ownerProfile: Object.freeze({ profession: p.profession, specialisation: p.specialisation, experienceLevel: p.experienceLevel, workMode: p.workMode, jurisdiction: p.jurisdiction }),
      modules: PROFESSIONAL_WORKSPACE_MODULES,
      practiceFocus: Object.freeze([...new Set([...p.practiceAreas, ...p.responsibilities])]),
      configuredTools: p.tools,
      declaredStandards: p.standards,
      recordTypes: PROFESSIONAL_WORK_RECORD_TYPES,
      capabilityRefs: Object.freeze(PROFESSIONAL_WORK_CAPABILITIES.map(capability => capability.ref)),
      guardrails: PROFESSIONAL_WORK_GUARDRAILS,
      requiresUserReview: true, createsRecords: false, grantsConsent: false, executionEnabled: false
    })
  };
}
