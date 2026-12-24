import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  createMetaWebhookSignatureVerifier,
  createWhatsAppStatusWebhookHandler
} from "../src/providers/whatsapp-status-webhook.js";

function payload(status = "delivered", extra = {}) {
  return {
    object: "whatsapp_business_account",
    entry: [{
      id: "waba-1",
      changes: [{
        field: "messages",
        value: {
          metadata: { phone_number_id: "phone-number-123" },
          statuses: [{
            id: "wamid.123",
            status,
            timestamp: "1798092000",
            biz_opaque_callback_data: "event-1:response:0",
            ...extra
          }]
        }
      }]
    }]
  };
}
function harness({ authentic = true, recordOutcome = "recorded" } = {}) {
  const calls = { verifies: [], records: [] };
  const handler = createWhatsAppStatusWebhookHandler({
    verifySignature: {
      async verify(input) {
        calls.verifies.push(input);
        return authentic;
      }
    },
    deliveryEvidence: {
      async record(input) {
        calls.records.push(input);
        return { outcome: recordOutcome };
      }
    },
    expectedWabaId: "waba-1",
    expectedPhoneNumberId: "phone-number-123",
    clock: { now() { return "2026-12-24T06:00:01.000Z"; } },
    hash: async () => "sha256:stable"
  });
  return { handler, calls };
}
const raw = value => new TextEncoder().encode(JSON.stringify(value));

test("verifies provider proof before parsing or persisting status evidence", async () => {
  const { handler, calls } = harness({ authentic: false });
  const result = await handler.handle({ rawBody: raw(payload()), signatureHeader: "sha256=invalid" });
  assert.equal(result.code, "INVALID_PROVIDER_SIGNATURE");
  assert.equal(calls.records.length, 0);
});

test("persists minimal status evidence correlated by opaque callback data", async () => {
  const { handler, calls } = harness();
  const result = await handler.handle({ rawBody: raw(payload()), signatureHeader: "sha256=verified" });
  assert.deepEqual(result, { outcome: "accepted", recorded: 1, duplicates: 0, ignored: 0 });
  assert.equal(calls.records[0].idempotencyKey, "event-1:response:0");
  assert.equal(calls.records[0].providerMessageId, "wamid.123");
  assert.equal(calls.records[0].providerAccountId, "phone-number-123");
  assert.equal(calls.records[0].status, "delivered");
  assert.equal(calls.records[0].evidenceHash, "sha256:stable");
});

test("duplicate status webhooks are acknowledged idempotently", async () => {
  const { handler } = harness({ recordOutcome: "duplicate" });
  const result = await handler.handle({ rawBody: raw(payload("sent")), signatureHeader: "sha256=verified" });
  assert.equal(result.duplicates, 1);
});

test("ignores statuses without a Core callback correlation key", async () => {
  const { handler, calls } = harness();
  const result = await handler.handle({
    rawBody: raw(payload("delivered", { biz_opaque_callback_data: undefined })),
    signatureHeader: "sha256=verified"
  });
  assert.equal(result.ignored, 1);
  assert.equal(calls.records.length, 0);
});

test("rejects malformed JSON after signature verification", async () => {
  const { handler } = harness();
  const result = await handler.handle({ rawBody: new TextEncoder().encode("{"), signatureHeader: "sha256=verified" });
  assert.equal(result.code, "INVALID_PROVIDER_JSON");
});

test("rejects oversized webhook bodies before verification", async () => {
  const { handler, calls } = harness();
  const result = await handler.handle({ rawBody: new Uint8Array(1024 * 1024 + 1), signatureHeader: "sha256=verified" });
  assert.equal(result.code, "INVALID_WEBHOOK_BODY");
  assert.equal(calls.verifies.length, 0);
});

test("Meta HMAC verifier checks the exact raw bytes", async () => {
  const appSecret = "test-app-secret";
  const rawBody = raw(payload());
  const signature = "sha256=" + createHmac("sha256", appSecret).update(rawBody).digest("hex");
  const verifier = createMetaWebhookSignatureVerifier({ appSecret });
  assert.equal(await verifier.verify({ rawBody, signatureHeader: signature }), true);
  assert.equal(await verifier.verify({ rawBody, signatureHeader: "sha256=" + "0".repeat(64) }), false);
});

test("ignores a signed status from another WhatsApp phone number", async () => {
  const { handler, calls } = harness();
  const otherAccount = payload();
  otherAccount.entry[0].changes[0].value.metadata.phone_number_id = "different-phone-id";
  const result = await handler.handle({ rawBody: raw(otherAccount), signatureHeader: "sha256=verified" });
  assert.deepEqual(result, { outcome: "accepted", recorded: 0, duplicates: 0, ignored: 0 });
  assert.equal(calls.records.length, 0);
});
