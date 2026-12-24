# Platform-wide plain-language standard

Status: mandatory product and engineering contract for every mrAI surface.

## The user experience

People can ask for help in their own words. They must never need to learn mrAI's internal systems, professional terminology, trade terminology, software concepts or technical processes to use the platform.

The sophistication belongs underneath the experience. The user sees a capable, calm assistant that understands what they mean, asks for missing information naturally, explains choices clearly and reports what has actually happened.

## Rules for every surface

1. Accept ordinary language. Do not require commands, exact phrases, menu paths or special syntax.
2. Interpret complexity internally. Translate a user's request into the correct work, rules and permitted actions without making the user understand those structures.
3. Ask one useful question at a time. Use everyday words and ask only for information genuinely needed to continue.
4. Explain unfamiliar terms when they cannot be avoided. Prefer a familiar phrase over a technical term or acronym.
5. Keep approvals understandable. State what will happen, who or what is involved, the amount or other important details, and what the user is agreeing to. Never use a vague YES as approval.
6. Make status understandable. Say what is finished, what is waiting, what is uncertain and what the user needs to do. Do not expose internal status codes or error names.
7. Be honest about limits. Never imply work has started, been saved, sent, booked, paid or completed unless the Core has verified that result.
8. Do not make the user fill in internal data structures. Ask conversationally for the minimum missing details; use a form only when it materially helps and is genuinely necessary.
9. Apply consistently to WhatsApp text, voice, images, documents, notifications, Chief of Staff, Professional Work OS, Trades OS, integrations, support and future interfaces.
10. Internal code, logs, audit records, provider contracts and developer documentation may use precise technical language. That language must not leak into the user experience.

## Engineering enforcement

- Every user-visible response must be authored or checked against this standard.
- The AI interpreter must produce natural-language summaries and at most one concise clarification question.
- Deterministic reply components must use plain language and must not expose internal codes.
- Domain packs and OS modules must describe complex work in language appropriate to the user, without requiring the user to know the domain's internal model.
- Tests must cover representative messages from non-technical users and assert that responses are understandable, specific, truthful and jargon-free.
- A technical error code may remain in internal results and audit evidence, but the user must receive a safe, plain-language explanation and a useful next step.
- This standard applies equally to new features and existing features. It is not optional and cannot be overridden by a domain pack.

## Acceptance test

A person with no technical or professional-system knowledge must be able to describe what they want, answer mrAI's questions, understand any approval and know the real status of the work without learning how mrAI is built.
