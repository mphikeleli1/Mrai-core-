import test from "node:test";
import assert from "node:assert/strict";
import {createDefaultReplyComposer} from "../src/core/default-reply-composer.js";
test("clarification reply explicitly says no work has started",async()=>{const replies=await createDefaultReplyComposer().compose({result:{outcome:"clarification_required"}});assert.equal(replies.length,1);assert.match(replies[0],/Nothing has been started or changed/);});
test("proposal reply summarizes understanding without asking for generic YES approval",async()=>{const replies=await createDefaultReplyComposer().compose({result:{outcome:"proposal_ready",proposal:{summary:"Find a drone pilot job"}}});assert.match(replies[0],/Find a drone pilot job/);assert.match(replies[0],/Nothing has been started or changed/);assert.doesNotMatch(replies[0],/reply YES|say YES|approve/i);});
test("unrecognized result gets a safe clarification",async()=>{const replies=await createDefaultReplyComposer().compose({result:{outcome:"unexpected"}});assert.match(replies[0],/couldn't safely interpret/);});
