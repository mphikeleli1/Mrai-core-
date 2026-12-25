import test from "node:test";import assert from "node:assert/strict";import{readFile}from"node:fs/promises";
test("shared work-record schema enforces owner, domain, encrypted payload and versions",async()=>{const s=await readFile(new URL("../schema/core.sql",import.meta.url),"utf8");assert.match(s,/CREATE TABLE work_records/);assert.match(s,/owner_actor_id TEXT NOT NULL REFERENCES actors\(actor_id\)/);assert.match(s,/domain TEXT NOT NULL CHECK \(domain IN \('professional-work','trades','nsfas','government'\)\)/);assert.match(s,/record_ciphertext BLOB NOT NULL/);assert.match(s,/record_version INTEGER NOT NULL CHECK \(record_version > 0\)/);assert.match(s,/PRIMARY KEY \(owner_actor_id, domain, record_type, record_id\)/);});

test("invoice numbering schema allocates unique sequences per owner, business, series and period",async()=>{
 const s=await readFile(new URL("../schema/core.sql",import.meta.url),"utf8");
 assert.match(s,/CREATE TABLE invoice_number_counters/);
 assert.match(s,/PRIMARY KEY \(owner_actor_id, business_ref, series, period\)/);
 assert.match(s,/CREATE TABLE invoice_number_reservations/);
 assert.match(s,/UNIQUE \(owner_actor_id, business_ref, invoice_number\)/);
 assert.match(s,/UNIQUE \(owner_actor_id, business_ref, series, period, sequence_number\)/);
});

test("Vault upload event schema prevents duplicate owner-event records and binds encrypted fingerprints",async()=>{
 const s=await readFile(new URL("../schema/core.sql",import.meta.url),"utf8");
 assert.match(s,/CREATE TABLE vault_upload_events/);
 assert.match(s,/encrypted_request_fingerprint BLOB NOT NULL/);
 assert.match(s,/PRIMARY KEY \(owner_actor_id, event_id\)/);
 assert.match(s,/status TEXT NOT NULL CHECK \(status IN \('PENDING', 'STORED'\)\)/);
});
