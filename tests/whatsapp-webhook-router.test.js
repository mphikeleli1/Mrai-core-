import test from "node:test";
import assert from "node:assert/strict";
import { createWhatsAppWebhookRouter } from "../src/transport/whatsapp-webhook-router.js";

function harness({ outcome = { outcome: "accepted" }, throws = false } = {}) {
  const calls = [];
  const router = createWhatsAppWebhookRouter({
    verifyToken: "verification-secret",
    statusHandler: {
      async handle(input) {
        calls.push(input);
        if (throws) throw new Error("handler unavailable");
        return outcome;
      }
    }
  });
  return { router, calls };
}

test("answers Meta webhook verification challenge only with the configured token", async () => {
  const { router } = harness();
  const good = await router.fetch(new Request(
    "https://mrai.example/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=verification-secret&hub.challenge=challenge-123"
  ));
  assert.equal(good.status, 200);
  assert.equal(await good.text(), "challenge-123");

  const bad = await router.fetch(new Request(
    "https://mrai.example/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=challenge-123"
  ));
  assert.equal(bad.status, 403);
});

test("passes exact raw bytes and signature header to the verifier", async () => {
  const { router, calls } = harness();
  const body = "{\"object\":\"whatsapp_business_account\"}";
  const response = await router.fetch(new Request("https://mrai.example/webhooks/whatsapp", {
    method: "POST",
    headers: { "content-type": "application/json", "x-hub-signature-256": "sha256=abc" },
    body
  }));
  assert.equal(response.status, 200);
  assert.equal(new TextDecoder().decode(calls[0].rawBody), body);
  assert.equal(calls[0].signatureHeader, "sha256=abc");
});

test("returns 401 for invalid provider signatures", async () => {
  const { router } = harness({ outcome: { outcome: "rejected", code: "INVALID_PROVIDER_SIGNATURE" } });
  const response = await router.fetch(new Request("https://mrai.example/webhooks/whatsapp", {
    method: "POST", body: "{}"
  }));
  assert.equal(response.status, 401);
});

test("returns 503 when status evidence cannot be durably stored", async () => {
  const { router } = harness({ outcome: { outcome: "unavailable", code: "EVIDENCE_PERSISTENCE_UNAVAILABLE" } });
  const response = await router.fetch(new Request("https://mrai.example/webhooks/whatsapp", {
    method: "POST", body: "{}"
  }));
  assert.equal(response.status, 503);
});

test("rejects oversized payloads before reading them", async () => {
  const { router, calls } = harness();
  const response = await router.fetch(new Request("https://mrai.example/webhooks/whatsapp", {
    method: "POST", headers: { "content-length": "1048577" }, body: "{}"
  }));
  assert.equal(response.status, 413);
  assert.equal(calls.length, 0);
});

test("rejects unsupported methods and paths", async () => {
  const { router } = harness();
  assert.equal((await router.fetch(new Request("https://mrai.example/webhooks/whatsapp", { method: "PUT" }))).status, 405);
  assert.equal((await router.fetch(new Request("https://mrai.example/other"))).status, 404);
});
