const MAX_MONEY = Number.MAX_SAFE_INTEGER;
const validText = (v,max=240) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
const safeInt = v => Number.isSafeInteger(v) && v >= 0;
export const TRADES_OS_RECORD_TYPES = Object.freeze([
  "trade-business-profile","trade-customer","trade-site","trade-job","trade-work-order",
  "trade-boq","trade-quote","trade-variation","trade-invoice","trade-payment",
  "trade-compliance-check","trade-inspection","trade-completion","trade-dispute"
]);
export const TRADES_OS_CAPABILITIES = Object.freeze([
  {ref:"trades.customer-manage",operation:"trades.customer-manage",riskClasses:["OWNER_SCOPED_RECORD_CHANGE"]},
  {ref:"trades.job-scope",operation:"trades.job-scope",riskClasses:["SCOPE_REQUIRES_CUSTOMER_CONFIRMATION"]},
  {ref:"trades.boq-prepare",operation:"trades.boq-prepare",riskClasses:["PREPARATION_REQUIRES_REVIEW"]},
  {ref:"trades.quote-prepare",operation:"trades.quote-prepare",riskClasses:["QUOTE_REQUIRES_OWNER_REVIEW"]},
  {ref:"trades.quote-approve",operation:"trades.quote-approve",riskClasses:["EXACT_CUSTOMER_APPROVAL_REQUIRED"]},
  {ref:"trades.work-order-track",operation:"trades.work-order-track",riskClasses:["WORK_TRACKING"]},
  {ref:"trades.invoice-prepare",operation:"trades.invoice-prepare",riskClasses:["INVOICE_REQUIRES_OWNER_REVIEW"]},
  {ref:"trades.payment-record",operation:"trades.payment-record",riskClasses:["PAYMENT_EVIDENCE_REQUIRED"]},
  {ref:"trades.compliance-check",operation:"trades.compliance-check",riskClasses:["AUTHORITATIVE_RULES_AND_HUMAN_REVIEW"]},
  {ref:"trades.completion-record",operation:"trades.completion-record",riskClasses:["CUSTOMER_ACCEPTANCE_REQUIRED"]}
]);
export const TRADES_OS_DOMAIN_PACK = Object.freeze({
  id:"trades",
  description:"Trade-business operations from customer enquiry and job scope through BOQ, quote, work order, invoice, payment evidence and completion.",
  capabilityRefs:TRADES_OS_CAPABILITIES.map(x=>x.ref),
  recordTypes:TRADES_OS_RECORD_TYPES,
  consentScopes:["trades:read","trades:write","trades:external-share"],
  invariants:[
    "Quote and invoice amounts are calculated deterministically from explicit integer inputs.",
    "Every quote version preserves its line items, assumptions, exclusions, validity and tax basis.",
    "Customer approval binds to the exact quote version and payload hash through Core.",
    "Owner-reported payments are never described as bank/provider verified.",
    "Compliance, permits and safety requirements require current jurisdiction-specific authoritative sources.",
    "No external message, submission, purchase or payment occurs outside exact Core approval."
  ]
});
export function calculateTradeQuote({lines,markupBps=0,discountBps=0,vatBps=0,currency="ZAR"}={}) {
  if(!Array.isArray(lines)||lines.length===0||lines.length>500) return {ok:false,code:"QUOTE_LINES_INVALID"};
  if(![markupBps,discountBps,vatBps].every(safeInt)||markupBps>100000||discountBps>10000||vatBps>10000||!validText(currency,3)) return {ok:false,code:"QUOTE_RATES_INVALID"};
  let subtotalMinor=0;
  const normalized=[];
  for(const line of lines){
    if(!line||!validText(line.description)||!validText(line.unit,32)||!["material","labour","equipment","subcontractor","other"].includes(line.category)||!safeInt(line.quantityMilli)||line.quantityMilli===0||!safeInt(line.unitPriceMinor)) return {ok:false,code:"QUOTE_LINE_INVALID"};
    const amountMinor=Math.floor((line.quantityMilli*line.unitPriceMinor+500)/1000);
    if(!Number.isSafeInteger(amountMinor)||amountMinor>MAX_MONEY-subtotalMinor)return{ok:false,code:"QUOTE_AMOUNT_OVERFLOW"};
    subtotalMinor+=amountMinor;
    normalized.push(Object.freeze({description:line.description.trim(),unit:line.unit.trim(),category:line.category,quantityMilli:line.quantityMilli,unitPriceMinor:line.unitPriceMinor,amountMinor}));
  }
  const markupMinor=Math.floor((subtotalMinor*markupBps+5000)/10000);
  const afterMarkup=subtotalMinor+markupMinor;
  const discountMinor=Math.floor((afterMarkup*discountBps+5000)/10000);
  const taxableMinor=afterMarkup-discountMinor;
  const vatMinor=Math.floor((taxableMinor*vatBps+5000)/10000);
  const totalMinor=taxableMinor+vatMinor;
  if(![markupMinor,discountMinor,vatMinor,totalMinor].every(Number.isSafeInteger))return{ok:false,code:"QUOTE_AMOUNT_OVERFLOW"};
  return {ok:true,quote:Object.freeze({currency:currency.toUpperCase(),lines:Object.freeze(normalized),subtotalMinor,markupBps,markupMinor,discountBps,discountMinor,taxableMinor,vatBps,vatMinor,totalMinor,calculation:"integer-minor-units; quantity in thousandths; half-up rounding",requiresOwnerReview:true,requiresExactCustomerApproval:true})};
}
export function validateTradePayment(payment) {
  if(!payment||!safeInt(payment.amountMinor)||payment.amountMinor===0||!validText(payment.currency,3)||!["OWNER_REPORTED","PROVIDER_VERIFIED","BANK_VERIFIED"].includes(payment.status))return{valid:false,code:"PAYMENT_RECORD_INVALID"};
  if(payment.status==="OWNER_REPORTED")return{valid:true,value:Object.freeze({amountMinor:payment.amountMinor,currency:payment.currency.toUpperCase(),status:"OWNER_REPORTED",reportedBy:validText(payment.reportedBy)?payment.reportedBy:null,evidenceRef:payment.evidenceRef??null})};
  if(!validText(payment.evidenceRef)||!validText(payment.verificationSource)||!validText(payment.verifiedAt))return{valid:false,code:"PAYMENT_VERIFICATION_EVIDENCE_REQUIRED"};
  return{valid:true,value:Object.freeze({amountMinor:payment.amountMinor,currency:payment.currency.toUpperCase(),status:payment.status,evidenceRef:payment.evidenceRef,verificationSource:payment.verificationSource,verifiedAt:payment.verifiedAt})};
}
