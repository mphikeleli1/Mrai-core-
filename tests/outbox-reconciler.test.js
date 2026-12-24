import test from "node:test";
import assert from "node:assert/strict";
import { createOutboxReconciler } from "../src/core/outbox-reconciler.js";

function harness({ readiness = "VERIFIED", result = null, error = false } = {}) {
  const calls = { list: 0, claims: [], lookups: [], sent: [], notSent: [], inconclusive: [], completed: [] };
  const inboundEvents = {
    async listUnknownForReconciliation() {
      calls.list += 1;
      return [{ message_id: "message-1" }];
    },
    async claimReconciliation(input) {
      calls.claims.push(input);
      return {
        message_id: "message-1",
        inbound_event_id: "event-1",
        channel: "whatsapp",
        recipient_identity_id: "identity-1",
        payload_hash: "sha256:payload",
        idempotency_key: "event-1:response:0",
        fencing_token: 9,
        attempt_count: 1
      };
    },
    async markReconciledSent(input) { calls.sent.push(input); return true; },
    async markReconciledNotSent(input) { calls.notSent.push(input); return true; },
    async markReconciliationInconclusive(input) { calls.inconclusive.push(input); return true; },
    async markCompleted(input) { calls.completed.push(input); return true; }
  };
  const reconciler = createOutboxReconciler({
    inboundEvents,
    deliveryPort: {
      async readiness() { return readiness; },
      async reconcile(input) {
        calls.lookups.push(input);
        if (error) throw new Error("lookup unavailable");
        return result;
      }
    },
    clock: { now() { return "2026-12-24T06:00:00.000Z"; } }
  });
  return { reconciler, calls };
}

test("requires VERIFIED provider readiness before reconciliation lookup", async () => {
  const { reconciler, calls } = harness({ readiness: "PREPARATION_ONLY" });
  const result = await reconciler.reconcileBatch({ workerId: "reconciler-1" });
  assert.equal(result.outcome, "provider_not_ready");
  assert.equal(calls.list, 0);
  assert.equal(calls.lookups.length, 0);
});

test("authoritative delivered result marks SENT and attempts event finalisation", async () => {
  const { reconciler, calls } = harness({
    result: { outcome: "delivered", authoritative: true, providerMessageId: "wamid.123", providerAccountId: "instance-1" }
  });
  const result = await reconciler.reconcileBatch({ workerId: "reconciler-1" });
  assert.equal(result.confirmedSent, 1);
  assert.equal(calls.sent[0].fencingToken, 9);
  assert.equal(calls.completed[0].eventId, "event-1");
});

test("only authoritative final not-delivered evidence makes a message retryable", async () => {
  const { reconciler, calls } = harness({
    result: { outcome: "not_delivered", authoritative: true, final: true }
  });
  const result = await reconciler.reconcileBatch({ workerId: "reconciler-1" });
  assert.equal(result.confirmedNotSent, 1);
  assert.equal(calls.notSent.length, 1);
  assert.equal(calls.inconclusive.length, 0);
});

test("non-final not-found result remains UNKNOWN", async () => {
  const { reconciler, calls } = harness({
    result: { outcome: "not_delivered", authoritative: true, final: false }
  });
  const result = await reconciler.reconcileBatch({ workerId: "reconciler-1" });
  assert.equal(result.inconclusive, 1);
  assert.equal(calls.inconclusive.length, 1);
  assert.equal(calls.notSent.length, 0);
});

test("provider lookup error preserves UNKNOWN", async () => {
  const { reconciler, calls } = harness({ error: true });
  const result = await reconciler.reconcileBatch({ workerId: "reconciler-1" });
  assert.equal(result.inconclusive, 1);
  assert.equal(calls.inconclusive.length, 1);
});

test("unrecognised provider result is inconclusive, never a retry signal", async () => {
  const { reconciler, calls } = harness({ result: { outcome: "not_found" } });
  const result = await reconciler.reconcileBatch({ workerId: "reconciler-1" });
  assert.equal(result.inconclusive, 1);
  assert.equal(calls.notSent.length, 0);
});

test("malformed request does not call provider", async () => {
  const { reconciler, calls } = harness();
  const result = await reconciler.reconcileBatch({ workerId: "", limit: 0 });
  assert.equal(result.code, "INVALID_RECONCILIATION_REQUEST");
  assert.equal(calls.lookups.length, 0);
});
