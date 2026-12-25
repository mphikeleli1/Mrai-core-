PRAGMA foreign_keys = ON;

CREATE TABLE actors (
  actor_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);

CREATE TABLE channel_identities (
  identity_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  channel TEXT NOT NULL,
  subject_hash TEXT NOT NULL,
  verified_at TEXT NOT NULL,
  revoked_at TEXT,
  UNIQUE(channel, subject_hash)
);

-- Account security is separate from channel proof. Pending identities cannot be treated as PIN-configured.
CREATE TABLE identity_credentials (
  identity_id TEXT PRIMARY KEY REFERENCES channel_identities(identity_id),
  status TEXT NOT NULL CHECK (status IN ('PENDING_PIN','ACTIVE','RECOVERY_REQUIRED','REVOKED')),
  pin_hash TEXT,
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until TEXT,
  version INTEGER NOT NULL DEFAULT 0 CHECK (version >= 0),
  last_event_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((status = 'PENDING_PIN' AND pin_hash IS NULL) OR (status <> 'PENDING_PIN' AND pin_hash IS NOT NULL))
);

CREATE TABLE identity_security_events (
  event_id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL REFERENCES channel_identities(identity_id),
  event_type TEXT NOT NULL CHECK (event_type IN ('IDENTITY_ENROLLED','PIN_CONFIGURED','PIN_FAILED','PIN_VERIFIED','PIN_RECOVERED')),
  challenge_id TEXT,
  occurred_at TEXT NOT NULL
);

CREATE INDEX identity_security_events_identity_time
  ON identity_security_events(identity_id, occurred_at);

CREATE UNIQUE INDEX identity_security_challenge_once
  ON identity_security_events(challenge_id) WHERE challenge_id IS NOT NULL;

-- Opaque Vault session grants are stored only as hashes and are bound to one identity and device.
CREATE TABLE identity_vault_sessions (
  session_id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL REFERENCES channel_identities(identity_id),
  actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  token_hash TEXT NOT NULL UNIQUE,
  device_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_event_id TEXT NOT NULL,
  CHECK (expires_at > created_at)
);
CREATE INDEX identity_vault_sessions_actor_active
  ON identity_vault_sessions(actor_id, expires_at, revoked_at);
CREATE INDEX identity_vault_sessions_device_active
  ON identity_vault_sessions(identity_id, device_hash, revoked_at);

CREATE TABLE request_threads (
  thread_id TEXT PRIMARY KEY,
  owner_actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  status TEXT NOT NULL CHECK (status IN ('OPEN','ARCHIVED','CLOSED')),
  version INTEGER NOT NULL CHECK (version >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_event_id TEXT NOT NULL,
  UNIQUE(thread_id, owner_actor_id)
);

CREATE INDEX request_threads_owner_updated ON request_threads(owner_actor_id, status, updated_at);

CREATE TABLE inbound_events (
  event_id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  identity_id TEXT NOT NULL REFERENCES channel_identities(identity_id),
  event_type TEXT NOT NULL,
  payload_hash TEXT,
  thread_id TEXT REFERENCES request_threads(thread_id),
  task_id TEXT,
  received_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('RECEIVED','PROCESSING','RESPONSE_PENDING','COMPLETED','FAILED','UNKNOWN')),
  outcome_code TEXT,
  result_ciphertext BLOB,
  result_hash TEXT,
  processing_owner TEXT,
  fencing_token INTEGER NOT NULL DEFAULT 0 CHECK (fencing_token >= 0),
  lease_expires_at TEXT,
  completed_at TEXT,
  UNIQUE(channel, provider_event_id),
  CHECK (
    (status = 'COMPLETED' AND completed_at IS NOT NULL AND outcome_code IS NOT NULL)
    OR
    (status <> 'COMPLETED' AND completed_at IS NULL)
  ),
  CHECK (
    (status = 'PROCESSING' AND processing_owner IS NOT NULL AND lease_expires_at IS NOT NULL AND fencing_token > 0)
    OR
    (status <> 'PROCESSING')
  ),
  CHECK ((result_ciphertext IS NULL AND result_hash IS NULL) OR (result_ciphertext IS NOT NULL AND result_hash IS NOT NULL)),
  CHECK ((thread_id IS NULL AND task_id IS NULL) OR (thread_id IS NOT NULL AND task_id IS NOT NULL)),
  FOREIGN KEY (task_id, thread_id) REFERENCES tasks(task_id, thread_id)
);

CREATE INDEX inbound_events_recovery ON inbound_events(status, lease_expires_at, received_at);

CREATE TABLE outbound_messages (
  message_id TEXT PRIMARY KEY,
  inbound_event_id TEXT NOT NULL REFERENCES inbound_events(event_id),
  response_index INTEGER NOT NULL CHECK (response_index >= 0),
  channel TEXT NOT NULL,
  recipient_identity_id TEXT NOT NULL REFERENCES channel_identities(identity_id),
  payload_ciphertext BLOB NOT NULL,
  payload_hash TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('READY','DISPATCHING','SENT','UNKNOWN','RECONCILING','FAILED')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  dispatch_owner TEXT,
  fencing_token INTEGER NOT NULL DEFAULT 0 CHECK (fencing_token >= 0),
  lease_expires_at TEXT,
  provider_message_id TEXT,
  provider_account_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  sent_at TEXT,
  UNIQUE(inbound_event_id, response_index),
  CHECK (
    (status IN ('DISPATCHING','RECONCILING') AND dispatch_owner IS NOT NULL AND lease_expires_at IS NOT NULL AND fencing_token > 0)
    OR status NOT IN ('DISPATCHING','RECONCILING')
  ),
  CHECK ((status = 'SENT' AND sent_at IS NOT NULL AND provider_message_id IS NOT NULL AND provider_account_id IS NOT NULL) OR (status <> 'SENT' AND sent_at IS NULL))
);

CREATE INDEX outbound_messages_dispatch ON outbound_messages(status, lease_expires_at, created_at);
CREATE INDEX outbound_messages_event ON outbound_messages(inbound_event_id, response_index);

CREATE TABLE outbound_delivery_evidence (
  evidence_id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL REFERENCES outbound_messages(idempotency_key),
  provider_account_id TEXT NOT NULL,
  provider_message_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent','delivered','read','failed','noAccount')),
  provider_timestamp TEXT NOT NULL,
  received_at TEXT NOT NULL,
  evidence_hash TEXT NOT NULL,
  UNIQUE(idempotency_key, provider_account_id, provider_message_id, status, provider_timestamp)
);

CREATE INDEX outbound_delivery_evidence_lookup
  ON outbound_delivery_evidence(idempotency_key, provider_account_id, provider_timestamp);

CREATE TABLE tasks (
  task_id TEXT PRIMARY KEY,
  thread_id TEXT NOT NULL,
  owner_actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  capability_ref TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'RECEIVED','UNDERSTANDING','NEEDS_INPUT','PREPARING','PAUSED',
    'AWAITING_APPROVAL','APPROVED','EXECUTING','VERIFYING',
    'SUCCEEDED','CANCELLED','REJECTED','FAILED','UNKNOWN'
  )),
  version INTEGER NOT NULL CHECK (version >= 0),
  paused_from_status TEXT CHECK (paused_from_status IS NULL OR paused_from_status IN ('NEEDS_INPUT','UNDERSTANDING','PREPARING')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_event_id TEXT NOT NULL,
  CHECK ((status = 'PAUSED' AND paused_from_status IS NOT NULL) OR (status <> 'PAUSED' AND paused_from_status IS NULL)),
  FOREIGN KEY (thread_id, owner_actor_id) REFERENCES request_threads(thread_id, owner_actor_id)
);

CREATE UNIQUE INDEX tasks_task_thread ON tasks(task_id, thread_id);
CREATE INDEX tasks_owner_updated ON tasks(owner_actor_id, updated_at);
CREATE INDEX tasks_status_updated ON tasks(status, updated_at);
CREATE UNIQUE INDEX tasks_correlation ON tasks(owner_actor_id, correlation_id);

CREATE TABLE task_events (
  event_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  thread_id TEXT NOT NULL REFERENCES request_threads(thread_id),
  actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  from_version INTEGER,
  to_version INTEGER NOT NULL,
  occurred_at TEXT NOT NULL,
  FOREIGN KEY (task_id, thread_id) REFERENCES tasks(task_id, thread_id),
  CHECK (
    (from_version IS NULL AND to_version = 0 AND from_status IS NULL)
    OR
    (from_version IS NOT NULL AND to_version = from_version + 1)
  )
);

CREATE INDEX task_events_task_order ON task_events(task_id, to_version);

-- User-goal context is encrypted separately from task metadata.
CREATE TABLE task_contexts (
  task_id TEXT PRIMARY KEY REFERENCES tasks(task_id),
  owner_actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  context_ciphertext BLOB NOT NULL,
  context_hash TEXT NOT NULL,
  context_version INTEGER NOT NULL CHECK (context_version > 0),
  last_event_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX task_context_owner_updated ON task_contexts(owner_actor_id, updated_at);


CREATE TABLE consent_grants (
  consent_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  scope TEXT NOT NULL,
  purpose_hash TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0)
);

CREATE INDEX consent_actor_scope ON consent_grants(actor_id, scope, revoked_at);

-- A permission prompt is bound to one actor, WhatsApp identity, task and purpose.
-- Decisions are single-use and expire; the grant is created only from that decision.
CREATE TABLE consent_requests (
  request_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  identity_id TEXT NOT NULL REFERENCES channel_identities(identity_id),
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  scope TEXT NOT NULL,
  purpose_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_event_id TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL CHECK (status IN ('PENDING','GRANTED','DENIED')),
  decision_event_id TEXT UNIQUE,
  decided_at TEXT,
  CHECK ((status = 'PENDING' AND decision_event_id IS NULL AND decided_at IS NULL) OR (status <> 'PENDING' AND decision_event_id IS NOT NULL AND decided_at IS NOT NULL))
);
CREATE INDEX consent_requests_owner_status ON consent_requests(actor_id,status,expires_at);


-- Professional profile data is encrypted at rest and isolated by its owning actor.
CREATE TABLE professional_profiles (
  owner_actor_id TEXT PRIMARY KEY REFERENCES actors(actor_id),
  profile_ciphertext BLOB NOT NULL,
  profile_hash TEXT NOT NULL,
  profile_version INTEGER NOT NULL CHECK (profile_version > 0),
  last_event_id TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX professional_profiles_updated ON professional_profiles(updated_at);

CREATE TABLE approval_grants (
  approval_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  identity_id TEXT NOT NULL REFERENCES channel_identities(identity_id),
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  task_version INTEGER NOT NULL,
  capability_ref TEXT NOT NULL,
  action_ref TEXT NOT NULL,
  provider_ref TEXT NOT NULL,
  target_ref TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  action_snapshot_ciphertext BLOB NOT NULL,
  snapshot_hash TEXT NOT NULL,
  consent_id TEXT NOT NULL REFERENCES consent_grants(consent_id),
  consent_scope TEXT NOT NULL,
  consent_purpose_hash TEXT NOT NULL,
  consent_version INTEGER NOT NULL CHECK (consent_version > 0),
  nonce_hash TEXT NOT NULL UNIQUE,
  selection_kind TEXT NOT NULL CHECK (selection_kind IN ('button','list')),
  stanza_id TEXT,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  consumed_event_id TEXT
);

CREATE INDEX approvals_task_pending ON approval_grants(task_id, task_version, consumed_at, expires_at);
CREATE UNIQUE INDEX approvals_identity_stanza ON approval_grants(identity_id, stanza_id) WHERE stanza_id IS NOT NULL;

CREATE TABLE execution_intents (
  intent_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  approval_id TEXT NOT NULL REFERENCES approval_grants(approval_id),
  provider_ref TEXT NOT NULL,
  action_ref TEXT NOT NULL,
  target_ref TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  action_snapshot_ciphertext BLOB NOT NULL,
  snapshot_hash TEXT NOT NULL,
  consent_id TEXT NOT NULL REFERENCES consent_grants(consent_id),
  consent_scope TEXT NOT NULL,
  consent_purpose_hash TEXT NOT NULL,
  consent_version INTEGER NOT NULL CHECK (consent_version > 0),
  status TEXT NOT NULL CHECK (status IN ('READY','DISPATCHING','UNKNOWN','VERIFIED','FAILED')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  lease_owner TEXT,
  fencing_token INTEGER NOT NULL DEFAULT 0 CHECK (fencing_token >= 0),
  lease_expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(approval_id),
  UNIQUE(provider_ref, idempotency_key),
  CHECK ((status = 'DISPATCHING' AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL AND fencing_token > 0) OR (status <> 'DISPATCHING' AND lease_owner IS NULL AND lease_expires_at IS NULL))
);

CREATE INDEX execution_task_status ON execution_intents(task_id, status);

CREATE TABLE provider_evidence (
  evidence_id TEXT PRIMARY KEY,
  intent_id TEXT NOT NULL REFERENCES execution_intents(intent_id),
  evidence_type TEXT NOT NULL,
  evidence_hash TEXT NOT NULL,
  evidence_ref TEXT NOT NULL,
  verified_at TEXT NOT NULL
);

CREATE TABLE recovery_leases (
  task_id TEXT PRIMARY KEY REFERENCES tasks(task_id),
  lease_owner TEXT NOT NULL,
  fencing_token INTEGER NOT NULL CHECK (fencing_token > 0),
  lease_expires_at TEXT NOT NULL
);

CREATE TABLE vault_items (
  item_id TEXT PRIMARY KEY,
  owner_actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  ciphertext_object_key TEXT NOT NULL UNIQUE,
  encrypted_metadata BLOB NOT NULL,
  encryption_key_version TEXT NOT NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE INDEX vault_owner_items ON vault_items(owner_actor_id, deleted_at, created_at);



CREATE TABLE vault_upload_events (
  owner_actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  event_id TEXT NOT NULL,
  item_id TEXT NOT NULL UNIQUE,
  ciphertext_object_key TEXT NOT NULL UNIQUE,
  encrypted_request_fingerprint BLOB NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'STORED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_actor_id, event_id)
);

CREATE INDEX vault_upload_events_status
  ON vault_upload_events(status, updated_at);

CREATE TABLE audit_events (
  audit_id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  identity_id TEXT REFERENCES channel_identities(identity_id),
  event_type TEXT,
  kind TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  UNIQUE(event_id, kind)
);

CREATE INDEX audit_events_actor_time ON audit_events(actor_id, occurred_at);


-- Provider destinations are encrypted and scoped to one verified channel identity and account.
CREATE TABLE channel_routes (
  identity_id TEXT NOT NULL REFERENCES channel_identities(identity_id),
  channel TEXT NOT NULL CHECK (channel = 'whatsapp'),
  provider_account_id TEXT NOT NULL,
  route_ciphertext BLOB NOT NULL,
  route_hash TEXT NOT NULL,
  route_version INTEGER NOT NULL CHECK (route_version > 0),
  provisioning_event_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  PRIMARY KEY (identity_id, channel, provider_account_id)
);

CREATE INDEX channel_routes_active
  ON channel_routes(provider_account_id, channel, revoked_at);

-- The approved action and its consent binding are immutable after issuance.
CREATE TRIGGER approval_action_snapshot_immutable
BEFORE UPDATE OF actor_id, identity_id, task_id, task_version, capability_ref, action_ref, provider_ref, target_ref, payload_hash, action_snapshot_ciphertext, snapshot_hash, consent_id, consent_scope, consent_purpose_hash, consent_version
ON approval_grants
BEGIN
  SELECT RAISE(ABORT, 'approved action snapshot is immutable');
END;

CREATE INDEX execution_intents_claim ON execution_intents(status, lease_expires_at, created_at);

CREATE TRIGGER execution_action_snapshot_immutable
BEFORE UPDATE OF task_id, approval_id, provider_ref, action_ref, target_ref, payload_hash, idempotency_key, action_snapshot_ciphertext, snapshot_hash, consent_id, consent_scope, consent_purpose_hash, consent_version
ON execution_intents
BEGIN
  SELECT RAISE(ABORT, 'execution action snapshot is immutable');
END;


-- Shared encrypted records for the Professional Work OS and Trades OS.
-- Domain-specific record semantics remain separate; ownership, encryption and versioning are shared.
CREATE TABLE work_records (
  owner_actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  domain TEXT NOT NULL CHECK (domain IN ('professional-work','trades','nsfas','government')),
  record_type TEXT NOT NULL,
  record_id TEXT NOT NULL,
  record_ciphertext BLOB NOT NULL,
  record_hash TEXT NOT NULL,
  record_version INTEGER NOT NULL CHECK (record_version > 0),
  last_event_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_actor_id, domain, record_type, record_id)
);

CREATE INDEX work_records_owner_domain_updated
  ON work_records(owner_actor_id, domain, updated_at);

CREATE INDEX work_records_type_updated
  ON work_records(domain, record_type, updated_at);


-- Evidence-backed knowledge. Content is encrypted; searchable metadata is deliberately limited.
CREATE TABLE knowledge_entries (
  knowledge_id TEXT PRIMARY KEY,
  visibility TEXT NOT NULL CHECK (visibility IN ('PRIVATE','SHARED')),
  owner_actor_id TEXT REFERENCES actors(actor_id),
  contributor_actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  domain TEXT NOT NULL,
  jurisdiction TEXT,
  knowledge_type TEXT NOT NULL,
  title_ciphertext BLOB NOT NULL,
  content_ciphertext BLOB NOT NULL,
  content_hash TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('OFFICIAL_SOURCE','VERIFIED_OUTCOME','QUALIFIED_REVIEW','OWNER_LESSON')),
  source_ref TEXT NOT NULL,
  source_publisher TEXT NOT NULL,
  observed_at TEXT NOT NULL,
  fresh_until TEXT,
  confidence TEXT NOT NULL CHECK (confidence IN ('LOW','MEDIUM','HIGH')),
  status TEXT NOT NULL CHECK (status IN ('PRIVATE','PENDING_REVIEW','VERIFIED','REJECTED','RETIRED')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  review_event_id TEXT,
  version INTEGER NOT NULL CHECK (version > 0),
  last_event_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((visibility = 'PRIVATE' AND owner_actor_id = contributor_actor_id AND status = 'PRIVATE') OR (visibility = 'SHARED' AND owner_actor_id IS NULL AND status <> 'PRIVATE')),
  CHECK ((status = 'VERIFIED' AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL) OR status <> 'VERIFIED')
);
CREATE INDEX knowledge_shared_lookup ON knowledge_entries(visibility,status,domain,jurisdiction,knowledge_type,fresh_until);
CREATE INDEX knowledge_private_owner ON knowledge_entries(owner_actor_id,status,updated_at);

-- Invoice numbering is allocated atomically per owner, business, series and period.
-- Reservations are never reused; failed issuance may leave a visible sequence gap.
CREATE TABLE invoice_number_counters (
  owner_actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  business_ref TEXT NOT NULL,
  series TEXT NOT NULL,
  period TEXT NOT NULL,
  last_sequence INTEGER NOT NULL CHECK (last_sequence > 0),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_actor_id, business_ref, series, period)
);

CREATE TABLE invoice_number_reservations (
  event_id TEXT PRIMARY KEY,
  owner_actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  business_ref TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  series TEXT NOT NULL,
  period TEXT NOT NULL,
  sequence_number INTEGER NOT NULL CHECK (sequence_number > 0),
  invoice_number TEXT NOT NULL,
  reserved_at TEXT NOT NULL,
  UNIQUE (owner_actor_id, business_ref, invoice_id),
  UNIQUE (owner_actor_id, business_ref, invoice_number),
  UNIQUE (owner_actor_id, business_ref, series, period, sequence_number)
);

CREATE INDEX invoice_number_reservations_invoice
  ON invoice_number_reservations(owner_actor_id, business_ref, invoice_id);


-- One-use, owner/task-bound confirmation for a specific incoming NSFAS attachment.
-- Sensitive provider metadata and download URL are encrypted; only hashes and lifecycle metadata are queryable.
CREATE TABLE nsfas_media_confirmations (
  confirmation_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  identity_id TEXT NOT NULL REFERENCES channel_identities(identity_id),
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  provider_event_id TEXT NOT NULL,
  selection_hash TEXT NOT NULL,
  metadata_ciphertext BLOB NOT NULL,
  metadata_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','CONFIRMED','DECLINED')),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  decision_event_id TEXT UNIQUE,
  decided_at TEXT,
  UNIQUE(actor_id, provider_event_id),
  CHECK ((status = 'PENDING' AND decision_event_id IS NULL AND decided_at IS NULL) OR (status <> 'PENDING' AND decision_event_id IS NOT NULL AND decided_at IS NOT NULL))
);
CREATE INDEX nsfas_media_confirmations_task_status
  ON nsfas_media_confirmations(actor_id, task_id, status, expires_at);
