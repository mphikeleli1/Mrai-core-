import test from "node:test";
import assert from "node:assert/strict";
import { createD1InboundEventRepository } from "../src/infrastructure/d1-inbound-event-repository.js";

function harness({ changes = 1, success = true } = {}) {
  const calls = [];
  const db = {
    prepare(sql) {
      return {
        sql,
        bind(...values) {
          return {
            sql,
            values,
            async run() {
              calls.push({ sql, values });
              return { success, meta: { changes } };
            }
          };
        }
      };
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
  receivedAt: "2026-12-24T06:00:00.000Z"
};

test("claims a new provider event with a durable unique channel/event key", async () => {
  const { repository, calls } = harness();
  assert.deepEqual(await repository.claim(event), { outcome: "claimed" });
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /ON CONFLICT\(channel,provider_event_id\) DO NOTHING/);
  assert.equal(calls[0].values[2], event.providerEventId);
});

test("identifies provider redelivery without claiming it again", async () => {
  const { repository } = harness({ changes: 0 });
  assert.deepEqual(await repository.claim(event), { outcome: "duplicate" });
});

test("does not treat ambiguous D1 results as a successful claim", async () => {
  const { repository } = harness({ changes: 0, success: false });
  await assert.rejects(() => repository.claim(event), /claim failed/);
});

test("marks only an unfinished inbound event completed", async () => {
  const { repository, calls } = harness();
  assert.equal(await repository.markCompleted({
    channel: event.channel,
    providerEventId: event.providerEventId,
    outcomeCode: "CLARIFICATION_REQUIRED",
    completedAt: "2026-12-24T06:00:01.000Z"
  }), true);
  assert.match(calls[0].sql, /status IN \('RECEIVED','PROCESSING'\)/);
});

test("rejects malformed event identity before issuing SQL", async () => {
  const { repository, calls } = harness();
  const result = await repository.claim({ ...event, providerEventId: "" });
  assert.deepEqual(result, { outcome: "rejected", code: "INVALID_INBOUND_EVENT" });
  assert.equal(calls.length, 0);
});
