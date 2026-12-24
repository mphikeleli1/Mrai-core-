import test from "node:test";
import assert from "node:assert/strict";
import { createOutboundDispatcher } from "../src/core/outbound-dispatcher.js";

function harness({ readiness = "VERIFIED", opened = { body: "Reply text" }, sendResult = {
  outcome: "accepted", providerMessageId: "provider-msg-1", providerAccountId: "instance-1"
}, sendError = false } = {}) {
  const calls = { ready: 0, claims: [], sent: [], failed: [], unknown: [], released: [], sends: [], opened: [], completed: [] };
  const inboundEvents = {
    async listReadyForDispatch({ limit }) {
      calls.ready += 1;
      return [{ message_id: "message-1" }].slice(0, limit);
    },
    async claimDispatch(input) {
      calls.claims.push(input);
      return {
        message_id: "message-1",
        inbound_event_id: "event-1",
        channel: "whatsapp",
        recipient_identity_id: "identity-1",
        payload_ciphertext: new Uint8Array([1, 2]),
        payload_hash: "sha256:reply",
        idempotency_key: "event-1:response:0",
        fencing_token: 4
      };
    },
    async markSent(input) { calls.sent.push(input); return true; },
    async markFailed(input) { calls.failed.push(input); return true; },
    async releaseDispatch(input) { calls.released.push(input); return true; },
    async markUnknown(input) { calls.unknown.push(input); return true; },
    async markCompleted(input) { calls.completed.push(input); return true; }
  };
  const dispatcher = createOutboundDispatcher({
    inboundEvents,
    artifactSealer: {
      async open(input) {
        calls.opened.push(input);
        if (opened instanceof Error) throw opened;
        return opened;
      }
    },
    deliveryPort: {
      async readiness() { return readiness; },
      async send(input) {
        calls.sends.push(input);
        if (sendError) throw new Error("transport timeout");
        return sendResult;
      }
    },
    clock: { now() { return "2026-12-24T06:00:00.000Z"; } }
  });
  return { dispatcher, calls };
}

test("does not dispatch until provider readiness is VERIFIED", async () => {
  const { dispatcher, calls } = harness({ readiness: "PREPARATION_ONLY" });
  const result = await dispatcher.dispatchBatch({ workerId: "sender-1" });
  assert.equal(result.outcome, "provider_not_ready");
  assert.equal(calls.ready, 0);
  assert.equal(calls.sends.length, 0);
});

test("claims, decrypts and sends a durable reply with its idempotency key", async () => {
  const { dispatcher, calls } = harness();
  const result = await dispatcher.dispatchBatch({ workerId: "sender-1" });
  assert.deepEqual(result, {
    outcome: "processed", attempted: 1, sent: 1, failed: 0, unknown: 0, requeued: 0, leaseLost: 0, claimErrors: 0, finaliseErrors: 0
  });
  assert.equal(calls.sends[0].idempotencyKey, "event-1:response:0");
  assert.equal(calls.sent[0].fencingToken, 4);
  assert.equal(calls.completed[0].eventId, "event-1");
});

test("transport timeout becomes UNKNOWN and is not blindly retried", async () => {
  const { dispatcher, calls } = harness({ sendError: true });
  const result = await dispatcher.dispatchBatch({ workerId: "sender-1" });
  assert.equal(result.unknown, 1);
  assert.equal(calls.unknown.length, 1);
  assert.equal(calls.failed.length, 0);
  assert.equal(calls.sent.length, 0);
});

test("unreadable encrypted payload fails before any provider send", async () => {
  const { dispatcher, calls } = harness({ opened: new Error("decrypt failed") });
  const result = await dispatcher.dispatchBatch({ workerId: "sender-1" });
  assert.equal(result.failed, 1);
  assert.equal(calls.sends.length, 0);
  assert.equal(calls.failed[0].failureCode, "OUTBOUND_PAYLOAD_UNREADABLE");
});

test("temporary route lookup failure releases the lease for safe retry without a provider request",async()=>{const {dispatcher,calls}=harness({sendResult:{outcome:"retryable_not_sent",definitive:true,code:"RECIPIENT_RESOLUTION_UNAVAILABLE"}});const result=await dispatcher.dispatchBatch({workerId:"sender-1"});assert.equal(result.requeued,1);assert.equal(calls.released.length,1);assert.equal(calls.sends.length,1);assert.equal(calls.failed.length,0);assert.equal(calls.unknown.length,0);});

test("only a definitive provider rejection is recorded as not sent", async () => {
  const { dispatcher, calls } = harness({
    sendResult: { outcome: "definitely_not_sent", definitive: true, code: "INVALID_RECIPIENT" }
  });
  const result = await dispatcher.dispatchBatch({ workerId: "sender-1" });
  assert.equal(result.failed, 1);
  assert.equal(calls.failed[0].failureCode, "INVALID_RECIPIENT");
  assert.equal(calls.unknown.length, 0);
});

test("malformed dispatch request is rejected without provider calls", async () => {
  const { dispatcher, calls } = harness();
  const result = await dispatcher.dispatchBatch({ workerId: "", limit: 0 });
  assert.equal(result.code, "INVALID_DISPATCH_REQUEST");
  assert.equal(calls.sends.length, 0);
});

test("dispatches encrypted reply buttons without exposing their payload to the generic text path",async()=>{
 const buttons=[{type:"reply",buttonId:"consent:grant:request-1",buttonText:"Allow"},{type:"reply",buttonId:"consent:deny:request-1",buttonText:"No"}];
 const {dispatcher,calls}=harness({opened:{body:"May I save this private case?",buttons}});
 const result=await dispatcher.dispatchBatch({workerId:"sender-1"});
 assert.equal(result.sent,1);
 assert.deepEqual(calls.sends[0].buttons,buttons);
 assert.equal(calls.sends[0].body,"May I save this private case?");
});
test("fails closed on malformed encrypted interactive button payload",async()=>{
 const {dispatcher,calls}=harness({opened:{body:"May I save this private case?",buttons:[{type:"url",buttonId:"x",buttonText:"Go"}]}});
 const result=await dispatcher.dispatchBatch({workerId:"sender-1"});
 assert.equal(result.failed,1);
 assert.equal(calls.sends.length,0);
});
