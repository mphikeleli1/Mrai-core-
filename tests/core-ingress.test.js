import test from "node:test";
import assert from "node:assert/strict";
import { createCore, validateEnvelope } from "../src/core/handle-event.js";

const base = {
  eventId: "evt-1",
  identity: { actorId: "actor-1" },
  receivedAt: "2026-12-24T06:00:00.000Z"
};

function harness({ proposal, verify = true, interpretError = false } = {}) {
  const calls = { interpretations: [], verifications: [], audits: [], sideEffects: 0 };
  const core = createCore({
    interpreter: {
      async interpret(input) {
        calls.interpretations.push(input);
        if (interpretError) throw new Error("model unavailable");
        return proposal ?? { summary: "Find work", confidence: 0.9, entities: [] };
      }
    },
    protocolVerifier: {
      async verify(input) {
        calls.verifications.push(input);
        return verify;
      }
    },
    audit: { async record(entry) { calls.audits.push(entry); } }
  });
  return { core, calls };
}

test("text always passes through the one interpreter boundary", async () => {
  const { core, calls } = harness();
  const result = await core.handle({ ...base, eventType: "text", content: "Find me work" });
  assert.equal(calls.interpretations.length, 1);
  assert.equal(calls.verifications.length, 0);
  assert.equal(result.outcome, "proposal_ready");
  assert.equal(result.sideEffects, false);
  assert.equal(calls.sideEffects, 0);
});

test("voice transcript uses the same interpreter boundary", async () => {
  const { core, calls } = harness();
  const result = await core.handle({ ...base, eventType: "voice_transcript", content: "Find me work" });
  assert.equal(calls.interpretations.length, 1);
  assert.equal(calls.interpretations[0].modality, "voice_transcript");
  assert.equal(result.sideEffects, false);
});

test("ambiguous interpretation asks for clarification and has no side effects", async () => {
  const { core } = harness({ proposal: { summary: "Find work", confidence: 0.2, entities: [] } });
  const result = await core.handle({ ...base, eventType: "text", content: "Help me" });
  assert.equal(result.outcome, "clarification_required");
  assert.equal(result.sideEffects, false);
});

test("interpreter failure fails closed", async () => {
  const { core } = harness({ interpretError: true });
  const result = await core.handle({ ...base, eventType: "text", content: "Find work" });
  assert.equal(result.code, "INTERPRETATION_UNAVAILABLE");
  assert.equal(result.sideEffects, false);
});

test("verified structured events use the verifier and never the interpreter", async () => {
  const { core, calls } = harness();
  const result = await core.handle({
    ...base, eventType: "button", payload: { action: "continue" }, providerProof: { signature: "opaque" }
  });
  assert.equal(calls.verifications.length, 1);
  assert.equal(calls.interpretations.length, 0);
  assert.equal(result.outcome, "verified_event_received");
  assert.equal(result.sideEffects, false);
});

test("unverified structured events are rejected", async () => {
  const { core } = harness({ verify: false });
  const result = await core.handle({
    ...base, eventType: "button", payload: { action: "approve" }, providerProof: { signature: "bad" }
  });
  assert.equal(result.code, "STRUCTURED_EVENT_UNVERIFIED");
  assert.equal(result.sideEffects, false);
});

test("malformed and unsupported envelopes are rejected before dependencies run", () => {
  assert.equal(validateEnvelope({ ...base, eventType: "text", content: "" }), "INVALID_FREE_FORM_CONTENT");
  assert.equal(validateEnvelope({ ...base, eventType: "regex_command", content: "YES" }), "UNSUPPORTED_EVENT_TYPE");
});
