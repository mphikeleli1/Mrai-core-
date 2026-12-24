export const CORE_INTAKE_CAPABILITY_REF = "core.request.intake";

export function createDefaultCapabilityCatalogue(createCapabilityRegistry) {
  if (typeof createCapabilityRegistry !== "function") throw new TypeError("Capability registry factory is required");
  return createCapabilityRegistry({
    capabilities: [{
      ref: CORE_INTAKE_CAPABILITY_REF,
      operation: "request.intake",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      riskClasses: ["NON_EXECUTING_INTAKE"],
      actions: ["interpret", "clarify"]
    }],
    domainPacks: [{
      id: "core-intake",
      description: "Shared intake for every request before domain capability resolution.",
      capabilityRefs: [CORE_INTAKE_CAPABILITY_REF],
      authoritativeSources: [],
      providerRefs: [],
      consentScopes: [],
      evidenceSchemas: []
    }]
  });
}
