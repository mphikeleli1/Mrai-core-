import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

const base = process.env.BENCHMARK_URL;
const token = process.env.BENCHMARK_TOKEN;
if (!base || !token) throw new Error("Set BENCHMARK_URL and BENCHMARK_TOKEN first.");
const syntheticPin = "4827";

async function call(payload) {
  const started = performance.now();
  const response = await fetch(new URL("/benchmark", base), {
    method: "POST",
    headers: { "content-type": "application/json", "x-benchmark-token": token },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45_000)
  });
  const elapsedMs = performance.now() - started;
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, JSON.stringify(body));
  return { body, elapsedMs };
}

const timings = [];
for (let i = 0; i < 3; i += 1) {
  const hashed = await call({ operation: "hash", pin: syntheticPin });
  assert.match(hashed.body.hash, /^\\$argon2id\\$v=19\\$m=65536,t=3,p=1\\$/);
  assert.equal(hashed.body.profile, "argon2id-v19-m65536-t3-p1");
  timings.push({ operation: "hash", roundTripMs: Math.round(hashed.elapsedMs), doElapsedMs: Math.round(hashed.body.elapsed_ms) });

  const verified = await call({ operation: "verify", pin: syntheticPin, hash: hashed.body.hash });
  assert.equal(verified.body.matches, true);
  timings.push({ operation: "verify-correct", roundTripMs: Math.round(verified.elapsedMs), doElapsedMs: Math.round(verified.body.elapsed_ms) });

  const rejected = await call({ operation: "verify", pin: "0000", hash: hashed.body.hash });
  assert.equal(rejected.body.matches, false);
  timings.push({ operation: "verify-wrong", roundTripMs: Math.round(rejected.elapsedMs), doElapsedMs: Math.round(rejected.body.elapsed_ms) });
}

console.log(JSON.stringify({
  result: "PASS",
  profile: "argon2id-v19-m65536-t3-p1",
  iterations: 3,
  timings,
  note: "Synthetic test PIN only. No real user PIN or account data was used."
}, null, 2));
