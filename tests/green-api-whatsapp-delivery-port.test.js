import test from "node:test";
import assert from "node:assert/strict";
import {createGreenApiWhatsAppDeliveryPort} from "../src/providers/green-api-whatsapp-delivery-port.js";
function harness({readiness="VERIFIED",response=new Response(JSON.stringify({idMessage:"green-id-1"}),{status:200}),fetchError=false,evidence=[]}={}){
 const calls={requests:[],resolutions:[],lookups:[]};
 const port=createGreenApiWhatsAppDeliveryPort({apiUrl:"https://api.green-api.com",instanceId:"instance-1",apiToken:"runtime-secret",fetchImpl:async(url,init)=>{calls.requests.push({url,init});if(fetchError)throw Error("timeout");return response;},readinessPort:{async getStatus(){return readiness;}},recipientResolver:{async resolve(input){calls.resolutions.push(input);return {chatId:"27820000000@c.us"};}},deliveryEvidence:{async findByIdempotencyKey(input){calls.lookups.push(input);return evidence;}}});
 return {port,calls};
}
const request={channel:"whatsapp",recipientIdentityId:"identity-1",body:"Hello",idempotencyKey:"outbox-key-1"};
test("requires VERIFIED readiness",async()=>{const {port,calls}=harness({readiness:"PREPARATION_ONLY"});assert.equal(await port.readiness(),"PREPARATION_ONLY");assert.equal(calls.requests.length,0);});
test("sends through Green API and accepts idMessage",async()=>{const {port,calls}=harness();assert.deepEqual(await port.send(request),{outcome:"accepted",providerMessageId:"green-id-1",providerAccountId:"instance-1"});assert.match(calls.requests[0].url,/waInstanceinstance-1\/sendMessage/);assert.deepEqual(JSON.parse(calls.requests[0].init.body),{chatId:"27820000000@c.us",message:"Hello"});assert.equal(calls.resolutions[0].identityId,"identity-1");});
test("never sends internal idempotency key as undocumented provider data",async()=>{const {port,calls}=harness();await port.send(request);assert.equal(JSON.stringify(calls.requests[0].init.body).includes("outbox-key-1"),false);});
test("timeout remains UNKNOWN",async()=>{const {port}=harness({fetchError:true});assert.deepEqual(await port.send(request),{outcome:"unknown"});});
test("provider rejection remains UNKNOWN unless non-acceptance is proven",async()=>{const {port}=harness({response:new Response(JSON.stringify({error:"provider error"}),{status:400})});assert.deepEqual(await port.send(request),{outcome:"unknown"});});
test("positive status evidence reconciles delivery",async()=>{const {port}=harness({evidence:[{status:"delivered",provider_message_id:"green-id-1",provider_timestamp:"2026-12-24T06:00:00Z"}]});assert.deepEqual(await port.reconcile({idempotencyKey:"outbox-key-1"}),{outcome:"delivered",authoritative:true,providerMessageId:"green-id-1",providerAccountId:"instance-1"});});
test("missing status evidence remains inconclusive",async()=>{const {port}=harness();assert.deepEqual(await port.reconcile({idempotencyKey:"outbox-key-1"}),{outcome:"inconclusive"});});

test("transient recipient-route lookup failure is safely retryable before any provider request",async()=>{const {port,calls}=harness();const original=port.send;assert.equal(typeof original,"function");const transient=createGreenApiWhatsAppDeliveryPort({apiUrl:"https://api.green-api.com",instanceId:"instance-1",apiToken:"runtime-secret",fetchImpl:async()=>{throw Error("must not send");},readinessPort:{async getStatus(){return "VERIFIED";}},recipientResolver:{async resolve(){throw Error("D1 unavailable");}},deliveryEvidence:{async findByIdempotencyKey(){return [];}}});assert.deepEqual(await transient.send(request),{outcome:"retryable_not_sent",definitive:true,code:"RECIPIENT_RESOLUTION_UNAVAILABLE"});assert.equal(calls.requests.length,0);});
test("missing recipient route is a definite no-send and never calls Green API",async()=>{const missing=createGreenApiWhatsAppDeliveryPort({apiUrl:"https://api.green-api.com",instanceId:"instance-1",apiToken:"runtime-secret",fetchImpl:async()=>{throw Error("must not send");},readinessPort:{async getStatus(){return "VERIFIED";}},recipientResolver:{async resolve(){return null;}},deliveryEvidence:{async findByIdempotencyKey(){return [];}}});assert.deepEqual(await missing.send(request),{outcome:"definitely_not_sent",definitive:true,code:"GREEN_API_CHAT_ID_UNAVAILABLE"});});

test("sends consent choices using Green API reply buttons with exact IDs",async()=>{
 const {port,calls}=harness();
 const buttons=[
  {type:"reply",buttonId:"consent:grant:request-1",buttonText:"Allow"},
  {type:"reply",buttonId:"consent:deny:request-1",buttonText:"No"}
 ];
 assert.deepEqual(await port.send({...request,body:"May I save this private case?",buttons}),{outcome:"accepted",providerMessageId:"green-id-1",providerAccountId:"instance-1"});
 assert.match(calls.requests[0].url,/sendInteractiveButtonsReply/);
 assert.deepEqual(JSON.parse(calls.requests[0].init.body),{chatId:"27820000000@c.us",body:"May I save this private case?",buttons});
});
test("rejects malformed interactive buttons before any provider request",async()=>{
 const {port,calls}=harness();
 const result=await port.send({...request,buttons:[{type:"reply",buttonId:"consent:grant",buttonText:"This button label is too long"}]});
 assert.equal(result.code,"INVALID_WHATSAPP_MESSAGE");
 assert.equal(calls.requests.length,0);
});
