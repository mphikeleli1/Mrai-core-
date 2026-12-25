import test from "node:test";
import assert from "node:assert/strict";
import {createCloudflareAiInterpreter} from "../src/core/cloudflare-ai-interpreter.js";
function harness(response){const calls=[];return{calls,interpreter:createCloudflareAiInterpreter({ai:{async run(model,input){calls.push({model,input});return {response};}},model:"@cf/test/intent-model"})};}
test("extracts only structured intent fields from the configured model",async()=>{const {interpreter,calls}=harness(JSON.stringify({summary:"Find food delivery near me",confidence:0.91,clarificationRequired:false,entities:[{type:"service",value:"food delivery"}],requestDisposition:"new",taskId:null}));const result=await interpreter.interpret({content:"Can you find food delivery?",modality:"text",channel:"whatsapp"});assert.equal(result.summary,"Find food delivery near me");assert.equal(result.confidence,0.91);assert.equal(result.requestDisposition,"new");assert.equal(result.taskId,null);assert.equal(calls[0].model,"@cf/test/intent-model");assert.equal(calls[0].input.messages[0].role,"system");});
test("accepts JSON fenced model output but strips invalid entity data",async()=>{const {interpreter}=harness(' ```json\n{"summary":"Need a visa","confidence":0.8,"clarificationRequired":false,"entities":[{"type":"country","value":"South Africa"},null],"requestDisposition":"new","taskId":null}\n``` ');const result=await interpreter.interpret({content:"Help with visa",modality:"text",channel:"whatsapp"});assert.deepEqual(result.entities,[{type:"country",value:"South Africa"}]);});
test("rejects malformed, invented-confidence and unsupported output",async()=>{const {interpreter}=harness("I think you need a visa");await assert.rejects(()=>interpreter.interpret({content:"Help",modality:"text",channel:"whatsapp"}));});
test("rejects invalid channel and modality before model invocation",async()=>{const {interpreter,calls}=harness("{}");await assert.rejects(()=>interpreter.interpret({content:"hello",modality:"audio",channel:"whatsapp"}));assert.equal(calls.length,0);});
test("requires an explicit model and AI binding",()=>{assert.throws(()=>createCloudflareAiInterpreter({ai:null,model:"model"}));assert.throws(()=>createCloudflareAiInterpreter({ai:{run(){}},model:""}));});

test("passes paused task origin into the model context for exact resume",async()=>{
 const {interpreter,calls}=harness(JSON.stringify({summary:"Resume my CV",confidence:0.9,clarificationRequired:false,entities:[],requestDisposition:"resume",taskId:"task-cv"}));
 const result=await interpreter.interpret({content:"Resume my CV",modality:"text",channel:"whatsapp",requestContext:[{taskId:"task-cv",threadId:"thread-cv",status:"PAUSED",pausedFromStatus:"PREPARING",goalSummary:"Prepare my CV",entities:[]}]});
 const prompt=calls[0].input.messages[0].content;
 assert.equal(result.requestDisposition,"resume");assert.equal(result.taskId,"task-cv");
 assert.match(prompt,/"status":"PAUSED"/);assert.match(prompt,/"pausedFromStatus":"PREPARING"/);
});
test("supplies only the bounded decrypted owner task summaries to the model",async()=>{
 const {interpreter,calls}=harness(JSON.stringify({summary:"Continue the visa application",confidence:0.9,clarificationRequired:false,entities:[],requestDisposition:"continue",taskId:"task-1"}));
 await interpreter.interpret({content:"Here is my passport number",modality:"text",channel:"whatsapp",requestContext:[{taskId:"task-1",status:"NEEDS_INPUT",goalSummary:"Prepare my visa application",entities:[]}]});
 const prompt=calls[0].input.messages[0].content;
 assert.match(prompt,/Prepare my visa application/);
 assert.match(prompt,/decrypted goalSummary/);
 assert.doesNotMatch(prompt,/passport number/);
});

test("returns a single natural-language clarification question and applies the no-jargon rule",async()=>{
 const {interpreter,calls}=harness(JSON.stringify({summary:"Find a plumber",clarificationQuestion:"Which town should I look in?",confidence:0.5,clarificationRequired:true,entities:[],requestDisposition:"new",taskId:null}));
 const result=await interpreter.interpret({content:"I need a plumber",modality:"text",channel:"whatsapp"});
 assert.equal(result.clarificationQuestion,"Which town should I look in?");
 assert.match(calls[0].input.messages[0].content,/PLATFORM-WIDE NO-JARGON RULE/);
 assert.match(calls[0].input.messages[0].content,/one short question/);
});

test("recognizes NSFAS as a domain hint without granting execution authority",async()=>{
 const {interpreter,calls}=harness(JSON.stringify({summary:"Help with stopped NSFAS funding",confidence:0.8,clarificationRequired:true,clarificationQuestion:"What exact status and reason does myNSFAS show?",entities:[],requestDisposition:"new",taskId:null,domainRef:"nsfas.student-funding-support"}));
 const result=await interpreter.interpret({content:"My NSFAS funding was stopped",modality:"text",channel:"whatsapp"});
 assert.equal(result.domainRef,"nsfas.student-funding-support");
 assert.equal(result.clarificationQuestion,"What exact status and reason does myNSFAS show?");
 assert.equal(calls.length,1);
 assert.match(calls[0].input.messages[0].content,/Do not ask for passwords, ID numbers, bank details or document uploads in chat/);
});

test("NSFAS follow-up prompt preserves canonical field names and prior task facts",async()=>{
 const {interpreter,calls}=harness(JSON.stringify({summary:"Check stopped NSFAS funding",confidence:0.6,clarificationRequired:true,clarificationQuestion:"What academic year is this for?",entities:[{type:"nsfas_student_category",value:"CONTINUING_UNIVERSITY"}],requestDisposition:"continue",taskId:"task-nsfas",domainRef:"nsfas.student-funding-support"}));
 const result=await interpreter.interpret({content:"I am a continuing university student",modality:"text",channel:"whatsapp",requestContext:[{taskId:"task-nsfas",threadId:"thread-nsfas",status:"NEEDS_INPUT",capabilityRef:"core.request.intake",goalSummary:"Help with stopped NSFAS funding",entities:[{type:"nsfas_student_category",value:"CONTINUING_UNIVERSITY"}]}]});
 assert.equal(result.domainRef,"nsfas.student-funding-support");
 const prompt=calls[0].input.messages[0].content;
 assert.match(prompt,/nsfas_student_category/);
 assert.match(prompt,/Preserve previously confirmed NSFAS entities/);
});

test("preserves the student's own NSFAS appeal statement and requested outcome as separate entities",async()=>{
 const {interpreter,calls}=harness(JSON.stringify({summary:"Prepare an NSFAS appeal draft",confidence:0.9,clarificationRequired:false,entities:[{type:"nsfas_student_statement",value:"My results were recorded incorrectly."},{type:"nsfas_requested_outcome",value:"Please correct the results and reassess my funding."}],requestDisposition:"continue",taskId:"task-nsfas",domainRef:"nsfas.student-funding-support"}));
 const result=await interpreter.interpret({content:"My results were recorded incorrectly and I want them corrected so my funding can be reassessed.",modality:"text",channel:"whatsapp"});
 assert.deepEqual(result.entities,[{type:"nsfas_student_statement",value:"My results were recorded incorrectly."},{type:"nsfas_requested_outcome",value:"Please correct the results and reassess my funding."}]);
 assert.match(calls[0].input.messages[0].content,/nsfas_student_statement and nsfas_requested_outcome/);
});

test("recognizes government services as a registered destination hint",async()=>{
 const response=JSON.stringify({summary:"Help with a SASSA grant",confidence:0.9,clarificationRequired:false,entities:[{type:"government_operation",value:"open-official-portal"},{type:"government_portal_ref",value:"sassa.services"}],requestDisposition:"new",taskId:null,domainRef:"government.service-assistance"});
 const {interpreter,calls}=harness(response);
 const result=await interpreter.interpret({content:"Help me with my SASSA grant",modality:"text",channel:"whatsapp"});
 assert.equal(result.domainRef,"government.service-assistance");
 assert.deepEqual(result.entities,[{type:"government_operation",value:"open-official-portal"},{type:"government_portal_ref",value:"sassa.services"}]);
 assert.match(calls[0].input.messages[0].content,/government_portal_returned=yes/);
 assert.match(calls[0].input.messages[0].content,/government\.eservices/);
 assert.match(calls[0].input.messages[0].content,/government\.contact-directory/);
});
test("normalizes an untrusted destination hint for later Core registry validation",async()=>{
 const {interpreter}=harness(JSON.stringify({summary:"Unknown destination",confidence:0.9,clarificationRequired:false,entities:[],requestDisposition:"new",taskId:null,domainRef:"not.registered"}));
 const result=await interpreter.interpret({content:"Help",modality:"text",channel:"whatsapp"});
 assert.equal(result.domainRef,"not.registered");
});

test("extracts government portal outcomes only as unverified user reports",async()=>{
 const {interpreter,calls}=harness(JSON.stringify({summary:"I submitted my SASSA application",confidence:0.9,clarificationRequired:false,entities:[{type:"government_reported_status",value:"SUBMITTED"},{type:"government_receipt_reference",value:"SASSA-123"}],requestDisposition:"continue",taskId:"task-gov",domainRef:"government.service-assistance"}));
 const result=await interpreter.interpret({content:"I submitted my SASSA application. Receipt SASSA-123.",modality:"text",channel:"whatsapp",requestContext:[{taskId:"task-gov",status:"PREPARING",domainRef:"government.service-assistance",entities:[]}]});
 assert.equal(result.domainRef,"government.service-assistance");assert.deepEqual(result.entities,[{type:"government_reported_status",value:"SUBMITTED"},{type:"government_receipt_reference",value:"SASSA-123"}]);
 assert.match(calls[0].input.messages[0].content,/NOT_INDEPENDENTLY_VERIFIED/);
});

test("uses registered government service references without guessing an authority",async()=>{
 const response=JSON.stringify({summary:"Help with a social grant",confidence:0.9,clarificationRequired:false,entities:[{type:"government_service_ref",value:"sassa.social-assistance"}],requestDisposition:"new",taskId:null,domainRef:"government.service-assistance"});
 const {interpreter,calls}=harness(response);
 const result=await interpreter.interpret({content:"I need help with a social grant",modality:"text",channel:"whatsapp"});
 assert.deepEqual(result.entities,[{type:"government_service_ref",value:"sassa.social-assistance"}]);
 const prompt=calls[0].input.messages[0].content;
 assert.match(prompt,/government\.general-services/);
 assert.match(prompt,/dha\.identity-and-civil-registration/);
 assert.match(prompt,/sars\.tax-services/);
 assert.match(prompt,/Never guess the authority/);
});
