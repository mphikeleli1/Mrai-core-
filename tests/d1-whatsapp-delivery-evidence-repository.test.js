import test from "node:test";
import assert from "node:assert/strict";
import { createD1WhatsAppDeliveryEvidenceRepository } from "../src/infrastructure/d1-whatsapp-delivery-evidence-repository.js";

function harness({ known = true, storedHash = "sha256:evidence", rows = [] } = {}) {
  const calls = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          const call = { sql, values };
          return {
            async first() {
              calls.push(call);
              if (/SELECT idempotency_key FROM outbound_messages/.test(sql)) {
                return known ? { idempotency_key: values[0] } : null;
              }
              if (/SELECT evidence_hash FROM outbound_delivery_evidence/.test(sql)) {
                return storedHash ? { evidence_hash: storedHash } : null;
              }
              return null;
            },
            async run() {
              calls.push(call);
              return { success: true, meta: { changes: 1 } };
            },
            async all() {
              calls.push(call);
              return { success: true, results: rows };
            }
          };
        }
      };
    }
  };
  return { repository: createD1WhatsAppDeliveryEvidenceRepository(db), calls };
}

const evidence = {
  evidenceId: "wa-status:evidence-1",
  idempotencyKey: "event-1:response:0",
  providerAccountId: "phone-number-123",
  providerMessageId: "wamid.123",
  status: "delivered",
  providerTimestamp: "2026-12-24T06:00:00.000Z",
  receivedAt: "2026-12-24T06:00:01.000Z",
  evidenceHash: "sha256:evidence"
};

test("persists only minimal verified evidence for a known outbox key", async () => {
  const { repository, calls } = harness();
  assert.deepEqual(await repository.record(evidence), { outcome: "recorded" });
  assert.equal(calls.length, 3);
  assert.match(calls[1].sql, /ON CONFLICT\(idempotency_key,provider_account_id,provider_message_id,status,provider_timestamp\) DO NOTHING/);
});

test("ignores signed provider statuses unrelated to this Core outbox", async () => {
  const { repository, calls } = harness({ known: false });
  assert.deepEqual(await repository.record(evidence), { outcome: "unmatched" });
  assert.equal(calls.length, 1);
});

test("rejects conflicting duplicate evidence hashes", async () => {
  const { repository } = harness({ storedHash: "sha256:different" });
  assert.deepEqual(await repository.record(evidence), {
    outcome: "rejected", code: "DELIVERY_EVIDENCE_CONFLICT"
  });
});

test("rejects invalid status and malformed provider timestamps before SQL", async () => {
  const { repository, calls } = harness();
  assert.deepEqual(await repository.record({ ...evidence, status: "queued" }), {
    outcome: "rejected", code: "INVALID_DELIVERY_EVIDENCE"
  });
  assert.equal(calls.length, 0);
});

test("queries evidence by opaque outbox idempotency key", async () => {
  const rows = [{ provider_message_id: "wamid.123", status: "delivered" }];
  const { repository, calls } = harness({ rows });
  assert.deepEqual(await repository.findByIdempotencyKey({ idempotencyKey: evidence.idempotencyKey, providerAccountId: evidence.providerAccountId }), rows);
  assert.match(calls[0].sql, /WHERE idempotency_key=\? AND provider_account_id=\?/);
});
