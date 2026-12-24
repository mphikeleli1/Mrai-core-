import test from "node:test";
import assert from "node:assert/strict";
import {createChiefOfStaffService} from "../src/core/chief-of-staff-service.js";
function setup(rows,denied=[]){
 const workRecordService={async list({actorId,domain}){if(denied.includes(domain))return{ok:false,code:"CONSENT_REQUIRED",scope:domain+":read"};return{ok:true,records:rows[domain]??[]};}};
 return createChiefOfStaffService({workRecordService,clock:()=>"2026-12-24T12:00:00.000Z"});
}
const row=(recordType,recordId,record,version=1)=>({recordType,recordId,record,version});
test("professional brief prioritises blocked, overdue and review work without changing records",async()=>{
 const service=setup({"professional-work":[row("work-item","w1",{title:"Plant design",status:"BLOCKED",dueAt:"2026-12-23T12:00:00.000Z"}),row("work-item","w2",{title:"Review calculations",status:"IN_REVIEW"}),row("work-item","w3",{title:"Future",status:"IN_PROGRESS",dueAt:"2026-12-27T12:00:00.000Z"})]});
 const result=await service.getBrief({actorId:"a1",domain:"professional-work"});
 assert.equal(result.ok,true);assert.equal(result.readOnly,true);assert.equal(result.sideEffects,false);
 assert.equal(result.brief.metrics.blocked,1);assert.equal(result.brief.metrics.overdue,1);
 assert.equal(result.brief.attention[0].code,"WORK_BLOCKED");
 assert.ok(result.brief.attention.some(x=>x.code==="REVIEW_WAITING"));
 assert.ok(result.brief.attention.some(x=>x.code==="WORK_DUE_SOON"));
});
test("trades brief distinguishes owner-reported payment and outstanding invoices",async()=>{
 const service=setup({"trades":[row("trade-job","j1",{status:"APPROVED",urgency:"URGENT"}),row("trade-invoice","i1",{status:"ISSUED",balanceDueMinor:5000,dueAt:"2026-12-20T00:00:00.000Z"}),row("trade-payment","p1",{status:"OWNER_REPORTED",amountMinor:5000})]});
 const result=await service.getBrief({actorId:"a1",domain:"trades"});
 assert.equal(result.ok,true);assert.equal(result.brief.metrics.openInvoices,1);
 assert.equal(result.brief.metrics.ownerReportedPaymentsAwaitingVerification,1);
 assert.ok(result.brief.attention.some(x=>x.code==="INVOICE_OVERDUE"));
 assert.ok(result.brief.attention.some(x=>x.code==="PAYMENT_REQUIRES_VERIFICATION"));
 assert.ok(result.brief.attention.some(x=>x.code==="JOB_NEEDS_SCHEDULING"));
});
test("combined brief exposes partial consent rather than concealing missing access",async()=>{
 const service=setup({"professional-work":[],"trades":[]},["trades"]);
 const result=await service.getCombinedBrief({actorId:"a1"});
 assert.equal(result.ok,true);assert.equal(result.complete,false);
 assert.equal(result.domains.trades.ok,false);
 assert.deepEqual(result.availableDomains,["professional-work"]);
});
test("brief is read-only and invalid requests fail closed",async()=>{
 const service=setup({"professional-work":[]});
 assert.equal((await service.getBrief({actorId:"",domain:"professional-work"})).code,"CHIEF_OF_STAFF_REQUEST_INVALID");
 const result=await service.getBrief({actorId:"a1",domain:"professional-work"});
 assert.equal(result.sideEffects,false);
});

test("Chief of Staff delegates to domain specialist agents without creating a second lifecycle",async()=>{
 let received;
 const service=createChiefOfStaffService({workRecordService:{async list(){return{ok:true,records:[]};}},agentService:{async getAllForDomain(args){received=args;return{ok:true,domain:args.domain,results:[],readOnly:true,sideEffects:false};}}});
 const result=await service.getAgentBrief({actorId:"a1",domain:"professional-work",jurisdiction:"ZA"});
 assert.equal(result.ok,true);assert.equal(received.actorId,"a1");assert.equal(received.jurisdiction,"ZA");assert.equal(result.sideEffects,false);
});

test("Chief of Staff tracks approved deliverables that still need explicit release",async()=>{
 const service=setup({"professional-work":[row("deliverable","d1",{title:"Design report",status:"APPROVED",releaseStatus:"NOT_RELEASED"}),row("deliverable","d2",{title:"Issued report",status:"APPROVED",releaseStatus:"RELEASED"})]});
 const result=await service.getBrief({actorId:"a1",domain:"professional-work"});
 assert.ok(result.brief.attention.some(x=>x.ref.recordId==="d1"&&x.code==="DELIVERABLE_APPROVED_NOT_RELEASED"));
 assert.equal(result.brief.attention.some(x=>x.ref.recordId==="d2"),false);
});
