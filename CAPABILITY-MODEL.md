# Reusable capability model

The platform is not a collection of department-specific bots. A domain pack composes reusable Core capabilities with authoritative rules, required evidence, permissions and provider adapters.

## Shared capabilities

1. Discover — find authoritative services, opportunities, providers, programmes, tenders, slots or products.
2. Explain — present sourced requirements and constraints in plain language.
3. Collect — ask for the minimum missing information, with provenance and sensitivity labels.
4. Verify — validate identity/authority, evidence, eligibility inputs, dates, prices and source freshness.
5. Prepare — produce a user-reviewable application, filing, quote, document, booking or work deliverable without external side effects.
6. Review — capture user or authorised professional review against an immutable version.
7. Approve — issue exact, one-time approval bound to actor, task, action, target, payload hash, state version and expiry.
8. Execute — invoke a permitted provider operation through Core.
9. Verify outcome — retrieve authoritative provider evidence; distinguish confirmed, rejected and unknown.
10. Track — maintain deadlines, statuses, receipts, reminders and next steps with consent.
11. Reconcile — resolve uncertain external outcomes without blind retries.
12. Refer — route regulated or specialist decisions to verified, appropriately authorised professionals.

A capability is a reusable operation contract, not a journey engine. Core owns the lifecycle for every operation.

## Domain pack contract

Each domain pack is declarative and versioned. It may define:
- domain ID and user-facing description;
- capability references;
- authoritative source registry and freshness rules;
- jurisdiction and eligibility constraints;
- required information/evidence schema with sensitivity classification;
- consent scopes and actor authority requirements;
- risk classification and mandatory human/professional review;
- permitted provider adapter references and readiness state;
- preparation templates and plain-language explanations;
- action-specific approval requirements;
- tracking events and evidence requirements.

A domain pack cannot implement its own state machine, interpret free text, issue approvals, write task state, or call providers directly.

## First reusable capability families

### Public service and statutory workflows
- service discovery and jurisdiction resolution;
- requirements and deadline retrieval;
- application/form preparation;
- document checklist and evidence vault references;
- applicant/guardian/representative authority;
- appointment discovery and booking;
- submission through an authorised official route;
- receipt and case-status tracking;
- appeal/review preparation and referral.

### Opportunities and procurement
- source discovery and lawful feed ingestion;
- deduplication and freshness;
- eligibility/mandatory-returnable checklist;
- tender document extraction and version tracking;
- supplier profile/CSD readiness;
- bid response workspace and evidence register;
- deadline and clarification tracking;
- approval-bound submission through an authorised channel;
- submission receipt and addenda monitoring.

### Professional and trade work
- customer request intake and scope clarification;
- site/job evidence and measurements;
- quote/BOQ/material/labour calculations;
- standards, permit and compliance checklist sourced from authoritative rules;
- professional work item, dependencies and acceptance criteria;
- assignment and authorised review;
- deliverable/evidence register;
- customer approval and invoice/payment handoff;
- completion and dispute record.

### Commerce, travel and bookings
- live provider search and availability;
- quote comparison with source, timestamp and exclusions;
- customer/merchant/provider selection;
- exact all-inclusive preview;
- payment/booking approval;
- provider idempotency, confirmation and cancellation/refund;
- status tracking and reconciliation.

## Hard separation

Domain-specific facts and workflows belong in versioned packs and provider adapters. Shared security, persistence, approvals, execution, recovery and audit stay in Core. Never fork a shared capability to make one department work; extend the contract only when the new requirement is genuinely reusable.


## Compounding knowledge system

mrAI maintains a governed knowledge base, not just persistent records.

- Private lessons remain encrypted and owner-scoped by default.
- Sharing a lesson requires a separate, active permission and an explicit owner-confirmed contribution.
- Shared knowledge enters a pending-review state. It is not available as established knowledge until an independent reviewer verifies its source, accuracy, privacy clearance and freshness.
- Published entries carry provenance, publisher, jurisdiction, domain, observation date, freshness limit, confidence, reviewer and version.
- Expired entries are excluded from normal retrieval. Conflicts and corrections require versioned review; they never silently overwrite established knowledge.
- Completed work is evidence, not automatically general truth. A reusable lesson must be separated from private records and reviewed before sharing.
- Private records, client information, documents, personal data and trade secrets are never silently used to train or populate the shared knowledge base.

The knowledge service is a shared Core capability. Professional Work OS, Trades OS and Chief of Staff retrieve relevant verified knowledge through it; they do not create competing knowledge stores or separate learning engines.

## Specialist OS agents

Specialist agents are role-based workers over the existing OS records and shared knowledge service, not separate assistants or engines.

Professional Work OS roles:
- Project coordinator — dependencies, blockers, deadlines and ownership.
- Research — jurisdiction-scoped retrieval of independently verified shared knowledge.
- Quality — deliverables, acceptance criteria, evidence and independent-review gates.
- Risk — open risks, issues and delivery exposure.
- Reporting — evidence-linked practice and delivery summaries.

Trades OS roles:
- Customer intake — missing customer, site and scope information.
- Estimating — BOQ and quote preparation readiness.
- Scheduling — crew, timing, access and materials readiness.
- Procurement — material requirements from recorded BOQs.
- Invoicing — invoice gaps, balances and payment verification.
- Quality — inspections, completion evidence and customer acceptance.

The first implementation is deliberately read-only: agents inspect owner-scoped records, cite record/version references, and return findings and next steps. Research requires an explicit jurisdiction and only uses the shared knowledge service's verified results. Missing integrations or information must be reported as missing; an agent must not fabricate prices, suppliers, availability, dates, compliance rules or completion. Draft creation, external communication, scheduling, ordering, invoicing and other mutations remain behind existing Core permissions, exact approvals and execution controls. Every agent run is attributable to the owner and reports whether it had side effects.


### First working preparation abilities

The specialist-agent service now supports:
- Professional reporting: prepare an evidence-linked practice report and save it as a draft only after explicit owner confirmation.
- Professional coordination: prepare scoped work-item drafts with owners, acceptance criteria and dependencies; persist only after owner confirmation and shared workflow validation.
- Trade estimating: calculate quote previews deterministically; save owner-confirmed quotes as drafts for review, never issue them automatically.
- Trade BOQ: validate and prepare itemised quantities; save only after owner confirmation.
- Procurement: prepare a material request from a job-linked BOQ; supplier, live price and availability remain explicitly unknown until verified. Saving a request never places an order.
- Scheduling: prepare and save a proposed work order for an approved job; calendar availability and customer confirmation remain unchecked. Saving a proposal never books a slot or notifies anyone.
- Invoicing: prepare an invoice draft from an exact approved quote; it remains unissued and requires owner review and a separate issue approval.

These are preparation capabilities, not connected external execution. Calendar, supplier catalogue, purchase-order, customer messaging and accounting-provider integrations must be independently configured and verified before any agent can claim those operations are available. Every draft write passes through the existing owner-scoped encrypted record service and requires explicit owner confirmation. External actions remain under Core consent, exact approval, provider readiness and outcome verification.
