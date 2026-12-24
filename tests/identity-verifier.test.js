import test from "node:test";
import assert from "node:assert/strict";
import { createIdentityVerifier } from "../src/core/identity-verifier.js";

const active = {
  actorId: "actor-1",
  identityId: "identity-1",
  verifiedAt: "2026-12-24T06:00:00.000Z",
  revokedAt: null
};
function harness({ claims, identity = active, proofError = false, lookupError = false } = {}) {
  const calls = { proof: [], lookup: [] };
  const verifier = createIdentityVerifier({
    proofVerifier: {
      async verify(proof, context) {
        calls.proof.push({ proof, context });
        if (proofError) throw new Error("bad signature");
        return claims ?? { verified: true, channel: "whatsapp", subjectHash: "a".repeat(64) };
      }
    },
    identityRepository: {
      async findActiveIdentity(query) {
        calls.lookup.push(query);
        if (lookupError) throw new Error("D1 unavailable");
        return identity;
      }
    }
  });
  return { verifier, calls };
}

test("resolves a signed channel proof to a persisted actor binding", async () => {
  const { verifier, calls } = harness();
  const result = await verifier.verify({
    eventId: "evt-1",
    receivedAt: "2026-12-24T06:00:00.000Z",
    identityProof: { signature: "provider-signed" },
    identity: { actorId: "attacker-selected" }
  });
  assert.deepEqual(result, {
    actorId: "actor-1",
    identityId: "identity-1",
    channel: "whatsapp",
    verifiedAt: active.verifiedAt
  });
  assert.equal(calls.lookup[0].channel, "whatsapp");
  assert.equal(calls.lookup[0].subjectHash, "a".repeat(64));
  assert.equal(Object.isFrozen(result), true);
});

test("rejects invalid provider proof without querying identity storage", async () => {
  const { verifier, calls } = harness({ proofError: true });
  assert.equal(await verifier.verify({ identityProof: { signature: "invalid" } }), null);
  assert.equal(calls.lookup.length, 0);
});

test("rejects unverified or malformed proof claims", async () => {
  for (const claims of [
    { verified: false, channel: "whatsapp", subjectHash: "a".repeat(64) },
    { verified: true, channel: "whatsapp", subjectHash: "raw-phone-number" },
    { verified: true, channel: "../admin", subjectHash: "a".repeat(64) }
  ]) {
    const { verifier, calls } = harness({ claims });
    assert.equal(await verifier.verify({ identityProof: { signature: "x" } }), null);
    assert.equal(calls.lookup.length, 0);
  }
});

test("unknown, revoked or malformed identity fails closed", async () => {
  for (const identity of [null, { ...active, revokedAt: "2026-12-24T06:00:00.000Z" }, { ...active, actorId: "" }]) {
    const { verifier } = harness({ identity });
    assert.equal(await verifier.verify({ identityProof: { signature: "x" } }), null);
  }
});

test("identity storage outage fails closed", async () => {
  const { verifier } = harness({ lookupError: true });
  assert.equal(await verifier.verify({ identityProof: { signature: "x" } }), null);
});

test("requires proof verification and identity lookup ports", () => {
  assert.throws(() => createIdentityVerifier({}), /proofVerifier.verify/);
  assert.throws(() => createIdentityVerifier({ proofVerifier: { verify() {} } }), /findActiveIdentity/);
});
