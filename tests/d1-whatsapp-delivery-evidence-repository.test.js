import test from "node:test";
import assert from "node:assert/strict";
import {createD1WhatsAppDeliveryEvidenceRepository} from "../src/infrastructure/d1-whatsapp-delivery-evidence-repository.js";
function harness({known=true,storedHash="sha256:evidence",rows=[]}={}) {
  const calls=[];
  const db={
    prepare(sql) {
      return {
        bind(...values) {
          const call={sql,values};
          return {
            async first() {
              calls.push(call);
              if(/SELECT idempotency_key FROM outbound_messages/.test(sql)) return known?{idempotency_key:"outbox-key"}:null;
              if(/SELECT evidence_hash FROM outbound_delivery_evidence/.test(sql)) return storedHash?{evidence_hash:storedHash}:null;
              return null;
            },
            async run() {
              calls.push(call);
              return {success:true,meta:{changes:1}};
            },
            async all() {
              calls.push(call);
              return {success:true,results:rows};
            }
          };
        }
      };
    }
  };
  return {repository:createD1WhatsAppDeliveryEvidenceRepository(db),calls};
}
const evidence={evidenceId:"greenapi-status:evidence-1",providerAccountId:"instance-1",providerMessageId:"green-id-1",status:"delivered",providerTimestamp:"2026-12-24T06:00:00.000Z",receivedAt:"2026-12-24T06:00:01.000Z",evidenceHash:"sha256:evidence"};
test("correlates Green API idMessage to the persisted Core outbox row",async()=>{const {repository,calls}=harness();assert.deepEqual(await repository.record(evidence),{outcome:"recorded"});assert.match(calls[0].sql,/WHERE provider_message_id=\? AND provider_account_id=\?/);assert.deepEqual(calls[0].values,["green-id-1","instance-1"]);});
test("does not guess an outbox key for an unmatched provider message",async()=>{const {repository,calls}=harness({known:false});assert.deepEqual(await repository.record(evidence),{outcome:"unmatched"});assert.equal(calls.length,1);});
test("rejects conflicting duplicate evidence hashes",async()=>{const {repository}=harness({storedHash:"sha256:different"});assert.deepEqual(await repository.record(evidence),{outcome:"rejected",code:"DELIVERY_EVIDENCE_CONFLICT"});});
test("rejects unsupported status before SQL",async()=>{const {repository,calls}=harness();assert.deepEqual(await repository.record({...evidence,status:"queued"}),{outcome:"rejected",code:"INVALID_DELIVERY_EVIDENCE"});assert.equal(calls.length,0);});
test("queries evidence by internal idempotency key and Green API instance",async()=>{const {repository,calls}=harness({rows:[{provider_message_id:"green-id-1",status:"delivered"}]});assert.equal((await repository.findByIdempotencyKey({idempotencyKey:"outbox-key",providerAccountId:"instance-1"})).length,1);assert.match(calls[0].sql,/WHERE idempotency_key=\? AND provider_account_id=\?/);});
