import {calculateTradeQuote,validateTradePayment} from "./trades-os.js";
const valid=v=>typeof v==="string"&&v.trim().length>0&&v.length<=200;
const optionalList=v=>v===undefined||v===null||(Array.isArray(v)&&v.length<=200&&v.every(x=>typeof x==="string"&&x.length<=1000));
export function createTradesWorkService({workRecordService,knowledgeBaseService=null}){
 if(!workRecordService||typeof workRecordService.put!=="function"||typeof workRecordService.get!=="function"||typeof workRecordService.list!=="function")throw new TypeError("Shared encrypted work-record service is required");
 return Object.freeze({
  async findKnowledge({jurisdiction,knowledgeType,limit=30}={}){if(!knowledgeBaseService)return{ok:true,entries:[],available:false};return knowledgeBaseService.searchShared({domain:"trades",jurisdiction,knowledgeType,limit});},
  async saveQuote({actorId,eventId,quoteId,expectedVersion=0,customerRef,jobRef,quoteInput,assumptions=[],exclusions=[],validUntil,ownerConfirmed}){
   if(!valid(actorId)||!valid(eventId)||!valid(quoteId)||!valid(customerRef)||!valid(jobRef)||!optionalList(assumptions)||!optionalList(exclusions)||!valid(validUntil)||ownerConfirmed!==true)return{ok:false,code:"QUOTE_OWNER_CONFIRMATION_REQUIRED"};
   const previous=expectedVersion?await workRecordService.get({actorId,domain:"trades",recordType:"trade-quote",recordId:quoteId}):null;
   if(expectedVersion&&(!previous?.ok||previous.version!==expectedVersion))return previous?.ok?{ok:false,code:"WORK_RECORD_VERSION_CONFLICT"}:previous;
   if(previous?.ok&&previous.record.status!=="DRAFT")return{ok:false,code:"APPROVED_QUOTE_LOCKED"};
   const calculated=calculateTradeQuote(quoteInput);if(!calculated.ok)return calculated;
   const record={schema:"trade-quote:v1",customerRef,jobRef,quote:calculated.quote,assumptions,exclusions,validUntil,status:"DRAFT",customerApproval:"NOT_REQUESTED",ownerReview:"REQUIRED",confirmed:true};
   const saved=await workRecordService.put({actorId,eventId,domain:"trades",recordType:"trade-quote",recordId:quoteId,expectedVersion,record});
   return saved.ok?{...saved,quote:calculated.quote,status:"DRAFT"}:saved;
  },
  async savePayment({actorId,eventId,paymentId,invoiceRef,expectedVersion=0,payment}){
   if(![actorId,eventId,paymentId,invoiceRef].every(valid))return{ok:false,code:"PAYMENT_IDENTITY_OR_INVOICE_REFERENCE_REQUIRED"};
   const invoice=await workRecordService.get({actorId,domain:"trades",recordType:"trade-invoice",recordId:invoiceRef});
   if(!invoice.ok)return{ok:false,code:"PAYMENT_INVOICE_NOT_FOUND"};
   const checked=validateTradePayment(payment);if(!checked.valid)return{ok:false,code:checked.code};
   if(checked.value.currency!==invoice.record.currency)return{ok:false,code:"PAYMENT_CURRENCY_MISMATCH"};
   if(checked.value.status!=="OWNER_REPORTED"){
    const existing=await workRecordService.list({actorId,domain:"trades"});if(!existing.ok)return existing;
    if(existing.records.some(x=>x.recordType==="trade-payment"&&x.recordId!==paymentId&&x.record.invoiceRef===invoiceRef&&x.record.evidenceRef===checked.value.evidenceRef))return{ok:false,code:"PAYMENT_EVIDENCE_ALREADY_RECORDED"};
   }
   const record={schema:"trade-payment:v1",invoiceRef,...checked.value,confirmed:true};
   return workRecordService.put({actorId,eventId,domain:"trades",recordType:"trade-payment",recordId:paymentId,expectedVersion,record});
  },
  async getRecord(args){return workRecordService.get({...args,domain:"trades"});},
  async listRecords({actorId}){return workRecordService.list({actorId,domain:"trades"});}
 });
}
