import test from "node:test";
import assert from "node:assert/strict";
import { createD1IdentityRepository } from "../src/infrastructure/d1-identity-repository.js";

test("looks up only an active identity using channel and opaque subject hash", async () => {
  let captured;
  const expected = {
    actorId: "actor-1",
    identityId: "identity-1",
    verifiedAt: "2026-12-24T06:00:00.000Z",
    revokedAt: null
  };
  const db = {
    prepare(sql) {
      captured = { sql };
      return {
        bind(...values) {
          captured.values = values;
          return { async first() { return expected; } };
        }
      };
    }
  };
  const repository = createD1IdentityRepository(db);
  assert.equal(await repository.findActiveIdentity({ channel: "whatsapp", subjectHash: "a".repeat(64) }), expected);
  assert.match(captured.sql, /channel_identities/);
  assert.match(captured.sql, /revoked_at IS NULL/);
  assert.deepEqual(captured.values, ["whatsapp", "a".repeat(64)]);
});

test("requires a D1 database binding", () => {
  assert.throws(() => createD1IdentityRepository({}), /D1 database binding/);
});

test("fails if the D1 statement does not provide first()", async () => {
  const repository = createD1IdentityRepository({ prepare() { return { bind() { return {}; } }; } });
  await assert.rejects(repository.findActiveIdentity({ channel: "whatsapp", subjectHash: "a".repeat(64) }), /first/);
});
