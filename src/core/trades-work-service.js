import {calculateTradeQuote,validateTradePayment} from "./trades-os.js";
const valid=v=>typeof v==="string"&&v.trim().length>0&&v.length<=200;
const optionalList=v=>v===undefined||v===null||(Array.isArray(v)&&v.length<=200&&v.every(x=>typeof x==="string"&&x.length<=1000));
export function createTradesWorkService({workRecordService,knowledgeBaseService=null}){
 if(!workRecordService||typeof workRecordService.put!=="function"||typeof workRecordService.get!=="function"||typeof workRecordService.list!=="function")throw new TypeError("Shared encrypted work-record service is required");
 return Object.freeze({
  async findKnowledge({jurisdiction,knowledgeType,limit=30}={}){if(!knowledgeBaseService)return{ok:true,entries:[],available:false};return knowledgeBaseService.searchShared({domain:"trades",jurisdiction,knowledgeType,limit});},
  async saveQuote({actorId,eventId,quoteId,expectedVersion=0,customerRef,jobRef,quoteInput,assumptions=[],exclusions=[],validUntil,ownerConfirmed}){
   if(!valid(actorId)||!valid(eventId)||!valid(quoteId)||!valid(customerRef)||!valid(jobRef)||!optionalList(assumptions)||!optionalList(exclusions)||!valid(validUntil)||ownerConfirmed!==true)return{ok:false,code:"QUOTE_OWNER_CONFIRMATION_REQUIRED"};
   const calculated=calculateTradeQuote(quoteInput);if(!calculated.ok)return calculated;
   const record={schema:"trade-quote:v1",customerRef,jobRef,quote:calculated.quote,assumptions,exclusions,validUntil,status:"DRAFT",customerApproval:"NOT_REQUESTED",ownerReview:"REQUIRED",confirmed:true};
   const saved=await workRecordService.put({actorId,eventId,domain:"trades",recordType:"trade-quote",recordId:quoteId,expectedVersion,record});
   return saved.ok?{...saved,quote:calculated.quote,status:"DRAFT"}:saved;
  },
  async savePayment({actorId,eventId,paymentId,invoiceRef,expectedVersion=0,payment}){
   if(!valid(invoiceRef))return{ok:false,code:"PAYMENT_INVOICE_REFERENCE_REQUIRED"};
   const checked=validateTradePayment(payment);if(!checked.valid)return{ok:false,code:checked.code};
   const record={schema:"trade-payment:v1",invoiceRef,...checked.value,confirmed:true};
   return workRecordService.put({actorId,eventId,domain:"trades",recordType:"trade-payment",recordId:paymentId,expectedVersion,record});
  },
  async getRecord(args){return workRecordService.get({...args,domain:"trades"});},
  async listRecords({actorId}){return workRecordService.list({actorId,domain:"trades"});}
 });
}
