# South African government services — shared Core destination

Government services are a destination on the existing mrAI Core, not a second assistant, task manager, identity system, approval engine or workflow engine.

## Full journey contract

1. Interpret the person's natural-language request and ask only for missing details.
2. Identify the responsible authority, jurisdiction, service and current official requirements.
3. Create or continue the person's existing task; preserve history and evidence.
4. Collect the minimum necessary information and evidence, with provenance and sensitivity.
5. Prepare forms and submissions for the person's review.
6. Where permitted, open the exact official portal in an isolated Browser Run session.
7. Hand the live session to the person for credentials, OTP, CAPTCHA, biometrics or other human-only checks. Do not collect passwords or OTPs in WhatsApp.
8. Resume the same task, re-check identity, consent, task version and exact approval before consequential actions.
9. Verify the portal result and record an official receipt, or clearly report that the result is unknown.
10. Track status, missing evidence, corrections, appeals, renewals and deadlines with continuing consent.

Core owns tasks, permissions, evidence, approvals, execution, audit and recovery. Destination metadata supplies authority, official sources, requirements and provider readiness only.

## Service-to-authority discovery

The initial catalogue maps social assistance to SASSA; identity and civil registration plus immigration and citizenship to Home Affairs; tax services to SARS; and student financial aid to NSFAS. These are broad service-family mappings to official entry points, not a complete list of programme rules or a guarantee that every service can be completed online. The AI interpreter may select only a registered service reference when the request clearly matches. Ambiguous or unlisted services remain unresolved and require clarification or further authoritative research; no authority is guessed. All entries remain preparation-only.

## Browser Run provider

The shared adapter opens only a portal already present in the trusted catalogue. It uses HTTPS, exact hostname allowlists and Browser Run session guardrails; rejects redirects outside the exact host; creates a fresh session for each handoff; and returns a short-lived Live View URL. It does not fill forms, submit, pay, collect credentials or bypass CAPTCHA/MFA.

A Live View URL is a bearer credential. It must be delivered only to the task owner through a trusted channel, encrypted at rest if persisted, never logged, and expired/revoked when handoff ends. The Browser Run handoff is persisted in a separate encrypted `government-portal-session` record under the narrow `government:portal:handoff` permission, not the broader government case-write permission. It is delivered through the normal WhatsApp outbox only after persistence succeeds. When the person later reports returning, the Core interpreter identifies that report, and the return service checks the same owner, identity, task version, saved portal handoff and still-active task-bound consent before recording it. A return is explicitly marked USER_REPORTED_RETURN; it is not evidence of submission, payment, acceptance or approval. The same task remains open for the person to explain what the official website showed. If the person reports a status or receipt, mrAI asks for separate `government:case:report` permission before saving it. That permission is cryptographically bound to the exact task version, identity and reported status/date/receipt/portal details; if any of those details change before the person approves, the old permission cannot save the changed report. The record is labelled USER_REPORTED and NOT_INDEPENDENTLY_VERIFIED. The bearer link is excluded from ordinary government case listings and cannot be read with general case-read permission. The return step does not yet verify portal state or retrieve an official receipt. Therefore this code is not launch-ready.

## Cloudflare setup prerequisite

The Worker binding must be named MRAI_BROWSER. The project must include @cloudflare/puppeteer and have Node.js compatibility enabled (or use a compatibility date that enables it). No Cloudflare resource, paid plan or production binding is created by this code change.

## Source provenance and freshness

Each source entry carries its authority, South African jurisdiction, official-source classification, verification status, last-checked timestamp and a maximum-age policy. The initial portal domains and service-directory links were checked against official government and agency websites on 25 December 2026, with their evidence URLs recorded. The national e-Services portal is linked from the official government online-services directory, and the contact directory lists national, provincial and local government structures. Browser handoff rejects missing, future-dated or older-than-30-day provenance metadata and performs a live HTTPS GET of the registered official source with redirects disabled before opening the browser. A failed response, redirect, or host mismatch blocks handoff. This checks that the recorded official source endpoint is currently reachable; it does not independently re-establish government ownership, inspect page content for changed service rules, or verify individual eligibility, forms, requirements or submission success. This confirms the listed domains as official entry points; it does not verify individual service eligibility, current forms, application requirements or submission success.

## Initial official portal catalogue

- South African Government online services: https://www.gov.za/services/online-services\n- South African Government e-Services: https://www.eservices.gov.za/\n- South African Government Contact Directory: https://www.gov.za/about-government/contact-directory
- SASSA Services Portal: https://services.sassa.gov.za/portal/r/sassa/sassa/home/
- My Home Affairs Online: https://myhomeaffairsonline.dha.gov.za/
- SARS: https://www.sars.gov.za/
- myNSFAS: https://my.nsfas.org.za/

These are starting destinations, not a claim that every service is automated. Each remains preparation-only until legal authority, portal terms, authentication path, action contract, evidence requirements and live tests are verified.

## Safety and truthfulness

- Consent does not itself create legal authority to act as a representative.
- Never bypass login, MFA/OTP, CAPTCHA, biometrics, portal access controls or terms.
- Prefer the person entering credentials and OTP directly into the official live portal.
- If attendance, original documents, a licensed professional or an authorised representative is required, explain and guide the person.
- Do not infer eligibility, deadlines, submission success or case status.
- Browser access is not proof of authority, successful submission or acceptance.
- Every consequential external action remains behind Core's exact, one-time approval and verified provider controls.
- Browser sessions and Live View links must be isolated per person and task. No shared cookies or sessions.
- An ambiguous browser operation is not success; preserve the task and require reconciliation or a fresh handoff.

## Implementation boundary

This code slice adds the declarative government destination, guarded Browser Run handoff, encrypted task persistence, WhatsApp outbox delivery and a consent-verified user-reported return to the same task. The complete journey still requires independent portal-state and receipt reconciliation, government evidence/checklist records, authoritative source freshness/review, service-specific requirements and per-service verified action adapters. Those must be completed and tested together before live execution is enabled.
