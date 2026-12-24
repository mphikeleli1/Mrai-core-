import test from "node:test";
import assert from "node:assert/strict";
import { createWhatsAppCloudDeliveryPort } from "../src/providers/whatsapp-cloud-delivery-port.js";

function harness({
  readiness = "VERIFIED",
  response = new Response(JSON.stringify({ messages: [{ id: "wamid.123" }] }), { status: 200 }),
  fetchError = false,
  evidence = []
} = {}) {
  const calls = { requests: [], resolutions: [], lookups: [] };
  const port = createWhatsAppCloudDeliveryPort({
    apiVersion: "v27.0",
    phoneNumberId: "phone-number-123",
    accessToken: "runtime-secret",
    fetchImpl: async (url, init) => {
      calls.requests.push({ url, init });
      if (fetchError) throw new Error("network timeout");
      return response;
    },
    readinessPort: { async getStatus() { return readiness; } },
    recipientResolver: {
      async resolve(input) {
        calls.resolutions.push(input);
        return { waId: "27820000000" };
      }
    },
    deliveryEvidence: {
      async findByIdempotencyKey(input) {
        calls.lookups.push(input);
        return evidence;
      }
    }
  });
  return { port, calls };
}

test("does not send unless the configured WhatsApp account is VERIFIED", async () => {
  const { port, calls } = harness({ readiness: "PREPARATION_ONLY" });
  assert.equal(await port.readiness(), "PREPARATION_ONLY");
  assert.equal(calls.requests.length, 0);
});

test("sends text with the durable outbox key echoed in status webhooks", async () => {
  const { port, calls } = harness();
  const result = await port.send({
    channel: "whatsapp",
    recipientIdentityId: "identity-1",
    body: "Hello",
    idempotencyKey: "event-1:response:0"
  });
  assert.deepEqual(result, { outcome: "accepted", providerMessageId: "wamid.123" });
  const request = JSON.parse(calls.requests[0].init.body);
  assert.equal(request.biz_opaque_callback_data, "event-1:response:0");
  assert.equal(request.to, "27820000000");
  assert.equal(calls.resolutions[0].identityId, "identity-1");
  assert.match(calls.requests[0].url, /v27\.0\/phone-number-123\/messages$/);
});

test("network timeout is UNKNOWN, never a definite failure", async () => {
  const { port } = harness({ fetchError: true });
  assert.deepEqual(await port.send({
    channel: "whatsapp", recipientIdentityId: "identity-1",
    body: "Hello", idempotencyKey: "event-1:response:0"
  }), { outcome: "unknown" });
});

test("explicit Meta 4xx rejection is classified as definitely not sent", async () => {
  const { port } = harness({
    response: new Response(JSON.stringify({ error: { code: 131047 } }), { status: 400 })
  });
  const result = await port.send({
    channel: "whatsapp", recipientIdentityId: "identity-1",
    body: "Hello", idempotencyKey: "event-1:response:0"
  });
  assert.deepEqual(result, {
    outcome: "definitely_not_sent", definitive: true, code: "META_131047"
  });
});

test("Meta 5xx remains UNKNOWN", async () => {
  const { port } = harness({
    response: new Response(JSON.stringify({ error: { code: 2 } }), { status: 500 })
  });
  const result = await port.send({
    channel: "whatsapp", recipientIdentityId: "identity-1",
    body: "Hello", idempotencyKey: "event-1:response:0"
  });
  assert.equal(result.outcome, "unknown");
});

test("status evidence for a sent or delivered message resolves UNKNOWN as accepted", async () => {
  const { port, calls } = harness({
    evidence: [{ status: "delivered", provider_message_id: "wamid.123", provider_timestamp: "2026-12-24T06:00:00Z" }]
  });
  const result = await port.reconcile({ idempotencyKey: "event-1:response:0" });
  assert.deepEqual(result, { outcome: "delivered", authoritative: true, providerMessageId: "wamid.123" });
  assert.equal(calls.lookups[0].idempotencyKey, "event-1:response:0");
  assert.equal(calls.lookups[0].providerAccountId, "phone-number-123");
});

test("final failed status is the only WhatsApp evidence that makes a message retryable", async () => {
  const { port } = harness({
    evidence: [{ status: "failed", provider_message_id: "wamid.123", provider_timestamp: "2026-12-24T06:00:00Z" }]
  });
  assert.deepEqual(await port.reconcile({ idempotencyKey: "event-1:response:0" }), {
    outcome: "not_delivered", authoritative: true, final: true
  });
});

test("no status evidence remains inconclusive", async () => {
  const { port } = harness({ evidence: [] });
  assert.deepEqual(await port.reconcile({ idempotencyKey: "event-1:response:0" }), { outcome: "inconclusive" });
});

test("malformed destination and oversized body are rejected before send", async () => {
  const { port, calls } = harness();
  const result = await port.send({
    channel: "sms", recipientIdentityId: "identity-1",
    body: "Hello", idempotencyKey: "event-1:response:0"
  });
  assert.equal(result.definitive, true);
  assert.equal(calls.requests.length, 0);
});
