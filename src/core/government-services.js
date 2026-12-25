export const GOVERNMENT_SERVICE_CAPABILITY_REF = "government.service-assistance";
export const GOVERNMENT_SERVICE_CAPABILITY = Object.freeze({
 ref:GOVERNMENT_SERVICE_CAPABILITY_REF, operation:"government.service-assistance",
 inputSchema:{type:"object",properties:{serviceRef:{type:"string"},operation:{type:"string",enum:["discover","prepare","open-official-portal","record-submission","track","prepare-appeal","prepare-renewal","correct-record"]},jurisdiction:{type:"string"},evidenceRefs:{type:"array",items:{type:"string"}}},required:["operation"],additionalProperties:false},
 riskClasses:["PUBLIC_SERVICE","PERSONAL_INFORMATION","OFFICIAL_PORTAL","EXTERNAL_SUBMISSION"],
 actions:["discover-service","explain-requirements","collect-information","verify-evidence","prepare-application","open-official-portal","record-submission","track-case","prepare-appeal","prepare-renewal","prepare-correction"]
});
const SOURCES=Object.freeze([
 {id:"south-african-government-online-services",authority:"South African Government",jurisdiction:"ZA",sourceType:"OFFICIAL_GOVERNMENT",url:"https://www.gov.za/services/online-services",verificationEvidenceUrl:"https://www.gov.za/services/about-website",verificationStatus:"VERIFIED",lastCheckedAt:"2026-12-25",verificationMethod:"OFFICIAL_GOVERNMENT_DOMAIN_REVIEW",freshnessPolicy:"MAX_AGE_30_DAYS"},
 {id:"south-african-government-service-directory",authority:"South African Government",jurisdiction:"ZA",sourceType:"OFFICIAL_GOVERNMENT",url:"https://www.gov.za/",verificationEvidenceUrl:"https://www.gov.za/services/about-website",verificationStatus:"VERIFIED",lastCheckedAt:"2026-12-25",verificationMethod:"OFFICIAL_GOVERNMENT_DOMAIN_REVIEW",freshnessPolicy:"MAX_AGE_30_DAYS"},
 {id:"south-african-eservices-portal",authority:"South African Government e-Services",jurisdiction:"ZA",sourceType:"OFFICIAL_GOVERNMENT",url:"https://www.eservices.gov.za/",verificationEvidenceUrl:"https://www.gov.za/services/online-services",verificationStatus:"VERIFIED",lastCheckedAt:"2026-12-25",verificationMethod:"OFFICIAL_GOVERNMENT_SERVICE_DIRECTORY_LINK",freshnessPolicy:"MAX_AGE_30_DAYS"},
 {id:"south-african-government-contact-directory",authority:"South African Government Communication and Information System",jurisdiction:"ZA",sourceType:"OFFICIAL_GOVERNMENT",url:"https://www.gov.za/about-government/contact-directory",verificationEvidenceUrl:"https://www.gov.za/services/about-website",verificationStatus:"VERIFIED",lastCheckedAt:"2026-12-25",verificationMethod:"OFFICIAL_GOVERNMENT_DOMAIN_REVIEW",freshnessPolicy:"MAX_AGE_30_DAYS"},
 {id:"sassa-official",authority:"South African Social Security Agency",jurisdiction:"ZA",sourceType:"OFFICIAL_GOVERNMENT",url:"https://www.sassa.gov.za/",verificationEvidenceUrl:"https://www.sassa.gov.za/",verificationStatus:"VERIFIED",lastCheckedAt:"2026-12-25",verificationMethod:"OFFICIAL_GOVERNMENT_DOMAIN_REVIEW",freshnessPolicy:"MAX_AGE_30_DAYS"},
 {id:"sassa-services-portal",authority:"South African Social Security Agency",jurisdiction:"ZA",sourceType:"OFFICIAL_GOVERNMENT",url:"https://services.sassa.gov.za/portal/r/sassa/sassa/home/",verificationEvidenceUrl:"https://services.sassa.gov.za/portal/r/sassa/sassa/home/",verificationStatus:"VERIFIED",lastCheckedAt:"2026-12-25",verificationMethod:"OFFICIAL_GOVERNMENT_DOMAIN_REVIEW",freshnessPolicy:"MAX_AGE_30_DAYS"},
 {id:"home-affairs-online",authority:"Department of Home Affairs",jurisdiction:"ZA",sourceType:"OFFICIAL_GOVERNMENT",url:"https://myhomeaffairsonline.dha.gov.za/",verificationEvidenceUrl:"https://myhomeaffairsonline.dha.gov.za/",verificationStatus:"VERIFIED",lastCheckedAt:"2026-12-25",verificationMethod:"OFFICIAL_GOVERNMENT_DOMAIN_REVIEW",freshnessPolicy:"MAX_AGE_30_DAYS"},
 {id:"sars-official",authority:"South African Revenue Service",jurisdiction:"ZA",sourceType:"OFFICIAL_GOVERNMENT",url:"https://www.sars.gov.za/",verificationEvidenceUrl:"https://www.sars.gov.za/about/sars-tax-and-customs-system/efiling-features/",verificationStatus:"VERIFIED",lastCheckedAt:"2026-12-25",verificationMethod:"OFFICIAL_GOVERNMENT_DOMAIN_REVIEW",freshnessPolicy:"MAX_AGE_30_DAYS"},
 {id:"nsfas-official",authority:"National Student Financial Aid Scheme",jurisdiction:"ZA",sourceType:"OFFICIAL_GOVERNMENT",url:"https://my.nsfas.org.za/",verificationEvidenceUrl:"https://www.nsfas.org.za/content/preventfraud.html",verificationStatus:"VERIFIED",lastCheckedAt:"2026-12-25",verificationMethod:"OFFICIAL_GOVERNMENT_DOMAIN_REVIEW",freshnessPolicy:"MAX_AGE_30_DAYS"}
]);
const PORTALS=Object.freeze([
 {ref:"government.online-services",authority:"South African Government",url:"https://www.gov.za/services/online-services",allowedDomains:["www.gov.za"],sourceRef:"south-african-government-online-services",supportedOperations:["discover","open-official-portal"],readiness:"PREPARATION_ONLY"},
 {ref:"government.eservices",authority:"South African Government e-Services",url:"https://www.eservices.gov.za/",allowedDomains:["www.eservices.gov.za"],sourceRef:"south-african-eservices-portal",supportedOperations:["discover","open-official-portal"],readiness:"PREPARATION_ONLY"},
 {ref:"government.contact-directory",authority:"South African Government Contact Directory",url:"https://www.gov.za/about-government/contact-directory",allowedDomains:["www.gov.za"],sourceRef:"south-african-government-contact-directory",supportedOperations:["discover","open-official-portal"],readiness:"PREPARATION_ONLY"},
 {ref:"sassa.services",authority:"South African Social Security Agency",url:"https://services.sassa.gov.za/portal/r/sassa/sassa/home/",allowedDomains:["services.sassa.gov.za"],sourceRef:"sassa-services-portal",supportedOperations:["discover","open-official-portal"],readiness:"PREPARATION_ONLY"},
 {ref:"dha.online",authority:"Department of Home Affairs",url:"https://myhomeaffairsonline.dha.gov.za/",allowedDomains:["myhomeaffairsonline.dha.gov.za"],sourceRef:"home-affairs-online",supportedOperations:["discover","open-official-portal"],readiness:"PREPARATION_ONLY"},
 {ref:"sars.home",authority:"South African Revenue Service",url:"https://www.sars.gov.za/",allowedDomains:["www.sars.gov.za"],sourceRef:"sars-official",supportedOperations:["discover","open-official-portal"],readiness:"PREPARATION_ONLY"},
 {ref:"nsfas.my-nsfas",authority:"National Student Financial Aid Scheme",url:"https://my.nsfas.org.za/",allowedDomains:["my.nsfas.org.za"],sourceRef:"nsfas-official",supportedOperations:["discover","open-official-portal"],readiness:"PREPARATION_ONLY"}
]);


export const SOUTH_AFRICAN_GOVERNMENT_DOMAIN_PACK=Object.freeze({
 id:"south-african-government",description:"One front door for South African public services using shared Core tasks, permissions, evidence, approvals, execution and follow-through.",
 capabilityRefs:[GOVERNMENT_SERVICE_CAPABILITY_REF],
 interpretationInstructions:[
  "For a South African government service, select only an exact registered destination reference supplied in the catalogue. If more than one authority could be responsible or none clearly matches, ask one natural clarification question. Never guess the authority. A destination reference is not permission to access a portal or submit anything.",
  "When a person reports what an official government website showed, extract only explicit facts as government_reported_status (SUBMITTED, PENDING, MORE_INFORMATION_REQUIRED, DECLINED, APPROVED, OTHER or UNKNOWN), government_reported_description, government_reported_date and government_receipt_reference. Preserve confirmed task details. Treat every reported result as user-reported and not independently verified. Never infer submission, payment, approval or acceptance from a page visit or return to WhatsApp.",
  "For an official portal request, use government_operation=open-official-portal and government_portal_ref only when clear from the request and prior context. If unclear, ask one natural question. When the person says they returned from the official website, set government_portal_returned=yes only as a report of their return. Never extract passwords or one-time codes."
 ],
 authoritativeSources:SOURCES,portals:PORTALS,destinations:[
  {ref:"government.general-services",capabilityRef:GOVERNMENT_SERVICE_CAPABILITY_REF,name:"General government services",authority:"South African Government service directory",sourceRef:"south-african-government-service-directory",readiness:"PREPARATION_ONLY"},
  {ref:"sassa.social-assistance",capabilityRef:GOVERNMENT_SERVICE_CAPABILITY_REF,name:"Social assistance and social grants",aliases:["SASSA","social grant","SRD","social relief","grant application"],discoveryTerms:["grant","grants","social assistance","SRD","relief of distress"],authority:"South African Social Security Agency",sourceRef:"sassa-services-portal",readiness:"PREPARATION_ONLY"},
  {ref:"dha.identity-and-civil-registration",capabilityRef:GOVERNMENT_SERVICE_CAPABILITY_REF,name:"Identity documents and civil registration",aliases:["Home Affairs","Smart ID","ID","passport","birth certificate","marriage certificate"],discoveryTerms:["identity","civil registration","birth","marriage","death certificate","passport renewal"],authority:"Department of Home Affairs",sourceRef:"home-affairs-online",readiness:"PREPARATION_ONLY"},
  {ref:"dha.immigration-and-citizenship",capabilityRef:GOVERNMENT_SERVICE_CAPABILITY_REF,name:"Immigration and citizenship services",aliases:["visa","work permit","residence permit","citizenship","Home Affairs"],discoveryTerms:["immigration","visa application","permit renewal","permanent residence"],authority:"Department of Home Affairs",sourceRef:"home-affairs-online",readiness:"PREPARATION_ONLY"},
  {ref:"sars.tax-services",capabilityRef:GOVERNMENT_SERVICE_CAPABILITY_REF,name:"Tax and revenue services",aliases:["SARS","tax","tax return","VAT","PAYE"],discoveryTerms:["tax filing","tax number","tax compliance","customs","revenue"],authority:"South African Revenue Service",sourceRef:"sars-official",readiness:"PREPARATION_ONLY"}
],providerRefs:[{ref:"cloudflare.browser-run",readiness:"NOT_CONFIGURED"}],
 consentScopes:["government:case:read","government:case:write","government:case:report","government:documents:read","government:portal:handoff","government:external-submission"],
 evidenceSchemas:["government-application","government-evidence","government-submission-receipt","government-case-status","government-decision","government-appeal"]
});
export function createGovernmentPortalRegistry(){
 const byRef=new Map(PORTALS.map(portal=>[portal.ref,portal]));
 return Object.freeze({
  resolvePortal(ref){return byRef.get(ref)??null;},
  listPortals(){return Object.freeze([...PORTALS]);},
  resolveSource(ref){return SOURCES.find(source=>source.id===ref)??null;}
 });
}
