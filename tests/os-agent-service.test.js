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

test("trade estimating agent prepares a deterministic quote without saving or issuing it",()=>{
 const quoteInput={lines:[{description:"Copper pipe",unit:"m",category:"material",quantityMilli:2000,unitPriceMinor:1000}],markupBps:1000,vatBps:1500};
 const{service}=setup({});
 const result=service.prepareTradeQuote({actorId:"a1",quoteInput,assumptions:["Site measurements confirmed"],exclusions:["Painting"],validUntil:"2027-01-15"});
 assert.equal(result.ok,true);assert.equal(result.saved,false);assert.equal(result.externalAction,false);
 assert.equal(result.draft.status,"DRAFT");assert.equal(result.draft.quote.totalMinor,2530);
});
test("trade quote draft persistence requires explicit owner confirmation and uses shared Trades service",async()=>{
 let saved;
 const tradesWorkService={async saveQuote(args){saved=args;return{ok:true,version:1};}};
 const{service}=setup({});
 const configured=(await import("../src/core/os-agent-service.js")).createOsAgentService({workRecordService:{async list(){return{ok:true,records:[]};}},tradesWorkService,clock:()=>"2026-12-24T12:00:00Z"});
 const args={actorId:"a1",eventId:"e1",quoteId:"q1",customerRef:"c1",jobRef:"j1",quoteInput:{lines:[{description:"Pipe",unit:"m",category:"material",quantityMilli:1000,unitPriceMinor:1000}]},assumptions:[],exclusions:[],validUntil:"2027-01-15"};
 assert.equal((await configured.saveTradeQuoteDraft({...args,ownerConfirmed:false})).code,"EXPLICIT_OWNER_CONFIRMATION_REQUIRED");
 const result=await configured.saveTradeQuoteDraft({...args,ownerConfirmed:true});
 assert.equal(result.ok,true);assert.equal(result.saved,true);assert.equal(result.externalAction,false);assert.equal(saved.ownerConfirmed,true);
});
test("professional work item draft is only persisted after explicit owner confirmation",async()=>{
 let saved;
 const domainWorkflows={professional:{async saveWorkItem(args){saved=args;return{ok:true,version:1};}}};
 const{service}=setup({});
 const configured=(await import("../src/core/os-agent-service.js")).createOsAgentService({workRecordService:{async list(){return{ok:true,records:[]};}},domainWorkflows});
 const args={actorId:"a1",eventId:"e1",workItemId:"w1",title:"Design review",scope:"Review design against approved requirements",ownerRef:"owner-1",acceptanceCriteria:["All requirements checked"],dependencyRefs:[]};
 const preview=configured.prepareProfessionalWorkItem(args);assert.equal(preview.ok,true);assert.equal(preview.saved,false);
 assert.equal((await configured.saveProfessionalWorkItemDraft({...args,ownerConfirmed:false})).code,"EXPLICIT_OWNER_CONFIRMATION_REQUIRED");
 const result=await configured.saveProfessionalWorkItemDraft({...args,ownerConfirmed:true});
 assert.equal(result.ok,true);assert.equal(result.saved,true);assert.equal(result.externalAction,false);assert.equal(saved.title,"Design review");
});
test("trade BOQ draft checks line completeness and requires owner confirmation to save",async()=>{
 let saved;
 const domainWorkflows={trades:{async saveBoq(args){saved=args;return{ok:true,version:1};}}};
 const{service}=setup({});
 const configured=(await import("../src/core/os-agent-service.js")).createOsAgentService({workRecordService:{async list(){return{ok:true,records:[]};}},domainWorkflows});
 const args={actorId:"a1",eventId:"e1",boqId:"b1",jobRef:"j1",lines:[{description:"Cable",unit:"m",category:"material",quantityMilli:5000,unitPriceMinor:300}],sourceRefs:["site-measurement-1"]};
 assert.equal(configured.prepareTradeBoq({...args,actorId:"a1"}).ok,true);
 assert.equal((await configured.saveTradeBoqDraft({...args,ownerConfirmed:false})).code,"EXPLICIT_OWNER_CONFIRMATION_REQUIRED");
 const result=await configured.saveTradeBoqDraft({...args,ownerConfirmed:true});
 assert.equal(result.ok,true);assert.equal(result.saved,true);assert.equal(result.externalAction,false);assert.equal(saved.jobRef,"j1");
});

test("invoice preparation requires an approved exact quote and never issues an invoice",async()=>{
 const quote={ok:true,version:3,record:{status:"APPROVED",approvalRef:"approval-1",customerRef:"c1",jobRef:"j1",quote:{currency:"ZAR",lines:[{description:"Pipe",amountMinor:1000}],subtotalMinor:1000,vatMinor:150,totalMinor:1150}}};
 const job={ok:true,version:4,record:{status:"COMPLETED",approvedQuoteRef:"q1"}};
 const workRecordService={async list(){return{ok:true,records:[]};},async get({recordType}){return recordType==="trade-quote"?quote:job;}};
 const{service}=setup({});
 const configured=(await import("../src/core/os-agent-service.js")).createOsAgentService({workRecordService,domainWorkflows:{trades:{async prepareInvoiceDraftFromApprovedQuote(args){assert.equal(args.ownerConfirmed,true);return{ok:true,version:1};}}}});
 const preview=await configured.prepareTradeInvoiceDraft({actorId:"a1",quoteId:"q1",invoiceNumber:"INV-1",dueAt:"2027-01-15"});
 assert.equal(preview.ok,true);assert.equal(preview.saved,false);assert.equal(preview.draft.status,"DRAFT");assert.equal(preview.draft.totalMinor,1150);
 job.record.status="AWAITING_ACCEPTANCE";
 assert.equal((await configured.prepareTradeInvoiceDraft({actorId:"a1",quoteId:"q1",invoiceNumber:"INV-1",dueAt:"2027-01-15"})).code,"COMPLETED_JOB_AND_APPROVED_QUOTE_REQUIRED");
 job.record.status="COMPLETED";
 const saved=await configured.saveTradeInvoiceDraft({actorId:"a1",eventId:"e1",invoiceId:"i1",quoteId:"q1",invoiceNumber:"INV-1",dueAt:"2027-01-15",ownerConfirmed:true});
 assert.equal(saved.ok,true);assert.equal(saved.status,"DRAFT");assert.equal(saved.externalAction,false);assert.equal(saved.issueApprovalRequired,true);
});
test("scheduling agent creates only a proposal and discloses unavailable calendar checks",()=>{
 const{service}=setup({});
 const result=service.prepareTradeScheduleProposal({actorId:"a1",jobRef:"j1",proposedStartAt:"2027-01-05T09:00:00Z",proposedEndAt:"2027-01-05T11:00:00Z",assignedWorkerRef:"worker-1"});
 assert.equal(result.ok,true);assert.equal(result.saved,false);assert.equal(result.proposal.calendarAvailability,"NOT_CHECKED");
 assert.ok(result.limitations.some(x=>x.includes("No live calendar")));
});

test("schedule draft save requires explicit owner confirmation and remains unbooked",async()=>{
 let captured;
 const domainWorkflows={trades:{async saveScheduleProposal(args){captured=args;return{ok:true,version:1};}}};
 const{service}=setup({});
 const configured=(await import("../src/core/os-agent-service.js")).createOsAgentService({workRecordService:{async list(){return{ok:true,records:[]};}},domainWorkflows});
 const args={actorId:"a1",eventId:"e1",workOrderId:"wo1",jobRef:"j1",proposedStartAt:"2027-01-05T09:00:00Z",proposedEndAt:"2027-01-05T10:00:00Z",assignedTeamRef:"team1"};
 assert.equal((await configured.saveTradeScheduleDraft({...args,ownerConfirmed:false})).code,"EXPLICIT_OWNER_CONFIRMATION_REQUIRED");
 const result=await configured.saveTradeScheduleDraft({...args,ownerConfirmed:true});
 assert.equal(result.ok,true);assert.equal(result.status,"DRAFT");assert.equal(result.calendarAvailability,"NOT_CHECKED");assert.equal(result.customerConfirmation,"NOT_REQUESTED");assert.equal(captured.ownerConfirmed,true);
});

test("procurement agent prepares material list without inventing suppliers or prices",async()=>{
 const workRecordService={async list(){return{ok:true,records:[]};},async get(){return{ok:true,record:{jobRef:"j1",lines:[{category:"material",description:"Cable",unit:"m",quantityMilli:5000,unitPriceMinor:300}]},version:1};}};
 const configured=(await import("../src/core/os-agent-service.js")).createOsAgentService({workRecordService});
 const r=await configured.prepareTradeProcurementDraft({actorId:"a1",jobRef:"j1",boqRef:"b1"});
 assert.equal(r.ok,true);assert.equal(r.saved,false);assert.equal(r.draft.supplier,"NOT_SELECTED");assert.equal(r.draft.currentSupplierPricing,"NOT_SOURCED");assert.equal(r.draft.materials[0].quantityMilli,5000);
});
test("procurement draft persistence requires owner confirmation and stays unapproved",async()=>{
 let saved;
 const domainWorkflows={trades:{async saveProcurementDraft(args){saved=args;return{ok:true,version:1};}}};
 const workRecordService={async list(){return{ok:true,records:[]};}};
 const configured=(await import("../src/core/os-agent-service.js")).createOsAgentService({workRecordService,domainWorkflows});
 const args={actorId:"a1",eventId:"e1",procurementId:"p1",jobRef:"j1",boqRef:"b1"};
 assert.equal((await configured.saveTradeProcurementDraft({...args,ownerConfirmed:false})).code,"EXPLICIT_OWNER_CONFIRMATION_REQUIRED");
 const r=await configured.saveTradeProcurementDraft({...args,ownerConfirmed:true});
 assert.equal(r.ok,true);assert.equal(r.saved,true);assert.equal(r.externalAction,false);assert.equal(r.purchaseApproval,"NOT_REQUESTED");assert.equal(saved.ownerConfirmed,true);
});

test("professional reporting agent prepares evidence-linked report and saves only after owner confirmation",async()=>{
 const records=[row("work-item","w1",{title:"Plant design",status:"BLOCKED"})];
 let saved;
 const workRecordService={async list(){return{ok:true,records};},async put(args){saved=args;return{ok:true,version:1};}};
 const configured=(await import("../src/core/os-agent-service.js")).createOsAgentService({workRecordService,clock:()=>"2026-12-24T12:00:00Z"});
 const prepared=await configured.prepareProfessionalReport({actorId:"a1"});
 assert.equal(prepared.ok,true);assert.equal(prepared.saved,false);assert.ok(prepared.draft.findings.some(x=>x.source.recordId==="w1"));
 const args={actorId:"a1",eventId:"e1",reportId:"r1",draft:prepared.draft};
 assert.equal((await configured.saveProfessionalReportDraft({...args,ownerConfirmed:false})).code,"EXPLICIT_OWNER_CONFIRMATION_REQUIRED");
 const result=await configured.saveProfessionalReportDraft({...args,ownerConfirmed:true});
 assert.equal(result.ok,true);assert.equal(result.saved,true);assert.equal(saved.record.confirmed,true);assert.equal(saved.record.status,"DRAFT");
});
