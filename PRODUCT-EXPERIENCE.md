# mrAI User Experience Contract

## Product promise

The person should be able to tell mrAI what they need in ordinary language. They should not need to know the responsible department, provider, process name, legal terminology, required form, or internal capability.

mrAI does the coordination and explains only what the person needs to know to make the next safe decision.

The experience should feel like one competent assistant, not a collection of bots or service menus.

## User-facing invariants

- One conversation door for every supported request.
- Natural language is the normal input; no department menu, command syntax, or jargon is required.
- Ask only for information that is genuinely missing and necessary for the next step.
- Reuse verified, current, consented information instead of asking the person repeatedly.
- Explain why sensitive information or a document is needed, in plain language.
- Never make the person understand internal routing, provider names, capability references, task states, or technical readiness labels.
- Be explicit when a service is not connected or cannot be completed. Offer the best safe preparation or official handoff without pretending the task was done.
- Show progress, meaningful next steps, and verified outcomes. Do not manufacture certainty, availability, eligibility, prices, deadlines, status, or receipts.
- Keep user-facing messages short, clear, respectful, and jargon-free.
- Ask for review and exact approval only when required. Never treat conversational agreement or a generic “yes” as authorisation for a consequential action.
- Support text and future voice/document/image interfaces through the same Core and the same task history.

## Invisible complexity

The platform resolves the destination, applicable rules, jurisdiction, authority, required evidence, consent, provider readiness, and permitted next action in the background.

The AI Front Door interprets the person's words, identifies uncertainty, and asks natural clarifying questions. Its output is an untrusted proposal.

The deterministic Core validates that proposal, selects the applicable versioned domain configuration, checks identity and authority, manages the single task lifecycle, enforces consent and exact approvals, and owns execution, evidence, audit, tracking, reconciliation, and recovery.

Domain operating systems provide useful workspaces and domain-specific records. Rule Books provide sourced requirements and constraints. Provider adapters connect to authorised external systems. None may create a separate interpreter, task lifecycle, approval mechanism, execution engine, or recovery process.

## Supported-service honesty

A service being listed, described, or prepared does not mean it is connected or executable. Every provider operation must have an explicit readiness state and verified operational evidence. User-facing language must translate these internal states into a clear explanation of what mrAI can do now and what remains outside its control.

## Delivery sequence

Build and verify the shared foundation first:
1. One inbound interpretation and clarification gate.
2. One deterministic request validator and capability resolver.
3. One task lifecycle integrated with inbound events and durable persistence.
4. Identity, consent, evidence, exact approvals, and user-controlled memory.
5. Provider execution, verified receipts, status tracking, and safe recovery.
6. Reusable domain packs and operating workspaces attached to that foundation.
7. Voice, documents, images, and other modalities through the same Core.
8. Food ordering and delivery last.

A domain is not considered implemented merely because it has a catalogue entry, prompt, guide, screen, adapter declaration, or passing unit test. Its complete user journey must be tested through the shared Core, with real provider readiness established separately.
