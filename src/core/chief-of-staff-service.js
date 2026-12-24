const DOMAINS=Object.freeze(["professional-work","trades"]);
const OPEN=new Set(["NOT_STARTED","IN_PROGRESS","BLOCKED","IN_REVIEW","ENQUIRY","SCOPING","QUOTED","APPROVED","SCHEDULED","AWAITING_INSPECTION","AWAITING_ACCEPTANCE","DISPUTED","DRAFT","OPEN","ACTIVE","UNMITIGATED","ISSUED","PARTIALLY_PAID"]);
const valid=v=>typeof v==="string"&&v.trim().length>0&&v.length<=200;
const dateValue=v=>{if(typeof v!=="string"||!v.trim())return null;const n=Date.parse(v);return Number.isFinite(n)?n:null;};
function titleOf(record,id){return record.title??record.name??record.description??record.scope??id;}
function item(record,recordType,recordId,version,code,severity,reason,nextStep,dueAt=null){
 return{ref:{recordType,recordId,version},title:String(titleOf(record,recordId)).slice(0,180),code,severity,reason,nextStep,dueAt};
}
export function createChiefOfStaffService({workRecordService,agentService=null,clock=()=>new Date().toISOString()}){
 if(!workRecordService||typeof workRecordService.list!=="function")throw new TypeError("Shared encrypted work-record service is required");
 function build(domain,records,now){
  const attention=[];
  let active=0,blocked=0,inReview=0,overdue=0,urgent=0,openInvoices=0,reportedPayments=0;
  const add=(r,t,code,severity,reason,nextStep,dueAt=null)=>attention.push(item(r.record,t,r.recordId,r.version,code,severity,reason,nextStep,dueAt));
  for(const r of records){
   const x=r.record??{},status=String(x.status??"").toUpperCase(),dueAt=x.dueAt??x.dueDate??null,due=dateValue(dueAt);
   if(OPEN.has(status))active++;
   if(domain==="professional-work"){
    if(status==="BLOCKED"){blocked++;add(r,r.recordType,"WORK_BLOCKED","CRITICAL","Work is explicitly marked blocked.","Identify the blocker and record an owner and recovery step.",dueAt);}
    if(status==="IN_REVIEW"){inReview++;add(r,r.recordType,"REVIEW_WAITING","HIGH","Work is waiting for review.","Obtain the assigned review decision and record findings.",dueAt);}
    if(due!==null&&due<now&&!["COMPLETED","CANCELLED"].includes(status)){overdue++;add(r,r.recordType,"WORK_OVERDUE","CRITICAL","The recorded due date has passed.","Confirm the current position, owner and revised commitment.",dueAt);}
    else if(due!==null&&due>=now&&due<=now+7*86400000&&!["COMPLETED","CANCELLED"].includes(status))add(r,r.recordType,"WORK_DUE_SOON","HIGH","A recorded deadline falls within seven days.","Review remaining work, dependencies and capacity.",dueAt);
    if(x.priority==="URGENT"&&OPEN.has(status)){urgent++;add(r,r.recordType,"URGENT_WORK","CRITICAL","The record is explicitly marked urgent.","Review immediately and confirm the next accountable action.",dueAt);}
    if(r.recordType==="risk"||r.recordType==="issue"){
     if(["OPEN","ACTIVE","UNMITIGATED"].includes(status))add(r,r.recordType,"OPEN_RISK_OR_ISSUE","HIGH","An open risk or issue is recorded.","Review impact, controls, owner and mitigation evidence.",dueAt);
    }
    if(r.recordType==="deliverable"&&status!=="CANCELLED"&&x.releaseStatus!=="RELEASED")add(r,r.recordType,status==="APPROVED"?"DELIVERABLE_APPROVED_NOT_RELEASED":"DELIVERABLE_NOT_RELEASED","MEDIUM",status==="APPROVED"?"The deliverable passed review but has not been released.":"The deliverable is not yet approved and released.","Confirm the required recipient, sharing scope and exact release approval before sending or publishing.",dueAt);
   }else{
    if(status==="DISPUTED"){add(r,r.recordType,"JOB_DISPUTED","CRITICAL","The job is explicitly marked disputed.","Review the dispute record and agree the authorised next step.",dueAt);}
    if(status==="AWAITING_INSPECTION"){add(r,r.recordType,"INSPECTION_PENDING","HIGH","The job is awaiting inspection.","Confirm the inspection requirement, responsible person and evidence.",dueAt);}
    if(status==="AWAITING_ACCEPTANCE"){add(r,r.recordType,"CUSTOMER_ACCEPTANCE_PENDING","HIGH","The job is awaiting customer acceptance.","Request or record the customer's explicit acceptance; do not infer it.",dueAt);}
    if(status==="APPROVED")add(r,r.recordType,"JOB_NEEDS_SCHEDULING","HIGH","An approved job is not yet recorded as scheduled.","Confirm crew, availability, site access and materials before scheduling.",dueAt);
    if(due!==null&&due<now&&!["COMPLETED","CANCELLED"].includes(status)){overdue++;add(r,r.recordType,"JOB_OVERDUE","CRITICAL","The recorded job date has passed.","Confirm job status with the responsible person and update the schedule.",dueAt);}
    if(x.urgency==="EMERGENCY"||x.urgency==="URGENT"){if(OPEN.has(status)){urgent++;add(r,r.recordType,"URGENT_JOB","CRITICAL","The job is explicitly marked urgent or emergency.","Confirm safe response, qualified assignment and customer communication.",dueAt);}}
    if(r.recordType==="trade-quote"&&status==="DRAFT")add(r,r.recordType,"QUOTE_REQUIRES_REVIEW","MEDIUM","A quote remains a draft.","Check costs, assumptions, exclusions, validity and owner review before customer issue.",x.validUntil??null);
    if(r.recordType==="trade-invoice"&&Number.isSafeInteger(x.balanceDueMinor)&&x.balanceDueMinor>0&&!["PAID","VOID","CANCELLED"].includes(status)){
     openInvoices++;
     const invoiceDue=dateValue(dueAt);
     if(invoiceDue!==null&&invoiceDue<now)add(r,r.recordType,"INVOICE_OVERDUE","HIGH","An invoice with a recorded outstanding balance is past its due date.","Verify the account position and follow the approved payment follow-up process.",dueAt);
     else add(r,r.recordType,"INVOICE_OUTSTANDING","MEDIUM","An invoice has a recorded outstanding balance.","Review due date and payment evidence before follow-up.",dueAt);
    }
    if(r.recordType==="trade-payment"&&status==="OWNER_REPORTED"){reportedPayments++;add(r,r.recordType,"PAYMENT_REQUIRES_VERIFICATION","MEDIUM","A payment is owner-reported, not independently verified.","Reconcile against authoritative provider or bank evidence before treating it as verified.",null);}
   }
  }
  const rank={CRITICAL:0,HIGH:1,MEDIUM:2,LOW:3};
  attention.sort((a,b)=>(rank[a.severity]??9)-(rank[b.severity]??9)||(dateValue(a.dueAt)??Infinity)-(dateValue(b.dueAt)??Infinity)||a.ref.recordId.localeCompare(b.ref.recordId));
  return{domain,generatedAt:new Date(now).toISOString(),metrics:{records:records.length,active,blocked,inReview,overdue,urgent,...(domain==="trades"?{openInvoices,ownerReportedPaymentsAwaitingVerification:reportedPayments}:{})},attention};
 }
 async function getBrief({actorId,domain}){
   if(!valid(actorId)||!DOMAINS.includes(domain))return{ok:false,code:"CHIEF_OF_STAFF_REQUEST_INVALID"};
   const result=await workRecordService.list({actorId,domain});if(!result.ok)return result;
   const now=dateValue(clock());if(now===null)return{ok:false,code:"CHIEF_OF_STAFF_CLOCK_INVALID"};
   return{ok:true,brief:build(domain,result.records,now),readOnly:true,sideEffects:false};
 }
 return Object.freeze({
  getBrief,
  async getAgentBrief({actorId,domain,jurisdiction}){if(!agentService||typeof agentService.getAllForDomain!=="function")return{ok:false,code:"SPECIALIST_AGENTS_NOT_CONFIGURED"};return agentService.getAllForDomain({actorId,domain,jurisdiction});},
  async getCombinedBrief({actorId}){
   if(!valid(actorId))return{ok:false,code:"CHIEF_OF_STAFF_ACTOR_REQUIRED"};
   const domains={};
   for(const domain of DOMAINS){
    const result=await getBrief({actorId,domain});
    domains[domain]=result.ok?{ok:true,brief:result.brief}:{ok:false,code:result.code};
   }
   const available=DOMAINS.filter(domain=>domains[domain].ok);
   return{ok:available.length>0,complete:available.length===DOMAINS.length,domains,availableDomains:available,readOnly:true,sideEffects:false,...(available.length?{}:{code:"CHIEF_OF_STAFF_NO_DOMAIN_ACCESS"})};
  }
 });
}
