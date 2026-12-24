# Initial domain portfolio and reusable capability plan

This is a product inventory and implementation plan, not a claim that these services are connected or operational. All external access, eligibility, fees, deadlines, portal routes and permissions must be verified against current authoritative sources before use.

## Government and public services

| Domain pack | Example scope | Shared capabilities |
|---|---|---|
| Home Affairs | Smart ID, passports, birth/marriage/death records, amendments, visas and permits | Official service discovery, applicant authority, evidence checklist, appointment, preparation, approved submission, receipt/status |
| SASSA | SRD and social grants, status, reviews and appeals | Grant-route discovery, notice parsing, evidence preparation, official status/submission, deadline tracking |
| NSFAS and education funding | Applications, appeals, allowances and funding status | Eligibility input validation, evidence, application preparation, exact approval, official receipt/status |
| SARS | Personal/company tax, VAT/PAYE, tax compliance and customs | Tax-period discovery, document preparation, authorised filing route, receipt/status; regulated advice referred |
| CIPC | Company formation, annual returns, beneficial ownership, director changes | Entity verification, filing preparation, authorised submission, payment/receipt and status |
| Municipal services | Rates, utilities, indigent support, fines, permits, objections and service faults | Municipality/jurisdiction resolution, account-safe lookup, evidence, dispute/form preparation, payment only through approved rails |
| CCMA and labour | Conciliation/referral, unfair dismissal, wage and retrenchment disputes | Jurisdiction/deadline discovery, chronology/evidence, form preparation, filing proof and professional referral |
| Rental Housing Tribunals | Deposits, repairs, rent increases and eviction disputes | Province resolution, dispute intake, evidence pack, official filing route and case tracking |
| Transport authorities | Licensing, vehicle, traffic and public transport processes | Authority/service discovery, appointment, application preparation, official status and receipt |

## Tenders and supplier growth

- National/provincial/municipal tender discovery from lawful authoritative sources.
- Supplier Central Database readiness and supplier profile management.
- Tender/addendum version tracking and closing-date verification.
- Mandatory/returnable document matrix, eligibility checklist and disqualification-risk warnings based only on published criteria.
- Bid response workspace, BOQ/pricing schedules and evidence references.
- Supplier approvals and professional review where required.
- Submission only through the authorised tender channel with exact approval and verifiable receipt.

No automatic bid promises, fabricated experience, invented pricing or unverified tender feeds.

## Trades and built environment

- Plumbers, electricians, builders, painters, roofers, HVAC, solar, security, mechanics and general maintenance.
- Customer request scoping, location, urgency and site evidence.
- Quote, BOQ, quantities, labour/material calculations and VAT handling.
- Compliance/permit/inspection checks sourced from current authority and standards.
- Trade/provider credential and insurance verification where applicable.
- Work orders, milestones, dependencies, evidence, review and acceptance.
- Customer approval, payment handoff, completion proof and dispute handling.

The Core does not certify a trade, make safety-critical engineering decisions or replace a registered professional.

## Professional Work OS

One reusable workspace for professionals, teams and organisations:
- projects, work items, owners, deadlines, dependencies and acceptance criteria;
- evidence and deliverable register;
- permissions, organisation membership and separation of client workspaces;
- review requests and independent reviewer decisions;
- work queues, calendars and consent-based reminders;
- versioned changes, audit history and recovery;
- client communications and approved document sharing;
- external calendar/email integrations through the same approval/execution lifecycle.

Specialist templates define workstreams and review requirements. They do not create another task engine.

## Other domains

- Employment and learnerships.
- School, tertiary admission, bursaries and education lifecycle.
- Accommodation, rentals and property.
- Flights, hotels, car hire, buses and local transport.
- Food delivery, groceries, retail and product sourcing.
- Gmail, calendar, documents and personal productivity.
- Health-service discovery and practitioner-register verification, without diagnosis or treatment decisions.
- Legal service discovery, document preparation and verified professional referral, without unauthorised legal practice.
- Insurance and regulated financial-product referrals through authorised providers.

## Domain knowledge acceptance standard

Each new destination is designed independently from:
1. The user's product requirements and approved capability contracts.
2. Current authoritative government, regulator and provider documentation.
3. Direct provider access specifications and written permission where required.
4. Independently created test fixtures, adversarial cases and verified evidence.

For every proposed rule or integration, record its authoritative source, jurisdiction, last verification date, permission status, failure modes and readiness. Classify providers as CONFIGURED, VERIFIED, PREPARATION_ONLY, NOT_CONFIGURED, UNAVAILABLE or RETIRED. A URL, SDK, class or successful mock test is not proof of an operational integration.

Domain packs remain declarative. They may describe sources, input schemas, consent scopes, evidence requirements and provider readiness. They may not define their own task lifecycle, state machine, approval logic, interpreter, execution handler or provider-call orchestration.

## Build sequence

1. Complete and validate Core identity, ingress, task persistence, state transitions, consent, exact approval, idempotency, audit and recovery.
2. Establish encrypted Vault, event verification, WhatsApp transport and one complete text-based end-to-end task.
3. Prove one official public-service workflow through preparation, approval, permitted execution, receipt verification and recovery.
4. Prove tender discovery and a Professional Work OS work item using the same Core lifecycle.
5. Add trade quote/work-order capability and one commerce/booking provider.
6. Add remaining destinations incrementally using the same shared capabilities and lifecycle, based on user value, current source evidence, provider access and measurable readiness.

No production resource is connected or changed by this work. Production integration or cutover requires separate explicit approval.
