import {assessNsfasFundingCase} from "./nsfas-student-support.js";

const valid=v=>typeof v==="string"&&v.trim().length>0&&v.length<=200;
const list=v=>Array.isArray(v)&&v.length<=100&&v.every(x=>valid(x));
const date=v=>typeof v==="string"&&!Number.isNaN(Date.parse(v));
const STATUSES=new Set(["REJECTED","CANCELLED","APPLICATION_IN_PROGRESS","MISSING_DOCUMENTS","REGISTRATION_MISSING_OR_INCORRECT","FUNDING_ELIGIBLE","REGISTRATION_RECEIVED","FUNDING_STOPPED","UNKNOWN"]);

/**
 * NSFAS case workspace on the shared encrypted work-record service.
 * Evidence is stored by Vault reference only; raw identity documents are not
 * copied into work records. All writes require the student's confirmation
 * and the dedicated NSFAS consent scope enforced by the shared Core service.
 */
export function createNsfasCaseService({workRecordService,vaultReferenceVerifier=null,clock=()=>new Date().toISOString()}){
 if(!workRecordService||typeof workRecordService.put!=="function"||typeof workRecordService.get!=="function"||typeof workRecordService.list!=="function")throw new TypeError("Shared encrypted work-record service is required");
 const service={
  assess:assessNsfasFundingCase,
  async saveCase({actorId,eventId,taskId,caseId,expectedVersion=0,academicYear,studentCategory,portalStatus,reason,noticeDate=null,outcomeReceivedAt=null,appealButtonVisible,appealGround,ownerConfirmed,consentId,purposeHash}){
   const rejected=portalStatus==="REJECTED";
   const appealDetailsValid=rejected?typeof appealButtonVisible==="boolean"&&valid(appealGround):appealButtonVisible===null&&appealGround===null;
   if(![actorId,eventId,taskId,caseId,reason,consentId,purposeHash].every(valid)||!Number.isSafeInteger(academicYear)||academicYear<2020||academicYear>2100||!["NEW_APPLICANT","CONTINUING_UNIVERSITY","CONTINUING_TVET","UNKNOWN"].includes(studentCategory)||!STATUSES.has(portalStatus)||!(noticeDate===null||date(noticeDate))||!appealDetailsValid||ownerConfirmed!==true)return{ok:false,code:"NSFAS_CASE_DETAILS_OR_CONFIRMATION_INVALID"};
   if(outcomeReceivedAt!==null&&!date(outcomeReceivedAt))return{ok:false,code:"NSFAS_OUTCOME_DATE_INVALID"};
   const record={schema:"nsfas-case:v1",academicYear,studentCategory,portalStatus:portalStatus.trim(),reason:reason.trim(),noticeDate,outcomeReceivedAt,appealButtonVisible:rejected?appealButtonVisible:null,appealGround:rejected?appealGround.trim():null,caseStatus:"OPEN",confirmed:true,updatedAt:clock()};
   return workRecordService.put({actorId,eventId,domain:"nsfas",recordType:"nsfas-case",recordId:caseId,expectedVersion,record,consentAuthorization:{scope:"nsfas:case:write",taskId,consentId,purposeHash}});
  },
  async addEvidenceReference({actorId,eventId,taskId,caseId,evidenceId,expectedVersion=0,vaultItemRef,evidenceType,description,ownerConfirmed,consentId,purposeHash}){
   if(![actorId,eventId,taskId,caseId,evidenceId,vaultItemRef,evidenceType,description,consentId,purposeHash].every(valid)||ownerConfirmed!==true)return{ok:false,code:"NSFAS_EVIDENCE_REFERENCE_INVALID"};
   const parent=await workRecordService.get({actorId,domain:"nsfas",recordType:"nsfas-case",recordId:caseId});
   if(!parent.ok)return{ok:false,code:"NSFAS_CASE_NOT_FOUND"};
   if(typeof vaultReferenceVerifier!=="function")return{ok:false,code:"NSFAS_VAULT_REFERENCE_VERIFIER_NOT_CONFIGURED"};
   let verifiedReference;
   try{verifiedReference=await vaultReferenceVerifier({actorId,taskId,caseId,vaultItemRef});}catch{return{ok:false,code:"NSFAS_VAULT_REFERENCE_UNAVAILABLE"};}
   if(!verifiedReference||verifiedReference.ok!==true||verifiedReference.ownerActorId!==actorId||verifiedReference.vaultItemRef!==vaultItemRef)return{ok:false,code:"NSFAS_VAULT_REFERENCE_NOT_OWNED"};
   const record={schema:"nsfas-evidence:v1",caseRef:caseId,vaultItemRef,evidenceType,description:description.trim(),verificationStatus:"NOT_VERIFIED",confirmed:true,addedAt:clock()};
   return workRecordService.put({actorId,eventId,domain:"nsfas",recordType:"nsfas-evidence",recordId:evidenceId,expectedVersion,record,consentAuthorization:{scope:"nsfas:appeal:prepare",taskId,consentId,purposeHash}});
  },
  async recordStudentReportedEvidence({actorId,eventId,taskId,caseId,evidenceId,evidenceType,description,source,ownerConfirmed,consentId,purposeHash}){
   if(![actorId,eventId,taskId,caseId,evidenceId,evidenceType,description,source,consentId,purposeHash].every(valid)||ownerConfirmed!==true||source!=="MYNSFAS_STUDENT_REPORTED")return{ok:false,code:"NSFAS_EXTERNAL_EVIDENCE_INVALID"};
   const parent=await workRecordService.get({actorId,domain:"nsfas",recordType:"nsfas-case",recordId:caseId});
   if(!parent.ok)return{ok:false,code:"NSFAS_CASE_NOT_FOUND"};
   const all=await workRecordService.list({actorId,domain:"nsfas"});
   if(!all.ok)return all;
   const linked=all.records.filter(item=>item.recordType==="nsfas-evidence"&&item.record?.caseRef===caseId);
   const assessment=assessNsfasFundingCase({...parent.record,appealGround:parent.record.appealGround,checkedAt:clock(),evidenceRefs:linked.map(item=>item.recordId),evidenceTypes:linked.map(item=>item.record.evidenceType)});
   if(!assessment.ok||!Array.isArray(assessment.missingEvidence)||!assessment.missingEvidence.includes(evidenceType))return{ok:false,code:"NSFAS_EVIDENCE_NOT_CURRENTLY_REQUIRED"};
   const record={schema:"nsfas-evidence:v1",caseRef:caseId,evidenceType,description:description.trim(),source,verificationStatus:"STUDENT_REPORTED_NOT_INDEPENDENTLY_VERIFIED",confirmed:true,addedAt:clock()};
   return workRecordService.put({actorId,eventId,domain:"nsfas",recordType:"nsfas-evidence",recordId:evidenceId,record,consentAuthorization:{scope:"nsfas:appeal:prepare",taskId,consentId,purposeHash}});
  },
  async saveAppealDraft({actorId,eventId,taskId,caseId,draftId,expectedVersion=0,appealGround,studentStatement,requestedOutcome,evidenceRefs,ownerConfirmed,consentId,purposeHash,consentScope}){
   if(![actorId,eventId,taskId,caseId,draftId,appealGround,studentStatement,requestedOutcome,consentId,purposeHash].every(valid)||studentStatement.length>12000||requestedOutcome.length>2000||!list(evidenceRefs)||ownerConfirmed!==true||consentScope!=="nsfas:appeal:prepare")return{ok:false,code:"NSFAS_APPEAL_DRAFT_INVALID"};
   const parent=await workRecordService.get({actorId,domain:"nsfas",recordType:"nsfas-case",recordId:caseId});
   if(!parent.ok)return{ok:false,code:"NSFAS_CASE_NOT_FOUND"};
   const assessment=assessNsfasFundingCase({...parent.record,appealGround,appealButtonVisible:parent.record.appealButtonVisible,outcomeReceivedAt:parent.record.outcomeReceivedAt,checkedAt:clock()});
   if(!assessment.ok||!["PREPARE_APPEAL_FOR_STUDENT_REVIEW","CONTACT_NSFAS_IMMEDIATELY_ABOUT_LATE_APPEAL","VERIFY_APPLICABLE_YEAR_AND_STUDENT_CATEGORY_RULE"].includes(assessment.route))return{ok:false,code:"NSFAS_APPEAL_ROUTE_NOT_CONFIRMED",assessment};
   const existing=await workRecordService.list({actorId,domain:"nsfas"});
   if(!existing.ok)return existing;
   const linked=existing.records.filter(x=>x.recordType==="nsfas-evidence"&&x.record.caseRef===caseId);
   const linkedIds=linked.map(x=>x.recordId);
   if(evidenceRefs.some(ref=>!linkedIds.includes(ref)))return{ok:false,code:"NSFAS_EVIDENCE_REFERENCE_NOT_LINKED"};
   const suppliedTypes=linked.filter(x=>evidenceRefs.includes(x.recordId)).map(x=>x.record.evidenceType);
   const checked=assessNsfasFundingCase({...parent.record,appealGround,appealButtonVisible:parent.record.appealButtonVisible,outcomeReceivedAt:parent.record.outcomeReceivedAt,checkedAt:clock(),evidenceRefs,evidenceTypes:suppliedTypes});
   const record={schema:"nsfas-appeal-draft:v1",caseRef:caseId,appealGround,studentStatement:studentStatement.trim(),requestedOutcome:requestedOutcome.trim(),evidenceRefs,deadline:assessment.deadline??null,deadlineVerificationRequired:assessment.deadline===undefined,requiredEvidence:checked.evidenceRequired??[],missingEvidence:checked.missingEvidence??[],evidenceComplete:checked.evidenceComplete===true,evidenceReviewRequired:true,assessmentRoute:assessment.route,status:checked.evidenceComplete===true?"DRAFT_EVIDENCE_REVIEW_REQUIRED":"DRAFT_NEEDS_EVIDENCE",submissionStatus:"NOT_SUBMITTED",requiresStudentReview:true,confirmed:true,createdAt:clock()};
   const saved=await workRecordService.put({actorId,eventId,domain:"nsfas",recordType:"nsfas-appeal-draft",recordId:draftId,expectedVersion,record,consentAuthorization:{scope:consentScope,taskId,consentId,purposeHash}});
   return saved?.ok?{...saved,status:record.status,requiredEvidence:record.requiredEvidence,missingEvidence:record.missingEvidence,evidenceComplete:record.evidenceComplete,deadline:record.deadline,deadlineVerificationRequired:record.deadlineVerificationRequired,submissionStatus:record.submissionStatus}:saved;
  },
  async checkEvidence({actorId,caseId,appealGround}){
   if(!valid(actorId)||!valid(caseId)||!valid(appealGround))return{ok:false,code:"NSFAS_EVIDENCE_CHECK_INVALID"};
   const parent=await workRecordService.get({actorId,domain:"nsfas",recordType:"nsfas-case",recordId:caseId});
   if(!parent.ok)return{ok:false,code:"NSFAS_CASE_NOT_FOUND"};
   const all=await workRecordService.list({actorId,domain:"nsfas"});
   if(!all.ok)return all;
   const linked=all.records.filter(x=>x.recordType==="nsfas-evidence"&&x.record.caseRef===caseId);
   const assessment=assessNsfasFundingCase({...parent.record,appealGround,checkedAt:clock(),evidenceRefs:linked.map(x=>x.recordId),evidenceTypes:linked.map(x=>x.record.evidenceType)});
   if(!assessment.ok)return assessment;
   return{ok:true,route:assessment.route,evidenceRequired:assessment.evidenceRequired??[],missingEvidence:assessment.missingEvidence??[],evidenceComplete:assessment.evidenceComplete===true,records:linked.map(x=>({evidenceId:x.recordId,evidenceType:x.record.evidenceType,verificationStatus:x.record.verificationStatus,description:x.record.description})),evidenceReviewRequired:true,sideEffects:false};
  },
  async refreshAppealDraftEvidence({actorId,eventId,taskId,caseId,draftId,consentId,purposeHash}){
   if(![actorId,eventId,taskId,caseId,draftId,consentId,purposeHash].every(valid))return{ok:false,code:"NSFAS_APPEAL_REFRESH_INVALID"};
   const all=await workRecordService.list({actorId,domain:"nsfas"});
   if(!all.ok)return all;
   const draft=all.records.find(item=>item.recordType==="nsfas-appeal-draft"&&item.recordId===draftId);
   if(!draft||draft.record?.caseRef!==caseId)return{ok:false,code:"NSFAS_APPEAL_DRAFT_NOT_FOUND"};
   if(draft.record.submissionStatus!=="NOT_SUBMITTED")return{ok:false,code:"NSFAS_APPEAL_ALREADY_SUBMITTED"};
   const evidenceRefs=all.records.filter(item=>item.recordType==="nsfas-evidence"&&item.record?.caseRef===caseId).map(item=>item.recordId);
   const previousRefs=Array.isArray(draft.record.evidenceRefs)?draft.record.evidenceRefs:[];
   if(previousRefs.length===evidenceRefs.length&&evidenceRefs.every(ref=>previousRefs.includes(ref)))return{ok:true,version:draft.version,status:draft.record.status,missingEvidence:draft.record.missingEvidence??[],evidenceComplete:draft.record.evidenceComplete===true,unchanged:true};
   return service.saveAppealDraft({actorId,eventId,taskId,caseId,draftId,expectedVersion:draft.version,appealGround:draft.record.appealGround,studentStatement:draft.record.studentStatement,requestedOutcome:draft.record.requestedOutcome,evidenceRefs,ownerConfirmed:true,consentId,purposeHash,consentScope:"nsfas:appeal:prepare"});
  },
  async recordSubmission({actorId,eventId,taskId,caseId,draftId,submissionId,submittedAt,channel,receiptReference,ownerConfirmed,consentId,purposeHash}){
   if(![actorId,eventId,taskId,caseId,draftId,submissionId,channel,receiptReference,consentId,purposeHash].every(valid)||!date(submittedAt)||ownerConfirmed!==true)return{ok:false,code:"NSFAS_SUBMISSION_RECORD_INVALID"};
   const draft=await workRecordService.get({actorId,domain:"nsfas",recordType:"nsfas-appeal-draft",recordId:draftId});
   if(!draft.ok||draft.record.caseRef!==caseId||draft.record.submissionStatus!=="NOT_SUBMITTED")return{ok:false,code:"NSFAS_DRAFT_NOT_READY_FOR_SUBMISSION"};
   const record={schema:"nsfas-submission:v1",caseRef:caseId,draftRef:draftId,submittedAt,channel:channel.trim(),receiptReference:receiptReference.trim(),status:"STUDENT_REPORTED_RECEIPT_RECORDED",verificationStatus:"STUDENT_REPORTED_NOT_INDEPENDENTLY_VERIFIED",evidenceChecklistCompleteAtSubmission:draft.record.evidenceComplete===true,evidenceChecklistStatus:draft.record.evidenceComplete===true?"MATCHED_NOT_INDEPENDENTLY_REVIEWED":"NOT_COMPLETED_IN_MRAI",confirmed:true,recordedAt:clock()};
   const history=await workRecordService.list({actorId,domain:"nsfas"});
   if(!history.ok)return history;
   const prior=history.records.find(item=>item.recordType==="nsfas-submission"&&item.record?.caseRef===caseId);
   if(prior){
    const same=prior.recordId===submissionId&&prior.record?.draftRef===draftId&&prior.record?.submittedAt===submittedAt&&prior.record?.channel===record.channel&&prior.record?.receiptReference===record.receiptReference;
    return same?{ok:true,version:prior.version,replayed:true}:{ok:false,code:"NSFAS_SUBMISSION_RECEIPT_CONFLICT"};
   }
   return workRecordService.put({actorId,eventId,domain:"nsfas",recordType:"nsfas-submission",recordId:submissionId,record,consentAuthorization:{scope:"nsfas:appeal:prepare",taskId,consentId,purposeHash}});
  },
  async recordOutcome({actorId,eventId,taskId,caseId,submissionId,outcomeId,decision,decisionDate,reference,ownerConfirmed,consentId,purposeHash}){
   const allowed=new Set(["APPROVED","DECLINED","MORE_INFORMATION_REQUIRED","PENDING","UNKNOWN"]);
   if(![actorId,eventId,taskId,caseId,submissionId,outcomeId,decision,reference,consentId,purposeHash].every(valid)||!allowed.has(decision)||!date(decisionDate)||ownerConfirmed!==true)return{ok:false,code:"NSFAS_OUTCOME_RECORD_INVALID"};
   const submission=await workRecordService.get({actorId,domain:"nsfas",recordType:"nsfas-submission",recordId:submissionId});
   if(!submission.ok||submission.record.caseRef!==caseId)return{ok:false,code:"NSFAS_SUBMISSION_NOT_FOUND"};
   const record={schema:"nsfas-outcome:v1",caseRef:caseId,submissionRef:submissionId,decision,decisionDate,reference:reference.trim(),status:"STUDENT_REPORTED_NOT_INDEPENDENTLY_VERIFIED",confirmed:true,recordedAt:clock()};
   const history=await workRecordService.list({actorId,domain:"nsfas"});
   if(!history.ok)return history;
   const prior=history.records.find(item=>item.recordType==="nsfas-outcome"&&item.record?.submissionRef===submissionId&&item.record?.decisionDate===decisionDate);
   if(prior){
    const same=prior.recordId===outcomeId&&prior.record?.decision===decision&&prior.record?.reference===record.reference;
    return same?{ok:true,version:prior.version,replayed:true}:{ok:false,code:"NSFAS_OUTCOME_CONFLICT"};
   }
   return workRecordService.put({actorId,eventId,domain:"nsfas",recordType:"nsfas-outcome",recordId:outcomeId,record,consentAuthorization:{scope:"nsfas:appeal:prepare",taskId,consentId,purposeHash}});
  },
  async getCaseHistory({actorId,caseId}){
   if(!valid(actorId)||!valid(caseId))return{ok:false,code:"NSFAS_CASE_HISTORY_INVALID"};
   const result=await workRecordService.list({actorId,domain:"nsfas"});
   if(!result.ok)return result;
   const records=result.records.filter(x=>x.recordId===caseId||x.record.caseRef===caseId).map(x=>({recordType:x.recordType,recordId:x.recordId,version:x.version,record:x.record}));
   return{ok:true,records:records.sort((a,b)=>String(a.record.recordedAt??a.record.updatedAt??a.record.addedAt??a.record.createdAt??"").localeCompare(String(b.record.recordedAt??b.record.updatedAt??b.record.addedAt??b.record.createdAt??""))),sideEffects:false};
  },
  async getCase({actorId,caseId,taskId=null,consentId=null,purposeHash=null}){return workRecordService.get({actorId,domain:"nsfas",recordType:"nsfas-case",recordId:caseId,consentAuthorization:taskId&&consentId&&purposeHash?{scope:"nsfas:case:write",taskId,consentId,purposeHash}:null});},
  async listCases({actorId}){const result=await workRecordService.list({actorId,domain:"nsfas"});if(!result.ok)return result;return{ok:true,records:result.records.filter(x=>x.recordType==="nsfas-case"||x.recordType==="nsfas-appeal-draft"||x.recordType==="nsfas-evidence"||x.recordType==="nsfas-submission"||x.recordType==="nsfas-outcome")};}
 };
 return Object.freeze(service);
}
