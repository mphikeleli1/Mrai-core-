import test from "node:test";
import assert from "node:assert/strict";
import {createGreenApiIdentityProofIssuer,createGreenApiIdentityProofVerifier,createGreenApiWebhookHandler,createGreenApiEventIdFactory} from "../src/providers/green-api-webhook-handler.js";
const subjectHashKey="subject-hash-key-with-at-least-32-characters";
const proofSigningKey="proof-signing-key-with-at-least-32-characters";
const raw=value=>new TextEncoder().encode(JSON.stringify(value));
function incoming(extra={}){return {typeWebhook:"incomingMessageReceived",instanceData:{idInstance:"instance-1"},idMessage:"provider-event-1",senderData:{chatId:"27820000000@c.us",sender:"27820000000@c.us"},messageData:{typeMessage:"textMessage",textMessageData:{textMessage:"Please help me"}},...extra};}
function setup({coreOutcome={outcome:"proposal_ready"},withCore=true}={}){
 const issuer=createGreenApiIdentityProofIssuer({subjectHashKey,proofSigningKey});
 const verifier=createGreenApiIdentityProofVerifier({proofSigningKey});
 const calls=[];
 const handler=createGreenApiWebhookHandler({webhookToken:"webhook-secret",expectedInstanceId:"instance-1",deliveryEvidence:{async record(){return {outcome:"recorded"};}},inboundCore:withCore?{async handle(envelope){calls.push(envelope);return coreOutcome;}}:null,identityProofIssuer:issuer,eventIdFactory:{create:()=>"core-event-1"},clock:{now:()=>"2026-12-24T06:00:00.000Z"}});
 return {handler,issuer,verifier,calls};
}
test("normalizes Green API text into the shared Core and acknowledges only Core acceptance",async()=>{
 const {handler,calls}=setup();
 const result=await handler.handle({rawBody:raw(incoming()),authorization:"Bearer webhook-secret"});
 assert.equal(result.outcome,"accepted");
 assert.equal(calls.length,1);
 assert.equal(calls[0].eventType,"text");
 assert.equal(calls[0].providerEventId,"provider-event-1");
 assert.equal(calls[0].content,"Please help me");
 assert.equal(calls[0].identityProof.channel,"whatsapp");
 assert.equal(JSON.stringify(calls[0]).includes("27820000000"),false);
});
test("identity proof is cryptographically bound to the exact provider event context",async()=>{
 const {issuer,verifier}=setup();
 const context={eventId:"event-1",providerEventId:"provider-1",eventType:"text",receivedAt:"2026-12-24T06:00:00.000Z"};
 const proof=await issuer.issue({subject:"27820000000@c.us",context});
 assert.deepEqual(await verifier.verify(proof,context),{verified:true,channel:"whatsapp",subjectHash:proof.subjectHash});
 assert.equal(await verifier.verify(proof,{...context,providerEventId:"other-event"}),null);
});
test("does not acknowledge inbound message when Core rejects or cannot durably accept it",async()=>{
 const {handler}=setup({coreOutcome:{outcome:"rejected",code:"INBOUND_PERSISTENCE_UNAVAILABLE"}});
 assert.equal((await handler.handle({rawBody:raw(incoming()),authorization:"Bearer webhook-secret"})).outcome,"unavailable");
});
test("keeps inbound webhook retryable until Core composition exists",async()=>{
 const {handler}=setup({withCore:false});
 assert.equal((await handler.handle({rawBody:raw(incoming()),authorization:"Bearer webhook-secret"})).outcome,"core_not_ready");
});
test("rejects group chat messages rather than binding a shared group to a personal identity",async()=>{
 const {handler,calls}=setup();
 const body=incoming();body.senderData.chatId="group@g.us";
 assert.equal((await handler.handle({rawBody:raw(body),authorization:"Bearer webhook-secret"})).outcome,"unsupported_inbound");
 assert.equal(calls.length,0);
});
test("does not acknowledge unsupported media as if it were text",async()=>{
 const {handler,calls}=setup();
 const body=incoming();body.messageData={typeMessage:"imageMessage"};
 assert.equal((await handler.handle({rawBody:raw(body),authorization:"Bearer webhook-secret"})).outcome,"unsupported_inbound");
 assert.equal(calls.length,0);
});

test("event IDs come from a cryptographic UUID source",()=>{const factory=createGreenApiEventIdFactory({randomUUID:()=>"secure-event-id"});assert.equal(factory.create(),"secure-event-id");assert.throws(()=>createGreenApiEventIdFactory({randomUUID:()=>" "} ).create());});

test("rejects sender and chat identity mismatch",async()=>{const {handler,calls}=setup();const body=incoming();body.senderData.sender="different-person@c.us";assert.equal((await handler.handle({rawBody:raw(body),authorization:"Bearer webhook-secret"})).outcome,"unsupported_inbound");assert.equal(calls.length,0);});
