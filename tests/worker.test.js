import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

test("does not expose Green API webhook without runtime bindings",async()=>{
 const response=await worker.fetch(new Request("https://mrai.example/api/v25/webhook/greenapi",{method:"POST",body:"{}"}),{});
 assert.equal(response.status,503);
});
test("keeps user ingress closed until complete Core composition is configured",async()=>{
 const response=await worker.fetch(new Request("https://mrai.example/"),{});
 assert.equal(response.status,503);
});

test("scheduled delivery stays inactive until all runtime bindings are configured",()=>{
 let scheduled=false;
 worker.scheduled({cron:"* * * * *"},{},{waitUntil(){scheduled=true;}});
 assert.equal(scheduled,false);
});
