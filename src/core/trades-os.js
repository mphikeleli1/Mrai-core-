const MAX_MONEY = Number.MAX_SAFE_INTEGER;
const validText = (v,max=240) => typeof v === "string" && v.trim().length > 0 && v.length <= max;
const safeInt = v => Number.isSafeInteger(v) && v >= 0;
export const TRADES_OS_RECORD_TYPES = Object.freeze([
  "trade-business-profile","trade-customer","trade-site","trade-job","trade-work-order",
  "trade-boq","trade-quote","trade-variation","trade-procurement","trade-invoice","trade-payment",
  "trade-compliance-check","trade-inspection","trade-completion","trade-dispute"
]);
export const TRADES_OS_CAPABILITIES = Object.freeze([
  {ref:"trades.customer-manage",operation:"trades.customer-manage",inputSchema:{type:"object",properties:{customerRef:{type:"string"}},additionalProperties:false},riskClasses:["OWNER_SCOPED_RECORD_CHANGE"],actions:["create-customer","update-customer"]},
  {ref:"trades.job-scope",operation:"trades.job-scope",inputSchema:{type:"object",properties:{jobRef:{type:"string"},scope:{type:"string"}},additionalProperties:false},riskClasses:["SCOPE_REQUIRES_CUSTOMER_CONFIRMATION"],actions:["scope-job","confirm-scope"]},
  {ref:"trades.boq-prepare",operation:"trades.boq-prepare",inputSchema:{type:"object",properties:{jobRef:{type:"string"},lineRefs:{type:"array",items:{type:"string"}}},additionalProperties:false},riskClasses:["PREPARATION_REQUIRES_REVIEW"],actions:["prepare-boq","prepare-takeoff"]},
  {ref:"trades.quote-prepare",operation:"trades.quote-prepare",inputSchema:{type:"object",properties:{jobRef:{type:"string"},boqRef:{type:"string"}},additionalProperties:false},riskClasses:["QUOTE_REQUIRES_OWNER_REVIEW"],actions:["prepare-quote","revise-quote"]},
  {ref:"trades.quote-approve",operation:"trades.quote-approve",inputSchema:{type:"object",properties:{quoteRef:{type:"string"},version:{type:"integer"}},additionalProperties:false},riskClasses:["EXACT_CUSTOMER_APPROVAL_REQUIRED"],actions:["request-customer-approval"]},
  {ref:"trades.work-order-track",operation:"trades.work-order-track",inputSchema:{type:"object",properties:{jobRef:{type:"string"},workOrderRef:{type:"string"}},additionalProperties:false},riskClasses:["WORK_TRACKING"],actions:["track-work-order","record-milestone"]},
  {ref:"trades.invoice-prepare",operation:"trades.invoice-prepare",inputSchema:{type:"object",properties:{jobRef:{type:"string"},quoteRef:{type:"string"}},additionalProperties:false},riskClasses:["INVOICE_REQUIRES_OWNER_REVIEW"],actions:["prepare-invoice"]},
  {ref:"trades.payment-record",operation:"trades.payment-record",inputSchema:{type:"object",properties:{invoiceRef:{type:"string"},amountMinor:{type:"integer"}},additionalProperties:false},riskClasses:["PAYMENT_EVIDENCE_REQUIRED"],actions:["record-owner-reported-payment","verify-payment-evidence"]},
  {ref:"trades.compliance-check",operation:"trades.compliance-check",inputSchema:{type:"object",properties:{jobRef:{type:"string"},jurisdiction:{type:"string"}},additionalProperties:false},riskClasses:["AUTHORITATIVE_RULES_AND_HUMAN_REVIEW"],actions:["prepare-compliance-check"]},
  {ref:"trades.completion-record",operation:"trades.completion-record",inputSchema:{type:"object",properties:{jobRef:{type:"string"},evidenceRefs:{type:"array",items:{type:"string"}}},additionalProperties:false},riskClasses:["CUSTOMER_ACCEPTANCE_REQUIRED"],actions:["record-completion","record-customer-acceptance"]}
]);
export const TRADES_OS_DOMAIN_PACK = Object.freeze({
  id:"trades",
  description:"Trade-business operations from customer enquiry and job scope through BOQ, quote, work order, invoice, payment evidence and completion.",
  capabilityRefs:TRADES_OS_CAPABILITIES.map(x=>x.ref),
  destinations:[{
    ref:"trades.business-workspace",
    name:"Trades business and jobs",
    authority:"User-managed trade business",
    capabilityRef:"trades.job-scope",
    readiness:"PREPARATION_ONLY",
    aliases:["trades","trade business","building work","maintenance jobs"],
    discoveryTerms:["plumbing","electrical","building","painting","roofing","solar","quotes","work orders"]
  }],
  recordTypes:TRADES_OS_RECORD_TYPES,
  authoritativeSources:[],
  providerRefs:[],
  evidenceSchemas:[],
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
    const amountBig=(BigInt(line.quantityMilli)*BigInt(line.unitPriceMinor)+500n)/1000n;
    if(amountBig>BigInt(MAX_MONEY-subtotalMinor))return{ok:false,code:"QUOTE_AMOUNT_OVERFLOW"};
    const amountMinor=Number(amountBig);
    subtotalMinor+=amountMinor;
    normalized.push(Object.freeze({description:line.description.trim(),unit:line.unit.trim(),category:line.category,quantityMilli:line.quantityMilli,unitPriceMinor:line.unitPriceMinor,amountMinor}));
  }
  const roundBps=(amount,bps)=>(BigInt(amount)*BigInt(bps)+5000n)/10000n;
  const markupBig=roundBps(subtotalMinor,markupBps);
  const afterMarkupBig=BigInt(subtotalMinor)+markupBig;
  const discountBig=(afterMarkupBig*BigInt(discountBps)+5000n)/10000n;
  const taxableBig=afterMarkupBig-discountBig;
  const vatBig=(taxableBig*BigInt(vatBps)+5000n)/10000n;
  const totalBig=taxableBig+vatBig;
  if([markupBig,afterMarkupBig,discountBig,taxableBig,vatBig,totalBig].some(v=>v>BigInt(MAX_MONEY)))return{ok:false,code:"QUOTE_AMOUNT_OVERFLOW"};
  const markupMinor=Number(markupBig),discountMinor=Number(discountBig),taxableMinor=Number(taxableBig),vatMinor=Number(vatBig),totalMinor=Number(totalBig);
  return {ok:true,quote:Object.freeze({currency:currency.toUpperCase(),lines:Object.freeze(normalized),subtotalMinor,markupBps,markupMinor,discountBps,discountMinor,taxableMinor,vatBps,vatMinor,totalMinor,calculation:"integer-minor-units; quantity in thousandths; half-up rounding",requiresOwnerReview:true,requiresExactCustomerApproval:true})};
}
export function validateTradePayment(payment) {
  if(!payment||!safeInt(payment.amountMinor)||payment.amountMinor===0||!validText(payment.currency,3)||!["OWNER_REPORTED","PROVIDER_VERIFIED","BANK_VERIFIED"].includes(payment.status))return{valid:false,code:"PAYMENT_RECORD_INVALID"};
  if(payment.status==="OWNER_REPORTED")return{valid:true,value:Object.freeze({amountMinor:payment.amountMinor,currency:payment.currency.toUpperCase(),status:"OWNER_REPORTED",reportedBy:validText(payment.reportedBy)?payment.reportedBy:null,evidenceRef:payment.evidenceRef??null})};
  if(!validText(payment.evidenceRef)||!validText(payment.verificationSource)||!validText(payment.verifiedAt))return{valid:false,code:"PAYMENT_VERIFICATION_EVIDENCE_REQUIRED"};
  return{valid:true,value:Object.freeze({amountMinor:payment.amountMinor,currency:payment.currency.toUpperCase(),status:payment.status,evidenceRef:payment.evidenceRef,verificationSource:payment.verificationSource,verifiedAt:payment.verifiedAt})};
}
