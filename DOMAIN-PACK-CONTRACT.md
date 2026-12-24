# Domain pack and capability registry contract

The Core owns one task lifecycle. A destination is immutable configuration that composes shared capability references; it is not an engine.

## Capability definition

A capability declares a stable reference, operation name, input schema, risk classes and permitted action names. It describes what Core may consider after policy validation. It does not execute itself or own state.

## Domain pack definition

A pack contains:
- stable ID and user-facing description;
- references to registered shared capabilities;
- authoritative sources with authority identity and URL;
- provider references with explicit readiness;
- consent scopes and evidence schemas;
- jurisdiction and eligibility metadata.

Provider readiness is one of CONFIGURED, VERIFIED, PREPARATION_ONLY, NOT_CONFIGURED, UNAVAILABLE or RETIRED. A provider reference never implies that a live integration exists.

## Prohibited pack behavior

Packs are plain declarative data. They cannot define state machines, transitions, interpreters, workflow/approval engines, task mutation functions or provider execution callbacks. The registry rejects unknown capability references and invalid readiness labels.

## Scope of this implementation

`src/core/capability-registry.js` validates and freezes metadata and resolves references. It does not yet load untrusted remote packs, evaluate eligibility rules, validate arbitrary JSON Schema payloads, or call providers. Those remain Core-owned, separately testable responsibilities.
