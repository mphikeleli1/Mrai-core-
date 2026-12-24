import test from "node:test";
import assert from "node:assert/strict";
import { createCapabilityRegistry } from "../src/core/capability-registry.js";
import { createDefaultCapabilityCatalogue, CORE_INTAKE_CAPABILITY_REF } from "../src/core/default-capability-catalogue.js";
import { PROFESSIONAL_WORK_DOMAIN_PACK, PROFESSIONAL_WORK_CAPABILITIES, validateProfessionalProfile, validateProfessionalProfileProposal, buildProfessionalWorkspaceBlueprint, PROFESSIONAL_WORKSPACE_MODULES } from "../src/core/professional-work-os.js";

test("professional work OS is registered on shared Core capabilities", () => {
  const registry = createDefaultCapabilityCatalogue(createCapabilityRegistry);
  assert.ok(registry.resolveCapability(CORE_INTAKE_CAPABILITY_REF));
  assert.equal(registry.resolveDomainPack("professional-work").id, "professional-work");
  assert.deepEqual(registry.capabilitiesForDomain("professional-work").map(x => x.ref), PROFESSIONAL_WORK_CAPABILITIES.map(x => x.ref));
  assert.equal(PROFESSIONAL_WORK_DOMAIN_PACK.professionFamilies.length, 17);
});

test("profile supports open-ended professions and confirmed specialisations", () => {
  const result = validateProfessionalProfile({
    profession: "Chemical engineer", specialisation: "Process engineering",
    practiceAreas: ["process design", "process safety"], responsibilities: ["mass balance"],
    tools: ["Aspen Plus"], standards: ["user-confirmed site standards"],
    experienceLevel: "experienced", workMode: "employee", jurisdiction: "South Africa", confirmed: true
  });
  assert.equal(result.valid, true);
  assert.equal(result.value.profession, "Chemical engineer");
});

test("profile refuses inferred or unconfirmed professional identity", () => {
  const result = validateProfessionalProfile({
    profession: "Chemical engineer", specialisation: "Process engineering",
    practiceAreas: [], responsibilities: [], tools: [], standards: [],
    experienceLevel: "unknown", workMode: "other", confirmed: false
  });
  assert.equal(result.valid, false);
  assert.equal(result.code, "PROFILE_REQUIRES_USER_CONFIRMATION");
});

test("profile rejects malformed lists and unsupported context", () => {
  const base = { profession: "Engineer", specialisation: "Process", practiceAreas: [], responsibilities: [], tools: [], standards: [], experienceLevel: "experienced", workMode: "employee", confirmed: true };
  assert.equal(validateProfessionalProfile({...base, tools: "Aspen"}).valid, false);
  assert.equal(validateProfessionalProfile({...base, experienceLevel: "expert-plus"}).valid, false);
});

test("professional OS pack declares no separate execution lifecycle", () => {
  assert.ok(PROFESSIONAL_WORK_DOMAIN_PACK.invariants.some(x => x.includes("One shared Core task lifecycle")));
  assert.ok(PROFESSIONAL_WORK_DOMAIN_PACK.workModel.includes("quality-reviews"));
  assert.ok(PROFESSIONAL_WORK_DOMAIN_PACK.workModel.includes("change-requests"));
});


test("AI-discovered professional profile remains an unconfirmed draft and asks for missing specialisation", () => {
  const result = validateProfessionalProfileProposal({
    profession: "Chemical engineer", specialisation: null,
    practiceAreas: [], responsibilities: [], tools: [], standards: [],
    experienceLevel: "unknown", workMode: "other", jurisdiction: null
  });
  assert.equal(result.valid, true);
  assert.equal(result.value.confirmed, false);
  assert.equal(result.nextQuestion, "What is your specialisation or main area of practice?");
});

test("professional profile proposal rejects a profession that was not explicitly identified", () => {
  const result = validateProfessionalProfileProposal({
    profession: "", specialisation: null,
    practiceAreas: [], responsibilities: [], tools: [], standards: []
  });
  assert.equal(result.valid, false);
  assert.equal(result.code, "PROFILE_PROFESSION_NOT_EXPLICIT");
});


test("universal workspace blueprint adapts to open-ended professions without job-title branches", () => {
  const profile = {
    profession: "Chemical engineer", specialisation: "Process engineering",
    practiceAreas: ["process design", "process safety"], responsibilities: ["mass and energy balances"],
    tools: ["user-declared simulator"], standards: ["user-declared site standard"],
    experienceLevel: "experienced", workMode: "employee", jurisdiction: "South Africa", confirmed: true
  };
  const result = buildProfessionalWorkspaceBlueprint(profile);
  assert.equal(result.valid, true);
  assert.equal(result.value.ownerProfile.profession, "Chemical engineer");
  assert.ok(result.value.modules.includes("projects-and-engagements"));
  assert.ok(result.value.modules.includes("quality-and-independent-review"));
  assert.ok(result.value.practiceFocus.includes("process safety"));
  assert.equal(result.value.executionEnabled, false);
  assert.equal(result.value.createsRecords, false);
});

test("the same universal workspace adapts to a profession not present in any family list", () => {
  const profile = {
    profession: "Forensic linguist", specialisation: "Authorship analysis",
    practiceAreas: ["case analysis", "expert reporting"], responsibilities: ["evidence review"],
    tools: ["corpus tools"], standards: ["court-appointed requirements"],
    experienceLevel: "senior", workMode: "independent", jurisdiction: "South Africa", confirmed: true
  };
  const result = buildProfessionalWorkspaceBlueprint(profile);
  assert.equal(result.valid, true);
  assert.equal(result.value.ownerProfile.profession, "Forensic linguist");
  assert.ok(result.value.practiceFocus.includes("authorship analysis") === false);
  assert.ok(result.value.practiceFocus.includes("expert reporting"));
  assert.deepEqual(result.value.modules, PROFESSIONAL_WORKSPACE_MODULES);
});

test("workspace blueprint cannot be built from an unconfirmed profile", () => {
  const result = buildProfessionalWorkspaceBlueprint({
    profession: "Engineer", specialisation: "Process", practiceAreas: [], responsibilities: [],
    tools: [], standards: [], experienceLevel: "unknown", workMode: "other", confirmed: false
  });
  assert.equal(result.valid, false);
  assert.equal(result.code, "PROFILE_REQUIRES_USER_CONFIRMATION");
});
