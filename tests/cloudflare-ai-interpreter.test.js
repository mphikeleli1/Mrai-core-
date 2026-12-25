import test from "node:test";
import assert from "node:assert/strict";
import {createCloudflareAiInterpreter} from "../src/core/cloudflare-ai-interpreter.js";

function harness(response){
 const calls=[];
 return {calls,interpreter:createCloudflareAiInterpreter({ai:{async run(model,input){calls.push({model,input});return{response};}},model:"@cf/test/intent-model"})};
}
const destination={ref:"future.city-permits",name:"City permits",authority:"Example Municipality",domainRef:"future-services",readiness:"PREPARATION_ONLY"};

test("extracts structured intent and exact destination reference",async()=>{
 const {interpreter,calls}=harness(JSON.stringify({summary:"Help me apply for a city permit",confidence:0.91,clarificationRequired:false,entities:[],requestDisposition:"new",destinationRef:"future.city-permits"}));
 const result=await interpreter.interpret({content:"Help me apply for a city permit",modality:"text",channel:"whatsapp",registeredDestinations:[destination]});
 assert.equal(result.summary,"Help me apply for a city permit");
 assert.equal(result.destinationRef,"future.city-permits");
 assert.equal(result.confidence,0.91);
 assert.equal(result.requestDisposition,"new");
 assert.equal(calls[0].model,"@cf/test/intent-model");
});

test("accepts fenced JSON but strips malformed entity data",async()=>{
 const {interpreter}=harness(' ```json\n{"summary":"Need a visa","confidence":0.8,"clarificationRequired":false,"entities":[{"type":"country","value":"South Africa"},null],"requestDisposition":"new"}\n``` ');
 const result=await interpreter.interpret({content:"Help with visa",modality:"text",channel:"whatsapp"});
 assert.deepEqual(result.entities,[{type:"country",value:"South Africa"}]);
});

test("rejects malformed output and unsupported input before AI invocation",async()=>{
 const {interpreter,calls}=harness("I think you need a visa");
 await assert.rejects(()=>interpreter.interpret({content:"Help",modality:"text",channel:"whatsapp"}));
 await assert.rejects(()=>interpreter.interpret({content:"hello",modality:"audio",channel:"whatsapp"}));
 assert.equal(calls.length,1);
});

test("requires an explicit model and AI binding",()=>{
 assert.throws(()=>createCloudflareAiInterpreter({ai:null,model:"model"}));
 assert.throws(()=>createCloudflareAiInterpreter({ai:{run(){}},model:""}));
});

test("supplies only bounded owner task context and exact destination continuity",async()=>{
 const {interpreter,calls}=harness(JSON.stringify({summary:"Continue my permit request",confidence:0.9,clarificationRequired:false,entities:[],requestDisposition:"continue",taskId:"task-1",destinationRef:"future.city-permits"}));
 const result=await interpreter.interpret({content:"Continue my permit request",modality:"text",channel:"whatsapp",requestContext:[{taskId:"task-1",threadId:"thread-1",status:"NEEDS_INPUT",destinationRef:"future.city-permits",goalSummary:"Prepare my city permit",entities:[]}]});
 const prompt=calls[0].input.messages[0].content;
 assert.equal(result.destinationRef,"future.city-permits");
 assert.match(prompt,/Prepare my city permit/);
 assert.match(prompt,/future.city-permits/);
 assert.match(prompt,/decrypted goalSummary/);
});

test("uses only the registered destination catalogue and rule-book instructions supplied by Core",async()=>{
 const instruction="For city permits, ask for the municipality before preparing an application.";
 const {interpreter,calls}=harness(JSON.stringify({summary:"Apply for a city permit",confidence:0.9,clarificationRequired:false,entities:[],requestDisposition:"new",destinationRef:"future.city-permits"}));
 await interpreter.interpret({content:"Apply for a city permit",modality:"text",channel:"whatsapp",registeredDestinations:[destination],ruleBookInstructions:["future-services: "+instruction]});
 const prompt=calls[0].input.messages[0].content;
 assert.match(prompt,/future.city-permits/);
 assert.match(prompt,/future-services/);
 assert.match(prompt,/For city permits, ask for the municipality/);
 assert.doesNotMatch(prompt,/nsfas_student_category|government_portal_returned|sassa\.social-assistance/);
});

test("the shared interpreter contains no hardcoded destination or rule-book routing",async()=>{
 const {interpreter,calls}=harness(JSON.stringify({summary:"Find food",confidence:0.8,clarificationRequired:false,entities:[],requestDisposition:"new",destinationRef:null}));
 await interpreter.interpret({content:"Find food",modality:"text",channel:"whatsapp"});
 const prompt=calls[0].input.messages[0].content;
 assert.doesNotMatch(prompt,/NSFAS|SASSA|Home Affairs|government\.service-assistance|professional\.work/);
 assert.match(prompt,/registered destination catalogue/);
 assert.match(prompt,/Core performs all validation, consent, approval and execution/);
});

test("untrusted destination references are returned for Core registry validation, not treated as authority",async()=>{
 const {interpreter}=harness(JSON.stringify({summary:"Unknown destination",confidence:0.9,clarificationRequired:false,entities:[],requestDisposition:"new",destinationRef:"not.registered"}));
 const result=await interpreter.interpret({content:"Help",modality:"text",channel:"whatsapp"});
 assert.equal(result.destinationRef,"not.registered");
});
