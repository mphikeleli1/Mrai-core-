import test from "node:test";
import assert from "node:assert/strict";
import {createGreenApiReadinessPort} from "../src/providers/green-api-readiness-port.js";
function make(state,status=200){const calls=[];return{calls,port:createGreenApiReadinessPort({apiUrl:"https://api.green-api.com/",instanceId:"instance-1",apiToken:"token-secret",fetchImpl:async(url,init)=>{calls.push({url,init});return new Response(JSON.stringify({stateInstance:state}),{status});}})};}
test("only explicit authorized account state is VERIFIED",async()=>{const {port,calls}=make("authorized");assert.equal(await port.getStatus(),"VERIFIED");assert.match(calls[0].url,/getStateInstance/);assert.equal(calls[0].init.method,"GET");});
test("unpaired, blocked, starting and suspended states never authorize dispatch",async()=>{for(const state of ["notAuthorized","blocked","starting","suspended","sleepMode",null]){const {port}=make(state);assert.equal(await port.getStatus(),"UNAVAILABLE");}});
test("HTTP and transport failures are unavailable",async()=>{const bad=make("authorized",500);assert.equal(await bad.port.getStatus(),"UNAVAILABLE");const failed=createGreenApiReadinessPort({apiUrl:"https://api.green-api.com",instanceId:"instance-1",apiToken:"secret",fetchImpl:async()=>{throw Error("offline");}});assert.equal(await failed.getStatus(),"UNAVAILABLE");});
test("requires HTTPS and explicit credentials",()=>{assert.throws(()=>createGreenApiReadinessPort({apiUrl:"http://api.green-api.com",instanceId:"i",apiToken:"t"}));});
