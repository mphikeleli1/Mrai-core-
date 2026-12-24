import test from "node:test";
import assert from "node:assert/strict";
import {createD1InvoiceNumberRepository} from "../src/infrastructure/d1-invoice-number-repository.js";

class FakeD1Statement{
 constructor(db,sql){this.db=db;this.sql=sql;this.values=[];}
 bind(...values){this.values=values;return this;}
 async first(){
  const v=this.values;
  if(this.sql.startsWith("SELECT invoice_number,owner_actor_id")){
   return this.db.reservations.get(v[0])??null;
  }
  if(this.sql.startsWith("SELECT invoice_number,series,period")){
   return [...this.db.reservations.values()].find(x=>x.owner_actor_id===v[0]&&x.business_ref===v[1]&&x.invoice_id===v[2])??null;
  }
  if(this.sql.startsWith("INSERT INTO invoice_number_counters")){
   const [actor,business,series,period,now,actorCheck]=v;
   if(!this.db.actors.has(actorCheck))return null;
   const key=[actor,business,series,period].join("|");
   const next=(this.db.counters.get(key)??0)+1;
   this.db.counters.set(key,next);
   return{last_sequence:next};
  }
  throw new Error("Unexpected first query: "+this.sql);
 }
 async run(){
  if(!this.sql.startsWith("INSERT INTO invoice_number_reservations"))throw new Error("Unexpected run query: "+this.sql);
  const [event,actor,business,invoice,series,period,sequence,number,now]=this.values;
  const duplicate=[...this.db.reservations.values()].some(x=>
   x.event_id===event||
   (x.owner_actor_id===actor&&x.business_ref===business&&x.invoice_id===invoice)||
   (x.owner_actor_id===actor&&x.business_ref===business&&x.invoice_number===number));
  if(duplicate)return{success:true,meta:{changes:0}};
  this.db.reservations.set(event,{event_id:event,owner_actor_id:actor,business_ref:business,invoice_id:invoice,series,period,sequence_number:sequence,invoice_number:number,reserved_at:now});
  return{success:true,meta:{changes:1}};
 }
}
function setup(){
 const state={actors:new Set(["a1"]),counters:new Map(),reservations:new Map()};
 return{state,repository:createD1InvoiceNumberRepository({prepare(sql){return new FakeD1Statement(state,sql);}})};
}
const args=(eventId,invoiceId)=>({actorId:"a1",businessRef:"biz1",invoiceId,series:"MAIN",period:"2026",prefix:"INV",eventId,now:"2026-12-24T12:00:00.000Z"});

test("invoice number reservations allocate distinct numbers under concurrent requests",async()=>{
 const{repository}=setup();
 const results=await Promise.all([repository.reserve(args("e1","i1")),repository.reserve(args("e2","i2"))]);
 assert.equal(results.every(x=>x.ok),true);
 assert.deepEqual(results.map(x=>x.invoiceNumber).sort(),["INV-MAIN-2026-00001","INV-MAIN-2026-00002"]);
});

test("invoice number reservation retries reuse the same number and reject event replay mismatch",async()=>{
 const{repository}=setup();
 const first=await repository.reserve(args("e1","i1"));
 const retry=await repository.reserve(args("e1","i1"));
 assert.equal(first.invoiceNumber,retry.invoiceNumber);assert.equal(retry.reused,true);
 const mismatch=await repository.reserve(args("e1","other-invoice"));
 assert.equal(mismatch.code,"INVOICE_NUMBER_EVENT_REPLAY_MISMATCH");
});

test("invoice number allocation rejects invalid periods and unknown owners",async()=>{
 const{repository}=setup();
 assert.equal((await repository.reserve({...args("e1","i1"),period:"2026/27"})).code,"INVOICE_NUMBER_RESERVATION_INVALID");
 assert.equal((await repository.reserve({...args("e2","i2"),actorId:"unknown"})).code,"INVOICE_NUMBER_COUNTER_UNAVAILABLE");
});
