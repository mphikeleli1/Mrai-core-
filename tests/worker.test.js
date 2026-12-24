import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

test("does not expose WhatsApp webhook routes without all runtime bindings", async () => {
  const response = await worker.fetch(new Request(
    "https://mrai.example/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=x&hub.challenge=y"
  ), {});
  assert.equal(response.status, 503);
});

test("keeps user ingress closed until the complete Core composition is configured", async () => {
  const response = await worker.fetch(new Request("https://mrai.example/"), {});
  assert.equal(response.status, 503);
  assert.equal(await response.text(), "mrAI Core is not configured");
});
