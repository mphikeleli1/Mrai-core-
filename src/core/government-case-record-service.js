import {GOVERNMENT_SERVICE_CAPABILITY_REF} from "./government-services.js";
const valid=(v,max=500)=>typeof v==="string"&&v.trim().length>0&&v.length<=max;
const hash=v=>typeof v==="string"&&/^sha256:[a-f0-9]{64}$/i.test(v);
const STATUSES=new Set(["SUBMITTED","PENDING","MORE_INFORMATION_REQUIRED","DECLINED","APPROVED","OTHER","UNKNOWN"]);
function rejected(code){return Object.freeze({outcome:"rejected",code,sideEffects:false});}
/** Saves only facts a person explicitly reports; it never verifies a department outcome. */
export function createGovernmentCaseRecordService({requestIntakeCoordinator,workRecordService,consentService,clock}){
 if(!requestIntakeCoordinator||typeof requestIntakeCoordinator.contextForTask!=="function")throw new TypeError("Shared Core task context is required");
 if(!workRecordService||typeof workRecordService.put!=="function")throw new TypeError("Shared encrypted work-record service is required");
 if(!consentService||typeof consentService.activeGrantForTask!=="function")throw new TypeError("Task-bound consent verification is required");
 if(!clock||typeof clock.now!=="function")throw new TypeError("Clock is required");
 return Object.freeze({
  async recordUserReport({actorId,identityId,taskId,taskVersion,eventId,status,portalRef=null,description=null,reportedAt=null,receiptReference=null,recordedAt=null,consentAuthorization}){
   if(!valid(actorId)||!valid(identityId)||!valid(taskId)||!valid(eventId)||!Number.isSafeInteger(taskVersion)||taskVersion<0||!STATUSES.has(status)||consentAuthorization?.scope!=="government:case:report"||consentAuthorization.taskId!==taskId||consentAuthorization.identityId!==identityId||!valid(consentAuthorization.consentId)||!hash(consentAuthorization.purposeHash))return rejected("GOVERNMENT_REPORT_REQUEST_INVALID");
   if(portalRef!==null&&!valid(portalRef,200))return rejected("GOVERNMENT_REPORT_PORTAL_INVALID");
   if(description!==null&&!valid(description,2000))return rejected("GOVERNMENT_REPORT_DESCRIPTION_INVALID");
   if(reportedAt!==null&&(!valid(reportedAt,80)||Number.isNaN(Date.parse(reportedAt))))return rejected("GOVERNMENT_REPORT_DATE_INVALID");
   if(receiptReference!==null&&!valid(receiptReference,256))return rejected("GOVERNMENT_RECEIPT_REFERENCE_INVALID");
   let task;try{task=await requestIntakeCoordinator.contextForTask(actorId,taskId);}catch{return rejected("GOVERNMENT_TASK_LOOKUP_UNAVAILABLE");}
   if(!task||task.ownerActorId!==actorId||task.taskId!==taskId||task.version!==taskVersion||task.domainRef!==GOVERNMENT_SERVICE_CAPABILITY_REF||![ "PREPARING","NEEDS_INPUT" ].includes(task.status))return rejected("GOVERNMENT_TASK_NOT_CURRENT");
   let grant;try{grant=await consentService.activeGrantForTask({actorId,taskId,identityId,consentId:consentAuthorization.consentId,scope:consentAuthorization.scope,purposeHash:consentAuthorization.purposeHash});}catch{return rejected("GOVERNMENT_REPORT_CONSENT_UNAVAILABLE");}
   if(!grant||grant.consentId!==consentAuthorization.consentId||grant.actorId!==actorId||grant.identityId!==identityId||grant.scope!==consentAuthorization.scope||grant.purposeHash!==consentAuthorization.purposeHash)return rejected("GOVERNMENT_REPORT_CONSENT_REQUIRED");
   const recordType=status==="SUBMITTED"&&receiptReference?"government-submission-receipt":"government-case-status";
   const recordId=eventId;
   const recordTime=recordedAt??clock.now();
   if(!valid(recordTime,80)||Number.isNaN(Date.parse(recordTime)))return rejected("GOVERNMENT_REPORT_CLOCK_INVALID");
   const record={confirmed:true,taskId,taskVersion,identityId,portalRef:portalRef?.trim()??null,reportedStatus:status,source:"USER_REPORTED",reportingChannel:"WHATSAPP",verificationStatus:"NOT_INDEPENDENTLY_VERIFIED",reportedAt:reportedAt??null,description:description?.trim()??null,receiptReference:receiptReference?.trim()??null,recordedAt:recordTime};
   const authorization={scope:grant.scope,taskId,identityId,consentId:grant.consentId,purposeHash:grant.purposeHash};
   let saved;try{saved=await workRecordService.put({actorId,eventId,domain:"government",recordType,recordId,record,consentAuthorization:authorization});}catch{return rejected("GOVERNMENT_REPORT_PERSISTENCE_UNAVAILABLE");}
   if(saved?.ok!==true)return rejected(saved?.code??"GOVERNMENT_REPORT_NOT_PERSISTED");
   return Object.freeze({outcome:"reported_saved",recordType,recordId,reportedStatus:status,verificationStatus:"NOT_INDEPENDENTLY_VERIFIED",version:saved.version});
  }
 });
}