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
