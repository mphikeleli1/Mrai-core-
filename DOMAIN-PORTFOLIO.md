# Initial domain portfolio and reuse plan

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

## How to port old-repo knowledge

For each domain, use a four-stage extraction:

1. **Inventory** — list old docs, pure rules, provider adapters, tests, secrets/config assumptions, database dependencies and external side effects.
2. **Evidence audit** — classify each item as verified working, partially implemented, preparation-only, declaration-only, obsolete or unsafe. A class name or URL is not proof of a live integration.
3. **Contract translation** — move only stable domain knowledge into a domain pack; rewrite pure calculations/rules as isolated tested modules; rewrite provider API code behind new provider ports; discard old orchestration, routing, state and persistence assumptions.
4. **Proof** — add current source/permission checks, fixtures, adversarial tests, sandbox/live provider evidence, idempotency/reconciliation tests and truthful readiness status.

No wholesale directory copies. No old D1 migrations, session state, Worker config, deployment workflow, production resource identifiers or old execution engines.

## Build sequence

1. Finish and test Core identity, ingress, task persistence, state transitions, consent, exact approval, idempotency, audit and recovery.
2. Establish encrypted Vault, event verification, WhatsApp transport and one complete text-based end-to-end task.
3. Prove one official public-service workflow through preparation, approval, permitted execution, receipt verification and recovery.
4. Prove tender discovery and a Professional Work OS work item using the same Core lifecycle.
5. Add trade quote/work-order capability and one commerce/booking provider.
6. Port remaining domain packs and providers incrementally, based on user value, access permissions and measurable readiness.
7. Migrate existing user data only through separately approved, tested and reconciled migration. Production stays untouched until explicit cutover approval.
