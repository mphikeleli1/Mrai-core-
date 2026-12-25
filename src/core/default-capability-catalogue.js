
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
    }, ...capabilities],
    domainPacks: [{
      id: "core-intake",
      description: "Shared intake for every request before domain capability resolution.",
      capabilityRefs: [CORE_INTAKE_CAPABILITY_REF],
      authoritativeSources: [],
      providerRefs: [],
      consentScopes: [],
      evidenceSchemas: []
    }, ...domainPacks]
  });
}
