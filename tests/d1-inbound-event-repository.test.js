import test from "node:test";
import assert from "node:assert/strict";
import { createD1InboundEventRepository } from "../src/infrastructure/d1-inbound-event-repository.js";

function harness({ changes = 1, success = true, returned = null } = {}) {
  const calls = [];
  const db = {
    prepare(sql) {
      return {
        sql,
        bind(...values) {
          const call = { sql, values };
          return {
            sql,
            values,
            async run() {
              calls.push(call);
              return { success, meta: { changes } };
            },
            async first() {
              calls.push(call);
              return returned;
            },
            async all() {
              calls.push(call);
              return { success, results: Array.isArray(returned) ? returned : [] };
            }
          };
        }
      };
    },
    async batch(statements) {
      const results = statements.map(statement => {
        calls.push({ sql: statement.sql, values: statement.values });
        return { success, meta: { changes } };
      });
      return results;
    }
  };
  return { repository: createD1InboundEventRepository(db), calls };
}

const event = {
  eventId: "internal-event-1",
  channel: "whatsapp",
  providerEventId: "wamid.provider-123",
  actorId: "actor-1",
  identityId: "identity-1",
  eventType: "text",
  payloadHash: "sha256:" + "c".repeat(64),
  receivedAt: "2026-12-24T06:00:00.000Z"
};

test("claims a new provider event with a durable unique channel/event key", async () => {
  const { repository, calls } = harness();
  assert.deepEqual(await repository.claim(event), { outcome: "claimed" });
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /ON CONFLICT\(channel,provider_event_id\) DO NOTHING/);
  assert.equal(calls[0].values[2], event.providerEventId);
  assert.equal(calls[0].values[6], event.payloadHash);
  assert.match(calls[0].sql, /payload_hash/);
});

test("identifies provider redelivery without claiming it again", async () => {
  const { repository } = harness({ changes: 0 });
  assert.deepEqual(await repository.claim(event), { outcome: "duplicate" });
});

test("does not treat ambiguous D1 results as a successful claim", async () => {
  const { repository } = harness({ changes: 0, success: false });
  await assert.rejects(() => repository.claim(event), /claim failed/);
});

test("rejects malformed event identity before issuing SQL", async () => {
  const { repository, calls } = harness();
  const result = await repository.claim({ ...event, providerEventId: "" });
  assert.deepEqual(result, { outcome: "rejected", code: "INVALID_INBOUND_EVENT" });
  assert.equal(calls.length, 0);
});

test("processing lease increments and returns its fencing token atomically", async () => {
  const row = { event_id: event.eventId, fencing_token: 7, processing_owner: "worker-b" };
  const { repository, calls } = harness({ returned: row });
  assert.deepEqual(await repository.claimProcessing({
    eventId: event.eventId,
    workerId: "worker-b",
    now: "2026-12-24T06:00:00Z",
    leaseExpiresAt: "2026-12-24T06:00:30Z"
  }), row);
  assert.match(calls[0].sql, /fencing_token=fencing_token\+1/);
  assert.match(calls[0].sql, /lease_expires_at<=\?/);
  assert.match(calls[0].sql, /RETURNING event_id,fencing_token/);
});

test("expired or invalid processing lease is not acquired", async () => {
  const { repository, calls } = harness({ returned: null });
  assert.equal(await repository.claimProcessing({
    eventId: event.eventId,
    workerId: "worker-a",
    now: "2026-12-24T06:00:30Z",
    leaseExpiresAt: "2026-12-24T06:00:20Z"
  }), null);
  assert.equal(calls.length, 0);
});

test("interpretation persistence is fenced to the current processing owner", async () => {
  const { repository, calls } = harness();
  assert.equal(await repository.persistInterpretation({
    eventId: event.eventId,
    workerId: "worker-b",
    fencingToken: 7,
    taskId: "task-1",
    threadId: "thread-1",
    resultCiphertext: new Uint8Array([1, 2, 3]),
    resultHash: "sha256:result"
  }), true);
  assert.match(calls[0].sql, /processing_owner=\?/);
  assert.match(calls[0].sql, /fencing_token=\?/);
  assert.match(calls[0].sql, /result_ciphertext IS NULL/);
  assert.match(calls[0].sql, /SET task_id=\?,thread_id=\?/);
  assert.equal(calls[0].values[0], "task-1");assert.equal(calls[0].values[1], "thread-1");
});

test("persists a clarification result without inventing a task or request thread", async () => {
  const { repository, calls } = harness();
  assert.equal(await repository.persistInterpretation({
    eventId: event.eventId, workerId: "worker-b", fencingToken: 7,
    taskId: null, threadId: null,
    resultCiphertext: new Uint8Array([9, 8, 7]), resultHash: "sha256:clarification"
  }), true);
  assert.equal(calls[0].values[0], null); assert.equal(calls[0].values[1], null);
});

test("rejects a partial task/thread association", async () => {
  const { repository, calls } = harness();
  assert.equal(await repository.persistInterpretation({
    eventId: event.eventId, workerId: "worker-b", fencingToken: 7,
    taskId: "task-1", threadId: null,
    resultCiphertext: new Uint8Array([1]), resultHash: "sha256:partial"
  }), false);
  assert.equal(calls.length, 0);
});
test("outbox records are inserted as one batch before provider dispatch", async () => {
  const { repository, calls } = harness({ returned: {
    message_id: "message-1",
    channel: "whatsapp",
    recipient_identity_id: "identity-1",
    idempotency_key: "event-1:response-0",
    payload_hash: "sha256:payload",
    event_status: "RESPONSE_PENDING"
  } });
  assert.equal(await repository.enqueueResponses({
    eventId: event.eventId,
    channel: event.channel,
    recipientIdentityId: event.identityId,
    createdAt: event.receivedAt,
    responses: [{
      messageId: "message-1",
      idempotencyKey: "event-1:response-0",
      payloadCiphertext: new Uint8Array([4, 5]),
      payloadHash: "sha256:payload"
    }]
  }), true);
  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /status='RESPONSE_PENDING'/);
  assert.match(calls[0].sql, /identity_id=\?/);
  assert.match(calls[1].sql, /JOIN inbound_events/);
  assert.match(calls[0].sql, /ON CONFLICT\(inbound_event_id,response_index\) DO NOTHING/);
});

test("dispatch lease is available only for READY messages and returns a fence", async () => {
  const row = { message_id: "message-1", fencing_token: 3, dispatch_owner: "sender-1" };
  const { repository, calls } = harness({ returned: row });
  assert.deepEqual(await repository.claimDispatch({
    messageId: "message-1",
    workerId: "sender-1",
    now: "2026-12-24T06:00:00Z",
    leaseExpiresAt: "2026-12-24T06:00:30Z"
  }), row);
  assert.match(calls[0].sql, /status='READY'/);
  assert.match(calls[0].sql, /fencing_token=fencing_token\+1/);
});

test("sent acknowledgement requires the exact dispatch fence", async () => {
  const { repository, calls } = harness();
  assert.equal(await repository.markSent({
    messageId: "message-1",
    workerId: "sender-1",
    fencingToken: 3,
    providerMessageId: "provider-message-9",
    providerAccountId: "green-instance-1",
    sentAt: "2026-12-24T06:00:02Z"
  }), true);
  assert.match(calls[0].sql, /dispatch_owner=\?/);
  assert.match(calls[0].sql, /fencing_token=\?/);
});

test("ambiguous send can be marked UNKNOWN but is never reset to READY here", async () => {
  const { repository, calls } = harness();
  assert.equal(await repository.markUnknown({
    messageId: "message-1",
    workerId: "sender-1",
    fencingToken: 3,
    updatedAt: "2026-12-24T06:00:03Z"
  }), true);
  assert.match(calls[0].sql, /status='UNKNOWN'/);
  assert.doesNotMatch(calls[0].sql, /status='READY'/);
});

test("inbound completion waits until every outbox message is SENT", async () => {
  const { repository, calls } = harness();
  assert.equal(await repository.markCompleted({
    eventId: event.eventId,
    outcomeCode: "REPLY_DELIVERED",
    completedAt: "2026-12-24T06:00:05Z"
  }), true);
  assert.match(calls[0].sql, /NOT EXISTS/);
  assert.match(calls[0].sql, /status<>'SENT'/);
  assert.match(calls[0].sql, /status='RESPONSE_PENDING'/);
});

test("duplicate event lookup returns persisted state without interpreting again", async () => {
  const row = { event_id: event.eventId, thread_id:"thread-1", task_id:"task-1", status: "RESPONSE_PENDING", result_hash: "sha256:result" };
  const { repository, calls } = harness({ returned: row });
  assert.deepEqual(await repository.getByProviderEvent({
    channel: event.channel,
    providerEventId: event.providerEventId
  }), row);
  assert.match(calls[0].sql, /WHERE channel=\? AND provider_event_id=\?/);
});

test("expired in-flight dispatches become UNKNOWN for reconciliation, never automatic resend", async () => {
  const { repository, calls } = harness({ changes: 2 });
  assert.equal(await repository.expireDispatchLeases({ now: "2026-12-24T06:01:00Z" }), 2);
  assert.match(calls[0].sql, /SET status='UNKNOWN'/);
  assert.match(calls[0].sql, /lease_expires_at<=\?/);
  assert.doesNotMatch(calls[0].sql, /SET status='READY'/);
});

test("ready outbox listing is bounded and excludes uncertain sends", async () => {
  const rows = [{ message_id: "m1", status: "READY" }];
  const { repository, calls } = harness({ returned: rows });
  assert.deepEqual(await repository.listReadyForDispatch({ limit: 10 }), rows);
  assert.match(calls[0].sql, /status='READY'/);
  assert.equal(calls[0].values[0], 10);
});

test("unknown outbox listing is a separate reconciliation queue", async () => {
  const rows = [{ message_id: "m2", status: "UNKNOWN" }];
  const { repository, calls } = harness({ returned: rows });
  assert.deepEqual(await repository.listUnknownForReconciliation({ limit: 5 }), rows);
  assert.match(calls[0].sql, /status='UNKNOWN'/);
  assert.equal(calls[0].values[0], 5);
});

test("definitive pre-send failure is fenced to the current dispatch owner", async () => {
  const { repository, calls } = harness();
  assert.equal(await repository.markFailed({
    messageId: "message-1",
    workerId: "sender-1",
    fencingToken: 3,
    failureCode: "OUTBOUND_PAYLOAD_UNREADABLE",
    failedAt: "2026-12-24T06:00:03Z"
  }), true);
  assert.match(calls[0].sql, /status='FAILED'/);
  assert.match(calls[0].sql, /dispatch_owner=\?/);
  assert.match(calls[0].sql, /fencing_token=\?/);
});

test("reconciliation claim is fenced and only acquires UNKNOWN messages", async () => {
  const row = { message_id: "message-1", inbound_event_id: event.eventId, fencing_token: 8 };
  const { repository, calls } = harness({ returned: row });
  assert.deepEqual(await repository.claimReconciliation({
    messageId: "message-1", workerId: "reconciler-1",
    now: "2026-12-24T06:00:00Z", leaseExpiresAt: "2026-12-24T06:00:30Z"
  }), row);
  assert.match(calls[0].sql, /status='UNKNOWN'/);
  assert.match(calls[0].sql, /status='RECONCILING'/);
  assert.match(calls[0].sql, /fencing_token=fencing_token\+1/);
});

test("authoritative delivered lookup records SENT under reconciliation fence", async () => {
  const { repository, calls } = harness();
  assert.equal(await repository.markReconciledSent({
    messageId: "message-1", workerId: "reconciler-1", fencingToken: 8,
    providerMessageId: "provider-msg-4", providerAccountId: "green-instance-1", reconciledAt: "2026-12-24T06:01:00Z"
  }), true);
  assert.match(calls[0].sql, /status='SENT'/);
  assert.match(calls[0].sql, /status='RECONCILING'/);
  assert.match(calls[0].sql, /fencing_token=\?/);
});

test("authoritative final not-delivered lookup returns message to READY for same idempotency key", async () => {
  const { repository, calls } = harness();
  assert.equal(await repository.markReconciledNotSent({
    messageId: "message-1", workerId: "reconciler-1", fencingToken: 8,
    reconciledAt: "2026-12-24T06:01:00Z"
  }), true);
  assert.match(calls[0].sql, /status='READY'/);
  assert.match(calls[0].sql, /status='RECONCILING'/);
  assert.match(calls[0].sql, /provider_message_id=NULL/);
});

test("inconclusive reconciliation preserves UNKNOWN", async () => {
  const { repository, calls } = harness();
  assert.equal(await repository.markReconciliationInconclusive({
    messageId: "message-1", workerId: "reconciler-1", fencingToken: 8,
    reconciledAt: "2026-12-24T06:01:00Z"
  }), true);
  assert.match(calls[0].sql, /status='UNKNOWN'/);
  assert.match(calls[0].sql, /status='RECONCILING'/);
});

test("expired reconciliation lease returns to UNKNOWN instead of READY", async () => {
  const { repository, calls } = harness({ changes: 1 });
  assert.equal(await repository.expireDispatchLeases({ now: "2026-12-24T06:01:00Z" }), 1);
  assert.match(calls[0].sql, /status IN \('DISPATCHING','RECONCILING'\)/);
  assert.match(calls[0].sql, /SET status='UNKNOWN'/);
  assert.doesNotMatch(calls[0].sql, /SET status='READY'/);
});

test("temporary pre-send failure releases the dispatch lease back to READY",async()=>{const {repository,calls}=harness();assert.equal(await repository.releaseDispatch({messageId:"message-1",workerId:"sender-1",fencingToken:3,updatedAt:"2026-12-24T06:00:03Z"}),true);assert.match(calls[0].sql,/status='READY'/);assert.match(calls[0].sql,/dispatch_owner=NULL/);assert.match(calls[0].sql,/fencing_token=\?/);});
