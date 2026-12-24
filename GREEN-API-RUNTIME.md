# Green API runtime boundary

## Webhook

The Worker route is `POST /api/v25/webhook/greenapi`. Configure this exact URL in the Green API instance only after the new Worker has been separately reviewed and explicitly approved for activation.

The handler expects Green API's configured bearer token in the `Authorization` header and checks `instanceData.idInstance` against the configured instance. It does not use a challenge handshake or request-body HMAC.

## Runtime bindings

The Worker expects these runtime-only bindings/secrets:

| Name | Purpose |
| --- | --- |
| `MRAI_DB` | Core D1 binding |
| `AI` | Cloudflare AI binding used only for intent interpretation |
| `MRAI_INTERPRETER_MODEL` | Explicit model identifier |
| `GREEN_API_WEBHOOK_TOKEN` | Exact bearer token configured for this webhook |
| `GREEN_API_INSTANCE_ID` | Green API instance identifier |
| `GREEN_API_URL` | Green API HTTPS API base URL |
| `GREEN_API_TOKEN` | Green API instance API token used for readiness and sending |
| `MRAI_SUBJECT_HASH_KEY` | Independent secret used to derive pseudonymous WhatsApp subject hashes |
| `MRAI_PROOF_SIGNING_KEY` | Separate secret used to sign event-bound identity proofs |
| `MRAI_ARTIFACT_KEY_HEX` | 32-byte AES-GCM artifact key encoded as 64 hexadecimal characters |
| `MRAI_VAULT_BUCKET` | Private Cloudflare R2 bucket binding for encrypted Vault objects (optional; Vault stays disabled without it) |
| `MRAI_VAULT_KEY_HEX` | Separate 32-byte AES-GCM Vault key encoded as 64 hexadecimal characters (optional; never reuse the artifact key) |

No values or credentials belong in source control. Do not copy credentials into chat, issues, commits or logs. The three cryptographic/provider secrets have separate purposes and must be independently generated and rotated.

## Inbound acceptance requirements

A direct personal WhatsApp text message is normalized and passed to the shared Core. The Core verifies the event-bound identity proof and resolves it to an existing active `channel_identities` record. The record must already exist; the webhook does not auto-register a sender or grant consent.

Only after the inbox claim, interpretation persistence and durable reply outbox composition succeed does the webhook return HTTP 200. Missing runtime configuration, identity, persistence, or Core acceptance remains retryable. Group chats and unsupported media are not treated as accepted text.

The interpreter extracts intent only. It cannot execute tools, approve actions or perform side effects. The deterministic Core remains responsible for state, permissions, approvals and execution.

## Encrypted recipient routes and outbound delivery

WhatsApp destinations are stored in `channel_routes` as AES-GCM ciphertext, scoped to the exact active channel identity and Green API instance. The internal route provisioner recomputes the WhatsApp subject HMAC, confirms the existing active identity and actor match, then writes the encrypted route. Revocation is supported by the repository. No public route-provisioning endpoint exists; identity enrollment must call this internal port only after its own verified proof and consent checks. The route table is source schema only and has not been applied.

The scheduled Worker handler first reconciles UNKNOWN outbox sends and then dispatches READY replies. Dispatch is enabled only when Green API `getStateInstance` explicitly reports `authorized`; every other state or a failed probe blocks sending. Green API documents `authorized` as the working state and recommends checking instance state before sending. See <https://green-api.com/en/docs/api/account/GetStateInstance/> and <https://green-api.com/en/docs/api/recommendations/instance-status-tracking/>.

A Cloudflare Cron Trigger still needs to be configured to invoke the scheduled handler (one-minute cadence is the provider recommendation). The Worker does not create or change that dashboard setting. A recipient route must also have been provisioned by a verified identity-enrolment flow; that flow is not yet implemented, so an identity without an encrypted route cannot receive a reply.

## Current operational limits

- No runtime secrets or Cloudflare bindings have been created or changed by this work.
- The Core schema has been edited in source only; it has not been applied to any D1 database.
- No deployment or live Green API webhook setting has been changed.
- Encrypted route resolution, the scheduled dispatcher and UNKNOWN reconciler are composed into the Worker. However, the Cron Trigger and verified identity-enrolment flow that provisions routes are not configured, so a queued reply is not proof that a user received it.
- Identity enrollment, secure PIN setup, consent lifecycle and account recovery are not yet implemented.
- Voice, image, document and audio payloads remain unsupported by this initial text ingress.
- All tests are authored but have not been executed in a full Node/D1/Cloudflare runtime.

Do not activate this route for live users until schema validation, recipient-route protection, outbound dispatch/reconciliation, identity onboarding, complete end-to-end tests and an explicit production approval are complete.


## Encrypted Vault foundation

The Core now includes an owner-scoped Vault service and D1 metadata repository. When both optional Vault bindings are supplied to the composition, uploaded PDF, JPEG and PNG bytes (maximum 10 MiB) are encrypted with AES-GCM before being written to the private R2 bucket. File metadata is encrypted separately in D1. The service checks the owner's active `vault:write`, `vault:read` or `vault:delete` grant at the point of use, verifies file signatures against the declared type, and verifies the content hash after decryption. NSFAS evidence references can be checked against the exact owner-bound Vault row.

This is a storage service foundation, not a finished WhatsApp document-intake journey. There is not yet a media webhook/download adapter, authenticated upload endpoint, malware scanning service, or student-facing Vault consent grant journey. The current Green API webhook still accepts text only. Do not enable or describe document uploads as available until those paths and end-to-end tests are implemented. A matching file signature and hash prove format consistency and integrity, not that a document is authentic or safe; evidence remains `CONTENT_HASHED_NOT_REVIEWED` / `NOT_VERIFIED` until a separate review process completes.

Vault configuration is optional and does not change Worker ingress readiness. If the bucket or Vault key is absent, NSFAS evidence linking remains fail-closed because no verifier is composed. No bucket, key, D1 migration or production binding is created by this code.

## Vault consent and upload replay protection

Vault uses the existing task-bound Core consent grant for the domain action. NSFAS evidence uploads reuse the student's existing `nsfas:appeal:prepare` grant; reading linked evidence reuses `nsfas:case:read`. This does not create a second NSFAS consent journey. Every Vault operation still verifies the exact owner, task, consent ID, scope and purpose hash.

Uploads reserve the owner/event pair in `vault_upload_events` before writing the encrypted object. Repeating the same event and same file returns the original Vault reference. Reusing that event for different file content is rejected. A pending reservation can be retried safely; incomplete reservations remain unavailable to normal reads until the encrypted object and metadata record are both stored.

The new `vault_upload_events` table is part of `schema/core.sql`. It has not been applied to any Cloudflare database. Uploads remain disabled until the schema is provisioned in an approved environment and the remaining document-safety and WhatsApp intake controls are complete.


## Green API media webhook contract (verified; not yet enabled)

Green API's WhatsApp incoming-media notification is an `incomingMessageReceived` webhook whose `messageData.typeMessage` is one of `imageMessage`, `documentMessage`, `audioMessage` or `videoMessage`. The file details are in `messageData.fileMessageData`, including `downloadUrl`, `mimeType`, `fileName` (reliably populated for documents), and `caption`. Green API requires its instance setting `incomingWebhook` / console option “Receive notifications about incoming messages and files” to be enabled for these notifications.

Provider references:
- Incoming media notification format: <https://green-api.com/en/docs/api/receiving/notifications-format/incoming-message/ImageMessage/>
- General incoming webhook format: <https://green-api.com/en/docs/api/receiving/notifications-format/incoming-message/Webhook-IncomingMessageReceived/>
- Request format and instance-specific API host: <https://green-api.com/en/docs/request-format/>

Green API's documented `DownloadFile` method is a POST to `{apiUrl}/waInstance{idInstance}/downloadFile/{apiTokenInstance}` with JSON `{ "chatId": "...", "idMessage": "..." }`. It returns a `downloadUrl`; the file bytes are then retrieved from that URL. The implementation must use the configured instance-specific `apiUrl`, not a host guessed from a webhook. See <https://green-api.com/en/docs/api/receiving/files/DownloadFile/>.

These provider facts do not authorize downloading or storing media. The current webhook handler intentionally rejects media as unsupported. A future shared intake adapter must remain behind the existing authenticated Core identity and task lifecycle, require an exact active task-bound consent grant before any file retrieval, restrict downloads to explicitly trusted HTTPS hosts, enforce byte and time limits, validate actual file signatures, scan for malware, and write only through the existing Vault. NSFAS must link the resulting Vault reference into its existing case/evidence records; no parallel document store or consent flow is permitted. Until all those controls and real integration tests exist, incoming media remains unaccepted and no upload is enabled.


## Vault malware-scan gate (source implementation; scanner not configured)

Vault upload now requires an injected trusted `vaultMalwareScanner.scan({bytes, contentType, fileName})` port. The scanner must return `{ outcome: "clean", engine, signatureVersion, scannedAt }` with a valid timestamp. An infected result is rejected; missing, malformed, throwing or unavailable scanners fail closed. The scan happens after exact task-bound write consent is checked and before an upload reservation or object write is created. Therefore a blocked scan leaves no Vault row, upload reservation or stored object.

The Green API Core composition accepts this scanner port as `vaultMalwareScanner` and reports Vault readiness as blocked when it is absent. No real antivirus engine or external scanning provider is currently configured or claimed. The tests use a clearly labelled fake scanner only to exercise the gate; they do not prove malware detection. Do not pass a fake scanner in any live environment. A real scanner must be selected, independently reviewed, configured and tested before any media retrieval or upload is enabled.


## Preferred private malware scanner deployment

The preferred deployment to evaluate is a privately operated ClamAV service, not a public file-scanning API. Run the official ClamAV container on a separately managed private host, keep its signature database persistent and updated, and expose only the scanner service to the Worker through a Cloudflare Tunnel plus a narrowly scoped Workers VPC service. Workers VPC is currently documented as beta and available on Free and Paid Workers plans. A private VPC TCP service can be reached with the Worker's socket connection API.

Security constraints:
- Never expose ClamAV's raw TCP port to the public Internet. ClamAV documents that its TCP socket does not authenticate callers.
- Prefer a narrowly scoped private VPC service; if an HTTP wrapper is used, require strong service authentication and TLS, enforce request/file/time limits, and do not persist uploaded bytes or logs containing document content.
- ClamAV's official Docker guidance recommends 4 GiB RAM; plan the host accordingly. This is an additional service and hosting cost, not a Cloudflare Workers-only feature.
- The scanner response must bind its clean verdict to the exact SHA-256 of the submitted bytes. Vault now rejects a clean response unless the scanner returns that exact digest, as well as engine, signature version and scan timestamp.
- Scanner unavailability, stale signatures, malformed responses, hash mismatch, timeout or any ambiguous result must fail closed.
- A ClamAV clean result is not a guarantee that a document is harmless or authentic. Keep the existing `CONTENT_HASHED_NOT_REVIEWED` status and do not treat malware scanning as document verification.

No scanner host, Tunnel, VPC service, credentials, container or production binding has been provisioned. No real scanner is connected. This section records the preferred architecture only; uploads remain disabled until a real service is provisioned and independently tested.

Reference documentation:
- ClamAV daemon and scanning: https://docs.clamav.net/manual/Usage.html
- ClamAV Docker deployment and memory guidance: https://docs.clamav.net/manual/Installing/Docker.html
- ClamAV TCP socket warning (no caller authentication): https://docs.clamav.net/manual/Usage/Scanning.html
- Cloudflare Workers VPC services and private Tunnel routing: https://developers.cloudflare.com/workers-vpc/configuration/vpc-services/


## Private ClamAV Worker adapter

The rebuild now includes a Worker-side adapter at `src/providers/clamav-vpc-scanner.js`. It speaks ClamAV's documented `VERSION` and `INSTREAM` commands through a Cloudflare Workers VPC TCP service binding named `MRAI_VAULT_SCANNER`. The Worker-side adapter:
- sends file bytes in bounded 64 KiB chunks, with a hard 10 MiB input ceiling;
- accepts only the exact `stream: OK` clean reply;
- treats `FOUND`, protocol errors, timeouts, malformed version output and stale signature dates as blocked/unavailable;
- returns the SHA-256 of the exact scanned bytes and signature database version/date;
- does not use a public scanner URL or third-party file-scanning API.

The Worker will only pass this scanner into Vault when the `MRAI_VAULT_SCANNER` private TCP binding exists. The Vault layer independently checks that the scanner's SHA-256 matches the exact bytes and that signature definitions are no more than 48 hours old (allowing five minutes of clock skew). A fake test scanner is used only in tests.

This is not live yet. The private ClamAV host, Cloudflare Tunnel, VPC TCP service and Worker binding have not been provisioned. The ClamAV TCP socket must remain unreachable from the public Internet because the protocol has no built-in authentication. ClamAV official Docker guidance recommends 4 GiB RAM; budget for a separate private host. No production binding or deployment has been changed.
