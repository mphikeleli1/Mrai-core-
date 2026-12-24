import test from "node:test";
import assert from "node:assert/strict";
import {createAesGcmArtifactSealer} from "../src/core/aes-gcm-artifact-sealer.js";
const keyHex="0123456789abcdef".repeat(4);
const context={ownerId:"identity-1",eventId:"event-1",purpose:"interpretation_result"};
test("AES-GCM seals and opens JSON artifacts with integrity hash and context",async()=>{const sealer=createAesGcmArtifactSealer({keyHex});const sealed=await sealer.seal({body:"hello",count:3},context);assert.ok(sealed.ciphertext instanceof Uint8Array);assert.deepEqual(await sealer.open(sealed,context),{body:"hello",count:3});});
test("AES-GCM uses a fresh nonce for each encryption",async()=>{const sealer=createAesGcmArtifactSealer({keyHex});const a=await sealer.seal({body:"same"},context);const b=await sealer.seal({body:"same"},context);assert.notDeepEqual(a.ciphertext.slice(0,12),b.ciphertext.slice(0,12));assert.equal(a.hash,b.hash);});
test("rejects ciphertext tampering, wrong key and wrong record context",async()=>{const a=createAesGcmArtifactSealer({keyHex});const sealed=await a.seal({secret:"value"},context);const changed=sealed.ciphertext.slice();changed[changed.length-1]^=1;await assert.rejects(()=>a.open({...sealed,ciphertext:changed},context));const other=createAesGcmArtifactSealer({keyHex:"fedcba9876543210".repeat(4)});await assert.rejects(()=>other.open(sealed,context));await assert.rejects(()=>a.open(sealed,{...context,eventId:"another-event"}));});
test("rejects malformed key, missing context and malformed artifact",async()=>{assert.throws(()=>createAesGcmArtifactSealer({keyHex:"bad"}));const sealer=createAesGcmArtifactSealer({keyHex});await assert.rejects(()=>sealer.open({ciphertext:new Uint8Array([1]),hash:"bad"}));await assert.rejects(()=>sealer.seal({body:"x"}));});
