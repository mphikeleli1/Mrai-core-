import test from "node:test";
import assert from "node:assert/strict";
import {createDefaultReplyComposer} from "../src/core/default-reply-composer.js";

test("professional profile discovery shows the draft and never claims it was saved", async () => {
  const composer=createDefaultReplyComposer();
  const [reply]=await composer.compose({result:{outcome:"clarification_required",proposal:{
    professionalProfile:{profession:"Chemical engineer",specialisation:null,practiceAreas:[],responsibilities:[],tools:[],standards:[],experienceLevel:"unknown",workMode:"other",jurisdiction:null,confirmed:false},
    profileQuestion:"What is your specialisation or main area of practice?"
  }}});
  assert.match(reply,/Chemical engineer/);
  assert.match(reply,/What is your specialisation/);
  assert.match(reply,/I have not saved it/);
  assert.match(reply,/separate permission/);
});
