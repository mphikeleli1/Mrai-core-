import test from "node:test";
import assert from "node:assert/strict";
import {createDefaultReplyComposer} from "../src/core/default-reply-composer.js";
test("clarification reply asks one plain-language question and says nothing started",async()=>{
 const replies=await createDefaultReplyComposer().compose({result:{outcome:"clarification_required"}});
 assert.equal(replies.length,1);
 assert.match(replies[0],/Could you explain what you want me to do/);
 assert.match(replies[0],/Nothing has been started or changed/);
});
test("proposal reply uses natural language without generic approval",async()=>{
 const replies=await createDefaultReplyComposer().compose({result:{outcome:"proposal_ready",proposal:{summary:"Find a drone pilot job"}}});
 assert.match(replies[0],/You want me to: Find a drone pilot job/);
 assert.match(replies[0],/I haven’t started anything/);
 assert.doesNotMatch(replies[0],/reply YES|say YES|approve|capability|workflow|payload|consent/i);
});
test("specific clarification question is passed through in plain language",async()=>{
 const replies=await createDefaultReplyComposer().compose({result:{outcome:"clarification_required",proposal:{clarificationQuestion:"Which town should I search in?"}}});
 assert.equal(replies[0],"Which town should I search in?");
});
test("professional profile draft avoids internal system language",async()=>{
 const replies=await createDefaultReplyComposer().compose({result:{proposal:{professionalProfile:{profession:"Engineer",specialisation:null,practiceAreas:[],responsibilities:[],tools:[],standards:[],experienceLevel:"experienced",workMode:"independent",jurisdiction:null}}}});
 assert.match(replies[0],/first draft of your work profile/);
 assert.match(replies[0],/I have not saved it or started any work/);
 assert.doesNotMatch(replies[0],/workspace|domain pack|exact approval|consent|required scopes/i);
});
test("unrecognized result gets a safe plain-language clarification",async()=>{
 const replies=await createDefaultReplyComposer().compose({result:{outcome:"unexpected"}});
 assert.match(replies[0],/I’m not sure I understood/);
});

test("NSFAS intake asks for the first missing fact one question at a time",async()=>{
 const composer=createDefaultReplyComposer();
 const first=await composer.compose({result:{outcome:"clarification_required",proposal:{domainRef:"nsfas.student-funding-support",entities:[]}}});
 assert.equal(first[0],"What exact status does your myNSFAS account show?");
 const second=await composer.compose({result:{outcome:"clarification_required",proposal:{domainRef:"nsfas.student-funding-support",entities:[{type:"nsfas_student_category",value:"CONTINUING_UNIVERSITY"},{type:"nsfas_portal_status",value:"FUNDING_STOPPED"}]}}});
 assert.equal(second[0],"What reason does myNSFAS give for stopping or rejecting the funding?");
});
test("NSFAS intake asks permission before any case is saved",async()=>{
 const entities=[["nsfas_student_category","CONTINUING_UNIVERSITY"],["nsfas_academic_year","2027"],["nsfas_portal_status","REJECTED"],["nsfas_rejection_reason","Academic progression"],["nsfas_outcome_received_date","2026-12-20"],["nsfas_appeal_option_visible","yes"],["nsfas_appeal_ground","Incorrect academic results"]].map(([type,value])=>({type,value}));
 const replies=await createDefaultReplyComposer().compose({result:{outcome:"clarification_required",proposal:{domainRef:"nsfas.student-funding-support",entities}}});
 assert.match(replies[0],/May I save them in a private NSFAS case/);
 assert.match(replies[0],/Nothing has been saved yet/);
});
