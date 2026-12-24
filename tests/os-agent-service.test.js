import test from "node:test";
import assert from "node:assert/strict";
import {createOsAgentService} from "../src/core/os-agent-service.js";
const row=(recordType,recordId,record,version=1)=>({recordType,recordId,record,version});
function setup(rows,knowledgeBaseService=null,denied=[]){
 const calls=[];
 const workRecordService={async list({actorId,domain}){calls.push({actorId,domain});if(denied.includes(domain))return{ok:false,code:"CONSENT_REQUIRED"};return{ok:true,records:rows[domain]??[]};}};
 const service=createOsAgentService({workRecordService,knowledgeBaseService,clock:()=>"2026-12-24T12:00:00.000Z"});
 return{service,calls};
}
test("all eleven specialist agents are registered under their correct OS",()=>{
 const{service}=setup({});
 const agents=service.listAgents();
 assert.equal(agents.length,11);
 assert.equal(agents.filter(x=>x.domain==="professional-work").length,5);
 assert.equal(agents.filter(x=>x.domain==="trades").length,6);
});
test("project coordinator finds blocked, overdue and incomplete dependencies",async()=>{
 const{service}=setup({"professional-work":[row("work-item","dep",{status:"IN_PROGRESS"}),row("work-item","main",{status:"BLOCKED",dueAt:"2026-12-23T00:00:00Z",dependencyRefs:["dep","missing"]})]});
 const r=await service.run({actorId:"a1",agentId:"professional-project-coordinator"});
 assert.equal(r.ok,true);assert.equal(r.readOnly,true);assert.equal(r.sideEffects,false);
 assert.ok(r.report.findings.some(x=>x.code==="BLOCKED_WORK"));
 assert.ok(r.report.findings.some(x=>x.code==="OVERDUE_WORK"));
 assert.ok(r.report.findings.some(x=>x.code==="DEPENDENCY_NOT_COMPLETE"));
 assert.equal(r.report.findings[0].source.recordId,"main");
});
test("research agent only surfaces knowledge returned by verified shared-knowledge service",async()=>{
 let args;
 const kb={async searchShared(a){args=a;return{ok:true,entries:[{title:"Verified standard",lesson:"Use the current standard.",sourceRef:"official-source",confidence:"HIGH"}]};}};
 const{service}=setup({"professional-work":[]},kb);
 assert.equal((await service.run({actorId:"a1",agentId:"professional-research"})).code,"RESEARCH_JURISDICTION_REQUIRED");
 const r=await service.run({actorId:"a1",agentId:"professional-research",jurisdiction:"ZA"});
 assert.equal(r.ok,true);assert.equal(args.domain,"professional-work");assert.equal(args.jurisdiction,"ZA");
 assert.equal(r.report.findings[0].code,"VERIFIED_KNOWLEDGE");
 assert.match(r.report.findings[0].message,/Verified standard/);
});
test("professional quality agent flags missing criteria and review gates",async()=>{
 const{service}=setup({"professional-work":[row("work-item","w1",{status:"IN_REVIEW",acceptanceCriteria:[]}),row("deliverable","d1",{status:"DRAFT"})]});
 const r=await service.run({actorId:"a1",agentId:"professional-quality"});
 assert.ok(r.report.findings.some(x=>x.code==="INDEPENDENT_REVIEW_PENDING"));
 assert.ok(r.report.findings.some(x=>x.code==="ACCEPTANCE_CRITERIA_MISSING"));
 assert.ok(r.report.findings.some(x=>x.code==="DRAFT_NEEDS_CHECK"));
});
test("risk and reporting agents return evidence-linked findings",async()=>{
 const{service}=setup({"professional-work":[row("risk","r1",{status:"OPEN",title:"Supplier risk"}),row("work-item","w1",{status:"BLOCKED",title:"Design"})]});
 const risk=await service.run({actorId:"a1",agentId:"professional-risk"});
 const report=await service.run({actorId:"a1",agentId:"professional-reporting"});
 assert.ok(risk.report.findings.some(x=>x.source?.recordId==="r1"));
 assert.ok(report.report.findings.some(x=>x.source?.recordId==="w1"));
});
test("trade intake, estimating, scheduling, procurement, invoicing and quality agents inspect their real records",async()=>{
 const rows={"trades":[
  row("trade-job","j1",{status:"ENQUIRY",scope:"",customerRef:null,siteRef:null}),
  row("trade-boq","b1",{jobRef:"j2",lines:[{description:"Copper pipe",category:"material",quantityMilli:2000,unit:"m"}]}),
  row("trade-quote","q1",{status:"DRAFT",jobRef:"j2"}),
  row("trade-job","j3",{status:"APPROVED"}),
  row("trade-job","j4",{status:"COMPLETED"}),
  row("trade-invoice","i1",{status:"ISSUED",jobRef:"j5",balanceDueMinor:900}),
  row("trade-payment","p1",{status:"OWNER_REPORTED",amountMinor:900}),
  row("trade-job","j5",{status:"AWAITING_INSPECTION"})
 ]};
 const{service}=setup(rows);
 const run=async agentId=>(await service.run({actorId:"a1",agentId})).report.findings;
 assert.ok((await run("trades-customer-intake")).some(x=>x.code==="INTAKE_INCOMPLETE"));
 assert.ok((await run("trades-estimating")).some(x=>x.code==="QUOTE_OWNER_REVIEW"));
 assert.ok((await run("trades-scheduling")).some(x=>x.code==="SCHEDULING_NOT_READY"));
 assert.ok((await run("trades-procurement")).some(x=>x.code==="MATERIAL_REQUIREMENTS"));
 const invoice=await run("trades-invoicing");assert.ok(invoice.some(x=>x.code==="INVOICE_MISSING"));assert.ok(invoice.some(x=>x.code==="PAYMENT_UNVERIFIED"));
 assert.ok((await run("trades-quality")).some(x=>x.code==="INSPECTION_REQUIRED"));
});
test("agents respect owner-scoped read failures and unknown agent names",async()=>{
 const{service,calls}=setup({},null,["trades"]);
 assert.equal((await service.run({actorId:"a1",agentId:"trades-invoicing"})).code,"CONSENT_REQUIRED");
 assert.equal(calls[0].actorId,"a1");
 assert.equal((await service.run({actorId:"a1",agentId:"not-an-agent"})).code,"AGENT_NOT_FOUND");
});
test("domain batch runs only agents belonging to the requested OS",async()=>{
 const{service}=setup({"professional-work":[],"trades":[]});
 const r=await service.getAllForDomain({actorId:"a1",domain:"trades"});
 assert.equal(r.ok,true);assert.equal(r.results.length,6);assert.ok(r.results.every(x=>x.report.agent.domain==="trades"));
});
