# Professional Work OS and Trades OS — Preservation Baseline

Status: recovered product requirements and current-repository gap assessment.
Baseline revision: mrai-rebuild-clean-20261224 at 7fa8ca40e92161555b8b58a3928e7e4d1c34e4b0.
Purpose: prevent product capability loss while implementing both product layers on the single shared mrAI Core.

This document records requirements recovered from prior user conversations and the current new-repository product documents/source. It is not a claim that the listed functionality is implemented. Unknown historical details must remain marked unknown rather than invented.

## 1. Non-negotiable product architecture

- Professional Work OS and Trades OS are two distinct product layers with distinct user experiences, records, domain rules and workflows.
- They share one mrAI Core for identity, consent, memory, task lifecycle, permissions, approvals, deterministic execution, audit, evidence, idempotency and recovery.
- Rule Books are declarative domain rules, requirements, checklists, source references and evidence schemas. They are not independent engines.
- Reusable capabilities are invoked through Core. Neither OS may create a parallel task manager, approval engine, execution engine, interpreter or recovery state machine.
- The AI Front Door discovers intent, interprets context and asks clarifying questions. It may prepare an untrusted proposal. Core validates and controls all state changes and external effects.
- Text, voice, images and documents are modalities into the same Core.
- User-confirmed context is required before creating or changing a professional workspace or business record. No silent changes to scope, ownership, records or authority.
- Drafts and analysis are not professional approval. Qualified and authorised humans retain professional judgement, regulated acts, certification and sign-off.
- External communication, document sharing, submission, purchase, payment or other irreversible action requires exact, scoped, one-time Core approval.
- All material records require owner scoping, version history, provenance, auditability and evidence links where relevant.
- No production resources, databases, migrations, deployment or cutover are authorised by this preservation work.

## 2. Professional Work OS — preserved requirements

### 2.1 Purpose and adaptability

A deep, adaptive operating environment for professionals, teams and organisations across professions and specialisations. It must not be a shallow job-title template catalogue. Profession and specialisation are open-ended context; user-confirmed practice areas, responsibilities, jurisdiction, tools, standards, experience and work mode shape the workspace.

The recovered product discussions explicitly required broad coverage across the main professions. The current code lists 17 broad profession/domain families, but these are not a recovered exact list of the 14 professions previously mentioned. The exact names of that historical 14-profession list are not presently recoverable; do not invent or silently substitute a list.

### 2.2 Professional identity and practice context

- Professional identity, profession and specialisation.
- Practice areas, responsibilities and scope of work.
- Experience/seniority and work mode (employee, independent, business owner, academic, public sector, contractor or other).
- Jurisdiction and applicable standards/regulatory context.
- User-declared tools, systems and working methods.
- Practice/organisation membership, roles, permissions and client/workspace separation.
- Explicit confirmation of profile and context; review before any adaptation is saved or used.

### 2.3 Core workspace registers

- Overview, objectives and priorities.
- Projects and client engagements.
- Clients and stakeholder records.
- Work packages, work items and task ownership.
- Work queues, assignments and workload/capacity.
- Deadlines, milestones, calendars and meetings.
- Actions, dependencies, blockers and commitments.
- Decisions, rationale, alternatives and assumptions.
- Risks, issues, controls and mitigations.
- Knowledge, research, authoritative sources and source freshness.
- Documents, deliverables, specifications and evidence register.
- Deliverable versioning and change history.
- Quality plans, review requests, findings and dispositions.
- Independent reviewers, reviewer permissions and review records.
- Approvals and human sign-off.
- Change requests, impact assessments and controlled decisions.
- Handover, continuity, open work and acceptance.
- Time/capacity and practice operations.
- Briefs, dashboards, progress reporting and practice performance.
- Consent-controlled reminders and follow-ups.
- Client communications and approved document sharing.
- External calendar/email integrations through the same Core approval/execution lifecycle.

### 2.4 Required work behaviours

- Define scope, owner, assumptions and acceptance criteria before preparation.
- Link technical and regulated claims to traceable sources, jurisdiction and evidence.
- Keep drafts distinct from reviewed and approved deliverables.
- Preserve versions, author, timestamps, rationale and linked evidence for material changes.
- Require independent review where the work or policy requires it; prevent self-approval where independence is required.
- Do not mark work complete merely because a draft exists. Completion must satisfy explicit acceptance criteria and required evidence/review.
- Track blockers, dependencies, deadlines, decisions and outstanding actions.
- Provide daily prioritisation, per-deliverable quality checks and periodic practice/project reviews.
- Obtain explicit owner confirmation before changing professional context, scope, records or workspace configuration.
- Keep regulated professional judgement and sign-off with qualified, authorised humans.

### 2.5 Profession-specific adaptation examples

Chemical engineering was supplied as an example, not the limit of the product. Potential practice context included process design/simulation, mass and energy balances, thermodynamics and reactions, separations, equipment sizing and process control. These are examples to discover and confirm with the professional, not claims that the system currently performs or validates engineering calculations.

Unknown professions and specialisations must be discoverable through the same open-ended profile and workspace model. Do not build hardcoded job-title workflow branches.

## 3. Trades OS — preserved requirements

### 3.1 Purpose and users

A distinct operating environment for tradespeople and trade businesses, including plumbers, electricians, builders, painters, roofers, HVAC, solar, security, mechanics and general maintenance. The OS must support the actual job and business lifecycle, not just generic professional project tracking.

### 3.2 Trade/business profile

- Trade identity and specialisation.
- Business profile and contact details.
- VAT/tax registration details and applicable VAT treatment.
- Business credentials, licences, insurance and qualifications where relevant.
- Staff/team and role permissions where applicable.
- Service area, job locations and operating availability.

### 3.3 Customers, enquiries and jobs

- Customer/contact records.
- Customer request intake and scope clarification.
- Job/site address and location.
- Urgency, scheduling and site visit information.
- Site photos, measurements, drawings, customer-provided documents and other evidence.
- Scope of work, inclusions, exclusions, assumptions and customer requirements.
- Work orders, job status, milestones, dependencies and assignments.
- Customer approvals and variations.
- Completion evidence, inspection/review, customer acceptance and disputes.

### 3.4 Estimating, BOQ and quotations

- Itemised materials, labour, quantities, units and rates.
- Bill of Quantities (BOQ).
- Material take-offs and specifications.
- Labour estimates and time assumptions.
- Equipment, subcontractor and other job cost components where applicable.
- Markups, overheads, margins, discounts and VAT handling as explicit, reviewable inputs.
- Quote calculations with visible line items and totals.
- Quote drafts, versions, notes, exclusions, assumptions and validity periods.
- Customer review and exact approval of the specific quote/version.
- Variations/change orders with impact on price, scope and schedule.
- No invented supplier prices, material availability, standards or compliance requirements; source and timestamp external price information.

### 3.5 Invoices, receivables and payment records

- Controlled quote and invoice numbering.
- Invoice creation linked to the relevant customer, job and accepted quote/work.
- Invoice dates, due dates, line items, tax treatment, totals and status.
- Customer account history and outstanding invoice tracking.
- Part-payments, balances and payment follow-up.
- Payment handoff through authorised rails where available.
- Explicit distinction between owner/customer-reported payment and independently bank/provider-verified payment.
- Never label a payment as bank-verified without authoritative verification evidence.
- Reconcile uncertain payment outcomes before retrying or changing balances.

### 3.6 Compliance, quality and completion

- Compliance, permits, inspection and safety checklists sourced from applicable authorities and standards.
- Trade/provider credential and insurance verification where applicable.
- Evidence-backed work milestones and quality checks.
- Customer approval, completion proof and dispute record.
- The OS must not certify a trade, make safety-critical engineering decisions or replace a registered/qualified professional.

## 4. Shared Core services required by both OS layers

Both product layers reuse the same:
- Verified identity, account ownership, organisation membership and role permissions.
- Scoped, revocable consent checked at point of use.
- Encrypted Vault for documents and sensitive evidence, with owner-bound access.
- Shared task lifecycle and versioned records.
- Exact approval bound to actor, identity, task, action, target, immutable payload hash, version, expiry and nonce.
- Deterministic execution, provider readiness checks and provider adapters.
- Idempotency, authoritative outcome verification, UNKNOWN reconciliation and recovery.
- Audit history, evidence provenance, timestamps and version history.
- User-controlled memory and explicit confirmation of context changes.
- WhatsApp/text/voice/document interfaces into the same Core.

## 5. Current new-repository implementation assessment at baseline

Assessment is based only on the new repository branch and files inspected for this baseline.

### Professional Work OS

**Present after the preservation restoration tranche**
- `src/core/professional-work-os.js`: open-ended profession/specialisation profile validation; 17 broad profession families; 17 shared workspace modules; expanded record-type inventory; 10 capability contracts; guardrails and a non-executing adaptive blueprint.
- `src/core/professional-work-service.js`: consent-gated encrypted profile save/read and workspace assembly; it now reads persisted work registers through the shared record service rather than always returning placeholder empty arrays.
- `src/core/encrypted-work-record-service.js` plus `src/infrastructure/d1-work-record-repository.js`: shared encrypted, owner-scoped, consent-gated, versioned record storage and listing for both OS layers.
- `work_records` in `schema/core.sql`: shared D1 table with owner/domain/type/record key, encrypted payload, hash and version.
- `src/core/green-api-composition.js`: composes the shared record service and exposes it to both Professional Work OS and Trades OS.
- Tests now cover professional register assembly, encryption, consent, owner/domain isolation and version conflicts.

**Still partial / not yet proven operational**
- Professional register types are persistable encrypted records, but full record-specific validation, relationships, workflow transitions, independent reviewer permissions, anti-self-approval, approvals, calendar scheduling, reminders, communications, dashboards and practice-performance automation remain to be implemented.
- Workstreams and shared routines are still descriptive plans, not scheduled work operations.
- Organisation membership and multi-user client/workspace access controls are not implemented by the owner-only record repository.
- Specialist standards/source verification and profession-specific calculations/tools are not implemented merely by declaring profile fields.

### Trades OS

**Present after the preservation restoration tranche**
- `src/core/trades-os.js`: distinct Trades OS domain pack, 10 declarative capability contracts, trade-specific record inventory, deterministic quote arithmetic and explicit owner-reported versus provider/bank-verified payment validation.
- `src/core/trades-work-service.js`: composed Trades OS service for quote preparation and encrypted DRAFT quote persistence, preserving customer/job references, assumptions, exclusions, validity and owner-review/customer-approval status; payment records are persisted with their evidence classification.
- Trades OS is registered in `src/core/default-capability-catalogue.js` alongside Professional Work OS, using the same capability registry.
- Trades records use the shared encrypted, owner-scoped D1 record repository and shared Core composition.
- Tests cover integer-cent quote calculations, half-up rounding, overflow rejection, payment evidence, quote draft persistence and shared record isolation.

**Still missing / not yet proven operational**
- Full trade/business profile, customer, site, job, work-order, BOQ/take-off, variation, invoice, compliance, inspection, completion and dispute workflows are not yet implemented end-to-end.
- Invoice numbering/sequence control, invoice lifecycle, receivables, part-payment allocation, bank/provider reconciliation and payment adapters remain outstanding.
- Supplier-price sourcing, VAT/jurisdiction rule sourcing, permit/standards verification and trade credential verification remain outstanding.
- No provider is configured or verified for Trades OS. Domain-pack registration and local calculations do not constitute live integration.

## 6. Preservation and implementation acceptance gates

Do not mark either OS complete until its own relevant gates pass.

### Professional Work OS gates
1. Confirmed profile and practice context are encrypted, versioned, owner-scoped and consent-controlled.
2. Projects, clients/engagements, work packages, work items, deliverables, evidence, decisions, meetings, actions, dependencies, risks/issues/controls, reviews, approvals, change requests and handovers have real validated persistence and owner/organisation boundaries.
3. Record changes use version checks, audit events and evidence provenance.
4. Deliverable versions, review requests, independent reviewer permissions and anti-self-approval rules are enforced by Core.
5. Work queues, deadlines, calendars, reminders and dashboards derive from persisted records and respect consent.
6. External communication and sharing require exact approval and produce verifiable evidence.
7. Open-ended professions adapt through confirmed context and declarative rules without hardcoded job-title engines.
8. Tests cover isolation, consent revocation, version conflicts, evidence integrity, reviewer conflicts, audit, recovery and adversarial cases.

### Trades OS gates
1. Trade/business profile, customers, sites/jobs and permissions have validated, owner-scoped persistence.
2. BOQ and material take-off lines preserve quantity, unit, rate, source and calculation basis.
3. Labour, overhead, markup, margin, discount and VAT calculations are explicit, deterministic, testable and jurisdiction-aware.
4. Quotes are versioned, itemised, reproducible and tied to exact customer approval.
5. Variations preserve the original scope/quote and require the appropriate approval.
6. Invoices have controlled numbering, correct linkage, tax treatment, due dates and auditable status.
7. Reported payments and independently verified payments are different states with different evidence requirements.
8. Work orders, milestones, compliance checks, completion evidence, acceptance and disputes use the shared Core lifecycle.
9. Tests cover rounding, VAT, partial payments, duplicate events, changed quotes, stale approvals, unknown payment outcomes, owner isolation and recovery.

### Shared architecture gates
- No separate OS-owned task lifecycle, approval logic, execution engine, AI interpreter or recovery engine.
- Domain-specific records and policies remain separate where their semantics differ; shared Core security/lifecycle is reused.
- Every external fact (prices, standards, permits, tax treatment, regulations, availability) has source, jurisdiction and freshness metadata.
- Provider readiness is explicit: CONFIGURED, VERIFIED, PREPARATION_ONLY, NOT_CONFIGURED, UNAVAILABLE or RETIRED. A URL, adapter class or mock test is not proof of operational readiness.
- No production deployment, migration, resource access or cutover without separate explicit approval.

## 7. Known recovery limits

This baseline preserves the requirements that were recoverable from prior conversations and current new-repository product documentation. It does not claim to reproduce every historical conversation verbatim. In particular, the exact names of the previously discussed 14 professions were not recovered. Keep that as an explicit discovery item; do not fabricate the list.

## 8. Change-control rule for future work

Before adding, replacing or simplifying any Professional Work OS or Trades OS capability:
1. Map it to a requirement in this baseline or document a newly approved requirement.
2. Identify the user-facing workflow and records affected.
3. Identify the shared Core services reused.
4. State what is implemented versus only declared/planned.
5. Add tests for the behaviour and relevant safety/permission boundaries.
6. Update this baseline and its implementation status in the same change.
7. Never remove an existing requirement silently.


## 9. Restoration work delivered after the initial baseline

The following implementation tranche has been added to the new repository after the baseline was first committed:

- Shared encrypted work-record service and D1 repository, with consent checks, owner/domain isolation, payload sealing, event-bound purpose, version compare-and-set and owner-scoped listing.
- D1 schema table for shared Professional Work OS and Trades OS records.
- Professional Work OS workspace assembly now reads saved projects, work items, deliverables, evidence and review records from encrypted persistence.
- Trades OS has a registered domain pack and capability contracts, deterministic integer-minor-unit quote calculation using BigInt intermediate arithmetic, draft quote persistence, and payment-state validation that does not confuse owner reports with verified payments.
- Tests added for D1 record repository scoping/CAS, schema constraints, default registry composition, persisted professional registers, quote calculation, payment evidence and trade quote preparation.

This is a genuine implementation increment, not completion of either OS. Remaining gates above continue to apply. No production database, migration, deployment or cutover was performed.
