# Foundation architecture and build gates

## Purpose

Build one destination-neutral execution platform before adding product destinations. Food ordering, marketplace, project management, WorkLife, tenders, municipal services, government departments, professional work, trades, education, travel and future destinations must all use the same Core contracts and infrastructure.

A destination is configuration and capability composition. It is never a separate interpreter, task manager, approval engine, execution engine, memory store or recovery system.

## Authoritative architecture

1. **Universal interfaces** — WhatsApp text, voice transcripts, images, documents and links are transport/input modalities only. They enter the same Core ingress and security boundary.
2. **AI Front Door / Compiler** — interprets natural language, identifies intent and entities, distinguishes a new request from a continuation, identifies ambiguity and proposes a structured Compiler Card. Its output is untrusted. It cannot call tools, select providers authoritatively, approve, mutate task state or execute.
3. **Deterministic Core** — validates proposals against registered capabilities, identity, ownership, jurisdiction, authority, consent, evidence, risk and current task state. It alone owns the task lifecycle, approvals, execution, verification, audit and recovery.
4. **Shared platform services** — one task/request model, encrypted Vault, user-controlled memory, consent, approval, evidence, audit, provider registry, execution outbox, reconciliation and notification infrastructure.
5. **Operating models and Rule Books** — declarative, versioned domain configuration. They define facts, sources, schemas, required evidence, constraints, preparation templates and permitted capability references. They cannot own runtime engines.
6. **Provider adapters** — thin connectors invoked only by Core under validated authority, consent and exact approval.

## Compiler Card contract

The interpreted proposal is a candidate, not an instruction. Its conceptual fields are:

`COMPLAINT → TRIGGER → MEMORY → TOOLS → UNTIL`

The durable representation must include a schema/version, user-stated objective, proposed destination and capability references, extracted entities with provenance, unresolved questions, relevant memory/Vault references, jurisdiction, authoritative source requirements, provider/readiness constraints, risk classification and a measurable completion condition. Sensitive values and raw documents must not be copied into task metadata.

The deterministic Core must reject unknown, unavailable, out-of-scope or ungrounded capability references. A high model confidence score is never authorisation.

## Request and task continuity — blocking foundation gap

The current implementation creates one task correlated to each inbound event. That proves basic durable intake, but it does **not** yet support one request continuing across multiple messages, and it cannot safely support multiple parallel requests by one person.

The next implementation must separate:
- **Inbound event**: one transport delivery, deduplicated by provider event identity.
- **Request thread**: one user goal/conversation context; many inbound events may belong to it.
- **Task**: the durable lifecycle for that goal; one task may have many inbound events and encrypted context artifacts.
- **Task event**: immutable state/version history.
- **Encrypted context artifact**: the minimum prior context needed for safe interpretation, stored outside task metadata and bound to owner, task, purpose and version.

A user may have multiple open request threads/tasks. The AI Front Door may propose whether a message starts a new request or continues one of the bounded, owner-scoped active tasks supplied as context. It must not invent task identifiers. The deterministic Core validates any proposed task reference against the authenticated owner, channel identity, task status, version and resumability policy. If the match is ambiguous, the Core must ask a neutral clarification and must not attach the message to a task or change its state.

Every inbound event must be durably associated with exactly one validated request/task decision, or explicitly remain unassigned pending clarification. Duplicate delivery must reuse the original association. A follow-up must not create a second task merely because it has a new provider event ID. A new independent goal must not be silently merged into an existing task.

## Capability and destination resolution

The shared Core capability registry is the only destination registry. It loads built-in rule books plus additional declarative rule-book JSON files from the optional Cloudflare KV binding `MRAI_RULEBOOKS`. The KV loader is configuration ingestion only; the shared registry validates every loaded capability and pack before Core can use it.

The extensibility contract is strict:
- A rule book is declarative data: destination references, authority/provider/source metadata, jurisdiction, interpretation instructions, capability references, consent scopes and evidence schemas. It cannot own a state machine, task manager, interpreter, approval engine, workflow engine, handler or provider execution.
- A destination is added by adding a destination record to a rule book. A new territory/rule book is added as a JSON file under the KV `rulebooks/` prefix. Neither operation changes the Core engine, AI interpreter, WhatsApp ingress, task lifecycle, consent, approvals, execution, Vault, audit or recovery.
- AI is inside Core. Every free-form input enters the one Core interpretation gate. Core supplies the registered destination catalogue and rule-book instructions as untrusted interpretation context. AI may return only an exact registered `destinationRef`; Core resolves it and derives the capability reference. Unknown references fail closed.
- AI never chooses a provider, grants permission, approves an action or executes a task. Deterministic Core validates all decisions and controls the only lifecycle and execution path.
- A destination may reference only capabilities declared by its own rule book and registered with Core. Reusable capabilities are shared; no destination may create a duplicate capability or parallel engine.
- Provider readiness is derived from actual verified provider configuration. A catalogue entry alone never means operational. Unavailable destinations return an honest preparation/referral path, never simulated completion.
- A new capability adapter is required only when a genuinely new reusable operation/provider is introduced. That adapter plugs into the existing Core capability/execution contracts; it must not create a second task, consent, approval or execution system.
- Registry load is fail-closed: invalid JSON, duplicate references, unknown capability/source/provider references, invalid readiness or malformed schemas prevent composition.

## Shared lifecycle and controls

One task lifecycle must cover intake, understanding, clarification, preparation, review, awaiting approval, approved, executing, verifying, succeeded, cancelled, rejected, failed and unknown outcomes.

Protected transitions require deterministic policy checks and atomic compare-and-set. Exact approvals must bind actor, verified channel identity, task ID, capability/action, provider, target, immutable payload hash, task version, expiry and single-use nonce. Free-form text such as “yes” is never an approval. Consent is scoped, revocable and rechecked at point of use.

External operations require an execution intent and idempotency key before dispatch. Provider outcomes must be backed by verifiable evidence. UNKNOWN outcomes must be reconciled before retry. No provider call is permitted from the interpreter, Rule Book, OS or repository adapter.

## Shared Vault and memory

One encrypted Vault is available to every destination. Task rows contain references and non-sensitive metadata only. File bytes and sensitive metadata remain encrypted outside task rows. Ownership, key separation/versioning, malware/quarantine policy, audit, deletion, export, retention and crash-safe object/database reconciliation are required before the Vault is treated as production-ready.

Memory is user-controlled, consent-aware, purpose-limited, exportable and deletable. Memory references are not a substitute for current authoritative facts or fresh user confirmation.

## Build sequence and exit gates

### Gate 1 — architecture and data contracts
- finalise event/request-thread/task relationship and encrypted context contract;
- finalise Compiler Card, capability, domain-pack and provider contracts;
- finalise identity, consent, approval, evidence, audit and recovery invariants;
- establish schema versioning and additive migration policy.

### Gate 2 — one complete text request lifecycle
- authenticated WhatsApp text enters the one AI Front Door;
- new request and follow-up routing work with multiple parallel tasks;
- clarification resumes the same task;
- untrusted proposal is deterministically validated;
- durable task history and encrypted context survive retries and crashes;
- no side effects occur before exact approval.

### Gate 3 — approvals, execution and recovery
- authenticated structured approval only;
- exact payload-bound, single-use approvals;
- consent and authority revalidation at point of use;
- provider execution outbox, idempotency, verified receipts and UNKNOWN reconciliation;
- ownership isolation and audit proofs.

### Gate 4 — universal modalities and shared capabilities
- voice, image, document and link inputs enter the same Front Door/Core;
- shared Vault, memory, reminders, evidence and tracking are integrated;
- reusable capabilities are proven independently of any one destination.

### Gate 5 — destination packs
Only after Gates 1–4 pass, add destinations as declarative packs and thin adapters. Initial destination examples include food ordering, marketplace, project management, WorkLife, tenders and municipal services. These are deliberately not separate engines.

### Gate 6 — release verification
Run the complete local test suite, architecture checks, D1 integration tests, concurrency/replay/crash tests, security tests and end-to-end tests. Record actual results. No green status may be claimed without observed evidence.

## Production boundary

This work is confined to the new Core repository and its rebuild branch. No production database access, schema application, deployment, cutover, live provider operation or production resource change is authorised by this document.