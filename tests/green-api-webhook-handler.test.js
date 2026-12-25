import test from "node:test";
import assert from "node:assert/strict";
import {createGreenApiWebhookHandler} from "../src/providers/green-api-webhook-handler.js";
const raw=value=>new TextEncoder().encode(JSON.stringify(value));
function payload(typeWebhook="outgoingMessageStatus",extra={}){return {typeWebhook,instanceData:{idInstance:"instance-1"},idMessage:"green-id-1",status:"delivered",chatId:"27820000000@c.us",senderData:{chatId:"27820000000@c.us",sender:"27820000000@c.us"},timestamp:1798092000,sendByApi:true,...extra};}
function harness({recordOutcome="recorded"}={}){const calls=[];const handler=createGreenApiWebhookHandler({webhookToken:"secret",expectedInstanceId:"instance-1",deliveryEvidence:{async record(value){calls.push(value);return {outcome:recordOutcome};}},clock:{now:()=>"2026-12-24T06:00:01.000Z"},hash:async()=>"sha256:stable"});return {handler,calls};}
test("requires configured bearer webhook token",async()=>{const {handler,calls}=harness();assert.equal((await handler.handle({rawBody:raw(payload()),authorization:"Bearer wrong"})).outcome,"unauthorized");assert.equal(calls.length,0);});
test("persists minimal outgoing status evidence for matching instance",async()=>{const {handler,calls}=harness();const result=await handler.handle({rawBody:raw(payload()),authorization:"Bearer secret"});assert.equal(result.outcome,"accepted");assert.equal(calls[0].providerMessageId,"green-id-1");assert.equal(calls[0].providerAccountId,"instance-1");assert.equal(calls[0].status,"delivered");});
test("does not acknowledge incoming user messages before Core acceptance",async()=>{const {handler}=harness();assert.deepEqual(await handler.handle({rawBody:raw(payload("incomingMessageReceived")),authorization:"Bearer secret"}),{outcome:"core_not_ready"});});
test("rejects a different Green API instance",async()=>{const {handler}=harness();assert.equal((await handler.handle({rawBody:raw(payload("outgoingMessageStatus",{instanceData:{idInstance:"other"}})),authorization:"Bearer secret"})).code,"WRONG_GREEN_API_INSTANCE");});
test("unmatched status callback remains retryable until outbox receipt is linked",async()=>{const {handler}=harness({recordOutcome:"unmatched"});const result=await handler.handle({rawBody:raw(payload()),authorization:"Bearer secret"});assert.equal(result.outcome,"unavailable");assert.equal(result.code,"STATUS_RECEIPT_NOT_YET_LINKED");});

test("normalizes Green API button selections into signed structured events",async()=>{
 const calls=[];const {createGreenApiIdentityProofIssuer}=await import("../src/providers/green-api-webhook-handler.js");
 const issuer=createGreenApiIdentityProofIssuer({subjectHashKey:"s".repeat(40),proofSigningKey:"p".repeat(40)});
 const hash=async v=>"sha256:"+Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,"0")).join("");
 const handler=createGreenApiWebhookHandler({webhookToken:"secret",expectedInstanceId:"instance-1",deliveryEvidence:{async record(){return {outcome:"recorded"};}},inboundCore:{async handle(v){calls.push(v);return {outcome:"verified_event_received"};}},identityProofIssuer:issuer,eventIdFactory:{create:()=>"event-button-1"},clock:{now:()=>"2026-12-24T06:00:01.000Z"},hash});
 const body=payload("incomingMessageReceived",{messageData:{typeMessage:"buttonsResponseMessage",buttonsResponseMessage:{stanzaId:"outbound-approval-1",selectedButtonId:"opaque-token",selectedButtonText:"Approve"}}});
 assert.equal((await handler.handle({rawBody:raw(body),authorization:"Bearer secret"})).outcome,"accepted");
 assert.equal(calls[0].eventType,"button");assert.equal(calls[0].payload.selectionId,"opaque-token");assert.equal(calls[0].payload.stanzaId,"outbound-approval-1");assert.equal(calls[0].providerProof.payloadHash,calls[0].payloadHash);
});
test("normalizes single-select list replies and rejects malformed list selections",async()=>{
 const calls=[];const {createGreenApiIdentityProofIssuer}=await import("../src/providers/green-api-webhook-handler.js");
 const issuer=createGreenApiIdentityProofIssuer({subjectHashKey:"s".repeat(40),proofSigningKey:"p".repeat(40)});
 const handler=createGreenApiWebhookHandler({webhookToken:"secret",expectedInstanceId:"instance-1",deliveryEvidence:{async record(){return {outcome:"recorded"};}},inboundCore:{async handle(v){calls.push(v);return {outcome:"verified_event_received"};}},identityProofIssuer:issuer,eventIdFactory:{create:()=>"event-list-1"},clock:{now:()=>"2026-12-24T06:00:01.000Z"},hash:async()=>"sha256:"+"a".repeat(64)});
 const body=payload("incomingMessageReceived",{messageData:{typeMessage:"listResponseMessage",listResponseMessage:{stanzaId:"outbound-approval-2",singleSelectReply:"opaque-list-token",title:"Approve",listType:1}}});
 assert.equal((await handler.handle({rawBody:raw(body),authorization:"Bearer secret"})).outcome,"accepted");assert.equal(calls[0].eventType,"list");assert.equal(calls[0].payload.selectionId,"opaque-list-token");
 const bad=payload("incomingMessageReceived",{messageData:{typeMessage:"listResponseMessage",listResponseMessage:{stanzaId:"x",singleSelectReply:"y",title:"Approve",listType:2}}});
 assert.equal((await handler.handle({rawBody:raw(bad),authorization:"Bearer secret"})).outcome,"unsupported_inbound");
});

test("normalizes Green API interactive reply-button selections into signed structured events",async()=>{
 const calls=[];const {createGreenApiIdentityProofIssuer}=await import("../src/providers/green-api-webhook-handler.js");
 const issuer=createGreenApiIdentityProofIssuer({subjectHashKey:"s".repeat(40),proofSigningKey:"p".repeat(40)});
 const handler=createGreenApiWebhookHandler({webhookToken:"secret",expectedInstanceId:"instance-1",deliveryEvidence:{async record(){return {outcome:"recorded"};}},inboundCore:{async handle(v){calls.push(v);return {outcome:"verified_event_received"};}},identityProofIssuer:issuer,eventIdFactory:{create:()=>"event-interactive-button-1"},clock:{now:()=>"2026-12-24T06:00:01.000Z"},hash:async()=>"sha256:"+"d".repeat(64)});
 const body=payload("incomingMessageReceived",{messageData:{typeMessage:"templateButtonReplyMessage",templateButtonReplyMessage:{stanzaId:"consent-prompt-1",selectedIndex:0,selectedId:"consent:grant:request-1",selectedDisplayText:"Allow saving"}}});
 assert.equal((await handler.handle({rawBody:raw(body),authorization:"Bearer secret"})).outcome,"accepted");
 assert.equal(calls[0].eventType,"button");assert.equal(calls[0].payload.selectionId,"consent:grant:request-1");assert.equal(calls[0].payload.selectionLabel,"Allow saving");assert.equal(calls[0].payload.stanzaId,"consent-prompt-1");
 assert.equal(calls[0].providerProof.payloadHash,calls[0].payloadHash);
});

test("rejects malformed Green API interactive reply-button selections",async()=>{
 const {createGreenApiIdentityProofIssuer}=await import("../src/providers/green-api-webhook-handler.js");
 const issuer=createGreenApiIdentityProofIssuer({subjectHashKey:"s".repeat(40),proofSigningKey:"p".repeat(40)});
 const handler=createGreenApiWebhookHandler({webhookToken:"secret",expectedInstanceId:"instance-1",deliveryEvidence:{async record(){return {outcome:"recorded"};}},inboundCore:{async handle(){return {outcome:"verified_event_received"};}},identityProofIssuer:issuer,eventIdFactory:{create:()=>"event-interactive-button-bad"},clock:{now:()=>"2026-12-24T06:00:01.000Z"},hash:async()=>"sha256:"+"e".repeat(64)});
 const body=payload("incomingMessageReceived",{messageData:{typeMessage:"templateButtonReplyMessage",templateButtonReplyMessage:{stanzaId:"consent-prompt-1",selectedId:"",selectedDisplayText:"Allow saving"}}});
 assert.equal((await handler.handle({rawBody:raw(body),authorization:"Bearer secret"})).outcome,"unsupported_inbound");
});
test("structured identity proof is bound to event type and normalized payload hash",async()=>{
 const {createGreenApiIdentityProofIssuer,createGreenApiIdentityProofVerifier}=await import("../src/providers/green-api-webhook-handler.js");
 const issuer=createGreenApiIdentityProofIssuer({subjectHashKey:"s".repeat(40),proofSigningKey:"p".repeat(40)}),verifier=createGreenApiIdentityProofVerifier({proofSigningKey:"p".repeat(40)});
 const context={eventId:"e1",providerEventId:"p1",eventType:"button",receivedAt:"2026-12-24T06:00:01.000Z",payloadHash:"sha256:"+"a".repeat(64)};
 const proof=await issuer.issue({subject:"27820000000@c.us",context});
 assert.equal((await verifier.verify(proof,context)).verified,true);assert.equal(await verifier.verify(proof,{...context,payloadHash:"sha256:"+"b".repeat(64)}),null);assert.equal(await verifier.verify(proof,{...context,eventType:"list"}),null);
});

test("normalizes an authenticated Green API PDF document into a signed Core media event",async()=>{
 const calls=[];const {createGreenApiIdentityProofIssuer}=await import("../src/providers/green-api-webhook-handler.js");
 const issuer=createGreenApiIdentityProofIssuer({subjectHashKey:"s".repeat(40),proofSigningKey:"p".repeat(40)});
 const handler=createGreenApiWebhookHandler({webhookToken:"secret",expectedInstanceId:"instance-1",deliveryEvidence:{async record(){return{outcome:"recorded"};}},inboundCore:{async handle(value){calls.push(value);return{outcome:"media_document_confirmation_pending",replyQueued:true};}},identityProofIssuer:issuer,eventIdFactory:{create:()=>"event-document-1"},clock:{now:()=>"2026-12-24T06:00:01.000Z"},hash:async()=>"sha256:"+"a".repeat(64)});
 const body=payload("incomingMessageReceived",{messageData:{typeMessage:"documentMessage",fileMessageData:{downloadUrl:"https://api.greenapi.com/waInstance7103000000/downloadFile/opaque",fileName:"academic-record.pdf",mimeType:"application/pdf"}}});
 const result=await handler.handle({rawBody:raw(body),authorization:"Bearer secret"});
 assert.equal(result.outcome,"accepted");
 assert.equal(calls[0].eventType,"media_document");
 assert.equal(calls[0].providerEventId,"green-id-1");
 assert.deepEqual(calls[0].payload,{downloadUrl:"https://api.greenapi.com/waInstance7103000000/downloadFile/opaque",fileName:"academic-record.pdf",contentType:"application/pdf"});
 assert.equal(calls[0].content,undefined);
 assert.equal(calls[0].providerProof.payloadHash,calls[0].payloadHash);
});

test("rejects unsupported Green API document types before Core receives them",async()=>{
 const {createGreenApiIdentityProofIssuer}=await import("../src/providers/green-api-webhook-handler.js");
 const issuer=createGreenApiIdentityProofIssuer({subjectHashKey:"s".repeat(40),proofSigningKey:"p".repeat(40)});
 let calls=0;
 const handler=createGreenApiWebhookHandler({webhookToken:"secret",expectedInstanceId:"instance-1",deliveryEvidence:{async record(){return{outcome:"recorded"};}},inboundCore:{async handle(){calls++;return{outcome:"verified_event_received"};}},identityProofIssuer:issuer,eventIdFactory:{create:()=>"event-document-bad"},clock:{now:()=>"2026-12-24T06:00:01.000Z"},hash:async()=>"sha256:"+"b".repeat(64)});
 const body=payload("incomingMessageReceived",{messageData:{typeMessage:"documentMessage",fileMessageData:{downloadUrl:"https://api.greenapi.com/waInstance7103000000/downloadFile/opaque",fileName:"archive.zip",mimeType:"application/zip"}}});
 assert.equal((await handler.handle({rawBody:raw(body),authorization:"Bearer secret"})).outcome,"unsupported_inbound");
 assert.equal(calls,0);
});
