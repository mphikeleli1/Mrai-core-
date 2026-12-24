import {calculateTradeQuote} from "./trades-os.js";
const validText=(v,max=240)=>typeof v==="string"&&v.trim().length>0&&v.length<=max;
const id=v=>validText(v,100)&&/^[A-Za-z0-9_-]+$/.test(v);
const list=(v,max=100)=>Array.isArray(v)&&v.length<=max;
const states=Object.freeze({
  professional:new Set(["NOT_STARTED","IN_PROGRESS","BLOCKED","IN_REVIEW","COMPLETED","CANCELLED"]),
  tradeJob:new Set(["ENQUIRY","SCOPING","QUOTED","APPROVED","SCHEDULED","IN_PROGRESS","AWAITING_INSPECTION","AWAITING_ACCEPTANCE","COMPLETED","DISPUTED","CANCELLED"])
});
const transitions=Object.freeze({
 professional:Object.freeze({NOT_STARTED:["IN_PROGRESS","CANCELLED"],IN_PROGRESS:["BLOCKED","IN_REVIEW","CANCELLED"],BLOCKED:["IN_PROGRESS","CANCELLED"],IN_REVIEW:["IN_PROGRESS"],COMPLETED:[],CANCELLED:[]}),
 trades:Object.freeze({ENQUIRY:["SCOPING","CANCELLED"],SCOPING:["QUOTED","CANCELLED"],QUOTED:["SCOPING","CANCELLED"],APPROVED:["SCHEDULED","CANCELLED"],SCHEDULED:["IN_PROGRESS","CANCELLED"],IN_PROGRESS:["AWAITING_INSPECTION","AWAITING_ACCEPTANCE","DISPUTED"],AWAITING_INSPECTION:["IN_PROGRESS","AWAITING_ACCEPTANCE","DISPUTED"],AWAITING_ACCEPTANCE:["IN_PROGRESS","DISPUTED"],DISPUTED:["IN_PROGRESS"],COMPLETED:[],CANCELLED:[]})
});
export function createDomainWorkflows({workRecordService,reviewAuthority,coreApprovalAuthority,invoiceNumberRepository=null,clock=()=>new Date().toISOString()}){
 if(!workRecordService||typeof workRecordService.get!=="function"||typeof workRecordService.put!=="function")throw new TypeError("Shared encrypted work-record service required");
 const save=(actorId,eventId,domain,recordType,recordId,expectedVersion,record)=>workRecordService.put({actorId,eventId,domain,recordType,recordId,expectedVersion,record:{...record,confirmed:true}});
 const get=(actorId,domain,recordType,recordId)=>workRecordService.get({actorId,domain,recordType,recordId});
 async function validateProfessionalDependencies({actorId,workItemId,dependencyRefs}){
  if(!list(dependencyRefs,50)||dependencyRefs.some(x=>!id(x))||new Set(dependencyRefs).size!==dependencyRefs.length||dependencyRefs.includes(workItemId))return{ok:false,code:"WORK_ITEM_DEPENDENCIES_INVALID"};
  const visiting=new Set([workItemId]),visited=new Set();let inspected=0;
  async function visit(ref,depth){
   if(visiting.has(ref))return{ok:false,code:"WORK_ITEM_DEPENDENCY_CYCLE"};
   if(visited.has(ref))return{ok:true};
   if(depth>50||++inspected>500)return{ok:false,code:"WORK_ITEM_DEPENDENCY_GRAPH_LIMIT"};
   const found=await get(actorId,"professional-work","work-item",ref);
   if(!found.ok)return{ok:false,code:"WORK_ITEM_DEPENDENCY_NOT_FOUND",dependencyRef:ref};
   if(!Array.isArray(found.record.dependencyRefs))return{ok:false,code:"WORK_ITEM_DEPENDENCY_GRAPH_INVALID",dependencyRef:ref};
   visiting.add(ref);
   for(const child of found.record.dependencyRefs){const result=await visit(child,depth+1);if(!result.ok)return result;}
   visiting.delete(ref);visited.add(ref);return{ok:true};
  }
  for(const ref of dependencyRefs){const result=await visit(ref,1);if(!result.ok)return result;}
  return{ok:true};
 }
 async function assertDependenciesComplete({actorId,workItem}){
  for(const dependencyRef of workItem.dependencyRefs??[]){
   const dependency=await get(actorId,"professional-work","work-item",dependencyRef);
   if(!dependency.ok)return{ok:false,code:"WORK_ITEM_DEPENDENCY_NOT_FOUND",dependencyRef};
   if(dependency.record.status!=="COMPLETED")return{ok:false,code:"WORK_ITEM_DEPENDENCIES_INCOMPLETE",dependencyRef,status:dependency.record.status};
  }
  return{ok:true};
 }
 async function transition({actorId,eventId,domain,recordType,recordId,expectedVersion,nextStatus,allowedStates,requiredEvidence=[]}){
  const found=await get(actorId,domain,recordType,recordId);if(!found.ok)return found;
  const current=found.record.status;const transitionMap=domain==="professional-work"?transitions.professional:transitions.trades;
  if(!allowedStates.has(current)||!(transitionMap[current]||[]).includes(nextStatus))return{ok:false,code:"WORKFLOW_TRANSITION_NOT_ALLOWED",from:current,to:nextStatus};
  if(nextStatus==="COMPLETED"&&(!list(requiredEvidence,100)||requiredEvidence.length===0))return{ok:false,code:"COMPLETION_EVIDENCE_REQUIRED"};
  const updated={...found.record,status:nextStatus, ...(nextStatus==="COMPLETED"?{completionEvidence:[...requiredEvidence],completedAt:clock()}:{}),updatedAt:clock()};
  return save(actorId,eventId,domain,recordType,recordId,expectedVersion,updated);
 }
 return Object.freeze({
  professional:Object.freeze({
   async saveWorkItem({actorId,eventId,workItemId,expectedVersion=0,title,scope,ownerRef,dueAt=null,acceptanceCriteria=[],dependencyRefs=[],priority="NORMAL"}){
    if(!id(workItemId)||!validText(title,180)||!validText(scope,2000)||!validText(ownerRef,100)||!list(acceptanceCriteria,50)||!acceptanceCriteria.length||acceptanceCriteria.some(x=>!validText(x,500))||!list(dependencyRefs,50)||dependencyRefs.some(x=>!id(x))||!["LOW","NORMAL","HIGH","URGENT"].includes(priority)||(dueAt!==null&&!validText(dueAt,50)))return{ok:false,code:"PROFESSIONAL_WORK_ITEM_INVALID"};
    const graph=await validateProfessionalDependencies({actorId,workItemId,dependencyRefs});if(!graph.ok)return graph;
    const previous=expectedVersion?await get(actorId,"professional-work","work-item",workItemId):null;
    if(expectedVersion&&(!previous?.ok||previous.version!==expectedVersion))return previous?.ok?{ok:false,code:"WORK_RECORD_VERSION_CONFLICT"}:previous;
    if(previous?.ok&&["IN_REVIEW","COMPLETED","CANCELLED"].includes(previous.record.status))return{ok:false,code:"WORK_ITEM_CHANGE_LOCKED"};
    const record={schema:"professional-work-item:v1",ownerActorId:actorId,title:title.trim(),scope:scope.trim(),ownerRef,dueAt,acceptanceCriteria,dependencyRefs,priority,status:previous?.record.status||"NOT_STARTED",createdAt:previous?.record.createdAt||clock(),updatedAt:clock(),review:null,completionEvidence:previous?.record.completionEvidence||[]};
    return save(actorId,eventId,"professional-work","work-item",workItemId,expectedVersion,record);
   },
   async advanceWorkItem({actorId,eventId,workItemId,expectedVersion,nextStatus,evidenceRefs=[]}){
    if(!list(evidenceRefs,100)||evidenceRefs.some(x=>!id(x)))return{ok:false,code:"WORK_ITEM_EVIDENCE_INVALID"};
    const found=await get(actorId,"professional-work","work-item",workItemId);if(!found.ok)return found;
    if(found.version!==expectedVersion)return{ok:false,code:"WORK_RECORD_VERSION_CONFLICT"};
    if(["IN_PROGRESS","IN_REVIEW"].includes(nextStatus)){
     const dependencies=await assertDependenciesComplete({actorId,workItem:found.record});if(!dependencies.ok)return dependencies;
    }
    return transition({actorId,eventId,domain:"professional-work",recordType:"work-item",recordId:workItemId,expectedVersion,nextStatus,allowedStates:states.professional,requiredEvidence:evidenceRefs});
   },
   async saveDeliverableDraft({actorId,eventId,deliverableId,expectedVersion=0,workItemRef,title,purpose,scope,ownerRef,dueAt=null,acceptanceCriteria=[],sourceRefs=[],ownerConfirmed}){
    if(ownerConfirmed!==true)return{ok:false,code:"EXPLICIT_OWNER_CONFIRMATION_REQUIRED"};
    if(!id(deliverableId)||!id(workItemRef)||!validText(title,180)||!validText(purpose,1000)||!validText(scope,4000)||!id(ownerRef)||!list(acceptanceCriteria,50)||!acceptanceCriteria.length||acceptanceCriteria.some(x=>!validText(x,500))||!list(sourceRefs,100)||sourceRefs.some(x=>!id(x))||(dueAt!==null&&!validText(dueAt,50)))return{ok:false,code:"PROFESSIONAL_DELIVERABLE_INVALID"};
    const workItem=await get(actorId,"professional-work","work-item",workItemRef);if(!workItem.ok)return workItem;
    if(["COMPLETED","CANCELLED"].includes(workItem.record.status))return{ok:false,code:"DELIVERABLE_WORK_ITEM_CLOSED"};
    const previous=expectedVersion?await get(actorId,"professional-work","deliverable",deliverableId):null;
    if(expectedVersion&&(!previous?.ok||previous.version!==expectedVersion))return previous?.ok?{ok:false,code:"WORK_RECORD_VERSION_CONFLICT"}:previous;
    if(previous?.ok&&["IN_REVIEW","APPROVED","CANCELLED"].includes(previous.record.status))return{ok:false,code:"DELIVERABLE_CHANGE_LOCKED"};
    if(previous?.ok&&previous.record.workItemRef!==workItemRef)return{ok:false,code:"DELIVERABLE_PARENT_LOCKED"};
    const record={schema:"professional-deliverable:v1",workItemRef,title:title.trim(),purpose:purpose.trim(),scope:scope.trim(),ownerRef,dueAt,acceptanceCriteria:[...acceptanceCriteria],sourceRefs:[...sourceRefs],status:"DRAFT",releaseStatus:"NOT_RELEASED",createdAt:previous?.record.createdAt??clock(),updatedAt:clock(),reviewHistory:previous?.record.reviewHistory??[]};
    return save(actorId,eventId,"professional-work","deliverable",deliverableId,expectedVersion,record);
   },
   async submitDeliverableForReview({actorId,eventId,deliverableId,expectedVersion,reviewerActorId,evidenceRefs=[]}){
    if(!id(deliverableId)||!id(reviewerActorId)||reviewerActorId===actorId||!list(evidenceRefs,100)||!evidenceRefs.length||evidenceRefs.some(x=>!id(x)))return{ok:false,code:"DELIVERABLE_REVIEW_REQUEST_INVALID"};
    if(!reviewAuthority||typeof reviewAuthority.assertIndependentReviewer!=="function")return{ok:false,code:"REVIEW_AUTHORITY_NOT_CONFIGURED"};
    const authority=await reviewAuthority.assertIndependentReviewer({ownerActorId:actorId,reviewerActorId,deliverableId});
    if(!authority?.allowed)return{ok:false,code:"INDEPENDENT_REVIEWER_NOT_AUTHORIZED"};
    const found=await get(actorId,"professional-work","deliverable",deliverableId);if(!found.ok)return found;
    if(found.version!==expectedVersion||found.record.status!=="DRAFT")return{ok:false,code:"DELIVERABLE_NOT_REVIEWABLE"};
    const workItem=await get(actorId,"professional-work","work-item",found.record.workItemRef);if(!workItem.ok)return workItem;
    if(["COMPLETED","CANCELLED"].includes(workItem.record.status))return{ok:false,code:"DELIVERABLE_WORK_ITEM_CLOSED"};
    if(typeof reviewAuthority.captureEvidenceSnapshot!=="function")return{ok:false,code:"REVIEW_EVIDENCE_SNAPSHOT_AUTHORITY_NOT_CONFIGURED"};
    const snapshot=await reviewAuthority.captureEvidenceSnapshot({ownerActorId:actorId,deliverableId,evidenceRefs:[...evidenceRefs],reviewerActorId});
    if(!snapshot?.snapshotRef)return{ok:false,code:"REVIEW_EVIDENCE_SNAPSHOT_CAPTURE_FAILED"};
    const review={reviewerActorId,evidenceRefs:[...evidenceRefs],snapshotRef:snapshot.snapshotRef,requestedAt:clock(),decision:null};
    return save(actorId,eventId,"professional-work","deliverable",deliverableId,expectedVersion,{...found.record,status:"IN_REVIEW",review});
   },
   async decideDeliverableReview({actorId,ownerActorId,eventId,deliverableId,expectedVersion,decision,findings=[]}){
    if(!id(ownerActorId)||!id(deliverableId)||!["APPROVE","RETURN"].includes(decision)||!list(findings,100)||findings.some(x=>!validText(x,1000)))return{ok:false,code:"DELIVERABLE_REVIEW_DECISION_INVALID"};
    if(!reviewAuthority||typeof reviewAuthority.assertIndependentReviewer!=="function")return{ok:false,code:"REVIEW_DECISION_AUTHORITY_REQUIRED"};
    const authority=await reviewAuthority.assertIndependentReviewer({ownerActorId,reviewerActorId:actorId,deliverableId});
    if(!authority?.allowed)return{ok:false,code:"REVIEW_DECISION_NOT_AUTHORIZED"};
    const found=await get(ownerActorId,"professional-work","deliverable",deliverableId);if(!found.ok)return found;
    const review=found.record.review;
    if(found.version!==expectedVersion||found.record.status!=="IN_REVIEW"||!review||review.reviewerActorId!==actorId||review.decision)return{ok:false,code:"DELIVERABLE_REVIEW_DECISION_NOT_AUTHORIZED"};
    if(typeof reviewAuthority.assertEvidenceSnapshot!=="function")return{ok:false,code:"REVIEW_EVIDENCE_AUTHORITY_NOT_CONFIGURED"};
    const evidence=await reviewAuthority.assertEvidenceSnapshot({ownerActorId,deliverableId,evidenceRefs:review.evidenceRefs,snapshotRef:review.snapshotRef,reviewerActorId:actorId});
    if(!evidence?.unchanged)return{ok:false,code:"DELIVERABLE_EVIDENCE_SNAPSHOT_MISMATCH"};
    if(decision==="APPROVE"){
     if(typeof reviewAuthority.assertAcceptanceCriteria!=="function")return{ok:false,code:"REVIEW_ACCEPTANCE_AUTHORITY_NOT_CONFIGURED"};
     const acceptance=await reviewAuthority.assertAcceptanceCriteria({ownerActorId,deliverableId,acceptanceCriteria:found.record.acceptanceCriteria,evidenceRefs:review.evidenceRefs,reviewerActorId:actorId});
     if(!acceptance?.satisfied)return{ok:false,code:"DELIVERABLE_ACCEPTANCE_CRITERIA_UNSATISFIED"};
    }
    const completedReview={...review,decision,findings:[...findings],decidedBy:actorId,decidedAt:clock()};
    const next={...found.record,status:decision==="APPROVE"?"APPROVED":"DRAFT",releaseStatus:"NOT_RELEASED",completionEvidence:decision==="APPROVE"?[...review.evidenceRefs]:[],review:completedReview,reviewHistory:[...(found.record.reviewHistory??[]),completedReview],updatedAt:clock()};
    return save(ownerActorId,eventId,"professional-work","deliverable",deliverableId,expectedVersion,next);
   },
   async requestIndependentReview({actorId,eventId,workItemId,expectedVersion,reviewerActorId,evidenceRefs=[]}){
    if(!id(reviewerActorId)||reviewerActorId===actorId||!list(evidenceRefs,100)||evidenceRefs.length===0||evidenceRefs.some(x=>!id(x)))return{ok:false,code:"INDEPENDENT_REVIEW_INVALID"};
    if(!reviewAuthority||typeof reviewAuthority.assertIndependentReviewer!=="function")return{ok:false,code:"REVIEW_AUTHORITY_NOT_CONFIGURED"};
    const authority=await reviewAuthority.assertIndependentReviewer({ownerActorId:actorId,reviewerActorId,workItemId});
    if(!authority?.allowed)return{ok:false,code:"INDEPENDENT_REVIEWER_NOT_AUTHORIZED"};
    const found=await get(actorId,"professional-work","work-item",workItemId);if(!found.ok)return found;
    if(found.version!==expectedVersion||found.record.status!=="IN_PROGRESS")return{ok:false,code:"WORK_ITEM_NOT_REVIEWABLE"};
    if(typeof reviewAuthority.captureEvidenceSnapshot!=="function")return{ok:false,code:"REVIEW_EVIDENCE_SNAPSHOT_AUTHORITY_NOT_CONFIGURED"};
    const snapshot=await reviewAuthority.captureEvidenceSnapshot({ownerActorId:actorId,workItemId,evidenceRefs:[...evidenceRefs],reviewerActorId});
    if(!snapshot?.snapshotRef)return{ok:false,code:"REVIEW_EVIDENCE_SNAPSHOT_CAPTURE_FAILED"};
    const record={...found.record,status:"IN_REVIEW",review:{reviewerActorId,evidenceRefs:[...evidenceRefs],snapshotRef:snapshot.snapshotRef,requestedAt:clock(),decision:null}};
    return save(actorId,eventId,"professional-work","work-item",workItemId,expectedVersion,record);
   },
   async decideIndependentReview({actorId,ownerActorId,eventId,workItemId,expectedVersion,decision,findings=[]}){
    if(!["ACCEPT","RETURN"].includes(decision)||!list(findings,100))return{ok:false,code:"REVIEW_DECISION_INVALID"};
    if(!id(ownerActorId)||!reviewAuthority||typeof reviewAuthority.assertIndependentReviewer!=="function")return{ok:false,code:"REVIEW_DECISION_AUTHORITY_REQUIRED"};
    const authority=await reviewAuthority.assertIndependentReviewer({ownerActorId,reviewerActorId:actorId,workItemId});
    if(!authority?.allowed)return{ok:false,code:"REVIEW_DECISION_NOT_AUTHORIZED"};
    const found=await get(ownerActorId,"professional-work","work-item",workItemId);if(!found.ok)return found;
    const review=found.record.review;
    if(found.version!==expectedVersion||found.record.status!=="IN_REVIEW"||!review||review.reviewerActorId!==actorId||review.decision)return{ok:false,code:"REVIEW_DECISION_NOT_AUTHORIZED"};
    if(!reviewAuthority||typeof reviewAuthority.assertEvidenceSnapshot!=="function")return{ok:false,code:"REVIEW_EVIDENCE_AUTHORITY_NOT_CONFIGURED"};
    const evidenceCheck=await reviewAuthority.assertEvidenceSnapshot({ownerActorId,workItemId,evidenceRefs:review.evidenceRefs,snapshotRef:review.snapshotRef,reviewerActorId:actorId});
    if(!evidenceCheck?.unchanged)return{ok:false,code:"REVIEW_EVIDENCE_SNAPSHOT_MISMATCH"};
    if(decision==="ACCEPT"){
     if(typeof reviewAuthority.assertAcceptanceCriteria!=="function")return{ok:false,code:"REVIEW_ACCEPTANCE_AUTHORITY_NOT_CONFIGURED"};
     const acceptance=await reviewAuthority.assertAcceptanceCriteria({ownerActorId,workItemId,acceptanceCriteria:found.record.acceptanceCriteria,evidenceRefs:review.evidenceRefs,reviewerActorId:actorId});
     if(!acceptance?.satisfied)return{ok:false,code:"WORK_ITEM_ACCEPTANCE_CRITERIA_UNSATISFIED"};
    }
    const next={...found.record,status:decision==="ACCEPT"?"COMPLETED":"IN_PROGRESS",review:{...review,decision,findings,decidedBy:actorId,decidedAt:clock()}};
    return save(ownerActorId,eventId,"professional-work","work-item",workItemId,expectedVersion,next);
   }
  }),
  trades:Object.freeze({
   async saveCustomer({actorId,eventId,customerId,expectedVersion=0,name,contactRef,serviceAddress,vatNumber=null}){
    if(!id(customerId)||!validText(name,180)||!validText(contactRef,180)||!validText(serviceAddress,500)||(vatNumber!==null&&!validText(vatNumber,80)))return{ok:false,code:"TRADE_CUSTOMER_INVALID"};
    return save(actorId,eventId,"trades","trade-customer",customerId,expectedVersion,{schema:"trade-customer:v1",name:name.trim(),contactRef,serviceAddress,vatNumber,status:"ACTIVE",updatedAt:clock()});
   },
   async saveJob({actorId,eventId,jobId,expectedVersion=0,customerRef,siteRef,scope,inclusions=[],exclusions=[],assumptions=[],urgency="NORMAL"}){
    if(!id(jobId)||!id(customerRef)||!id(siteRef)||!validText(scope,4000)||![inclusions,exclusions,assumptions].every(x=>list(x,100)&&x.every(v=>validText(v,500)))||!["LOW","NORMAL","URGENT","EMERGENCY"].includes(urgency))return{ok:false,code:"TRADE_JOB_INVALID"};
    const old=expectedVersion?await get(actorId,"trades","trade-job",jobId):null;
    if(expectedVersion&&(!old?.ok||old.version!==expectedVersion))return old?.ok?{ok:false,code:"WORK_RECORD_VERSION_CONFLICT"}:old;
    if(old?.ok&&["COMPLETED","CANCELLED","DISPUTED"].includes(old.record.status))return{ok:false,code:"TRADE_JOB_SCOPE_LOCKED"};
    return save(actorId,eventId,"trades","trade-job",jobId,expectedVersion,{schema:"trade-job:v1",customerRef,siteRef,scope,inclusions,exclusions,assumptions,urgency,status:old?.record.status||"ENQUIRY",createdAt:old?.record.createdAt||clock(),updatedAt:clock()});
   },
   async saveBoq({actorId,eventId,boqId,expectedVersion=0,jobRef,lines,sourceRefs=[]}){
    if(!id(boqId)||!id(jobRef)||!list(lines,500)||!lines.length||lines.some(x=>!x||!validText(x.description,240)||!validText(x.unit,32)||!Number.isSafeInteger(x.quantityMilli)||x.quantityMilli<=0||!Number.isSafeInteger(x.unitPriceMinor)||x.unitPriceMinor<0)||!list(sourceRefs,100)||sourceRefs.some(x=>!id(x)))return{ok:false,code:"TRADE_BOQ_INVALID"};
    return save(actorId,eventId,"trades","trade-boq",boqId,expectedVersion,{schema:"trade-boq:v1",jobRef,lines:lines.map(x=>({...x})),sourceRefs,preparedAt:clock(),status:"DRAFT"});
   },
   async saveProcurementDraft({actorId,eventId,procurementId,expectedVersion=0,jobRef,boqRef,ownerConfirmed}){
    if(ownerConfirmed!==true)return{ok:false,code:"EXPLICIT_OWNER_CONFIRMATION_REQUIRED"};
    if(!id(procurementId)||!id(jobRef)||!id(boqRef))return{ok:false,code:"PROCUREMENT_DRAFT_INVALID"};
    const job=await get(actorId,"trades","trade-job",jobRef);if(!job.ok)return job;
    const boq=await get(actorId,"trades","trade-boq",boqRef);if(!boq.ok)return boq;
    if(boq.record.jobRef!==jobRef||!Array.isArray(boq.record.lines)||!boq.record.lines.length)return{ok:false,code:"PROCUREMENT_BOQ_JOB_MISMATCH"};
    const materials=boq.record.lines.filter(line=>line.category==="material").map(line=>({description:line.description,unit:line.unit,quantityMilli:line.quantityMilli,sourceUnitPriceMinor:line.unitPriceMinor}));
    if(!materials.length)return{ok:false,code:"PROCUREMENT_MATERIALS_NOT_FOUND"};
    const record={schema:"trade-procurement:v1",jobRef,boqRef,materials,supplier:"NOT_SELECTED",currentSupplierPricing:"NOT_SOURCED",availability:"NOT_CHECKED",purchaseApproval:"NOT_REQUESTED",status:"DRAFT",createdAt:clock(),ownerReview:"REQUIRED"};
    return save(actorId,eventId,"trades","trade-procurement",procurementId,expectedVersion,record);
   },
   async prepareVariationDraft({actorId,eventId,variationId,jobRef,quoteRef,quoteInput,reason,assumptions=[],exclusions=[],expectedVersion=0,ownerConfirmed}){
    if(ownerConfirmed!==true)return{ok:false,code:"EXPLICIT_OWNER_CONFIRMATION_REQUIRED"};
    if(!id(variationId)||!id(jobRef)||!id(quoteRef)||!validText(reason,1000)||!list(assumptions,50)||!list(exclusions,50))return{ok:false,code:"TRADE_VARIATION_INVALID"};
    const previous=expectedVersion?await get(actorId,"trades","trade-variation",variationId):null;
    if(expectedVersion&&(!previous?.ok||previous.version!==expectedVersion))return previous?.ok?{ok:false,code:"WORK_RECORD_VERSION_CONFLICT"}:previous;
    if(previous?.ok&&previous.record.status!=="DRAFT")return{ok:false,code:"APPROVED_VARIATION_LOCKED"};
    const job=await get(actorId,"trades","trade-job",jobRef);if(!job.ok)return job;
    const quote=await get(actorId,"trades","trade-quote",quoteRef);if(!quote.ok)return quote;
    if(!["APPROVED","SCHEDULED","IN_PROGRESS","AWAITING_INSPECTION","AWAITING_ACCEPTANCE"].includes(job.record.status))return{ok:false,code:"JOB_NOT_OPEN_FOR_VARIATION"};
    if(quote.record.status!=="APPROVED"||quote.record.jobRef!==jobRef||job.record.approvedQuoteRef!==quoteRef)return{ok:false,code:"APPROVED_BASE_QUOTE_REQUIRED"};
    const calculated=calculateTradeQuote(quoteInput);if(!calculated.ok)return calculated;
    if(calculated.quote.currency!==quote.record.quote.currency)return{ok:false,code:"VARIATION_CURRENCY_MISMATCH"};
    const record={schema:"trade-variation:v1",jobRef,baseQuoteRef:quoteRef,reason:reason.trim(),assumptions,exclusions,quote:calculated.quote,status:"DRAFT",approvalRef:null,ownerReview:"REQUIRED",createdAt:clock()};
    return save(actorId,eventId,"trades","trade-variation",variationId,expectedVersion,record);
   },
   async approveExactVariation({actorId,eventId,variationId,variationVersion,approvalRef,payloadHash}){
    if(!id(variationId)||!validText(approvalRef,200)||!validText(payloadHash,200)||!Number.isSafeInteger(variationVersion)||variationVersion<1)return{ok:false,code:"EXACT_VARIATION_APPROVAL_REQUIRED"};
    if(!coreApprovalAuthority||typeof coreApprovalAuthority.verifyExactApproval!=="function")return{ok:false,code:"CORE_APPROVAL_AUTHORITY_NOT_CONFIGURED"};
    const variation=await get(actorId,"trades","trade-variation",variationId);if(!variation.ok)return variation;
    if(variation.version!==variationVersion||variation.record.status!=="DRAFT")return{ok:false,code:"VARIATION_VERSION_OR_STATE_MISMATCH"};
    const job=await get(actorId,"trades","trade-job",variation.record.jobRef);if(!job.ok)return job;
    const quote=await get(actorId,"trades","trade-quote",variation.record.baseQuoteRef);if(!quote.ok)return quote;
    if(!["APPROVED","SCHEDULED","IN_PROGRESS","AWAITING_INSPECTION","AWAITING_ACCEPTANCE"].includes(job.record.status)||quote.record.status!=="APPROVED"||job.record.approvedQuoteRef!==variation.record.baseQuoteRef)return{ok:false,code:"VARIATION_BASE_JOB_NO_LONGER_ACTIVE"};
    const verified=await coreApprovalAuthority.verifyExactApproval({actorId,approvalRef,action:"trades.variation.approve",targetRef:variationId,payloadHash,recordVersion:variationVersion});
    if(!verified?.valid)return{ok:false,code:"EXACT_VARIATION_APPROVAL_INVALID"};
    return save(actorId,eventId,"trades","trade-variation",variationId,variationVersion,{...variation.record,status:"APPROVED",approvalRef,approvedPayloadHash:payloadHash,approvedAt:clock()});
   },
   async saveScheduleProposal({actorId,eventId,workOrderId,expectedVersion=0,jobRef,proposedStartAt,proposedEndAt,assignedWorkerRef=null,assignedTeamRef=null,siteAccessConfirmed=false,materialsReady=false,ownerConfirmed}){
    if(ownerConfirmed!==true)return{ok:false,code:"EXPLICIT_OWNER_CONFIRMATION_REQUIRED"};
    if(!id(workOrderId)||!id(jobRef)||(!id(assignedWorkerRef)&&!id(assignedTeamRef))||!validText(proposedStartAt,50)||!validText(proposedEndAt,50))return{ok:false,code:"SCHEDULE_PROPOSAL_INVALID"};
    const start=Date.parse(proposedStartAt),end=Date.parse(proposedEndAt);if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return{ok:false,code:"SCHEDULE_PROPOSAL_TIME_INVALID"};
    const job=await get(actorId,"trades","trade-job",jobRef);if(!job.ok)return job;
    if(!["APPROVED","SCHEDULED"].includes(job.record.status))return{ok:false,code:"APPROVED_JOB_REQUIRED"};
    const record={schema:"trade-work-order:v1",jobRef,proposedStartAt:new Date(start).toISOString(),proposedEndAt:new Date(end).toISOString(),assignedWorkerRef,assignedTeamRef,siteAccessConfirmed:siteAccessConfirmed===true,materialsReady:materialsReady===true,calendarAvailability:"NOT_CHECKED",customerConfirmation:"NOT_REQUESTED",status:"DRAFT",createdAt:clock(),ownerReview:"REQUIRED"};
    return save(actorId,eventId,"trades","trade-work-order",workOrderId,expectedVersion,record);
   },
   async completeJob({actorId,eventId,jobId,expectedVersion,evidenceRefs=[]}){
    if(!id(jobId)||!list(evidenceRefs,100)||evidenceRefs.length===0||evidenceRefs.some(x=>!id(x)))return{ok:false,code:"TRADE_COMPLETION_EVIDENCE_REQUIRED"};
    const job=await get(actorId,"trades","trade-job",jobId);if(!job.ok)return job;
    if(job.version!==expectedVersion||job.record.status!=="AWAITING_ACCEPTANCE"||!job.record.inspectionRef||!job.record.inspectionPassedAt)return{ok:false,code:"TRADE_JOB_NOT_READY_FOR_COMPLETION"};
    if(!reviewAuthority||typeof reviewAuthority.assertTradeCompletion!=="function")return{ok:false,code:"TRADE_COMPLETION_AUTHORITY_NOT_CONFIGURED"};
    const check=await reviewAuthority.assertTradeCompletion({ownerActorId:actorId,jobId,evidenceRefs:[...evidenceRefs],inspectionRef:job.record.inspectionRef,customerRef:job.record.customerRef,siteRef:job.record.siteRef});
    if(!check?.inspectionPassed||!check?.customerAccepted||!check?.evidenceUnchanged||check.inspectionRef!==job.record.inspectionRef)return{ok:false,code:"INSPECTION_AND_CUSTOMER_ACCEPTANCE_REQUIRED"};
    return save(actorId,eventId,"trades","trade-job",jobId,expectedVersion,{...job.record,status:"COMPLETED",completionEvidence:[...evidenceRefs],inspectionRef:check.inspectionRef,customerAcceptanceRef:check.customerAcceptanceRef,completedAt:clock(),updatedAt:clock()});
   },
   async transitionJob({actorId,eventId,jobId,expectedVersion,nextStatus,evidenceRefs=[]}){
    if(!list(evidenceRefs,100)||evidenceRefs.some(x=>!id(x)))return{ok:false,code:"TRADE_JOB_EVIDENCE_INVALID"};
    if(nextStatus==="AWAITING_ACCEPTANCE"){
     if(evidenceRefs.length===0||!reviewAuthority||typeof reviewAuthority.assertTradeInspection!=="function")return{ok:false,code:"INSPECTION_EVIDENCE_AUTHORITY_REQUIRED"};
     const job=await get(actorId,"trades","trade-job",jobId);if(!job.ok)return job;
     if(job.version!==expectedVersion)return{ok:false,code:"WORK_RECORD_VERSION_CONFLICT"};
     const inspection=await reviewAuthority.assertTradeInspection({ownerActorId:actorId,jobId,evidenceRefs:[...evidenceRefs],customerRef:job.record.customerRef,siteRef:job.record.siteRef});
     if(!inspection?.passed||!inspection?.evidenceUnchanged)return{ok:false,code:"INSPECTION_NOT_PASSED"};
     const current=job.record.status;
     if(!["IN_PROGRESS","AWAITING_INSPECTION"].includes(current))return{ok:false,code:"WORKFLOW_TRANSITION_NOT_ALLOWED",from:current,to:nextStatus};
     return save(actorId,eventId,"trades","trade-job",jobId,expectedVersion,{...job.record,status:"AWAITING_ACCEPTANCE",inspectionEvidence:[...evidenceRefs],inspectionRef:inspection.inspectionRef,inspectionPassedAt:clock(),updatedAt:clock()});
    }
    return transition({actorId,eventId,domain:"trades",recordType:"trade-job",recordId:jobId,expectedVersion,nextStatus,allowedStates:states.tradeJob,requiredEvidence:evidenceRefs});
   },
   async approveExactQuote({actorId,eventId,quoteId,quoteVersion,approvalRef,payloadHash}){
    if(!validText(approvalRef,200)||!validText(payloadHash,200)||!Number.isSafeInteger(quoteVersion)||quoteVersion<1)return{ok:false,code:"EXACT_QUOTE_APPROVAL_REQUIRED"};
    if(!coreApprovalAuthority||typeof coreApprovalAuthority.verifyExactApproval!=="function")return{ok:false,code:"CORE_APPROVAL_AUTHORITY_NOT_CONFIGURED"};
    const quote=await get(actorId,"trades","trade-quote",quoteId);if(!quote.ok)return quote;
    if(quote.version!==quoteVersion||quote.record.status!=="DRAFT")return{ok:false,code:"QUOTE_VERSION_OR_STATE_MISMATCH"};
    const verified=await coreApprovalAuthority.verifyExactApproval({actorId,approvalRef,action:"trades.quote.approve",targetRef:quoteId,payloadHash,recordVersion:quoteVersion});
    if(!verified?.valid)return{ok:false,code:"EXACT_QUOTE_APPROVAL_INVALID"};
    return save(actorId,eventId,"trades","trade-quote",quoteId,quoteVersion,{...quote.record,status:"APPROVED",approvalRef,approvedAt:clock(),approvedPayloadHash:payloadHash});
   },
   async markJobApprovedFromQuote({actorId,eventId,jobId,quoteId,expectedVersion}){
    const quote=await get(actorId,"trades","trade-quote",quoteId);if(!quote.ok)return quote;
    if(quote.record.status!=="APPROVED"||quote.record.jobRef!==jobId||!quote.record.approvalRef)return{ok:false,code:"APPROVED_QUOTE_JOB_BINDING_REQUIRED"};
    const job=await get(actorId,"trades","trade-job",jobId);if(!job.ok)return job;
    if(job.version!==expectedVersion||job.record.status!=="QUOTED")return{ok:false,code:"TRADE_JOB_APPROVAL_STATE_MISMATCH"};
    return save(actorId,eventId,"trades","trade-job",jobId,expectedVersion,{...job.record,status:"APPROVED",approvedQuoteRef:quoteId,approvedAt:clock()});
   },
   async prepareInvoiceDraftFromApprovedQuote({actorId,eventId,invoiceId,quoteId,expectedVersion=0,invoiceNumber,dueAt,ownerConfirmed}){
    if(ownerConfirmed!==true)return{ok:false,code:"EXPLICIT_OWNER_CONFIRMATION_REQUIRED"};
    if(!id(invoiceId)||!validText(invoiceNumber,60)||!validText(dueAt,50))return{ok:false,code:"TRADE_INVOICE_INVALID"};
    if(typeof workRecordService.list!=="function")return{ok:false,code:"INVOICE_NUMBER_CHECK_UNAVAILABLE"};
    const existingInvoices=await workRecordService.list({actorId,domain:"trades"});if(!existingInvoices.ok)return existingInvoices;
    if(existingInvoices.records.some(x=>x.recordType==="trade-invoice"&&x.recordId!==invoiceId&&String(x.record.invoiceNumber??x.record.proposedInvoiceNumber??"").toLowerCase()===invoiceNumber.trim().toLowerCase()))return{ok:false,code:"INVOICE_NUMBER_ALREADY_USED"};
    const quote=await get(actorId,"trades","trade-quote",quoteId);if(!quote.ok)return quote;
    if(quote.record.status!=="APPROVED"||!quote.record.approvalRef)return{ok:false,code:"APPROVED_QUOTE_REQUIRED"};
    const job=await get(actorId,"trades","trade-job",quote.record.jobRef);if(!job.ok)return job;
    if(job.record.status!=="COMPLETED"||job.record.approvedQuoteRef!==quoteId)return{ok:false,code:"COMPLETED_JOB_AND_APPROVED_QUOTE_REQUIRED"};
    if(typeof workRecordService.list!=="function")return{ok:false,code:"VARIATION_RECORDS_UNAVAILABLE"};
    const all=await workRecordService.list({actorId,domain:"trades"});if(!all.ok)return all;
    const variations=all.records.filter(x=>x.recordType==="trade-variation"&&x.record.jobRef===quote.record.jobRef&&x.record.baseQuoteRef===quoteId&&x.record.status==="APPROVED");
    const variationLines=variations.flatMap(x=>x.record.quote.lines.map(line=>({...line,variationRef:x.recordId})));
    const subtotalMinor=quote.record.quote.subtotalMinor+variations.reduce((sum,x)=>sum+x.record.quote.subtotalMinor,0);
    const vatMinor=quote.record.quote.vatMinor+variations.reduce((sum,x)=>sum+x.record.quote.vatMinor,0);
    const totalMinor=quote.record.quote.totalMinor+variations.reduce((sum,x)=>sum+x.record.quote.totalMinor,0);
    if(![subtotalMinor,vatMinor,totalMinor].every(Number.isSafeInteger))return{ok:false,code:"INVOICE_AMOUNT_OVERFLOW"};
    const record={schema:"trade-invoice:v1",invoiceNumber:null,proposedInvoiceNumber:invoiceNumber,quoteRef:quoteId,quoteVersion:quote.version,variationRefs:variations.map(x=>x.recordId),variationVersions:Object.fromEntries(variations.map(x=>[x.recordId,x.version])),customerRef:quote.record.customerRef,jobRef:quote.record.jobRef,currency:quote.record.quote.currency,lines:[...quote.record.quote.lines,...variationLines],subtotalMinor,vatMinor,totalMinor,amountPaidMinor:0,balanceDueMinor:totalMinor,dueAt,status:"DRAFT",createdAt:clock(),ownerReview:"REQUIRED",issueApproval:"NOT_REQUESTED",completionJobVersion:job.version};
    return save(actorId,eventId,"trades","trade-invoice",invoiceId,expectedVersion,record);
   },
   async issueInvoice({actorId,eventId,invoiceId,invoiceVersion,approvalRef,period}){
    if(![actorId,eventId,invoiceId,approvalRef,period].every(x=>validText(x,200))||!/^[0-9]{4}(-[0-9]{2})?$/.test(period)||!Number.isSafeInteger(invoiceVersion)||invoiceVersion<1)return{ok:false,code:"INVOICE_ISSUE_REQUEST_INVALID"};
    const invoice=await get(actorId,"trades","trade-invoice",invoiceId);if(!invoice.ok)return invoice;
    if(invoice.record.status==="ISSUED"&&invoice.record.issueEventId===eventId)return{ok:true,version:invoice.version,invoiceNumber:invoice.record.invoiceNumber,reused:true};
    if(invoice.version!==invoiceVersion||invoice.record.status!=="DRAFT"||invoice.record.issueApproval!=="NOT_REQUESTED")return{ok:false,code:"INVOICE_VERSION_OR_STATE_MISMATCH"};
    if(!coreApprovalAuthority||typeof coreApprovalAuthority.verifyExactApproval!=="function")return{ok:false,code:"CORE_APPROVAL_AUTHORITY_NOT_CONFIGURED"};
    if(!invoiceNumberRepository||typeof invoiceNumberRepository.reserve!=="function")return{ok:false,code:"INVOICE_NUMBER_ALLOCATOR_NOT_CONFIGURED"};
    const quote=await get(actorId,"trades","trade-quote",invoice.record.quoteRef);if(!quote.ok)return quote;
    if(quote.version!==invoice.record.quoteVersion||quote.record.status!=="APPROVED"||quote.record.jobRef!==invoice.record.jobRef||quote.record.customerRef!==invoice.record.customerRef)return{ok:false,code:"INVOICE_APPROVED_QUOTE_CHANGED"};
    const job=await get(actorId,"trades","trade-job",invoice.record.jobRef);if(!job.ok)return job;
    if(job.version!==invoice.record.completionJobVersion||job.record.status!=="COMPLETED"||job.record.approvedQuoteRef!==invoice.record.quoteRef)return{ok:false,code:"INVOICE_COMPLETED_JOB_CHANGED"};
    for(const variationId of invoice.record.variationRefs??[]){
     const variation=await get(actorId,"trades","trade-variation",variationId);if(!variation.ok)return variation;
     if(variation.version!==invoice.record.variationVersions?.[variationId]||variation.record.status!=="APPROVED"||variation.record.jobRef!==invoice.record.jobRef||variation.record.baseQuoteRef!==invoice.record.quoteRef)return{ok:false,code:"INVOICE_APPROVED_VARIATION_CHANGED",variationRef:variationId};
    }
    const records=await workRecordService.list({actorId,domain:"trades"});if(!records.ok)return records;
    let profiles=records.records.filter(x=>x.recordType==="trade-business-profile"&&x.record.status==="VERIFIED");
    if(invoice.record.businessRef)profiles=profiles.filter(x=>x.recordId===invoice.record.businessRef);
    if(profiles.length!==1)return{ok:false,code:"VERIFIED_BUSINESS_PROFILE_REQUIRED"};
    const business=profiles[0];
    if(!validText(business.record.invoicePrefix,12)||!/^[A-Z0-9]{1,12}$/.test(business.record.invoicePrefix)||!validText(business.record.invoiceSeries??"MAIN",20))return{ok:false,code:"BUSINESS_INVOICE_NUMBER_SETTINGS_REQUIRED"};
    if(!reviewAuthority||typeof reviewAuthority.assertTradeBusinessProfile!=="function")return{ok:false,code:"BUSINESS_PROFILE_VERIFICATION_AUTHORITY_NOT_CONFIGURED"};
    const profileCheck=await reviewAuthority.assertTradeBusinessProfile({ownerActorId:actorId,businessRef:business.recordId,profileVersion:business.version,profile:business.record});
    if(!profileCheck?.verified||!profileCheck?.unchanged)return{ok:false,code:"BUSINESS_PROFILE_NOT_VERIFIED"};
    const expectedPayload={invoiceId,invoiceVersion,period,businessRef:business.recordId,businessProfileVersion:business.version,invoice:invoice.record,quoteRef:invoice.record.quoteRef,quoteVersion:quote.version,jobRef:invoice.record.jobRef,jobVersion:job.version,variationRefs:[...(invoice.record.variationRefs??[])],variationVersions:{...(invoice.record.variationVersions??{})}};
    const verified=await coreApprovalAuthority.verifyExactApproval({actorId,approvalRef,action:"trades.invoice.issue",targetRef:invoiceId,expectedPayload,recordVersion:invoiceVersion});
    if(!verified?.valid||!validText(verified.payloadHash,256))return{ok:false,code:"EXACT_INVOICE_ISSUE_APPROVAL_INVALID"};
    const allocation=await invoiceNumberRepository.reserve({actorId,businessRef:business.recordId,invoiceId,series:business.record.invoiceSeries??"MAIN",period,prefix:business.record.invoicePrefix,eventId,now:clock()});
    if(!allocation?.ok||!validText(allocation.invoiceNumber,60))return{ok:false,code:allocation?.code??"INVOICE_NUMBER_ALLOCATION_FAILED"};
    const issued={...invoice.record,businessRef:business.recordId,invoiceNumber:allocation.invoiceNumber,status:"ISSUED",issueApproval:approvalRef,issuePayloadHash:verified.payloadHash,issueEventId:eventId,issuedAt:clock(),ownerReview:"APPROVED"};
    const saved=await save(actorId,eventId,"trades","trade-invoice",invoiceId,invoiceVersion,issued);
    return saved.ok?{...saved,invoiceNumber:allocation.invoiceNumber,status:"ISSUED"}:saved;
   },
   async createInvoiceFromApprovedQuote(){
    return{ok:false,code:"INVOICE_ISSUANCE_REQUIRES_CORE_APPROVAL",message:"Invoices can only be issued through the shared Core approval and execution process."};
   },
   async reconcileInvoicePayments({actorId,invoiceId}){
    const invoice=await get(actorId,"trades","trade-invoice",invoiceId);if(!invoice.ok)return invoice;
    const payments=await workRecordService.list({actorId,domain:"trades"});if(!payments.ok)return payments;
    const linked=payments.records.filter(x=>x.recordType==="trade-payment"&&x.record.invoiceRef===invoiceId);
    const currency=invoice.record.currency;
    if(!Number.isSafeInteger(invoice.record.totalMinor)||invoice.record.totalMinor<0||!validText(currency,3))return{ok:false,code:"INVOICE_TOTAL_INVALID"};
    if(linked.some(x=>x.record.currency!==currency||!Number.isSafeInteger(x.record.amountMinor)||x.record.amountMinor<=0))return{ok:false,code:"PAYMENT_CURRENCY_OR_AMOUNT_MISMATCH"};
    if(linked.some(x=>!["OWNER_REPORTED","PROVIDER_VERIFIED","BANK_VERIFIED"].includes(x.record.status)))return{ok:false,code:"PAYMENT_STATUS_UNRECOGNIZED"};
    const verifiedItems=linked.filter(x=>x.record.status==="PROVIDER_VERIFIED"||x.record.status==="BANK_VERIFIED");
    if(verifiedItems.some(x=>!validText(x.record.evidenceRef)||!validText(x.record.verificationSource)||!validText(x.record.verifiedAt)))return{ok:false,code:"PAYMENT_VERIFICATION_EVIDENCE_REQUIRED"};
    const evidenceRefs=verifiedItems.map(x=>x.record.evidenceRef);
    if(new Set(evidenceRefs).size!==evidenceRefs.length)return{ok:false,code:"PAYMENT_EVIDENCE_DUPLICATED"};
    const sum=items=>items.reduce((total,x)=>total+BigInt(x.record.amountMinor),0n);
    const reported=sum(linked.filter(x=>x.record.status==="OWNER_REPORTED"));
    const verified=sum(verifiedItems);
    const total=BigInt(invoice.record.totalMinor),all=reported+verified;
    const cappedVerified=verified>total?total:verified;
    const cappedAll=all>total?total:all;
    return{ok:true,invoiceRef:invoiceId,currency,totalMinor:invoice.record.totalMinor,ownerReportedPaidMinor:Number(reported>BigInt(Number.MAX_SAFE_INTEGER)?BigInt(Number.MAX_SAFE_INTEGER):reported),independentlyVerifiedPaidMinor:Number(cappedVerified),reportedOrVerifiedPaidMinor:Number(cappedAll),outstandingMinor:Number(total>all?total-all:0n),overpaidMinor:Number(all>total?all-total:0n),status:verified>=total&&total>0n?"SETTLED_VERIFIED":all>=total&&total>0n?"SETTLED_REPORTED":all>0n?"PARTIALLY_PAID":"OUTSTANDING",source:"encrypted owner-scoped payment records; owner reports are separate from independently verified payments"};
   }
  })
 });
}
