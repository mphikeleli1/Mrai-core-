import test from "node:test";
import assert from "node:assert/strict";
import {createIdentityAccountService} from "../src/core/identity-account-service.js";
function harness(vaultAccessSessionService=null){
 const credentials=new Map(),events=new Set();
 const repository={
  async createPendingIdentity(v){if(events.has(v.eventId))return false;events.add(v.eventId);credentials.set(v.identityId,{identityId:v.identityId,status:"PENDING_PIN",pinHash:null,failedAttempts:0,lockedUntil:null,version:0,lastEventId:v.eventId});return true;},
  async getCredential({identityId}){return credentials.get(identityId)??null;},
  async setPin(v){const c=credentials.get(v.identityId);if(!c||c.status!=="PENDING_PIN"||c.version!==v.expectedVersion||events.has(v.eventId))return false;events.add(v.eventId);Object.assign(c,{status:"ACTIVE",pinHash:v.pinHash,failedAttempts:0,lockedUntil:null,version:c.version+1,lastEventId:v.eventId});return true;},
  async recordPinFailure(v){const c=credentials.get(v.identityId);if(!c||events.has(v.eventId))return false;events.add(v.eventId);c.failedAttempts++;c.lockedUntil=c.failedAttempts>=5?"2026-12-24T12:15:00.000Z":null;return{recorded:true,failedAttempts:c.failedAttempts,lockedUntil:c.lockedUntil};},
  async clearPinFailures(v){const c=credentials.get(v.identityId);if(!c||events.has(v.eventId))return false;events.add(v.eventId);c.failedAttempts=0;c.lockedUntil=null;return true;},
  async recoverPin(v){const c=credentials.get(v.identityId);if(!c||events.has(v.eventId))return false;events.add(v.eventId);Object.assign(c,{pinHash:v.pinHash,failedAttempts:0,lockedUntil:null,version:c.version+1});return true;}
 };
 const verifier={async verify(envelope,{purpose}){const c=envelope?.claims;return c?.purpose===purpose?{verified:true,...c}:null;}};
 const pinHasher={algorithm:"argon2id",async hash(pin){return "$argon2id$v=19$m=65536,t=3,p=1$salt$"+pin;},async verify(pin,hash){return hash==="$argon2id$v=19$m=65536,t=3,p=1$salt$"+pin;}};
 let id=0;const service=createIdentityAccountService({repository,secureInteractionVerifier:verifier,pinHasher,vaultAccessSessionService,clock:{now:()=>"2026-12-24T12:00:00.000Z"},idGenerator:{next:()=>"id-"+(++id)}});
 return{service,credentials};
}
const claim=(purpose,extra={})=>({claims:{purpose,eventId:"event-"+purpose,challengeId:"challenge-1",...extra}});
test("enrolment requires a verified structured event and creates a pending identity",async()=>{
 const{service,credentials}=harness();assert.equal((await service.enrol({})).code,"SECURE_ENROLMENT_REQUIRED");
 const result=await service.enrol(claim("IDENTITY_ENROLMENT",{channel:"whatsapp",subjectHash:"a".repeat(64)}));
 assert.equal(result.outcome,"pin_setup_required");assert.equal(credentials.get(result.identityId).status,"PENDING_PIN");
});
test("PIN setup accepts exactly four digits and stores only an Argon2id hash",async()=>{
 const{service,credentials}=harness();const enrolled=await service.enrol(claim("IDENTITY_ENROLMENT",{channel:"whatsapp",subjectHash:"a".repeat(64)}));const id=enrolled.identityId;
 assert.equal((await service.setPin(claim("PIN_SETUP",{identityId:id,pin:"123",pinConfirmation:"123",eventId:"bad-pin"}))).code,"PIN_FORMAT_INVALID");
 assert.equal((await service.setPin(claim("PIN_SETUP",{identityId:id,pin:"12345",pinConfirmation:"12345",eventId:"bad-pin-long"}))).code,"PIN_FORMAT_INVALID");
 const result=await service.setPin(claim("PIN_SETUP",{identityId:id,pin:"1234",pinConfirmation:"1234",eventId:"setup-1"}));
 assert.equal(result.outcome,"pin_configured");assert.equal(credentials.get(id).status,"ACTIVE");assert.equal(credentials.get(id).pinHash,"$argon2id$v=19$m=65536,t=3,p=1$salt$1234");
});
test("ordinary messages cannot verify PIN",async()=>{const{service}=harness();assert.equal((await service.verifyPin({text:"123456"})).code,"SECURE_PIN_VERIFICATION_REQUIRED");});
test("valid PIN verifies and clears failure counters",async()=>{
 const{service,credentials}=harness();const id=(await service.enrol(claim("IDENTITY_ENROLMENT",{channel:"whatsapp",subjectHash:"a".repeat(64)}))).identityId;
 await service.setPin(claim("PIN_SETUP",{identityId:id,pin:"1234",pinConfirmation:"1234",eventId:"setup-2"}));
 const result=await service.verifyPin(claim("PIN_VERIFY",{identityId:id,pin:"1234",eventId:"verify-1"}));
 assert.equal(result.outcome,"pin_verified");assert.equal(credentials.get(id).failedAttempts,0);
});
test("five wrong PIN attempts lock the account for fifteen minutes",async()=>{
 const{service,credentials}=harness();const id=(await service.enrol(claim("IDENTITY_ENROLMENT",{channel:"whatsapp",subjectHash:"a".repeat(64)}))).identityId;
 await service.setPin(claim("PIN_SETUP",{identityId:id,pin:"1234",pinConfirmation:"1234",eventId:"setup-3"}));
 let result;for(let i=1;i<=5;i++)result=await service.verifyPin(claim("PIN_VERIFY",{identityId:id,pin:"0000",eventId:"bad-"+i,challengeId:"challenge-"+i}));
 assert.equal(result.outcome,"locked");assert.equal(Date.parse(result.retryAt)-Date.parse("2026-12-24T12:00:00.000Z"),900000);
});

test("concurrent PIN failures use the persisted counter and return the real lockout state",async()=>{
 const{service}=harness();const id=(await service.enrol(claim("IDENTITY_ENROLMENT",{channel:"whatsapp",subjectHash:"a".repeat(64)}))).identityId;
 await service.setPin(claim("PIN_SETUP",{identityId:id,pin:"1234",pinConfirmation:"1234",eventId:"setup-race"}));
 const attempts=await Promise.all(Array.from({length:5},(_,i)=>service.verifyPin(claim("PIN_VERIFY",{identityId:id,pin:"0000",eventId:"race-"+i,challengeId:"race-challenge-"+i}))));
 assert.equal(attempts.some(result=>result.outcome==="locked"),true);
 assert.equal(attempts.every(result=>["locked","invalid_pin"].includes(result.outcome)),true);
});
test("recovery requires a separately verified recovery interaction",async()=>{
 const{service,credentials}=harness();const id=(await service.enrol(claim("IDENTITY_ENROLMENT",{channel:"whatsapp",subjectHash:"a".repeat(64)}))).identityId;
 await service.setPin(claim("PIN_SETUP",{identityId:id,pin:"1234",pinConfirmation:"1234",eventId:"setup-4"}));
 assert.equal((await service.recoverPin(claim("PIN_RECOVERY",{identityId:id,pin:"1234",eventId:"recovery-bad"}))).code,"VERIFIED_RECOVERY_REQUIRED");
 const result=await service.recoverPin(claim("PIN_RECOVERY",{identityId:id,pin:"1234",pinConfirmation:"1234",recoveryVerified:true,eventId:"recovery-good"}));
 assert.equal(result.outcome,"pin_reset");assert.equal(credentials.get(id).pinHash,"$argon2id$v=19$m=65536,t=3,p=1$salt$1234");
});
test("replayed event IDs cannot repeat a state change",async()=>{
 const{service,credentials}=harness();const id=(await service.enrol(claim("IDENTITY_ENROLMENT",{channel:"whatsapp",subjectHash:"a".repeat(64)}))).identityId;
 assert.equal((await service.setPin(claim("PIN_SETUP",{identityId:id,pin:"1234",pinConfirmation:"1234",eventId:"setup-once"}))).outcome,"pin_configured");
 assert.equal((await service.setPin(claim("PIN_SETUP",{identityId:id,pin:"1234",eventId:"setup-once"}))).outcome,"rejected");
});

test("successful Vault PIN verification issues a device-bound session grant",async()=>{
 const issued=[];
 const{service}=harness({async issue(v){issued.push(v);return{ok:true,grant:"v1."+"a".repeat(64),sessionId:"session-1",expiresAt:"2026-12-24T20:00:00.000Z"};}});
 const id=(await service.enrol(claim("IDENTITY_ENROLMENT",{channel:"whatsapp",subjectHash:"b".repeat(64)}))).identityId;
 await service.setPin(claim("PIN_SETUP",{identityId:id,pin:"1234",pinConfirmation:"1234",eventId:"setup-vault"}));
 const result=await service.verifyPin(claim("PIN_VERIFY",{identityId:id,pin:"1234",deviceId:"trusted-device-1",eventId:"verify-vault"}));
 assert.equal(result.outcome,"pin_verified");assert.equal(result.vaultAccessGrant,"v1."+"a".repeat(64));assert.equal(result.vaultSessionId,"session-1");
 assert.deepEqual(issued,[{identityId:id,deviceId:"trusted-device-1"}]);
});
test("Vault PIN verification refuses to issue a session without a device binding",async()=>{
 let calls=0;const{service}=harness({async issue(){calls++;return{ok:true,grant:"v1."+"a".repeat(64),sessionId:"s",expiresAt:"2026-12-24T20:00:00.000Z"};}});
 const id=(await service.enrol(claim("IDENTITY_ENROLMENT",{channel:"whatsapp",subjectHash:"c".repeat(64)}))).identityId;
 await service.setPin(claim("PIN_SETUP",{identityId:id,pin:"1234",pinConfirmation:"1234",eventId:"setup-device"}));
 const result=await service.verifyPin(claim("PIN_VERIFY",{identityId:id,pin:"1234",eventId:"verify-no-device"}));
 assert.equal(result.code,"VAULT_SESSION_DEVICE_BINDING_REQUIRED");assert.equal(calls,0);
});
