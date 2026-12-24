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

CREATE TABLE inbound_events (
  event_id TEXT PRIMARY KEY,
  channel TEXT NOT NULL,
  provider_event_id TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  identity_id TEXT NOT NULL REFERENCES channel_identities(identity_id),
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('RECEIVED','PROCESSING','COMPLETED','FAILED','UNKNOWN')),
  outcome_code TEXT,
  completed_at TEXT,
  UNIQUE(channel, provider_event_id),
  CHECK (
    (status = 'COMPLETED' AND completed_at IS NOT NULL AND outcome_code IS NOT NULL)
    OR
    (status <> 'COMPLETED' AND completed_at IS NULL)
  )
);

CREATE INDEX inbound_events_recovery ON inbound_events(status, received_at);

CREATE TABLE tasks (
  task_id TEXT PRIMARY KEY,
  owner_actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  capability_ref TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'RECEIVED','UNDERSTANDING','NEEDS_INPUT','PREPARING',
    'AWAITING_APPROVAL','APPROVED','EXECUTING','VERIFYING',
    'SUCCEEDED','CANCELLED','REJECTED','FAILED','UNKNOWN'
  )),
  version INTEGER NOT NULL CHECK (version >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_event_id TEXT NOT NULL
);

CREATE INDEX tasks_owner_updated ON tasks(owner_actor_id, updated_at);
CREATE INDEX tasks_status_updated ON tasks(status, updated_at);
CREATE INDEX tasks_correlation ON tasks(owner_actor_id, correlation_id);

CREATE TABLE task_events (
  event_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  from_version INTEGER,
  to_version INTEGER NOT NULL,
  occurred_at TEXT NOT NULL,
  CHECK (
    (from_version IS NULL AND to_version = 0 AND from_status IS NULL)
    OR
    (from_version IS NOT NULL AND to_version = from_version + 1)
  )
);

CREATE INDEX task_events_task_order ON task_events(task_id, to_version);

CREATE TABLE consent_grants (
  consent_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES actors(actor_id),
  scope TEXT NOT NULL,
  purpose_hash TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT
);

CREATE INDEX consent_actor_scope ON consent_grants(actor_id, scope, revoked_at);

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
  nonce_hash TEXT NOT NULL UNIQUE,
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT
);

CREATE INDEX approvals_task_pending ON approval_grants(task_id, task_version, consumed_at, expires_at);

CREATE TABLE execution_intents (
  intent_id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(task_id),
  approval_id TEXT NOT NULL REFERENCES approval_grants(approval_id),
  provider_ref TEXT NOT NULL,
  action_ref TEXT NOT NULL,
  target_ref TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PREPARED','DISPATCHING','UNKNOWN','VERIFIED','FAILED')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(provider_ref, idempotency_key)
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
