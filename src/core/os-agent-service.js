import {calculateTradeQuote} from "./trades-os.js";
const DOMAINS=Object.freeze(["professional-work","trades"]);
const AGENTS=Object.freeze([
 {id:"professional-project-coordinator",domain:"professional-work",purpose:"Monitor projects, dependencies, deadlines and blocked work."},
 {id:"professional-research",domain:"professional-work",purpose:"Find relevant independently verified professional knowledge."},
 {id:"professional-quality",domain:"professional-work",purpose:"Check deliverables, evidence, acceptance criteria and review status."},
 {id:"professional-risk",domain:"professional-work",purpose:"Surface risks, issues, overdue commitments and missing controls."},
 {id:"professional-reporting",domain:"professional-work",purpose:"Prepare an evidence-based practice and delivery report."},
 {id:"trades-customer-intake",domain:"trades",purpose:"Check new enquiries for the information needed to scope a job."},
 {id:"trades-estimating",domain:"trades",purpose:"Review bills of quantities and quote preparation readiness."},
 {id:"trades-scheduling",domain:"trades",purpose:"Check approved jobs for scheduling readiness and missing assignments."},
 {id:"trades-procurement",domain:"trades",purpose:"Prepare material requirements from approved job records and bills of quantities."},
 {id:"trades-invoicing",domain:"trades",purpose:"Track invoice readiness, outstanding balances and payment evidence."},
 {id:"trades-quality",domain:"trades",purpose:"Check inspection, completion evidence and customer acceptance."}
]);
const valid=v=>typeof v==="string"&&v.trim().length>0&&v.length<=200;
const time=v=>{const n=typeof v==="string"?Date.parse(v):NaN;return Number.isFinite(n)?n:null;};
const refOf=r=>({recordType:r.recordType,recordId:r.recordId,version:r.version});
const finding=(code,severity,message,nextStep,r)=>({code,severity,message,nextStep,...(r?{source:refOf(r)}:{})});
function summarize(records){const byType={},byStatus={};for(const r of records){byType[r.recordType]=(byType[r.recordType]??0)+1;const s=String(r.record?.status??"UNSPECIFIED").toUpperCase();byStatus[s]=(byStatus[s]??0)+1;}return{recordCount:records.length,byType,byStatus};}
function inspect(agentId,records,knowledge,now){
 const out=[];
 const add=(code,severity,message,next,r)=>out.push(finding(code,severity,message,next,r));
 const rows=(type)=>records.filter(r=>r.recordType===type);
 const status=r=>String(r.record?.status??"").toUpperCase();
 const due=r=>time(r.record?.dueAt??r.record?.dueDate);
 if(agentId==="professional-project-coordinator"){
  for(const r of records){if(status(r)==="BLOCKED")add("BLOCKED_WORK","CRITICAL","A work item is marked blocked.","Confirm the blocker, accountable owner and recovery commitment.",r);
   if(due(r)!==null&&due(r)<now&&!["COMPLETED","CANCELLED"].includes(status(r)))add("OVERDUE_WORK","HIGH","A recorded work deadline has passed.","Confirm the position and agree a revised commitment.",r);
   for(const dep of r.record?.dependencyRefs??[]){const d=rows("work-item").find(x=>x.recordId===dep);if(!d||status(d)!=="COMPLETED")add("DEPENDENCY_NOT_COMPLETE","HIGH","A recorded dependency is missing or unfinished.","Complete or formally resolve the dependency before progressing.",r);}
  }
 }
 if(agentId==="professional-research"){
  for(const k of knowledge)out.push({code:"VERIFIED_KNOWLEDGE",severity:"INFO",message:k.title+" — "+k.lesson,nextStep:"Check the cited source and its freshness before relying on it.",source:{knowledgeId:k.knowledgeId,sourceRef:k.sourceRef,version:k.version}});
  if(!knowledge.length)add("NO_VERIFIED_KNOWLEDGE","INFO","No matching independently verified shared knowledge is available.","Research from an authoritative source and submit any reusable lesson for review.",null);
 }
 if(agentId==="professional-quality"){
  for(const r of [...rows("deliverable"),...rows("work-item")]){const x=r.record??{};
   if(status(r)==="DRAFT")add("DRAFT_NEEDS_CHECK","MEDIUM","This item is still a draft.","Check scope, acceptance criteria, evidence and required independent review.",r);
   if(status(r)==="IN_REVIEW")add("INDEPENDENT_REVIEW_PENDING","HIGH","This item is waiting for review.","Obtain the authorised review decision; do not self-approve.",r);
   if(r.recordType==="work-item"&&(!Array.isArray(x.acceptanceCriteria)||!x.acceptanceCriteria.length))add("ACCEPTANCE_CRITERIA_MISSING","HIGH","The work item has no recorded acceptance criteria.","Agree measurable acceptance criteria with the accountable owner.",r);
   if(status(r)==="COMPLETED"&&(!Array.isArray(x.completionEvidence)||!x.completionEvidence.length))add("COMPLETION_EVIDENCE_MISSING","HIGH","The record says completed but has no linked completion evidence.","Verify the work and attach evidence before relying on the completion status.",r);
  }
 }
 if(agentId==="professional-risk"){
  for(const r of [...rows("risk"),...rows("issue")])if(!["CLOSED","RESOLVED","MITIGATED"].includes(status(r)))add("OPEN_RISK_OR_ISSUE","HIGH","A risk or issue remains open.","Confirm impact, owner, mitigation and next review date.",r);
  for(const r of records)if(status(r)==="BLOCKED"||(due(r)!==null&&due(r)<now&&!["COMPLETED","CANCELLED"].includes(status(r))))add("DELIVERY_EXPOSURE","HIGH","A blocked or overdue item may affect delivery.","Assess impact on dependent work and record an accountable response.",r);
 }
 if(agentId==="professional-reporting"){
  for(const r of records)if(status(r)==="IN_REVIEW"||status(r)==="BLOCKED")add("DELIVERY_STATUS","INFO",r.record?.title??r.record?.name??r.recordId,"Include this item in the delivery update with its owner and next action.",r);
 }
 if(agentId==="trades-customer-intake"){
  for(const r of rows("trade-job").filter(x=>["ENQUIRY","SCOPING"].includes(status(x)))){const x=r.record??{};const missing=[];if(!x.customerRef)missing.push("customer");if(!x.siteRef)missing.push("site");if(!x.scope)missing.push("work required");if(!Array.isArray(x.inclusions)||!x.inclusions.length)missing.push("what is included");if(!Array.isArray(x.exclusions)||!x.exclusions.length)missing.push("what is excluded");
   if(missing.length)add("INTAKE_INCOMPLETE","HIGH","This enquiry is missing: "+missing.join(", ")+".","Ask the customer for the missing details before preparing a quote.",r);
   else add("INTAKE_READY_FOR_SCOPE","INFO","The recorded enquiry has the basic details for scoping.","Confirm site conditions, measurements, urgency and customer expectations.",r);
  }
 }
 if(agentId==="trades-estimating"){
  const boqs=rows("trade-boq"),quotes=rows("trade-quote");
  for(const r of boqs){const x=r.record??{};if(!Array.isArray(x.lines)||!x.lines.length)add("BOQ_EMPTY","HIGH","This bill of quantities has no line items.","Record measured quantities, units, descriptions and source evidence.",r);
   else if(!quotes.some(q=>q.record?.jobRef===x.jobRef))add("QUOTE_NOT_PREPARED","MEDIUM","A bill of quantities exists without a linked quote.","Prepare an itemised quote using current supplier prices and labour assumptions.",r);}
  for(const r of quotes)if(status(r)==="DRAFT")add("QUOTE_OWNER_REVIEW","HIGH","A quote is still a draft.","Check current prices, labour, VAT, assumptions, exclusions and validity before issue.",r);
 }
 if(agentId==="trades-scheduling"){
  for(const r of rows("trade-job").filter(x=>["APPROVED","SCHEDULED"].includes(status(x)))){const x=r.record??{};const missing=[];if(!x.scheduledAt&&!x.startAt)missing.push("date and time");if(!x.assignedTeamRef&&!x.assignedWorkerRef)missing.push("qualified team or worker");if(!x.siteAccessConfirmed)missing.push("site access confirmation");if(!x.materialsReady)missing.push("materials readiness");
   if(missing.length)add("SCHEDULING_NOT_READY","HIGH","This approved job is missing: "+missing.join(", ")+".","Confirm availability, skills, site access and materials before booking the work.",r);
   else add("SCHEDULE_READY_FOR_CONFIRMATION","INFO","The job has the recorded details needed for a schedule check.","Check calendar conflicts and obtain the owner's approval before confirming with the customer.",r);
  }
 }
 if(agentId==="trades-procurement"){
  for(const r of rows("trade-boq")){const lines=r.record?.lines??[];if(lines.length){const materials=lines.filter(x=>x.category==="material");if(materials.length)add("MATERIAL_REQUIREMENTS","INFO",materials.map(x=>x.description+": "+x.quantityMilli+" "+x.unit).join("; "),"Verify specifications, availability, supplier, price and delivery date before ordering.",r);}}
  if(!out.length)add("NO_MATERIAL_LIST","INFO","No material requirements could be identified from the available bills of quantities.","Complete the job scope and bill of quantities before sourcing materials.",null);
 }
 if(agentId==="trades-invoicing"){
  for(const r of rows("trade-job").filter(x=>status(x)==="COMPLETED"))if(!rows("trade-invoice").some(i=>i.record?.jobRef===r.recordId))add("INVOICE_MISSING","HIGH","A completed job has no linked invoice.","Verify completion, accepted quote and agreed variations, then prepare an invoice for owner review.",r);
  for(const r of rows("trade-invoice")){const x=r.record??{};if(Number.isSafeInteger(x.balanceDueMinor)&&x.balanceDueMinor>0)add("INVOICE_BALANCE_DUE","MEDIUM","An invoice has an outstanding balance of "+x.balanceDueMinor+" minor currency units.","Check payment evidence and due date before following up.",r);}
  for(const r of rows("trade-payment"))if(status(r)==="OWNER_REPORTED")add("PAYMENT_UNVERIFIED","HIGH","A payment is reported but not independently verified.","Reconcile against authoritative provider or bank evidence before marking it paid.",r);
 }
 if(agentId==="trades-quality"){
  for(const r of rows("trade-job")){if(status(r)==="AWAITING_INSPECTION")add("INSPECTION_REQUIRED","HIGH","This job is waiting for inspection.","Confirm the applicable inspection standard, qualified inspector and evidence.",r);if(status(r)==="AWAITING_ACCEPTANCE")add("CUSTOMER_ACCEPTANCE_REQUIRED","HIGH","Customer acceptance has not been recorded.","Obtain the customer's explicit acceptance or record the dispute.",r);}
  for(const r of rows("trade-completion"))if(!Array.isArray(r.record?.evidenceRefs)||!r.record.evidenceRefs.length)add("COMPLETION_EVIDENCE_MISSING","HIGH","The completion record has no evidence attached.","Attach the required photos, measurements, certificates or sign-off.",r);
 }
 return out;
}
export function createOsAgentService({workRecordService,knowledgeBaseService=null,tradesWorkService=null,domainWorkflows=null,clock=()=>new Date().toISOString()}){
 if(!workRecordService||typeof workRecordService.list!=="function")throw new TypeError("Shared encrypted work-record service is required");
 async function run({actorId,agentId,jurisdiction}){
  if(!valid(actorId)||!valid(agentId))return{ok:false,code:"AGENT_REQUEST_INVALID"};
  const agent=AGENTS.find(x=>x.id===agentId);if(!agent)return{ok:false,code:"AGENT_NOT_FOUND"};
  if(agentId==="professional-research"&&!valid(jurisdiction))return{ok:false,code:"RESEARCH_JURISDICTION_REQUIRED"};
  const listed=await workRecordService.list({actorId,domain:agent.domain});if(!listed.ok)return listed;
  const now=time(clock());if(now===null)return{ok:false,code:"AGENT_CLOCK_INVALID"};
  let knowledge=[];
  if(agentId==="professional-research"&&knowledgeBaseService){const result=await knowledgeBaseService.searchShared({domain:"professional-work",jurisdiction,limit:50,now:new Date(now).toISOString()});if(!result.ok)return result;knowledge=result.entries;}
  const findings=inspect(agentId,listed.records,knowledge,now);
  const severity={CRITICAL:0,HIGH:1,MEDIUM:2,INFO:3};
  findings.sort((a,b)=>(severity[a.severity]??9)-(severity[b.severity]??9)||a.code.localeCompare(b.code));
  return{ok:true,report:{agent:{id:agent.id,domain:agent.domain,purpose:agent.purpose},generatedAt:new Date(now).toISOString(),summary:summarize(listed.records),findings},readOnly:true,sideEffects:false,requiresHumanOwner:true};
 }
 return Object.freeze({
  listAgents(){return AGENTS.map(x=>({...x}));},
  run,
  getAllForDomain:async({actorId,domain,jurisdiction})=>{if(!DOMAINS.includes(domain))return{ok:false,code:"AGENT_DOMAIN_INVALID"};const agents=AGENTS.filter(x=>x.domain===domain);const results=[];for(const a of agents)results.push(await run({actorId,agentId:a.id,jurisdiction}));return{ok:results.every(x=>x.ok),domain,results,readOnly:true,sideEffects:false};},
  async prepareProfessionalReport({actorId}){
   const result=await run({actorId,agentId:"professional-reporting"});if(!result.ok)return result;
   const report={schema:"professional-practice-report:v1",generatedAt:result.report.generatedAt,summary:result.report.summary,findings:result.report.findings,sourceRefs:result.report.findings.map(x=>x.source).filter(Boolean),status:"DRAFT"};
   return{ok:true,draft:report,saved:false,externalAction:false,requiresOwnerReview:true};
  },
  async saveProfessionalReportDraft({actorId,eventId,reportId,expectedVersion=0,draft,ownerConfirmed}){
   if(ownerConfirmed!==true)return{ok:false,code:"EXPLICIT_OWNER_CONFIRMATION_REQUIRED"};
   if(!valid(actorId)||!valid(eventId)||!valid(reportId)||!draft||draft.schema!=="professional-practice-report:v1"||draft.status!=="DRAFT"||!Array.isArray(draft.findings))return{ok:false,code:"PROFESSIONAL_REPORT_DRAFT_INVALID"};
   const result=await workRecordService.put({actorId,eventId,domain:"professional-work",recordType:"practice-report",recordId:reportId,expectedVersion,record:{...draft,confirmed:true,ownerReview:"REQUIRED"}});
   return result.ok?{...result,saved:true,externalAction:false,status:"DRAFT"}:result;
  },
  prepareTradeQuote({actorId,quoteInput,assumptions=[],exclusions=[],validUntil}){
   if(!valid(actorId)||!valid(validUntil)||!Array.isArray(assumptions)||!Array.isArray(exclusions)||assumptions.length>100||exclusions.length>100||![...assumptions,...exclusions].every(x=>typeof x==="string"&&x.trim().length<=1000))return{ok:false,code:"QUOTE_PREPARATION_INPUT_INVALID"};
   const calculated=calculateTradeQuote(quoteInput);if(!calculated.ok)return calculated;
   return{ok:true,draft:{quote:calculated.quote,assumptions:[...assumptions],exclusions:[...exclusions],validUntil,status:"DRAFT",ownerReview:"REQUIRED",customerApproval:"NOT_REQUESTED"},saved:false,externalAction:false,requiresOwnerReview:true,requiresExactCustomerApprovalBeforeIssue:true};
  },
  async saveTradeQuoteDraft({actorId,eventId,quoteId,expectedVersion=0,customerRef,jobRef,quoteInput,assumptions=[],exclusions=[],validUntil,ownerConfirmed}){
   if(ownerConfirmed!==true)return{ok:false,code:"EXPLICIT_OWNER_CONFIRMATION_REQUIRED"};
   if(!tradesWorkService||typeof tradesWorkService.saveQuote!=="function")return{ok:false,code:"TRADES_DRAFT_SERVICE_NOT_CONFIGURED"};
   const result=await tradesWorkService.saveQuote({actorId,eventId,quoteId,expectedVersion,customerRef,jobRef,quoteInput,assumptions,exclusions,validUntil,ownerConfirmed:true});
   return result.ok?{...result,saved:true,externalAction:false,customerApproval:"NOT_REQUESTED",status:"DRAFT"}:result;
  },
  prepareProfessionalWorkItem({actorId,title,scope,ownerRef,dueAt=null,acceptanceCriteria=[],dependencyRefs=[],priority="NORMAL"}){
   if(!valid(actorId)||!valid(title)||!valid(scope)||!valid(ownerRef)||!Array.isArray(acceptanceCriteria)||!acceptanceCriteria.length||!acceptanceCriteria.every(x=>typeof x==="string"&&x.trim())||!Array.isArray(dependencyRefs))return{ok:false,code:"PROFESSIONAL_DRAFT_INPUT_INVALID"};
   return{ok:true,draft:{title:title.trim(),scope:scope.trim(),ownerRef,dueAt,acceptanceCriteria:[...acceptanceCriteria],dependencyRefs:[...dependencyRefs],priority,status:"NOT_STARTED"},saved:false,externalAction:false,requiresOwnerReview:true};
  },
  async saveProfessionalWorkItemDraft({actorId,eventId,workItemId,expectedVersion=0,title,scope,ownerRef,dueAt=null,acceptanceCriteria=[],dependencyRefs=[],priority="NORMAL",ownerConfirmed}){
   if(ownerConfirmed!==true)return{ok:false,code:"EXPLICIT_OWNER_CONFIRMATION_REQUIRED"};
   if(!domainWorkflows?.professional?.saveWorkItem)return{ok:false,code:"PROFESSIONAL_DRAFT_SERVICE_NOT_CONFIGURED"};
   const result=await domainWorkflows.professional.saveWorkItem({actorId,eventId,workItemId,expectedVersion,title,scope,ownerRef,dueAt,acceptanceCriteria,dependencyRefs,priority});
   return result.ok?{...result,saved:true,externalAction:false,status:"NOT_STARTED"}:result;
  },
  async prepareTradeInvoiceDraft({actorId,quoteId,invoiceNumber,dueAt}){
   if(!valid(actorId)||!valid(quoteId)||!valid(invoiceNumber)||!valid(dueAt))return{ok:false,code:"INVOICE_DRAFT_INPUT_INVALID"};
   const quote=await workRecordService.get({actorId,domain:"trades",recordType:"trade-quote",recordId:quoteId});if(!quote.ok)return quote;
   if(quote.record.status!=="APPROVED"||!quote.record.approvalRef)return{ok:false,code:"APPROVED_QUOTE_REQUIRED"};
   const job=await workRecordService.get({actorId,domain:"trades",recordType:"trade-job",recordId:quote.record.jobRef});if(!job.ok)return job;
   if(job.record.status!=="COMPLETED"||job.record.approvedQuoteRef!==quoteId)return{ok:false,code:"COMPLETED_JOB_AND_APPROVED_QUOTE_REQUIRED"};
   return{ok:true,draft:{quoteRef:quoteId,invoiceNumber,dueAt,customerRef:quote.record.customerRef,jobRef:quote.record.jobRef,currency:quote.record.quote.currency,lines:quote.record.quote.lines,subtotalMinor:quote.record.quote.subtotalMinor,vatMinor:quote.record.quote.vatMinor,totalMinor:quote.record.quote.totalMinor,balanceDueMinor:quote.record.quote.totalMinor,status:"DRAFT",ownerReview:"REQUIRED",completionJobVersion:job.version},saved:false,externalAction:false,requiresOwnerReview:true,issueApprovalRequired:true};
  },
  async saveTradeInvoiceDraft({actorId,eventId,invoiceId,quoteId,expectedVersion=0,invoiceNumber,dueAt,ownerConfirmed}){
   if(ownerConfirmed!==true)return{ok:false,code:"EXPLICIT_OWNER_CONFIRMATION_REQUIRED"};
   if(!domainWorkflows?.trades?.prepareInvoiceDraftFromApprovedQuote)return{ok:false,code:"INVOICE_DRAFT_SERVICE_NOT_CONFIGURED"};
   const result=await domainWorkflows.trades.prepareInvoiceDraftFromApprovedQuote({actorId,eventId,invoiceId,quoteId,expectedVersion,invoiceNumber,dueAt,ownerConfirmed:true});
   return result.ok?{...result,saved:true,externalAction:false,status:"DRAFT",issueApprovalRequired:true}:result;
  },
  prepareTradeScheduleProposal({actorId,jobRef,proposedStartAt,proposedEndAt,assignedWorkerRef=null,assignedTeamRef=null,siteAccessConfirmed=false,materialsReady=false}){
   if(!valid(actorId)||!valid(jobRef)||!valid(proposedStartAt)||!valid(proposedEndAt)||(!assignedWorkerRef&&!assignedTeamRef))return{ok:false,code:"SCHEDULE_PROPOSAL_INPUT_INVALID"};
   const start=Date.parse(proposedStartAt),end=Date.parse(proposedEndAt);if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return{ok:false,code:"SCHEDULE_PROPOSAL_TIME_INVALID"};
   return{ok:true,proposal:{jobRef,proposedStartAt:new Date(start).toISOString(),proposedEndAt:new Date(end).toISOString(),assignedWorkerRef,assignedTeamRef,siteAccessConfirmed:siteAccessConfirmed===true,materialsReady:materialsReady===true,calendarAvailability:"NOT_CHECKED",customerConfirmation:"NOT_REQUESTED",status:"PROPOSAL_ONLY"},saved:false,externalAction:false,limitations:["No live calendar is connected; conflicts and availability have not been checked.","This proposal does not book a worker or confirm a visit with the customer."]};
  },
  async prepareTradeProcurementDraft({actorId,jobRef,boqRef}){
   if(!valid(actorId)||!valid(jobRef)||!valid(boqRef))return{ok:false,code:"PROCUREMENT_DRAFT_INPUT_INVALID"};
   const boq=await workRecordService.get({actorId,domain:"trades",recordType:"trade-boq",recordId:boqRef});if(!boq.ok)return boq;
   if(boq.record.jobRef!==jobRef||!Array.isArray(boq.record.lines))return{ok:false,code:"PROCUREMENT_BOQ_JOB_MISMATCH"};
   const materials=boq.record.lines.filter(x=>x.category==="material").map(x=>({description:x.description,unit:x.unit,quantityMilli:x.quantityMilli,sourceUnitPriceMinor:x.unitPriceMinor}));
   if(!materials.length)return{ok:false,code:"PROCUREMENT_MATERIALS_NOT_FOUND"};
   return{ok:true,draft:{jobRef,boqRef,materials,supplier:"NOT_SELECTED",currentSupplierPricing:"NOT_SOURCED",availability:"NOT_CHECKED",purchaseApproval:"NOT_REQUESTED",status:"DRAFT"},saved:false,externalAction:false,limitations:["Supplier prices and stock have not been checked.","No supplier has been selected and no order has been placed."]};
  },
  async saveTradeProcurementDraft({actorId,eventId,procurementId,expectedVersion=0,jobRef,boqRef,ownerConfirmed}){
   if(ownerConfirmed!==true)return{ok:false,code:"EXPLICIT_OWNER_CONFIRMATION_REQUIRED"};
   if(!domainWorkflows?.trades?.saveProcurementDraft)return{ok:false,code:"PROCUREMENT_DRAFT_SERVICE_NOT_CONFIGURED"};
   const result=await domainWorkflows.trades.saveProcurementDraft({actorId,eventId,procurementId,expectedVersion,jobRef,boqRef,ownerConfirmed:true});
   return result.ok?{...result,saved:true,externalAction:false,status:"DRAFT",supplierPricing:"NOT_SOURCED",purchaseApproval:"NOT_REQUESTED"}:result;
  },
  async saveTradeScheduleDraft({actorId,eventId,workOrderId,expectedVersion=0,jobRef,proposedStartAt,proposedEndAt,assignedWorkerRef=null,assignedTeamRef=null,siteAccessConfirmed=false,materialsReady=false,ownerConfirmed}){
   if(ownerConfirmed!==true)return{ok:false,code:"EXPLICIT_OWNER_CONFIRMATION_REQUIRED"};
   if(!domainWorkflows?.trades?.saveScheduleProposal)return{ok:false,code:"SCHEDULE_DRAFT_SERVICE_NOT_CONFIGURED"};
   const result=await domainWorkflows.trades.saveScheduleProposal({actorId,eventId,workOrderId,expectedVersion,jobRef,proposedStartAt,proposedEndAt,assignedWorkerRef,assignedTeamRef,siteAccessConfirmed,materialsReady,ownerConfirmed:true});
   return result.ok?{...result,saved:true,externalAction:false,status:"DRAFT",calendarAvailability:"NOT_CHECKED",customerConfirmation:"NOT_REQUESTED"}:result;
  },
  prepareTradeBoq({actorId,jobRef,lines,sourceRefs=[]}){
   if(!valid(actorId)||!valid(jobRef)||!Array.isArray(lines)||!lines.length||lines.length>500||!Array.isArray(sourceRefs))return{ok:false,code:"TRADE_BOQ_PREPARATION_INVALID"};
   if(lines.some(x=>!x||!valid(x.description)||!valid(x.unit)||!Number.isSafeInteger(x.quantityMilli)||x.quantityMilli<=0||!Number.isSafeInteger(x.unitPriceMinor)||x.unitPriceMinor<0||!["material","labour","equipment","subcontractor","other"].includes(x.category)))return{ok:false,code:"TRADE_BOQ_LINE_INVALID"};
   return{ok:true,draft:{jobRef,lines:lines.map(x=>({...x})),sourceRefs:[...sourceRefs],status:"DRAFT"},saved:false,externalAction:false,requiresOwnerReview:true,priceVerificationRequired:true};
  },
  async saveTradeBoqDraft({actorId,eventId,boqId,expectedVersion=0,jobRef,lines,sourceRefs=[],ownerConfirmed}){
   if(ownerConfirmed!==true)return{ok:false,code:"EXPLICIT_OWNER_CONFIRMATION_REQUIRED"};
   if(!domainWorkflows?.trades?.saveBoq)return{ok:false,code:"TRADES_BOQ_SERVICE_NOT_CONFIGURED"};
   const result=await domainWorkflows.trades.saveBoq({actorId,eventId,boqId,expectedVersion,jobRef,lines,sourceRefs});
   return result.ok?{...result,saved:true,externalAction:false,status:"DRAFT"}:result;
  }
 });
}
