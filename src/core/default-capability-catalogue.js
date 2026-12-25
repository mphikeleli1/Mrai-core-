import { PROFESSIONAL_WORK_CAPABILITIES, PROFESSIONAL_WORK_DOMAIN_PACK } from "./professional-work-os.js";
import { TRADES_OS_CAPABILITIES, TRADES_OS_DOMAIN_PACK } from "./trades-os.js";
import { NSFAS_CAPABILITY, NSFAS_DOMAIN_PACK } from "./nsfas-student-support.js";
import { GOVERNMENT_SERVICE_CAPABILITY, SOUTH_AFRICAN_GOVERNMENT_DOMAIN_PACK } from "./government-services.js";


export const CORE_INTAKE_CAPABILITY_REF = "core.request.intake";

export function createDefaultCapabilityCatalogue(createCapabilityRegistry,{capabilities=[],domainPacks=[]}={}) {
  if (typeof createCapabilityRegistry !== "function") throw new TypeError("Capability registry factory is required");
  if(!Array.isArray(capabilities)||!Array.isArray(domainPacks))throw new TypeError("Rule-book capabilities and packs must be arrays");
  return createCapabilityRegistry({
    capabilities: [{
      ref: CORE_INTAKE_CAPABILITY_REF,
      operation: "request.intake",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      riskClasses: ["NON_EXECUTING_INTAKE"],
      actions: ["interpret", "clarify"]
    }, ...PROFESSIONAL_WORK_CAPABILITIES, ...TRADES_OS_CAPABILITIES, NSFAS_CAPABILITY, GOVERNMENT_SERVICE_CAPABILITY, ...capabilities],
    domainPacks: [{
      id: "core-intake",
      description: "Shared intake for every request before domain capability resolution.",
      capabilityRefs: [CORE_INTAKE_CAPABILITY_REF],
      authoritativeSources: [],
      providerRefs: [],
      consentScopes: [],
      evidenceSchemas: []
    }, PROFESSIONAL_WORK_DOMAIN_PACK, TRADES_OS_DOMAIN_PACK, NSFAS_DOMAIN_PACK, SOUTH_AFRICAN_GOVERNMENT_DOMAIN_PACK, ...domainPacks]
  });
}
