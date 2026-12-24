import test from "node:test";
import assert from "node:assert/strict";
import {createDomainWorkflows} from "../src/core/domain-workflows.js";

function setup({reviewAllowed=true,approvalValid=true,tradeInspection={passed:true,evidenceUnchanged:true,inspectionRef:"inspection-1"},tradeCompletion={inspectionPassed:true,customerAccepted:true,evidenceUnchanged:true,inspectionRef:"inspection-1",customerAcceptanceRef:"acceptance-1"},evidenceUnchanged=true,acceptanceSatisfied=true,invoiceNumberRepository={async reserve(){return{ok:true,invoiceNumber:"INV-MAIN-2026-00001"};}}}={}){
 const rows=new Map();const key=(a,d,t,id)=>[a,d,t,id].join("|");
 const workRecordService={
  async get({actorId,domain,recordType,recordId}){const r=rows.get(key(actorId,domain,recordType,recordId));return r?{ok:true,record:structuredClone(r.record),version:r.version}:{ok:false,code:"WORK_RECORD_NOT_FOUND"};},
  async put({actorId,domain,recordType,recordId,expectedVersion,record}){const k=key(actorId,domain,recordType,recordId),old=rows.get(k);if((old?.version??0)!==expectedVersion)return{ok:false,code:"WORK_RECORD_VERSION_CONFLICT"};rows.set(k,{record:structuredClone(record),version:expectedVersion+1});return{ok:true,version:expectedVersion+1};},
  seed({actorId,domain,recordType,recordId,record,version=1}){rows.set(key(actorId,domain,recordType,recordId),{record:structuredClone(record),version});},
  async list({actorId,domain}){return{ok:true,records:[...rows.entries()].filter(([k])=>k.startsWith(actorId+"|"+domain+"|")).map(([k,v])=>{const[, ,recordType,recordId]=k.split("|");return{recordType,recordId,record:v.record,version:v.version};})};}
 };
 const workflows=createDomainWorkflows({workRecordService,reviewAuthority:{async assertIndependentReviewer(){return{allowed:reviewAllowed};},async captureEvidenceSnapshot(){return{snapshotRef:"snapshot-1"};},async assertEvidenceSnapshot({snapshotRef}){return{unchanged:evidenceUnchanged&&snapshotRef==="snapshot-1"};},async assertAcceptanceCriteria(){return{satisfied:acceptanceSatisfied};},async assertTradeInspection(){return tradeInspection;},async assertTradeCompletion(){return tradeCompletion;},async assertTradeBusinessProfile(){return{verified:true,unchanged:true};}},coreApprovalAuthority:{async verifyExactApproval(args){return{valid:approvalValid,payloadHash:"sha256:"+ "f".repeat(64),received:args};}},invoiceNumberRepository,clock:()=>"2026-12-24T12:00:00.000Z"});
 return{workflows,workRecordService};
}
test("professional work item requires scope, owner and acceptance criteria",async()=>{const{workflows}=setup();const bad=await workflows.professional.saveWorkItem({actorId:"a1",eventId:"e1",workItemId:"w1",title:"Design",scope:"Plant",ownerRef:"a1"});assert.equal(bad.code,"PROFESSIONAL_WORK_ITEM_INVALID");const ok=await workflows.professional.saveWorkItem({actorId:"a1",eventId:"e1",workItemId:"w1",title:"Design",scope:"Plant",ownerRef:"a1",acceptanceCriteria:["Reviewed calculation"]});assert.equal(ok.ok,true);});
test("professional completion cannot bypass independent review and evidence snapshot",async()=>{const{workflows}=setup();await workflows.professional.saveWorkItem({actorId:"a1",eventId:"e1",workItemId:"w1",title:"Design",scope:"Plant",ownerRef:"a1",acceptanceCriteria:["Reviewed"]});let r=await workflows.professional.advanceWorkItem({actorId:"a1",eventId:"e2",workItemId:"w1",expectedVersion:1,nextStatus:"COMPLETED",evidenceRefs:["ev1"]});assert.equal(r.code,"WORKFLOW_TRANSITION_NOT_ALLOWED");r=await workflows.professional.advanceWorkItem({actorId:"a1",eventId:"e3",workItemId:"w1",expectedVersion:1,nextStatus:"IN_PROGRESS"});assert.equal(r.ok,true);r=await workflows.professional.requestIndependentReview({actorId:"a1",eventId:"e4",workItemId:"w1",expectedVersion:2,reviewerActorId:"a2",evidenceRefs:["ev1"]});assert.equal(r.ok,true);r=await workflows.professional.decideIndependentReview({actorId:"a2",ownerActorId:"a1",eventId:"e5",workItemId:"w1",expectedVersion:3,decision:"ACCEPT",findings:[]});assert.equal(r.ok,true);assert.equal((await workflows.professional.decideIndependentReview({actorId:"a1",ownerActorId:"a1",eventId:"e6",workItemId:"w1",expectedVersion:4,decision:"ACCEPT"})).code,"REVIEW_DECISION_NOT_AUTHORIZED");});
test("professional self-review and unauthorized reviewers fail closed",async()=>{const h=setup({reviewAllowed:false});await h.workflows.professional.saveWorkItem({actorId:"a1",eventId:"e1",workItemId:"w1",title:"Design",scope:"Plant",ownerRef:"a1",acceptanceCriteria:["Reviewed"]});await h.workflows.professional.advanceWorkItem({actorId:"a1",eventId:"e2",workItemId:"w1",expectedVersion:1,nextStatus:"IN_PROGRESS"});assert.equal((await h.workflows.professional.requestIndependentReview({actorId:"a1",eventId:"e3",workItemId:"w1",expectedVersion:2,reviewerActorId:"a1",evidenceRefs:["ev1"]})).code,"INDEPENDENT_REVIEW_INVALID");assert.equal((await h.workflows.professional.requestIndependentReview({actorId:"a1",eventId:"e4",workItemId:"w1",expectedVersion:2,reviewerActorId:"a2",evidenceRefs:["ev1"]})).code,"INDEPENDENT_REVIEWER_NOT_AUTHORIZED");});
test("trade quote approval requires exact Core approval bound to version and payload",async()=>{const h=setup({approvalValid:false});h.workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-quote",recordId:"q1",record:{status:"DRAFT",customerRef:"c1",jobRef:"j1",quote:{totalMinor:1000}}});const get=h.workflows.trades;assert.equal(typeof get.approveExactQuote,"function");assert.equal((await get.approveExactQuote({actorId:"a1",eventId:"e1",quoteId:"q1",quoteVersion:1,approvalRef:"ap1",payloadHash:"hash"})).code,"EXACT_QUOTE_APPROVAL_INVALID");});
test("trade jobs enforce explicit state transitions and completion evidence",async()=>{const{workflows}=setup();await workflows.trades.saveJob({actorId:"a1",eventId:"e1",jobId:"j1",customerRef:"c1",siteRef:"s1",scope:"Repair"});assert.equal((await workflows.trades.transitionJob({actorId:"a1",eventId:"e2",jobId:"j1",expectedVersion:1,nextStatus:"COMPLETED",evidenceRefs:["photo1"]})).code,"WORKFLOW_TRANSITION_NOT_ALLOWED");const r=await workflows.trades.transitionJob({actorId:"a1",eventId:"e3",jobId:"j1",expectedVersion:1,nextStatus:"SCOPING"});assert.equal(r.ok,true);});

test("professional work items reject missing dependencies and dependency cycles",async()=>{
 const{workflows}=setup();
 const create=(workItemId,dependencyRefs=[],expectedVersion=0)=>workflows.professional.saveWorkItem({actorId:"a1",eventId:"e-"+workItemId+"-"+expectedVersion,workItemId,expectedVersion,title:workItemId,scope:"Scope",ownerRef:"a1",acceptanceCriteria:["Reviewed"],dependencyRefs});
 assert.equal((await create("a1",["missing"])).code,"WORK_ITEM_DEPENDENCY_NOT_FOUND");
 assert.equal((await create("a1")).ok,true);
 assert.equal((await create("b1",["a1"])).ok,true);
 assert.equal((await create("a1",["b1"],1)).code,"WORK_ITEM_DEPENDENCY_CYCLE");
});
test("professional work cannot start while its dependencies remain incomplete",async()=>{
 const{workflows}=setup();
 await workflows.professional.saveWorkItem({actorId:"a1",eventId:"e1",workItemId:"dep",title:"Dependency",scope:"Scope",ownerRef:"a1",acceptanceCriteria:["Done"]});
 await workflows.professional.saveWorkItem({actorId:"a1",eventId:"e2",workItemId:"main",title:"Main",scope:"Scope",ownerRef:"a1",acceptanceCriteria:["Done"],dependencyRefs:["dep"]});
 const result=await workflows.professional.advanceWorkItem({actorId:"a1",eventId:"e3",workItemId:"main",expectedVersion:1,nextStatus:"IN_PROGRESS"});
 assert.equal(result.code,"WORK_ITEM_DEPENDENCIES_INCOMPLETE");
});
test("review acceptance is bound to captured evidence and records reviewer identity",async()=>{
 const{workflows,workRecordService}=setup();
 await workflows.professional.saveWorkItem({actorId:"a1",eventId:"e1",workItemId:"w1",title:"Design",scope:"Plant",ownerRef:"a1",acceptanceCriteria:["Independent review"]});
 await workflows.professional.advanceWorkItem({actorId:"a1",eventId:"e2",workItemId:"w1",expectedVersion:1,nextStatus:"IN_PROGRESS"});
 await workflows.professional.requestIndependentReview({actorId:"a1",eventId:"e3",workItemId:"w1",expectedVersion:2,reviewerActorId:"a2",evidenceRefs:["ev1"]});
 const result=await workflows.professional.decideIndependentReview({actorId:"a2",ownerActorId:"a1",eventId:"e4",workItemId:"w1",expectedVersion:3,decision:"ACCEPT"});
 assert.equal(result.ok,true);
 const stored=await workRecordService.get({actorId:"a1",domain:"professional-work",recordType:"work-item",recordId:"w1"});
 assert.equal(stored.record.review.decidedBy,"a2");
 assert.equal(stored.record.review.snapshotRef,"snapshot-1");
});

test("invoice draft copies only an approved quote and never issues it",async()=>{
 const{workflows,workRecordService}=setup();
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-quote",recordId:"q1",record:{status:"APPROVED",approvalRef:"approval-1",customerRef:"c1",jobRef:"j1",quote:{currency:"ZAR",lines:[{description:"Cable",amountMinor:500}],subtotalMinor:500,vatMinor:75,totalMinor:575}}});
 const args={actorId:"a1",eventId:"e1",invoiceId:"i1",quoteId:"q1",invoiceNumber:"INV-1",dueAt:"2027-01-15"};
 assert.equal((await workflows.trades.prepareInvoiceDraftFromApprovedQuote({...args,ownerConfirmed:false})).code,"EXPLICIT_OWNER_CONFIRMATION_REQUIRED");
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-job",recordId:"j1",record:{status:"AWAITING_ACCEPTANCE",approvedQuoteRef:"q1"}});
 assert.equal((await workflows.trades.prepareInvoiceDraftFromApprovedQuote({...args,ownerConfirmed:true})).code,"COMPLETED_JOB_AND_APPROVED_QUOTE_REQUIRED");
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-job",recordId:"j1",record:{status:"COMPLETED",approvedQuoteRef:"q1"}});
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-variation",recordId:"v1",record:{status:"APPROVED",jobRef:"j1",baseQuoteRef:"q1",quote:{currency:"ZAR",lines:[{description:"Extra socket",amountMinor:200}],subtotalMinor:200,vatMinor:30,totalMinor:230}}});
 const result=await workflows.trades.prepareInvoiceDraftFromApprovedQuote({...args,ownerConfirmed:true});
 assert.equal(result.ok,true);
 const invoice=await workRecordService.get({actorId:"a1",domain:"trades",recordType:"trade-invoice",recordId:"i1"});
 assert.equal(invoice.record.status,"DRAFT");assert.equal(invoice.record.invoiceNumber,null);assert.equal(invoice.record.proposedInvoiceNumber,"INV-1");assert.equal(invoice.record.totalMinor,805);assert.equal(invoice.record.lines.length,2);assert.deepEqual(invoice.record.variationRefs,["v1"]);assert.equal(invoice.record.issueApproval,"NOT_REQUESTED");
});

test("schedule proposal is stored as a draft only for an approved job",async()=>{
 const{workflows,workRecordService}=setup();
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-job",recordId:"j1",record:{status:"APPROVED",customerRef:"c1",siteRef:"s1",scope:"Repair"}});
 const args={actorId:"a1",eventId:"e1",workOrderId:"wo1",jobRef:"j1",proposedStartAt:"2027-01-05T09:00:00Z",proposedEndAt:"2027-01-05T11:00:00Z",assignedWorkerRef:"worker-1"};
 assert.equal((await workflows.trades.saveScheduleProposal({...args,ownerConfirmed:false})).code,"EXPLICIT_OWNER_CONFIRMATION_REQUIRED");
 const result=await workflows.trades.saveScheduleProposal({...args,ownerConfirmed:true});
 assert.equal(result.ok,true);
 const workOrder=await workRecordService.get({actorId:"a1",domain:"trades",recordType:"trade-work-order",recordId:"wo1"});
 assert.equal(workOrder.record.status,"DRAFT");assert.equal(workOrder.record.calendarAvailability,"NOT_CHECKED");assert.equal(workOrder.record.customerConfirmation,"NOT_REQUESTED");
});

test("procurement draft is derived from a job-linked BOQ and cannot place an order",async()=>{
 const{workflows,workRecordService}=setup();
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-job",recordId:"j1",record:{status:"APPROVED"}});
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-boq",recordId:"b1",record:{jobRef:"j1",lines:[{category:"material",description:"Cable",unit:"m",quantityMilli:5000,unitPriceMinor:300},{category:"labour",description:"Install",unit:"hour",quantityMilli:1000,unitPriceMinor:2000}]}});
 const args={actorId:"a1",eventId:"e1",procurementId:"p1",jobRef:"j1",boqRef:"b1"};
 assert.equal((await workflows.trades.saveProcurementDraft({...args,ownerConfirmed:false})).code,"EXPLICIT_OWNER_CONFIRMATION_REQUIRED");
 const result=await workflows.trades.saveProcurementDraft({...args,ownerConfirmed:true});
 assert.equal(result.ok,true);
 const draft=await workRecordService.get({actorId:"a1",domain:"trades",recordType:"trade-procurement",recordId:"p1"});
 assert.equal(draft.record.materials.length,1);assert.equal(draft.record.supplier,"NOT_SELECTED");assert.equal(draft.record.purchaseApproval,"NOT_REQUESTED");
});

test("trade variations preserve the approved base quote and require exact customer approval",async()=>{
 const{workflows,workRecordService}=setup({approvalValid:true});
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-quote",recordId:"q1",record:{status:"APPROVED",approvalRef:"base-approval",jobRef:"j1",customerRef:"c1",quote:{currency:"ZAR",totalMinor:1000}}});
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-job",recordId:"j1",record:{status:"APPROVED",approvedQuoteRef:"q1"}});
 const args={actorId:"a1",eventId:"e1",variationId:"v1",jobRef:"j1",quoteRef:"q1",reason:"Customer requested an additional socket",quoteInput:{lines:[{description:"Socket and installation",unit:"each",category:"material",quantityMilli:1000,unitPriceMinor:2500}],vatBps:1500},assumptions:[],exclusions:[]};
 assert.equal((await workflows.trades.prepareVariationDraft({...args,ownerConfirmed:false})).code,"EXPLICIT_OWNER_CONFIRMATION_REQUIRED");
 const draft=await workflows.trades.prepareVariationDraft({...args,ownerConfirmed:true});
 assert.equal(draft.ok,true);
 let stored=await workRecordService.get({actorId:"a1",domain:"trades",recordType:"trade-variation",recordId:"v1"});
 assert.equal(stored.record.status,"DRAFT");assert.equal(stored.record.baseQuoteRef,"q1");assert.equal(stored.record.quote.totalMinor,2875);
 assert.equal((await workflows.trades.approveExactVariation({actorId:"a1",eventId:"e2",variationId:"v1",variationVersion:1,approvalRef:"ap-v1",payloadHash:"hash-v1"})).ok,true);
 stored=await workRecordService.get({actorId:"a1",domain:"trades",recordType:"trade-variation",recordId:"v1"});
 assert.equal(stored.record.status,"APPROVED");assert.equal(stored.record.approvalRef,"ap-v1");
 const retry=await workflows.trades.approveExactVariation({actorId:"a1",eventId:"e3",variationId:"v1",variationVersion:1,approvalRef:"ap-v1",payloadHash:"hash-v1"});
 assert.equal(retry.code,"VARIATION_VERSION_OR_STATE_MISMATCH");
 const edit=await workflows.trades.prepareVariationDraft({...args,eventId:"e4",expectedVersion:2,ownerConfirmed:true});
 assert.equal(edit.code,"APPROVED_VARIATION_LOCKED");
});

test("invoice numbers are checked for duplicates and legacy direct issuance is disabled",async()=>{
 const{workflows,workRecordService}=setup();
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-invoice",recordId:"old",record:{invoiceNumber:"INV-2027-001",status:"DRAFT"}});
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-quote",recordId:"q1",record:{status:"APPROVED",approvalRef:"ap1",customerRef:"c1",jobRef:"j1",quote:{currency:"ZAR",lines:[],subtotalMinor:0,vatMinor:0,totalMinor:0}}});
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-job",recordId:"j1",record:{status:"COMPLETED",approvedQuoteRef:"q1"}});
 const args={actorId:"a1",eventId:"e1",invoiceId:"new",quoteId:"q1",invoiceNumber:"inv-2027-001",dueAt:"2027-02-01",ownerConfirmed:true};
 assert.equal((await workflows.trades.prepareInvoiceDraftFromApprovedQuote(args)).code,"INVOICE_NUMBER_ALREADY_USED");
 const direct=await workflows.trades.createInvoiceFromApprovedQuote({actorId:"a1",eventId:"e2",invoiceId:"x",quoteId:"q1",invoiceNumber:"INV-2",dueAt:"2027-02-01"});
 assert.equal(direct.code,"INVOICE_ISSUANCE_REQUIRES_CORE_APPROVAL");
});

test("payment reconciliation distinguishes owner reports from verified funds",async()=>{
 const{workflows,workRecordService}=setup();
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-invoice",recordId:"i1",record:{currency:"ZAR",totalMinor:1000}});
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-payment",recordId:"p1",record:{invoiceRef:"i1",currency:"ZAR",amountMinor:1000,status:"OWNER_REPORTED"}});
 let result=await workflows.trades.reconcileInvoicePayments({actorId:"a1",invoiceId:"i1"});
 assert.equal(result.status,"SETTLED_REPORTED");assert.equal(result.independentlyVerifiedPaidMinor,0);assert.equal(result.outstandingMinor,0);
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-payment",recordId:"p1",version:2,record:{invoiceRef:"i1",currency:"ZAR",amountMinor:1000,status:"BANK_VERIFIED",evidenceRef:"bank-proof",verificationSource:"bank",verifiedAt:"2026-12-24T11:00:00Z"}});
 result=await workflows.trades.reconcileInvoicePayments({actorId:"a1",invoiceId:"i1"});
 assert.equal(result.status,"SETTLED_VERIFIED");assert.equal(result.independentlyVerifiedPaidMinor,1000);
});
test("payment reconciliation rejects currency mismatches instead of silently netting them",async()=>{
 const{workflows,workRecordService}=setup();
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-invoice",recordId:"i1",record:{currency:"ZAR",totalMinor:1000}});
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-payment",recordId:"p1",record:{invoiceRef:"i1",currency:"USD",amountMinor:1000,status:"BANK_VERIFIED"}});
 assert.equal((await workflows.trades.reconcileInvoicePayments({actorId:"a1",invoiceId:"i1"})).code,"PAYMENT_CURRENCY_OR_AMOUNT_MISMATCH");
});

test("trade job completion requires independent inspection and customer acceptance evidence",async()=>{
 const{workflows,workRecordService}=setup();
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-job",recordId:"j1",record:{status:"AWAITING_ACCEPTANCE",customerRef:"c1",siteRef:"s1",inspectionRef:"inspection-1",inspectionPassedAt:"2026-12-24T11:00:00.000Z"}});
 const result=await workflows.trades.completeJob({actorId:"a1",eventId:"e1",jobId:"j1",expectedVersion:1,evidenceRefs:["photo-1","acceptance-1"]});
 assert.equal(result.ok,true);
 const job=await workRecordService.get({actorId:"a1",domain:"trades",recordType:"trade-job",recordId:"j1"});
 assert.equal(job.record.status,"COMPLETED");assert.equal(job.record.inspectionRef,"inspection-1");assert.equal(job.record.customerAcceptanceRef,"acceptance-1");
});
test("trade job cannot complete when customer acceptance is missing",async()=>{
 const{workflows,workRecordService}=setup({tradeCompletion:{inspectionPassed:true,customerAccepted:false,evidenceUnchanged:true}});
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-job",recordId:"j1",record:{status:"AWAITING_ACCEPTANCE",customerRef:"c1",siteRef:"s1",inspectionRef:"inspection-1",inspectionPassedAt:"2026-12-24T11:00:00.000Z"}});
 const result=await workflows.trades.completeJob({actorId:"a1",eventId:"e1",jobId:"j1",expectedVersion:1,evidenceRefs:["photo-1"]});
 assert.equal(result.code,"INSPECTION_AND_CUSTOMER_ACCEPTANCE_REQUIRED");
});

test("trade job cannot enter customer acceptance without verified passed inspection",async()=>{
 const{workflows,workRecordService}=setup({tradeInspection:{passed:false,evidenceUnchanged:true}});
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-job",recordId:"j1",record:{status:"IN_PROGRESS",customerRef:"c1",siteRef:"s1"}});
 const result=await workflows.trades.transitionJob({actorId:"a1",eventId:"e1",jobId:"j1",expectedVersion:1,nextStatus:"AWAITING_ACCEPTANCE",evidenceRefs:["inspection-photo"]});
 assert.equal(result.code,"INSPECTION_NOT_PASSED");
});

test("payment reconciliation rejects reused verified evidence",async()=>{
 const{workflows,workRecordService}=setup();
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-invoice",recordId:"i1",record:{currency:"ZAR",totalMinor:2000}});
 for(const id of ["p1","p2"])workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-payment",recordId:id,record:{invoiceRef:"i1",currency:"ZAR",amountMinor:1000,status:"BANK_VERIFIED",evidenceRef:"same-bank-proof",verificationSource:"bank",verifiedAt:"2026-12-24T11:00:00Z"}});
 assert.equal((await workflows.trades.reconcileInvoicePayments({actorId:"a1",invoiceId:"i1"})).code,"PAYMENT_EVIDENCE_DUPLICATED");
});
test("payment reconciliation exposes overpayment instead of hiding it",async()=>{
 const{workflows,workRecordService}=setup();
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-invoice",recordId:"i1",record:{currency:"ZAR",totalMinor:1000}});
 workRecordService.seed({actorId:"a1",domain:"trades",recordType:"trade-payment",recordId:"p1",record:{invoiceRef:"i1",currency:"ZAR",amountMinor:1500,status:"OWNER_REPORTED"}});
 const result=await workflows.trades.reconcileInvoicePayments({actorId:"a1",invoiceId:"i1"});
 assert.equal(result.overpaidMinor,500);assert.equal(result.outstandingMinor,0);
});

test("invoice issuance requires exact approval, a verified business profile and unchanged source records",async()=>{
 const h=setup({approvalValid:false});
 const seed=(recordType,recordId,record)=>h.workRecordService.seed({actorId:"a1",domain:"trades",recordType,recordId,record});
 seed("trade-quote","q1",{status:"APPROVED",approvalRef:"quote-ap",customerRef:"c1",jobRef:"j1",quote:{currency:"ZAR",lines:[],subtotalMinor:1000,vatMinor:150,totalMinor:1150}});
 seed("trade-job","j1",{status:"COMPLETED",approvedQuoteRef:"q1"});
 seed("trade-business-profile","biz1",{status:"VERIFIED",invoicePrefix:"INV",invoiceSeries:"MAIN"});
 seed("trade-invoice","i1",{status:"DRAFT",issueApproval:"NOT_REQUESTED",quoteRef:"q1",quoteVersion:1,jobRef:"j1",customerRef:"c1",completionJobVersion:1,variationRefs:[],variationVersions:{},totalMinor:1150});
 const result=await h.workflows.trades.issueInvoice({actorId:"a1",eventId:"issue-1",invoiceId:"i1",invoiceVersion:1,approvalRef:"approval-1",period:"2026"});
 assert.equal(result.code,"EXACT_INVOICE_ISSUE_APPROVAL_INVALID");
});
test("invoice issuance allocates a controlled number only after all exact gates pass",async()=>{
 let reservations=0;
 const h=setup({approvalValid:true,invoiceNumberRepository:{async reserve(args){reservations++;assert.equal(args.businessRef,"biz1");assert.equal(args.invoiceId,"i1");return{ok:true,invoiceNumber:"INV-MAIN-2026-00001"};}}});
 const seed=(recordType,recordId,record)=>h.workRecordService.seed({actorId:"a1",domain:"trades",recordType,recordId,record});
 seed("trade-quote","q1",{status:"APPROVED",approvalRef:"quote-ap",customerRef:"c1",jobRef:"j1",quote:{currency:"ZAR",lines:[],subtotalMinor:1000,vatMinor:150,totalMinor:1150}});
 seed("trade-job","j1",{status:"COMPLETED",approvedQuoteRef:"q1"});
 seed("trade-business-profile","biz1",{status:"VERIFIED",invoicePrefix:"INV",invoiceSeries:"MAIN"});
 seed("trade-invoice","i1",{status:"DRAFT",invoiceNumber:"DRAFT-NUMBER",issueApproval:"NOT_REQUESTED",quoteRef:"q1",quoteVersion:1,jobRef:"j1",customerRef:"c1",completionJobVersion:1,variationRefs:[],variationVersions:{},totalMinor:1150});
 const args={actorId:"a1",eventId:"issue-1",invoiceId:"i1",invoiceVersion:1,approvalRef:"approval-1",period:"2026"};
 const result=await h.workflows.trades.issueInvoice(args);
 assert.equal(result.ok,true);assert.equal(result.status,"ISSUED");assert.equal(result.invoiceNumber,"INV-MAIN-2026-00001");assert.equal(reservations,1);
 const stored=await h.workRecordService.get({actorId:"a1",domain:"trades",recordType:"trade-invoice",recordId:"i1"});
 assert.equal(stored.record.status,"ISSUED");assert.equal(stored.record.issueApproval,"approval-1");assert.equal(stored.record.issueEventId,"issue-1");
 const retry=await h.workflows.trades.issueInvoice(args);
 assert.equal(retry.ok,true);assert.equal(retry.reused,true);assert.equal(reservations,1);
});
test("invoice issuance fails closed if the approved quote changed after the draft",async()=>{
 const h=setup({approvalValid:true});
 const seed=(recordType,recordId,record)=>h.workRecordService.seed({actorId:"a1",domain:"trades",recordType,recordId,record});
 seed("trade-quote","q1",{status:"APPROVED",approvalRef:"quote-ap",customerRef:"c1",jobRef:"j1",quote:{currency:"ZAR",lines:[],subtotalMinor:1000,vatMinor:150,totalMinor:1150}});
 seed("trade-job","j1",{status:"COMPLETED",approvedQuoteRef:"q1"});
 seed("trade-business-profile","biz1",{status:"VERIFIED",invoicePrefix:"INV"});
 seed("trade-invoice","i1",{status:"DRAFT",issueApproval:"NOT_REQUESTED",quoteRef:"q1",quoteVersion:2,jobRef:"j1",customerRef:"c1",completionJobVersion:1,variationRefs:[],variationVersions:{}});
 const result=await h.workflows.trades.issueInvoice({actorId:"a1",eventId:"issue-1",invoiceId:"i1",invoiceVersion:1,approvalRef:"approval-1",payloadHash:"payload-hash",period:"2026"});
 assert.equal(result.code,"INVOICE_APPROVED_QUOTE_CHANGED");
});

test("professional deliverables require owner confirmation and an existing open work item",async()=>{
 const{workflows,workRecordService}=setup();
 workRecordService.seed({actorId:"a1",domain:"professional-work",recordType:"work-item",recordId:"w1",record:{status:"IN_PROGRESS",title:"Design package"}});
 const args={actorId:"a1",eventId:"e1",deliverableId:"d1",workItemRef:"w1",title:"Design report",purpose:"Issue coordinated design",scope:"Defined design package",ownerRef:"a1",acceptanceCriteria:["Independent check completed"],sourceRefs:["standard-1"]};
 assert.equal((await workflows.professional.saveDeliverableDraft({...args,ownerConfirmed:false})).code,"EXPLICIT_OWNER_CONFIRMATION_REQUIRED");
 const result=await workflows.professional.saveDeliverableDraft({...args,ownerConfirmed:true});
 assert.equal(result.ok,true);
 const stored=await workRecordService.get({actorId:"a1",domain:"professional-work",recordType:"deliverable",recordId:"d1"});
 assert.equal(stored.record.status,"DRAFT");assert.equal(stored.record.releaseStatus,"NOT_RELEASED");
});

test("professional deliverables cannot be approved without independent review and unchanged evidence",async()=>{
 const h=setup({evidenceUnchanged:false});
 h.workRecordService.seed({actorId:"a1",domain:"professional-work",recordType:"work-item",recordId:"w1",record:{status:"IN_PROGRESS"}});
 await h.workflows.professional.saveDeliverableDraft({actorId:"a1",eventId:"e1",deliverableId:"d1",workItemRef:"w1",title:"Report",purpose:"Issue report",scope:"Full scope",ownerRef:"a1",acceptanceCriteria:["Checked"],ownerConfirmed:true});
 const submitted=await h.workflows.professional.submitDeliverableForReview({actorId:"a1",eventId:"e2",deliverableId:"d1",expectedVersion:1,reviewerActorId:"a2",evidenceRefs:["ev1"]});
 assert.equal(submitted.ok,true);
 const decision=await h.workflows.professional.decideDeliverableReview({actorId:"a2",ownerActorId:"a1",eventId:"e3",deliverableId:"d1",expectedVersion:2,decision:"APPROVE"});
 assert.equal(decision.code,"DELIVERABLE_EVIDENCE_SNAPSHOT_MISMATCH");
});

test("professional deliverable approval is independent, criteria-bound and immutable",async()=>{
 const h=setup({acceptanceSatisfied:true});
 h.workRecordService.seed({actorId:"a1",domain:"professional-work",recordType:"work-item",recordId:"w1",record:{status:"IN_PROGRESS"}});
 await h.workflows.professional.saveDeliverableDraft({actorId:"a1",eventId:"e1",deliverableId:"d1",workItemRef:"w1",title:"Report",purpose:"Issue report",scope:"Full scope",ownerRef:"a1",acceptanceCriteria:["Independent check"],ownerConfirmed:true});
 assert.equal((await h.workflows.professional.submitDeliverableForReview({actorId:"a1",eventId:"e2",deliverableId:"d1",expectedVersion:1,reviewerActorId:"a1",evidenceRefs:["ev1"]})).code,"DELIVERABLE_REVIEW_REQUEST_INVALID");
 await h.workflows.professional.submitDeliverableForReview({actorId:"a1",eventId:"e3",deliverableId:"d1",expectedVersion:1,reviewerActorId:"a2",evidenceRefs:["ev1"]});
 const approved=await h.workflows.professional.decideDeliverableReview({actorId:"a2",ownerActorId:"a1",eventId:"e4",deliverableId:"d1",expectedVersion:2,decision:"APPROVE",findings:[]});
 assert.equal(approved.ok,true);
 const stored=await h.workRecordService.get({actorId:"a1",domain:"professional-work",recordType:"deliverable",recordId:"d1"});
 assert.equal(stored.record.status,"APPROVED");assert.equal(stored.record.releaseStatus,"NOT_RELEASED");assert.deepEqual(stored.record.completionEvidence,["ev1"]);assert.equal(stored.record.review.decidedBy,"a2");assert.equal(stored.record.reviewHistory.length,1);
 const edit=await h.workflows.professional.saveDeliverableDraft({actorId:"a1",eventId:"e5",deliverableId:"d1",expectedVersion:3,workItemRef:"w1",title:"Changed",purpose:"Change",scope:"Changed",ownerRef:"a1",acceptanceCriteria:["Changed"],ownerConfirmed:true});
 assert.equal(edit.code,"DELIVERABLE_CHANGE_LOCKED");
});

test("professional deliverables are returned to draft when independent review finds unmet criteria",async()=>{
 const h=setup({acceptanceSatisfied:false});
 h.workRecordService.seed({actorId:"a1",domain:"professional-work",recordType:"work-item",recordId:"w1",record:{status:"IN_PROGRESS"}});
 await h.workflows.professional.saveDeliverableDraft({actorId:"a1",eventId:"e1",deliverableId:"d1",workItemRef:"w1",title:"Report",purpose:"Issue report",scope:"Full scope",ownerRef:"a1",acceptanceCriteria:["Evidence supports result"],ownerConfirmed:true});
 await h.workflows.professional.submitDeliverableForReview({actorId:"a1",eventId:"e2",deliverableId:"d1",expectedVersion:1,reviewerActorId:"a2",evidenceRefs:["ev1"]});
 const rejected=await h.workflows.professional.decideDeliverableReview({actorId:"a2",ownerActorId:"a1",eventId:"e3",deliverableId:"d1",expectedVersion:2,decision:"APPROVE"});
 assert.equal(rejected.code,"DELIVERABLE_ACCEPTANCE_CRITERIA_UNSATISFIED");
 const returned=await h.workflows.professional.decideDeliverableReview({actorId:"a2",ownerActorId:"a1",eventId:"e4",deliverableId:"d1",expectedVersion:2,decision:"RETURN",findings:["Evidence does not support the conclusion"]});
 assert.equal(returned.ok,true);
 const stored=await h.workRecordService.get({actorId:"a1",domain:"professional-work",recordType:"deliverable",recordId:"d1"});
 assert.equal(stored.record.status,"DRAFT");assert.equal(stored.record.reviewHistory.length,1);assert.equal(stored.record.reviewHistory[0].decision,"RETURN");
});
