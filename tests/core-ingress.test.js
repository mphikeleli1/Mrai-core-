import test from "node:test";
import assert from "node:assert/strict";
import { createCore, validateEnvelope } from "../src/core/handle-event.js";

const base = {
  eventId: "evt-1",
  providerEventId: "provider-evt-1",
  identityProof: { signature: "opaque-provider-proof" },
  receivedAt: "2026-12-24T06:00:00.000Z"
};

function harness({
  proposal,
  verify = true,
  interpretError = false,
  identity = {
    actorId: "actor-1", identityId: "identity-1", channel: "whatsapp",
    verifiedAt: "2026-12-24T06:00:00.000Z"
  },
  claimOutcome = "claimed",
  storedEvent = null,
  lease = { processing_owner: "ingress:evt-1", fencing_token: 1 },
  persist = true,
  contextSave = true,
  requestContext = [],
  intakeResult = null,
  approvalService = null,
  consentService = null,
  nsfasCaseService = null,
  nsfasMediaConfirmationService = null,
  mediaIntakeService = null,
  governmentPortalHandoffService = null,
  governmentCaseRecordService = null,
  replyComposer = null
} = {}) {
  const calls = {
    interpretations: [], verifications: [], identityChecks: [], audits: [],
    claims: [], processingClaims: [], persisted: [], queued: [],
    completed: [], noReplyCompleted: [], opened: [], sealed: [], taskCoordinates: [], approvals: [], consents: []
  };
  const inboundEvents = {
    async claim(input) {
      calls.claims.push(input);
      return { outcome: claimOutcome };
    },
    async getByProviderEvent(input) {
      calls.lookedUp = input;
      return storedEvent;
    },
    async claimProcessing(input) {
      calls.processingClaims.push(input);
      return lease;
    },
    async persistInterpretation(input) {
      calls.persisted.push(input);
      return persist;
    },
    async enqueueResponses(input) {
      calls.queued.push(input);
      return true;
    },
    async completeWithoutReply(input) {
      calls.noReplyCompleted.push(input);
      return true;
    },
    async markCompleted(input) {
      calls.completed.push(input);
      return true;
    }
  };
  const core = createCore({
    identityVerifier: {
      async verify(input) { calls.identityChecks.push(input); return identity; }
    },
    interpreter: {
      async interpret(input) {
        calls.interpretations.push(input);
        if (interpretError) throw new Error("model unavailable");
        return proposal ?? { summary: "Find work", confidence: 0.9, entities: [], requestDisposition: "new", taskId: null };
      }
    },
    protocolVerifier: {
      async verify(input, verifiedIdentity) {
        calls.verifications.push({ input, verifiedIdentity });
        return verify;
      }
    },
    inboundEvents,
    artifactSealer: {
      async seal(value) {
        calls.sealed.push(value);
        return { ciphertext: new Uint8Array([1, 2, 3]), hash: "sha256:test" };
      },
      async open(input) {
        calls.opened.push(input);
        return storedEvent?.openedResult ?? {
          outcome: "proposal_ready",
          proposal: { summary: "Find work", entities: [], clarificationRequired: false, requestDisposition: "new", taskId: null },
          sideEffects: false
        };
      }
    },
    replyComposer: replyComposer ?? {
      async compose(input) {
        calls.replyInput = input;
        return ["I have understood your request."];
      }
    },
    responseIdFactory: {
      create({ eventId, responseIndex }) { return `${eventId}-reply-${responseIndex}`; }
    },
    audit: { async record(entry) { calls.audits.push(entry); } },
    clock: { now() { return "2026-12-24T06:00:01.000Z"; } },
    requestIntakeCoordinator: { async contextFor(actorId) { calls.contextActorId=actorId; return requestContext; }, async contextForTask(actorId,taskId) { calls.contextTaskLookup={actorId,taskId}; return requestContext.find(task=>task.taskId===taskId)??null; }, async recordContext(input) { calls.contextSaved=input; return contextSave; }, async coordinate(input) { calls.taskCoordinates.push(input); return intakeResult ?? { outcome: "recorded", taskId: input.requestDisposition === "continue" ? input.taskId : "task-" + input.eventId, threadId: input.requestDisposition === "continue" ? "thread-existing" : "thread-" + input.eventId, taskStatus: input.outcome === "clarification_required" || input.requestDisposition === "ambiguous" ? "NEEDS_INPUT" : "UNDERSTANDING" }; } },
    ...(approvalService ? { approvalService } : {}),
    ...(consentService ? { consentService } : {}),
    ...(nsfasCaseService ? { nsfasCaseService } : {}),
    ...(nsfasMediaConfirmationService ? { nsfasMediaConfirmationService } : {}),
    ...(mediaIntakeService ? { mediaIntakeService } : {})
  });
  return { core, calls };
}

test("text passes identity verification, durable claim, one interpreter and reply outbox", async () => {
  const { core, calls } = harness();
  const result = await core.handle({ ...base, eventType: "text", content: "Find me work" });
  assert.equal(calls.identityChecks.length, 1);
  assert.equal(calls.claims.length, 1);
  assert.equal(calls.claims[0].providerEventId, base.providerEventId);
  assert.equal(calls.interpretations.length, 1);
  assert.equal(calls.interpretations[0].actorId, "actor-1");
  assert.equal(calls.contextActorId, "actor-1");
  assert.deepEqual(calls.interpretations[0].requestContext, []);
  assert.equal(calls.persisted.length, 1);
  assert.equal(calls.persisted[0].taskId, "task-" + base.eventId);
  assert.equal(calls.persisted[0].threadId, "thread-" + base.eventId);
  assert.equal(calls.contextSaved.taskId, "task-" + base.eventId);
  assert.equal(calls.queued.length, 1);
  assert.equal(calls.taskCoordinates.length, 1);
  assert.equal(calls.taskCoordinates[0].eventId, base.eventId);
  assert.equal(calls.sealed[0].taskId, "task-" + base.eventId);
  assert.equal(calls.queued[0].responses[0].idempotencyKey, "evt-1:response:0");
  assert.equal(result.outcome, "proposal_ready");
  assert.equal(result.replyQueued, true);
  assert.equal(result.sideEffects, false);
});

test("ambiguous task association is clarified without creating or assigning a task", async () => {
  const { core, calls } = harness({
    proposal: { summary: "I need help", confidence: 0.94, entities: [], requestDisposition: "continue", taskId: "not-a-candidate" },
    intakeResult: { outcome: "clarification_required", code: "REQUEST_CONTINUATION_NOT_AVAILABLE", taskId: null, threadId: null }
  });
  const result = await core.handle({ ...base, eventType: "text", content: "I mean that other request" });
  assert.equal(result.outcome, "clarification_required");
  assert.equal(result.code, "REQUEST_CONTINUATION_NOT_AVAILABLE");
  assert.equal(calls.persisted.length, 1);
  assert.equal(calls.persisted[0].taskId, null);
  assert.equal(calls.persisted[0].threadId, null);
  assert.equal(calls.contextSaved, undefined);
  assert.equal(calls.queued.length, 1);
});
test("caller-supplied actor identifiers are ignored", async () => {
  const { core, calls } = harness();
  await core.handle({
    ...base, identity: { actorId: "attacker-selected-actor" },
    eventType: "text", content: "Help"
  });
  assert.equal(calls.interpretations[0].actorId, "actor-1");
});

test("unverified identity fails closed before claim, interpretation or audit", async () => {
  const { core, calls } = harness({ identity: null });
  const result = await core.handle({ ...base, eventType: "text", content: "Find work" });
  assert.equal(result.code, "CHANNEL_IDENTITY_UNVERIFIED");
  assert.equal(calls.claims.length, 0);
  assert.equal(calls.interpretations.length, 0);
  assert.equal(calls.audits.length, 0);
});

test("identity verifier failure fails closed", async () => {
  const invalid = createCore({
    identityVerifier: { async verify() { throw new Error("verification unavailable"); } },
    interpreter: { async interpret() { throw new Error("must not run"); } },
    protocolVerifier: { async verify() { return true; } },
    inboundEvents: {
      async claim() {}, async getByProviderEvent() {}, async claimProcessing() {},
      async persistInterpretation() {}, async enqueueResponses() {},
      async completeWithoutReply() {}, async markCompleted() {}
    },
    artifactSealer: { async seal() {}, async open() {} },
    replyComposer: { async compose() { return []; } },
    responseIdFactory: { create() { return "id"; } },
    audit: { async record() {} },
    clock: { now() { return "2026-12-24T06:00:00Z"; } },
    requestIntakeCoordinator: { async contextFor() { return []; }, async recordContext() { return true; }, async coordinate() { return { outcome: "recorded", taskId: "task-invalid" }; } }
  });
  const result = await invalid.handle({ ...base, eventType: "text", content: "Find work" });
  assert.equal(result.code, "CHANNEL_IDENTITY_VERIFICATION_FAILED");
});

test("voice transcript uses the same interpreter and durable lifecycle", async () => {
  const { core, calls } = harness();
  const result = await core.handle({ ...base, eventType: "voice_transcript", content: "Find me work" });
  assert.equal(calls.interpretations.length, 1);
  assert.equal(calls.interpretations[0].modality, "voice_transcript");
  assert.equal(calls.queued.length, 1);
  assert.equal(result.sideEffects, false);
});

test("ambiguous interpretation persists a clarification and queues its reply", async () => {
  const { core, calls } = harness({ proposal: { summary: "Find work", confidence: 0.2, entities: [], requestDisposition: "new", taskId: null } });
  const result = await core.handle({ ...base, eventType: "text", content: "Help me" });
  assert.equal(result.outcome, "clarification_required");
  assert.equal(calls.persisted.length, 1);
  assert.equal(calls.queued.length, 1);
  assert.equal(calls.taskCoordinates[0].outcome, "clarification_required");
});

test("interpreter failure is persisted as a safe clarification", async () => {
  const { core, calls } = harness({ interpretError: true });
  const result = await core.handle({ ...base, eventType: "text", content: "Find work" });
  assert.equal(result.outcome, "clarification_required");
  assert.equal(calls.persisted.length, 1);
  assert.equal(calls.queued.length, 1);
});

test("failed durable interpretation persistence prevents reply queueing", async () => {
  const { core, calls } = harness({ persist: false });
  const result = await core.handle({ ...base, eventType: "text", content: "Find work" });
  assert.equal(result.code, "INBOUND_LEASE_LOST");
  assert.equal(calls.queued.length, 0);
});

test("provider redelivery reuses encrypted result without re-running interpretation", async () => {
  const storedEvent = {
    event_id: "evt-original",
    actor_id: "actor-1",
    identity_id: "identity-1",
    status: "RESPONSE_PENDING",
    result_ciphertext: new Uint8Array([7, 8]),
    result_hash: "sha256:stored"
  };
  const { core, calls } = harness({ claimOutcome: "duplicate", storedEvent });
  const result = await core.handle({ ...base, eventType: "text", content: "Find me work" });
  assert.equal(calls.interpretations.length, 0);
  assert.equal(calls.opened.length, 1);
  assert.equal(calls.queued.length, 1);
  assert.equal(calls.queued[0].eventId, "evt-original");
  assert.equal(result.duplicate, true);
});

test("completed provider redelivery returns stored completion without interpretation", async () => {
  const storedEvent = {
    event_id: "evt-original", actor_id: "actor-1", identity_id: "identity-1", status: "COMPLETED"
  };
  const { core, calls } = harness({ claimOutcome: "duplicate", storedEvent });
  const result = await core.handle({ ...base, eventType: "text", content: "Find me work" });
  assert.equal(result.outcome, "already_completed");
  assert.equal(calls.interpretations.length, 0);
});

test("duplicate event cannot cross actor or channel identity ownership", async () => {
  const storedEvent = {
    event_id: "evt-original", actor_id: "another-actor", identity_id: "identity-1", status: "COMPLETED"
  };
  const { core } = harness({ claimOutcome: "duplicate", storedEvent });
  const result = await core.handle({ ...base, eventType: "text", content: "Help" });
  assert.equal(result.code, "INBOUND_EVENT_OWNERSHIP_MISMATCH");
});

test("unexpired processing claim does not trigger a second interpretation", async () => {
  const { core, calls } = harness({ lease: null });
  const result = await core.handle({ ...base, eventType: "text", content: "Find work" });
  assert.equal(result.outcome, "in_progress");
  assert.equal(calls.interpretations.length, 0);
});

test("verified structured events use the verifier and complete without a reply", async () => {
  const { core, calls } = harness();
  const result = await core.handle({
    ...base, eventType: "button", payload: { action: "continue" }, payloadHash: "sha256:" + "a".repeat(64), providerProof: { payloadHash: "sha256:" + "a".repeat(64), signature: "opaque" }
  });
  assert.equal(calls.verifications.length, 1);
  assert.equal(calls.verifications[0].verifiedIdentity.actorId, "actor-1");
  assert.equal(calls.interpretations.length, 0);
  assert.equal(calls.noReplyCompleted.length, 1);
  assert.equal(result.outcome, "verified_event_received");
});

test("unverified structured events are rejected and never interpreted", async () => {
  const { core, calls } = harness({ verify: false });
  const result = await core.handle({
    ...base, eventType: "button", payload: { action: "approve" }, payloadHash: "sha256:" + "a".repeat(64), providerProof: { payloadHash: "sha256:" + "a".repeat(64), signature: "bad" }
  });
  assert.equal(result.code, "STRUCTURED_EVENT_UNVERIFIED");
  assert.equal(calls.interpretations.length, 0);
  assert.equal(calls.noReplyCompleted.length, 1);
});

test("missing provider identity, malformed and unsupported envelopes are rejected before dependencies run", () => {
  assert.equal(validateEnvelope({ ...base, providerEventId: undefined, eventType: "text", content: "Hello" }), "INVALID_PROVIDER_EVENT_ID");
  assert.equal(validateEnvelope({ ...base, identityProof: undefined, eventType: "text", content: "Hello" }), "MISSING_CHANNEL_IDENTITY_PROOF");
  assert.equal(validateEnvelope({ ...base, eventType: "text", content: "" }), "INVALID_FREE_FORM_CONTENT");
  assert.equal(validateEnvelope({ ...base, eventType: "regex_command", content: "YES" }), "UNSUPPORTED_EVENT_TYPE");
});

test("failed encrypted task context persistence blocks reply queueing",async()=>{
 const{core,calls}=harness({contextSave:false});
 const result=await core.handle({...base,eventType:"text",content:"Help me"});
 assert.equal(result.code,"REQUEST_CONTEXT_PERSISTENCE_UNAVAILABLE");
 assert.equal(calls.persisted.length,0);
 assert.equal(calls.queued.length,0);
});

test("Core binds a clear follow-up to the exact encrypted-context candidate",async()=>{
 const candidate={taskId:"task-existing",threadId:"thread-existing",ownerActorId:"actor-1",status:"NEEDS_INPUT",version:2,capabilityRef:"core.request.intake",correlationId:"thread-1",createdAt:"2026-12-24T05:00:00Z",goalSummary:"Prepare my visa application",entities:[]};
 const proposal={summary:"Prepare my visa application and include the new passport document",confidence:0.93,clarificationRequired:false,entities:[{type:"document",value:"passport"}],requestDisposition:"continue",taskId:"task-existing"};
 const{core,calls}=harness({proposal,requestContext:[candidate]});
 const result=await core.handle({...base,eventType:"text",content:"Here is the passport document"});
 assert.equal(result.outcome,"proposal_ready");
 assert.equal(calls.interpretations[0].requestContext[0].goalSummary,"Prepare my visa application");
 assert.equal(calls.taskCoordinates[0].requestDisposition,"continue");
 assert.equal(calls.taskCoordinates[0].taskId,"task-existing");
 assert.equal(calls.persisted[0].taskId,"task-existing");
 assert.equal(calls.persisted[0].threadId,"thread-existing");
});

test("ambiguous request association is returned as a clarification, not a false ready proposal",async()=>{
 const proposal={summary:"I need help",confidence:0.91,clarificationRequired:false,entities:[],requestDisposition:"ambiguous",taskId:null};
 const{core}=harness({proposal});
 const result=await core.handle({...base,eventType:"text",content:"Can you help?"});
 assert.equal(result.outcome,"clarification_required");
});


test("Core turns an explicitly stated professional profile into a clarification draft without saving it", async () => {
  const profile = {
    profession: "Chemical engineer", specialisation: null,
    practiceAreas: [], responsibilities: [], tools: [], standards: [],
    experienceLevel: "unknown", workMode: "other", jurisdiction: null
  };
  const proposal = {
    summary: "Set up a professional workspace",
    confidence: 0.96,
    clarificationRequired: false,
    entities: [],
    requestDisposition: "new",
    taskId: null,
    professionalProfile: profile
  };
  const { core, calls } = harness({ proposal });
  const result = await core.handle({ ...base, eventType: "text", content: "I'm a chemical engineer. Help me with my professional work." });
  assert.equal(result.outcome, "clarification_required");
  assert.equal(calls.taskCoordinates.length, 1);
  assert.equal(calls.contextSaved.proposal.professionalProfile.profession, "Chemical engineer");
  assert.equal(calls.contextSaved.proposal.professionalProfile.confirmed, undefined);
  assert.equal(calls.queued.length, 1);
  assert.equal(calls.persisted.length, 1);
  assert.equal(calls.sealed.some(value => value?.proposal?.professionalProfile?.profession === "Chemical engineer"), true);
});

test("Core rejects structured events whose provider proof does not bind the normalized selection",async()=>{
 const {core}=harness();const result=await core.handle({...base,eventType:"button",payload:{selectionKind:"button",selectionId:"token",stanzaId:"message-1"},payloadHash:"sha256:"+"a".repeat(64),providerProof:{payloadHash:"sha256:"+"b".repeat(64)}});
 assert.equal(result.outcome,"rejected");assert.equal(result.code,"INVALID_STRUCTURED_EVENT");
});

test("provider redelivery cannot change the payload bound to its original event", async () => {
  const storedEvent = {
    event_id: "evt-original", actor_id: "actor-1", identity_id: "identity-1",
    payload_hash: "sha256:" + "a".repeat(64), status: "COMPLETED"
  };
  const { core, calls } = harness({ claimOutcome: "duplicate", storedEvent });
  const result = await core.handle({
    ...base, eventType: "button",
    payload: { selectionKind: "button", selectionId: "token", stanzaId: "message-1" },
    payloadHash: "sha256:" + "b".repeat(64),
    providerProof: { payloadHash: "sha256:" + "b".repeat(64) }
  });
  assert.equal(result.code, "INBOUND_EVENT_PAYLOAD_MISMATCH");
  assert.equal(calls.processingClaims.length, 0);
  assert.equal(calls.verifications.length, 0);
});

test("ordinary text YES is interpreted and never reaches the approval path", async () => {
  const approvalService = { async consumeSelection(input) { calls.approvals.push(input); return "consumed"; } };
  const { core, calls } = harness({ approvalService });
  const result = await core.handle({ ...base, eventType: "text", content: "yes" });
  assert.equal(result.outcome, "proposal_ready");
  assert.equal(calls.interpretations.length, 1);
  assert.equal(calls.approvals.length, 0);
});

test("verified button selection uses exact approval service instead of generic protocol verifier", async () => {
  let approvals = 0;
  const approvalService = { async consumeSelection({ identity, payload }) {
    approvals += 1;
    assert.equal(identity.actorId, "actor-1");
    assert.equal(payload.selectionId, "opaque-selection");
    return "consumed";
  } };
  const { core, calls } = harness({ approvalService });
  const hash = "sha256:" + "a".repeat(64);
  const result = await core.handle({
    ...base, eventType: "button",
    payload: { selectionKind: "button", selectionId: "opaque-selection", stanzaId: "provider-message-1" },
    payloadHash: hash, providerProof: { payloadHash: hash }
  });
  assert.equal(result.outcome, "verified_event_received");
  assert.equal(approvals, 1);
  assert.equal(calls.verifications.length, 0);
  assert.equal(calls.interpretations.length, 0);
  assert.equal(calls.audits.at(-1).kind, "APPROVAL_CONSUMED");
});


test("authenticated structured consent grant is bound to the verified WhatsApp identity",async()=>{
 let received;
 const consentService={async decide(input){received=input;return{outcome:"granted",consentId:"consent:request-1",scope:"nsfas:case:write",purposeHash:"sha256:"+"a".repeat(64)};}};
 const {core,calls}=harness({consentService,approvalService:{async consumeSelection(){throw new Error("consent must not enter approval path");}}});
 const hash="sha256:"+"a".repeat(64);
 const result=await core.handle({...base,eventType:"button",payload:{selectionKind:"button",selectionId:"consent:grant:request-1",stanzaId:"consent-prompt-1"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.outcome,"nsfas_case_not_saved");
 assert.equal(result.replyQueued,true);
 assert.deepEqual(received,{requestId:"request-1",actorId:"actor-1",identityId:"identity-1",selectionId:"consent:grant",eventId:base.eventId});
 assert.equal(calls.audits.at(-1).kind,"CONSENT_GRANTED");
});

test("authenticated structured consent denial is recorded and never enters approval path",async()=>{
 let received;
 const consentService={async decide(input){received=input;return{outcome:"denied"};}};
 const {core,calls}=harness({consentService,approvalService:{async consumeSelection(){throw new Error("consent must not enter approval path");}}});
 const hash="sha256:"+"b".repeat(64);
 const result=await core.handle({...base,eventType:"list",payload:{selectionKind:"list",selectionId:"consent:deny:request-2",stanzaId:"consent-prompt-2"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.outcome,"consent_denied");
 assert.equal(result.replyQueued,true);
 assert.equal(received.selectionId,"consent:deny");
 assert.equal(received.requestId,"request-2");
 assert.equal(calls.audits.at(-1).kind,"CONSENT_DENIED");
});

test("malformed reserved consent selections fail closed instead of falling through to approvals",async()=>{
 let approvals=0;
 const consentService={async decide(){throw new Error("must not decide malformed selection");}};
 const approvalService={async consumeSelection(){approvals+=1;return"consumed";}};
 const {core}=harness({consentService,approvalService});
 const hash="sha256:"+"c".repeat(64);
 const result=await core.handle({...base,eventType:"button",payload:{selectionKind:"button",selectionId:"consent:grant",stanzaId:"prompt-3"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.code,"STRUCTURED_EVENT_UNVERIFIED");
 assert.equal(approvals,0);
});


test("Core durably encrypts validated interactive choices in its normal outbox",async()=>{
 const replyComposer={async compose(){return [{body:"May I save this private case?",buttons:[{type:"reply",buttonId:"consent:grant:request-1",buttonText:"Allow"},{type:"reply",buttonId:"consent:deny:request-1",buttonText:"No"}]}];}};
 const {core,calls}=harness({replyComposer});
 const result=await core.handle({...base,eventType:"text",content:"Help me with NSFAS"});
 assert.equal(result.replyQueued,true);
 assert.deepEqual(calls.sealed.at(-1),{body:"May I save this private case?",buttons:[{type:"reply",buttonId:"consent:grant:request-1",buttonText:"Allow"},{type:"reply",buttonId:"consent:deny:request-1",buttonText:"No"}]});
});

test("preserves an NSFAS domain hint through the shared Core reply path",async()=>{
 const {core,calls}=harness({proposal:{summary:"Help with stopped NSFAS funding",confidence:0.8,clarificationRequired:true,clarificationQuestion:"What exact status and reason does myNSFAS show?",domainRef:"nsfas.student-funding-support",entities:[],requestDisposition:"new",taskId:null}});
 const result=await core.handle({...base,eventType:"text",content:"My NSFAS funding was stopped"});
 assert.equal(result.outcome,"clarification_required");
 assert.equal(calls.replyInput.result.proposal.domainRef,"nsfas.student-funding-support");
 assert.equal(calls.replyInput.result.proposal.clarificationQuestion,"What exact status and reason does myNSFAS show?");
});


const nsfasEntities = [
 {type:"nsfas_student_category",value:"CONTINUING_UNIVERSITY"},
 {type:"nsfas_academic_year",value:"2027"},
 {type:"nsfas_portal_status",value:"REJECTED"},
 {type:"nsfas_rejection_reason",value:"Academic progression outcome"},
 {type:"nsfas_outcome_received_date",value:"2026-12-20"},
 {type:"nsfas_appeal_option_visible",value:"yes"},
 {type:"nsfas_appeal_ground",value:"INCORRECT_ACADEMIC_RESULTS"}
];
const nsfasContext = [{taskId:"task-evt-1",threadId:"thread-evt-1",domainRef:"nsfas.student-funding-support",entities:nsfasEntities}];

test("Core asks exact private NSFAS case permission only after all details are present",async()=>{
 let request;
 const proposal={summary:"Help appeal my NSFAS funding outcome",confidence:0.95,clarificationRequired:false,domainRef:"nsfas.student-funding-support",entities:nsfasEntities,requestDisposition:"continue",taskId:"task-evt-1"};
 const consentService={async activeGrantForTask(){return null;},async request(input){request=input;return{outcome:"pending",requestId:"request-nsfas-1",expiresAt:"2026-12-24T06:10:00.000Z"};}};
 const {core,calls}=harness({proposal,requestContext:nsfasContext,consentService});
 const result=await core.handle({...base,eventType:"text",content:"Here are the NSFAS details"});
 assert.equal(result.replyQueued,true);
 assert.equal(request.scope,"nsfas:case:write");
 assert.equal(request.taskId,"task-evt-1");
 assert.equal(request.identityId,"identity-1");
 assert.deepEqual(calls.sealed.at(-1),{body:"May I save these NSFAS details in your private case so I can help prepare the next steps? This does not submit an appeal.",buttons:[{type:"reply",buttonId:"consent:grant:request-nsfas-1",buttonText:"Allow"},{type:"reply",buttonId:"consent:deny:request-nsfas-1",buttonText:"No"}]});
});

test("Core saves the NSFAS case only after an identity-bound grant and keeps the received date separate",async()=>{
 let savedInput;
 const consentService={async decide(){return{outcome:"granted",consentId:"consent:request-nsfas-1",taskId:"task-evt-1",scope:"nsfas:case:write",purposeHash:"sha256:2535756fe2dc9a16a7178374a224080ebb7efa550efe670fd0d80d4365655226"};},async request(){return{outcome:"unavailable"};}};
 const nsfasCaseService={async saveCase(input){savedInput=input;return{ok:true,version:1};}};
 const {core,calls}=harness({requestContext:nsfasContext,consentService,nsfasCaseService});
 const hash="sha256:"+"d".repeat(64);
 const result=await core.handle({...base,eventType:"button",payload:{selectionKind:"button",selectionId:"consent:grant:request-nsfas-1",stanzaId:"nsfas-prompt-1"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.outcome,"nsfas_case_saved");
 assert.equal(result.replyQueued,true);
 assert.equal(savedInput.ownerConfirmed,true);
 assert.equal(savedInput.consentId,"consent:request-nsfas-1");
 assert.equal(savedInput.noticeDate,null);
 assert.equal(savedInput.outcomeReceivedAt,"2026-12-20T00:00:00.000Z");
 assert.equal(savedInput.appealGround,"INCORRECT_ACADEMIC_RESULTS");
 assert.equal(calls.audits.at(-1).kind,"CONSENT_GRANTED");
});

test("saving an NSFAS case immediately requests separate appeal-preparation permission",async()=>{
 const hash="sha256:"+"a".repeat(64);let requested,saved;
 const consentService={
  async decide(){return{outcome:"granted",consentId:"consent:case-1",taskId:"task-evt-1",scope:"nsfas:case:write",purposeHash:"sha256:2535756fe2dc9a16a7178374a224080ebb7efa550efe670fd0d80d4365655226"};},
  async request(input){requested=input;return{outcome:"pending",requestId:"appeal-request-1"};}
 };
 const nsfasCaseService={async saveCase(input){saved=input;return{ok:true,version:1};}};
 const {core,calls}=harness({requestContext:nsfasContext,consentService,nsfasCaseService});
 const result=await core.handle({...base,eventType:"button",payload:{selectionKind:"button",selectionId:"consent:grant:case-request",stanzaId:"case-consent"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.outcome,"nsfas_case_saved");
 assert.equal(saved.taskId,"task-evt-1");
 assert.equal(requested.scope,"nsfas:appeal:prepare");
 assert.equal(requested.taskId,"task-evt-1");
 const reply=calls.sealed.at(-1);
 assert.equal(reply.body,"May I use these details to prepare an appeal draft for you to review? This is separate permission. I will not submit it.");
 assert.equal(reply.buttons[0].buttonId,"consent:grant:appeal-request-1");
});
test("appeal-preparation permission asks for the student's own account before drafting",async()=>{
 const hash="sha256:"+"a".repeat(64);
 const consentService={async decide(){return{outcome:"granted",consentId:"consent:appeal-1",taskId:"task-evt-1",scope:"nsfas:appeal:prepare",purposeHash:"sha256:2133f261918ede429aa395919e0d539110dac71e3acbe3c8b0a27a9254466baf"};}};
 const {core,calls}=harness({requestContext:nsfasContext,consentService});
 const result=await core.handle({...base,eventType:"button",payload:{selectionKind:"button",selectionId:"consent:grant:appeal-request",stanzaId:"appeal-consent"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.outcome,"nsfas_appeal_preparation_allowed");
 assert.match(calls.sealed.at(-1).body,/In your own words, what happened/);
});
test("Core creates an NSFAS draft only after exact task-bound appeal consent and both student-authored fields",async()=>{
 const hash="sha256:"+"a".repeat(64);let draftInput;
 const entities=[...nsfasEntities,{type:"nsfas_student_statement",value:"My university results were recorded incorrectly."},{type:"nsfas_requested_outcome",value:"Please correct the results and reassess my funding."}];
 const proposal={summary:"Prepare my NSFAS appeal",confidence:0.95,domainRef:"nsfas.student-funding-support",entities,requestDisposition:"continue",taskId:"task-evt-1"};
 const consentService={async activeGrantForTask(input){assert.equal(input.taskId,"task-evt-1");if(input.scope==="nsfas:case:write")return null;assert.equal(input.scope,"nsfas:appeal:prepare");return{consentId:"consent:appeal-1",scope:"nsfas:appeal:prepare",purposeHash:"sha256:2133f261918ede429aa395919e0d539110dac71e3acbe3c8b0a27a9254466baf"};}};
 const nsfasCaseService={async saveAppealDraft(input){draftInput=input;return{ok:true,version:1};}};
 const {core,calls}=harness({proposal,requestContext:[{...nsfasContext[0],entities}],consentService,nsfasCaseService});
 const result=await core.handle({...base,eventType:"text",content:"My statement and what I want NSFAS to do"});
 assert.equal(result.outcome,"proposal_ready");
 assert.equal(draftInput.taskId,"task-evt-1");
 assert.equal(draftInput.studentStatement,"My university results were recorded incorrectly.");
 assert.equal(draftInput.requestedOutcome,"Please correct the results and reassess my funding.");
 assert.equal(draftInput.consentId,"consent:appeal-1");
 assert.deepEqual(draftInput.evidenceRefs,[]);
 assert.match(calls.sealed.at(-1).body,/Nothing has been submitted/);
});

test("a stopped but non-rejected NSFAS case saves without appeal-only details or appeal permission",async()=>{
 let requested=0,saved;
 const entities=[
  {type:"nsfas_student_category",value:"CONTINUING_UNIVERSITY"},
  {type:"nsfas_academic_year",value:"2027"},
  {type:"nsfas_portal_status",value:"FUNDING_STOPPED"},
  {type:"nsfas_rejection_reason",value:"January funding was stopped"},
  {type:"nsfas_outcome_received_date",value:"2026-12-20"}
 ];
 const consentService={
  async decide(){return{outcome:"granted",consentId:"consent:case-1",taskId:"task-evt-1",scope:"nsfas:case:write",purposeHash:"sha256:2535756fe2dc9a16a7178374a224080ebb7efa550efe670fd0d80d4365655226"};},
  async request(){requested++;return{outcome:"pending",requestId:"must-not-request"};}
 };
 const nsfasCaseService={async saveCase(input){saved=input;return{ok:true,version:1};}};
 const {core,calls}=harness({requestContext:[{...nsfasContext[0],entities}],consentService,nsfasCaseService});
 const hash="sha256:"+"d".repeat(64);
 const result=await core.handle({...base,eventType:"button",payload:{selectionKind:"button",selectionId:"consent:grant:case-request",stanzaId:"case-consent"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.outcome,"nsfas_case_saved");
 assert.equal(saved.portalStatus,"FUNDING_STOPPED");
 assert.equal(saved.appealButtonVisible,null);
 assert.equal(saved.appealGround,null);
 assert.equal(requested,0);
 assert.match(calls.sealed.at(-1).body,/won't start an appeal/);
});

test("NSFAS follow-up replies use the full saved case context, not only the latest message",async()=>{
 const savedEntities=[
  {type:"nsfas_student_category",value:"CONTINUING_UNIVERSITY"},
  {type:"nsfas_academic_year",value:"2027"},
  {type:"nsfas_portal_status",value:"FUNDING_STOPPED"},
  {type:"nsfas_rejection_reason",value:"January funding stopped"}
 ];
 let replyProposal;
 const proposal={summary:"Check my stopped NSFAS funding",confidence:0.6,clarificationRequired:true,domainRef:"nsfas.student-funding-support",entities:[],requestDisposition:"continue",taskId:"task-evt-1"};
 const {core}=harness({proposal,requestContext:[{taskId:"task-evt-1",threadId:"thread-evt-1",domainRef:"nsfas.student-funding-support",entities:savedEntities}],replyComposer:{async compose({result}){replyProposal=result.proposal;return["When did you receive the notice?"];}}});
 const result=await core.handle({...base,eventType:"text",content:"The reason says January funding stopped"});
 assert.equal(result.replyQueued,true);
 assert.deepEqual(replyProposal.entities,savedEntities);
});

test("after appeal permission, Core asks for the requested outcome instead of asking to save the case again",async()=>{
 const hash="sha256:"+"a".repeat(64);
 const entities=[...nsfasEntities,{type:"nsfas_student_statement",value:"My academic results were recorded incorrectly."}];
 const proposal={summary:"Continue my NSFAS appeal",confidence:0.8,clarificationRequired:true,domainRef:"nsfas.student-funding-support",entities,requestDisposition:"continue",taskId:"task-evt-1"};
 const requests=[];
 const consentService={
  async activeGrantForTask(input){return input.scope==="nsfas:appeal:prepare"?{consentId:"consent:appeal-1",scope:input.scope,purposeHash:"sha256:2133f261918ede429aa395919e0d539110dac71e3acbe3c8b0a27a9254466baf"}:null;},
  async request(input){requests.push(input);return{outcome:"pending",requestId:"should-not-create-case-consent"};}
 };
 const {core,calls}=harness({proposal,requestContext:[{...nsfasContext[0],entities}],consentService});
 const result=await core.handle({...base,eventType:"text",content:"My results were recorded incorrectly."});
 assert.equal(result.replyQueued,true);
 assert.match(calls.sealed.at(-1).body,/What would you like NSFAS to do after reviewing your case/);
 assert.equal(requests.length,0);
});

test("declining appeal preparation keeps the already-saved NSFAS case and makes no submission",async()=>{
 const hash="sha256:"+"a".repeat(64);
 const consentService={async decide(){return{outcome:"denied",consentId:"consent:appeal-1",taskId:"task-evt-1",scope:"nsfas:appeal:prepare",purposeHash:"sha256:2133f261918ede429aa395919e0d539110dac71e3acbe3c8b0a27a9254466baf"};}};
 const {core,calls}=harness({requestContext:nsfasContext,consentService});
 const result=await core.handle({...base,eventType:"button",payload:{selectionKind:"button",selectionId:"consent:deny:appeal-request",stanzaId:"appeal-consent"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.outcome,"nsfas_appeal_preparation_declined");
 assert.match(calls.sealed.at(-1).body,/case remains saved privately/);
 assert.match(calls.sealed.at(-1).body,/Nothing has been submitted/);
});


test("student-reported myNSFAS evidence is added to the existing NSFAS case and refreshes its checklist",async()=>{
 const entities=[...nsfasEntities,{type:"nsfas_evidence_source",value:"MYNSFAS"},{type:"nsfas_evidence_type",value:"official-institutional-academic-record"},{type:"nsfas_evidence_description",value:"Uploaded the official academic record on myNSFAS"}];
 const proposal={summary:"I uploaded my academic record on myNSFAS",confidence:0.95,domainRef:"nsfas.student-funding-support",entities,requestDisposition:"continue",taskId:"task-evt-1"};
 let evidenceInput,refreshInput;
 const consentService={async activeGrantForTask(input){return input.scope==="nsfas:case:write"?{consentId:"case-consent",scope:input.scope,purposeHash:"sha256:2535756fe2dc9a16a7178374a224080ebb7efa550efe670fd0d80d4365655226"}:{consentId:"appeal-consent",scope:input.scope,purposeHash:"sha256:2133f261918ede429aa395919e0d539110dac71e3acbe3c8b0a27a9254466baf"};}};
 const nsfasCaseService={async getCase(){return{ok:true,version:1,record:{academicYear:2027,studentCategory:"CONTINUING_UNIVERSITY",portalStatus:"REJECTED",reason:"Academic progression outcome",noticeDate:null,outcomeReceivedAt:"2026-12-20",appealButtonVisible:true,appealGround:"INCORRECT_ACADEMIC_RESULTS"}};},async listCases(){return{ok:true,records:[{recordType:"nsfas-appeal-draft",recordId:"nsfas-appeal:task-evt-1",record:{caseRef:"nsfas:task-evt-1",appealGround:"INCORRECT_ACADEMIC_RESULTS",missingEvidence:["official-institutional-academic-record"]}}]};},async checkEvidence(){return{ok:true,missingEvidence:["official-institutional-academic-record"]};},async recordStudentReportedEvidence(input){evidenceInput=input;return{ok:true};},async refreshAppealDraftEvidence(input){refreshInput=input;return{ok:true,missingEvidence:[],evidenceComplete:true};}};
 const {core,calls}=harness({proposal,requestContext:[{...nsfasContext[0],entities}],consentService,nsfasCaseService});
 const result=await core.handle({...base,eventId:"evt-external-evidence",providerEventId:"provider-external-evidence",eventType:"text",content:"I uploaded my academic record on myNSFAS"});
 assert.equal(result.replyQueued,true);
 assert.equal(evidenceInput.source,"MYNSFAS_STUDENT_REPORTED");
 assert.equal(evidenceInput.caseId,"nsfas:task-evt-1");
 assert.equal(refreshInput.draftId,"nsfas-appeal:task-evt-1");
 assert.match(calls.sealed.at(-1).body,/not been independently verified/);
});
test("partial myNSFAS evidence reports recover on retry without duplicating already-recorded items",async()=>{
 const evidenceTypes=["official-institutional-academic-record","latest-SARS-ITA34"];
 const entities=[...nsfasEntities,{type:"nsfas_evidence_source",value:"MYNSFAS"},...evidenceTypes.map(value=>({type:"nsfas_evidence_type",value}))];
 const proposal={summary:"I uploaded both missing documents on myNSFAS",confidence:0.95,domainRef:"nsfas.student-funding-support",entities,requestDisposition:"continue",taskId:"task-evt-1"};
 const reported=new Set(),counts=new Map();let failSecondOnce=true;
 const consentService={async activeGrantForTask(input){return input.scope==="nsfas:case:write"?{consentId:"case-consent",scope:input.scope,purposeHash:"sha256:2535756fe2dc9a16a7178374a224080ebb7efa550efe670fd0d80d4365655226"}:{consentId:"appeal-consent",scope:input.scope,purposeHash:"sha256:2133f261918ede429aa395919e0d539110dac71e3acbe3c8b0a27a9254466baf"};}};
 const nsfasCaseService={
  async getCase(){return{ok:true,version:1,record:{academicYear:2027,studentCategory:"CONTINUING_UNIVERSITY",portalStatus:"REJECTED",reason:"Academic progression outcome",noticeDate:null,outcomeReceivedAt:"2026-12-20",appealButtonVisible:true,appealGround:"INCORRECT_ACADEMIC_RESULTS"}};},
  async listCases(){return{ok:true,records:[{recordType:"nsfas-appeal-draft",recordId:"nsfas-appeal:task-evt-1",record:{caseRef:"nsfas:task-evt-1",appealGround:"INCORRECT_ACADEMIC_RESULTS",missingEvidence:evidenceTypes.filter(type=>!reported.has(type))}},...[...reported].map((type,index)=>({recordType:"nsfas-evidence",recordId:"external-"+index,record:{caseRef:"nsfas:task-evt-1",evidenceType:type,source:"MYNSFAS_STUDENT_REPORTED"}}))]};},
  async checkEvidence(){return{ok:true,missingEvidence:evidenceTypes.filter(type=>!reported.has(type))};},
  async recordStudentReportedEvidence(input){counts.set(input.evidenceType,(counts.get(input.evidenceType)??0)+1);if(input.evidenceType==="latest-SARS-ITA34"&&failSecondOnce){failSecondOnce=false;return{ok:false,code:"TEMPORARY_WRITE_FAILURE"};}reported.add(input.evidenceType);return{ok:true};},
  async refreshAppealDraftEvidence(){return{ok:true,missingEvidence:evidenceTypes.filter(type=>!reported.has(type)),evidenceComplete:reported.size===evidenceTypes.length};}
 };
 const {core,calls}=harness({proposal,requestContext:[{...nsfasContext[0],entities}],consentService,nsfasCaseService});
 const first=await core.handle({...base,eventId:"evt-partial-evidence-1",providerEventId:"provider-partial-evidence-1",eventType:"text",content:"I uploaded both documents on myNSFAS"});
 assert.equal(first.replyQueued,true);
 assert.equal(reported.has(evidenceTypes[0]),true);
 assert.equal(reported.has(evidenceTypes[1]),false);
 assert.match(calls.sealed.at(-1).body,/recorded 1 of the documents/);
 const second=await core.handle({...base,eventId:"evt-partial-evidence-2",providerEventId:"provider-partial-evidence-2",eventType:"text",content:"I uploaded both documents on myNSFAS"});
 assert.equal(second.replyQueued,true);
 assert.equal(reported.size,2);
 assert.equal(counts.get(evidenceTypes[0]),1);
 assert.equal(counts.get(evidenceTypes[1]),2);
 assert.match(calls.sealed.at(-1).body,/not been independently verified/);
 assert.match(calls.sealed.at(-1).body,/all listed evidence received/);
});
test("NSFAS appeal draft asks permission to receive supporting documents in WhatsApp",async()=>{
 const entities=[...nsfasEntities,{type:"nsfas_student_statement",value:"My results were recorded incorrectly."},{type:"nsfas_requested_outcome",value:"Please reassess my funding."}];
 const proposal={summary:"Prepare my NSFAS appeal",confidence:0.95,domainRef:"nsfas.student-funding-support",entities,requestDisposition:"continue",taskId:"task-evt-1"};
 let storageRequest;
 const consentService={
  async activeGrantForTask(input){return input.scope==="nsfas:appeal:prepare"?{consentId:"consent:appeal-1",scope:input.scope,purposeHash:"sha256:2133f261918ede429aa395919e0d539110dac71e3acbe3c8b0a27a9254466baf"}:null;},
  async request(input){storageRequest=input;return{outcome:"pending",requestId:"storage-request-1"};}
 };
 const nsfasCaseService={async saveAppealDraft(){return{ok:true,version:1,missingEvidence:["official-institutional-academic-record"]};}};
 const {core,calls}=harness({proposal,requestContext:[{...nsfasContext[0],entities}],consentService,nsfasCaseService});
 const result=await core.handle({...base,eventType:"text",content:"Prepare my appeal"});
 assert.equal(result.replyQueued,true);
 assert.equal(storageRequest.scope,"nsfas:appeal:prepare");
 assert.equal(storageRequest.purposeHash,"sha256:3b5e2c4c31dad26dd22b9e518b6371b557813f5faea50efe12cb6850ab6262f5");
 assert.match(calls.sealed.at(-1).body,/send the documents here for secure storage/);
 assert.match(calls.sealed.at(-1).body,/confirm each exact file/);
 assert.match(calls.sealed.at(-1).body,/upload them yourself on myNSFAS/);
 assert.equal(calls.sealed.at(-1).buttons[1].buttonText,"Upload on myNSFAS");
 assert.match(calls.sealed.at(-1).buttons[0].buttonId,/consent:grant:storage-request-1/);
});
test("WhatsApp document uploads are directed to myNSFAS when secure storage is unavailable",async()=>{
 const {core,calls}=harness({requestContext:nsfasContext});
 const hash="sha256:"+"b".repeat(64);
 const result=await core.handle({...base,eventType:"media_document",payload:{downloadUrl:"https://api.greenapi.com/waInstance7103000000/downloadFile/opaque",fileName:"academic-record.pdf",contentType:"application/pdf"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.replyQueued,true);
 assert.match(calls.sealed.at(-1).body,/upload the document directly to your appeal on myNSFAS/);
 assert.match(calls.sealed.at(-1).body,/Nothing was downloaded or saved here/);
});
test("incoming NSFAS document is matched to one existing appeal and held for exact-file confirmation",async()=>{
 const task={taskId:"task-nsfas-1",threadId:"thread-nsfas-1",ownerActorId:"actor-1",status:"NEEDS_INPUT",domainRef:"nsfas.student-funding-support",entities:[]};
 let prepared,downloads=0;
 const consentService={async activeGrantForTask(input){assert.equal(input.taskId,task.taskId);return{actorId:"actor-1",consentId:"consent:storage-1",scope:"nsfas:appeal:prepare",purposeHash:"sha256:3b5e2c4c31dad26dd22b9e518b6371b557813f5faea50efe12cb6850ab6262f5"};}};
 const nsfasCaseService={async listCases(){return{ok:true,records:[
  {recordType:"nsfas-case",recordId:"nsfas:"+task.taskId,record:{caseStatus:"OPEN"}},
  {recordType:"nsfas-appeal-draft",recordId:"nsfas-appeal:"+task.taskId,record:{caseRef:"nsfas:"+task.taskId,submissionStatus:"NOT_SUBMITTED",appealGround:"INCORRECT_ACADEMIC_RESULTS",missingEvidence:["official-institutional-academic-record"]}}
 ]};},async checkEvidence(){return{ok:true,missingEvidence:["official-institutional-academic-record"]};}};
 const nsfasMediaConfirmationService={async prepare(input){prepared=input;return{outcome:"pending",allowSelectionId:"media:confirm:"+ "a".repeat(64),declineSelectionId:"media:decline:"+ "a".repeat(64)};}};
 const {core,calls}=harness({requestContext:[task],consentService,nsfasCaseService,nsfasMediaConfirmationService,mediaIntakeService:{async ingest(){downloads++;return{ok:true};}}});
 const hash="sha256:"+"a".repeat(64);
 const result=await core.handle({...base,eventType:"media_document",payload:{downloadUrl:"https://api.greenapi.com/waInstance7103000000/downloadFile/opaque",fileName:"academic-record.pdf",contentType:"application/pdf"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.outcome,"media_document_confirmation_pending");
 assert.equal(result.replyQueued,true);
 assert.equal(calls.interpretations.length,0);
 assert.equal(prepared.taskId,task.taskId);
 assert.equal(prepared.nsfasEvidence.evidenceType,"official-institutional-academic-record");
 assert.equal(prepared.nsfasEvidence.ownerConfirmed,undefined);
 assert.equal(calls.sealed.find(value=>value?.replyOverride)?.replyOverride[0].buttons[0].buttonId,"media:confirm:"+"a".repeat(64));
 assert.equal(downloads,0);
});

test("a student can identify which missing NSFAS document an incoming file belongs to",async()=>{
 const task={taskId:"task-nsfas-multi",threadId:"thread-nsfas-multi",ownerActorId:"actor-1",status:"NEEDS_INPUT",domainRef:"nsfas.student-funding-support",entities:[{type:"nsfas_evidence_type",value:"official-institutional-academic-record"}]};
 let prepared;
 const consentService={async activeGrantForTask(input){return{actorId:"actor-1",consentId:"consent:storage-1",scope:input.scope,purposeHash:input.purposeHash};}};
 const nsfasCaseService={async listCases(){return{ok:true,records:[
  {recordType:"nsfas-case",recordId:"nsfas:"+task.taskId,record:{caseStatus:"OPEN"}},
  {recordType:"nsfas-appeal-draft",recordId:"nsfas-appeal:"+task.taskId,record:{caseRef:"nsfas:"+task.taskId,submissionStatus:"NOT_SUBMITTED",appealGround:"INCORRECT_ACADEMIC_RESULTS"}}
 ]};},async checkEvidence(){return{ok:true,missingEvidence:["official-institutional-academic-record","latest-SARS-ITA34"]};}};
 const nsfasMediaConfirmationService={async prepare(input){prepared=input;return{outcome:"pending",allowSelectionId:"media:confirm:"+"d".repeat(64),declineSelectionId:"media:decline:"+"d".repeat(64)};}};
 const {core}=harness({requestContext:[task],consentService,nsfasCaseService,nsfasMediaConfirmationService,mediaIntakeService:{async ingest(){throw new Error("must not download before confirmation");}}});
 const hash="sha256:"+"c".repeat(64);
 const result=await core.handle({...base,eventType:"media_document",payload:{downloadUrl:"https://api.greenapi.com/waInstance7103000000/downloadFile/opaque",fileName:"academic-record.pdf",contentType:"application/pdf"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.outcome,"media_document_confirmation_pending");
 assert.equal(prepared.nsfasEvidence.evidenceType,"official-institutional-academic-record");
});
test("exact NSFAS file confirmation is identity-bound before media intake downloads",async()=>{
 const task={taskId:"task-nsfas-2",threadId:"thread-nsfas-2",ownerActorId:"actor-1",status:"NEEDS_INPUT",domainRef:"nsfas.student-funding-support",entities:[]};
 let decisionInput,ingestInput;
 const metadata={downloadUrl:"https://api.greenapi.com/waInstance7103000000/downloadFile/opaque",fileName:"academic-record.pdf",contentType:"application/pdf",nsfasEvidence:{caseId:"nsfas:"+task.taskId,evidenceId:"evidence-1",evidenceType:"official-institutional-academic-record",description:"an official academic record",appealGround:"INCORRECT_ACADEMIC_RESULTS",evidenceEventId:"green-document-1"}};
 const nsfasMediaConfirmationService={async decide(input){decisionInput=input;return{outcome:"confirmed",taskId:task.taskId,providerEventId:"green-document-1",consentId:"consent:storage-1",consentScope:"nsfas:appeal:prepare",consentPurposeHash:"sha256:3b5e2c4c31dad26dd22b9e518b6371b557813f5faea50efe12cb6850ab6262f5",metadata};}};
 const mediaIntakeService={async ingest(input){ingestInput=input;return{ok:true};}};
 let refreshInput;
 const nsfasCaseService={async checkEvidence(){return{ok:true,missingEvidence:["official-institutional-academic-record"]};},async refreshAppealDraftEvidence(input){refreshInput=input;return{ok:true,status:"DRAFT_EVIDENCE_REVIEW_REQUIRED",evidenceComplete:true,missingEvidence:[]};}};
 const {core,calls}=harness({requestContext:[task],nsfasCaseService,nsfasMediaConfirmationService,mediaIntakeService});
 const hash="sha256:"+"b".repeat(64);
 const result=await core.handle({...base,eventType:"button",payload:{selectionKind:"button",selectionId:"media:confirm:"+"c".repeat(64),stanzaId:"media-prompt-1"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.outcome,"nsfas_document_saved");
 assert.equal(result.replyQueued,true);
 assert.equal(decisionInput.actorId,"actor-1");
 assert.equal(decisionInput.identityId,"identity-1");
 assert.equal("taskId" in decisionInput,false);
 assert.equal(ingestInput.eventId,"green-document-1");
 assert.equal(ingestInput.consentId,"consent:storage-1");
 assert.equal(ingestInput.nsfasEvidence.ownerConfirmed,true);
 assert.equal(refreshInput.taskId,task.taskId);
 assert.equal(refreshInput.draftId,"nsfas-appeal:"+task.taskId);
 assert.equal(result.outcome,"nsfas_document_saved");
 assert.equal(calls.interpretations.length,0);
});

test("declining an exact NSFAS file confirmation never calls media intake",async()=>{
 let downloads=0;
 const nsfasMediaConfirmationService={async decide(){return{outcome:"declined",taskId:"task-nsfas-3"};}};
 const {core}=harness({nsfasMediaConfirmationService,mediaIntakeService:{async ingest(){downloads++;return{ok:true};}}});
 const hash="sha256:"+"e".repeat(64);
 const result=await core.handle({...base,eventType:"button",payload:{selectionKind:"button",selectionId:"media:decline:"+"f".repeat(64),stanzaId:"media-prompt-2"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.outcome,"nsfas_document_not_saved");
 assert.equal(result.replyQueued,true);
 assert.equal(downloads,0);
});


test("Core records a student-reported NSFAS submission receipt against the existing appeal draft",async()=>{
 const entities=[...nsfasEntities,{type:"nsfas_student_statement",value:"My academic results were recorded incorrectly."},{type:"nsfas_requested_outcome",value:"Please reassess my funding."},{type:"nsfas_submission_status",value:"SUBMITTED"},{type:"nsfas_submission_date",value:"2026-12-24T10:00:00.000Z"},{type:"nsfas_submission_channel",value:"myNSFAS"},{type:"nsfas_receipt_reference",value:"NSFAS-REC-123"}];
 const proposal={summary:"I submitted my appeal and have the receipt",confidence:0.96,domainRef:"nsfas.student-funding-support",entities,requestDisposition:"continue",taskId:"task-evt-1"};
 let recorded;
 const consentService={async activeGrantForTask(input){return input.scope==="nsfas:appeal:prepare"?{consentId:"consent:appeal-1",scope:input.scope,purposeHash:"sha256:2133f261918ede429aa395919e0d539110dac71e3acbe3c8b0a27a9254466baf"}:null;}};
 const nsfasCaseService={async listCases(){return{ok:true,records:[{recordType:"nsfas-appeal-draft",recordId:"nsfas-appeal:task-evt-1",record:{caseRef:"nsfas:task-evt-1",status:"DRAFT_EVIDENCE_REVIEW_REQUIRED",evidenceComplete:true,missingEvidence:[]}}]};},async recordSubmission(input){recorded=input;return{ok:true,version:1};}};
 const {core,calls}=harness({proposal,requestContext:[{...nsfasContext[0],entities}],consentService,nsfasCaseService});
 const result=await core.handle({...base,eventType:"text",content:"I submitted my appeal on 24 December through myNSFAS. My receipt is NSFAS-REC-123."});
 assert.equal(result.replyQueued,true);assert.equal(recorded.taskId,"task-evt-1");assert.equal(recorded.draftId,"nsfas-appeal:task-evt-1");assert.equal(recorded.receiptReference,"NSFAS-REC-123");assert.equal(recorded.ownerConfirmed,true);assert.match(calls.sealed.at(-1).body,/not independent confirmation/);
});

test("Core asks for a missing NSFAS receipt detail instead of recording an incomplete submission",async()=>{
 const entities=[...nsfasEntities,{type:"nsfas_student_statement",value:"My results were recorded incorrectly."},{type:"nsfas_requested_outcome",value:"Please reassess."},{type:"nsfas_submission_status",value:"SUBMITTED"},{type:"nsfas_submission_date",value:"2026-12-24T10:00:00.000Z"},{type:"nsfas_submission_channel",value:"myNSFAS"}];
 const proposal={summary:"I submitted my appeal",confidence:0.96,domainRef:"nsfas.student-funding-support",entities,requestDisposition:"continue",taskId:"task-evt-1"};let writes=0;
 const consentService={async activeGrantForTask(input){return input.scope==="nsfas:appeal:prepare"?{consentId:"consent:appeal-1",scope:input.scope,purposeHash:"sha256:2133f261918ede429aa395919e0d539110dac71e3acbe3c8b0a27a9254466baf"}:null;}};
 const nsfasCaseService={async listCases(){return{ok:true,records:[{recordType:"nsfas-appeal-draft",recordId:"nsfas-appeal:task-evt-1",record:{caseRef:"nsfas:task-evt-1",status:"DRAFT_EVIDENCE_REVIEW_REQUIRED",evidenceComplete:true,missingEvidence:[]}}]};},async recordSubmission(){writes++;return{ok:true};}};
 const {core,calls}=harness({proposal,requestContext:[{...nsfasContext[0],entities}],consentService,nsfasCaseService});
 await core.handle({...base,eventType:"text",content:"I submitted it through myNSFAS yesterday."});assert.equal(writes,0);assert.match(calls.sealed.at(-1).body,/What receipt number/);
});

test("Core records an NSFAS outcome against the existing submission and marks it unverified",async()=>{
 const entities=[...nsfasEntities,{type:"nsfas_student_statement",value:"My results were recorded incorrectly."},{type:"nsfas_requested_outcome",value:"Please reassess."},{type:"nsfas_tracking_request",value:"YES"},{type:"nsfas_outcome_decision",value:"APPROVED"},{type:"nsfas_outcome_date",value:"2026-12-25T10:00:00.000Z"},{type:"nsfas_outcome_reference",value:"NSFAS-OUT-456"}];
 const proposal={summary:"Track my NSFAS appeal; it was approved",confidence:0.96,domainRef:"nsfas.student-funding-support",entities,requestDisposition:"continue",taskId:"task-evt-1"};let recorded;
 const consentService={async activeGrantForTask(input){return input.scope==="nsfas:appeal:prepare"?{consentId:"consent:appeal-1",scope:input.scope,purposeHash:"sha256:2133f261918ede429aa395919e0d539110dac71e3acbe3c8b0a27a9254466baf"}:null;}};
 const nsfasCaseService={async listCases(){return{ok:true,records:[{recordType:"nsfas-appeal-draft",recordId:"nsfas-appeal:task-evt-1",record:{caseRef:"nsfas:task-evt-1",status:"DRAFT_EVIDENCE_REVIEW_REQUIRED",evidenceComplete:true}},{recordType:"nsfas-submission",recordId:"nsfas-submission:task-evt-1",record:{caseRef:"nsfas:task-evt-1"}}]};},async recordOutcome(input){recorded=input;return{ok:true,version:1};}};
 const {core,calls}=harness({proposal,requestContext:[{...nsfasContext[0],entities}],consentService,nsfasCaseService});
 await core.handle({...base,eventType:"text",content:"Please track it. NSFAS approved it on 25 December, reference NSFAS-OUT-456."});assert.equal(recorded.submissionId,"nsfas-submission:task-evt-1");assert.equal(recorded.decision,"APPROVED");assert.equal(recorded.ownerConfirmed,true);assert.match(calls.sealed.at(-1).body,/not been independently verified/);
});

test("NSFAS intake does not demand an outcome date for a funding status that is not rejected",async()=>{
 const entities=[
  {type:"nsfas_student_category",value:"CONTINUING_UNIVERSITY"},
  {type:"nsfas_academic_year",value:"2027"},
  {type:"nsfas_portal_status",value:"FUNDING_STOPPED"},
  {type:"nsfas_rejection_reason",value:"My funding stopped without a rejection notice"}
 ];
 let requested;
 const proposal={summary:"Help with stopped NSFAS funding",confidence:0.95,clarificationRequired:false,domainRef:"nsfas.student-funding-support",entities,requestDisposition:"continue",taskId:"task-evt-1"};
 const consentService={async activeGrantForTask(){return null;},async request(input){requested=input;return{outcome:"pending",requestId:"case-consent"};}};
 const {core}=harness({proposal,requestContext:[{...nsfasContext[0],entities}],consentService});
 const result=await core.handle({...base,eventType:"text",content:"My funding stopped but I did not receive a rejection"});
 assert.equal(result.replyQueued,true);
 assert.equal(requested.scope,"nsfas:case:write");
});

test("NSFAS updates changed case details using the current saved version and exact case consent",async()=>{
 const changedEntities=nsfasEntities.map(item=>item.type==="nsfas_rejection_reason"?{...item,value:"Academic progression record is incorrect"}:item);
 const proposal={summary:"Update my NSFAS case",confidence:0.95,clarificationRequired:false,domainRef:"nsfas.student-funding-support",entities:changedEntities,requestDisposition:"continue",taskId:"task-evt-1"};
 const consentId="consent:case-write";
 const purposeHash="sha256:2535756fe2dc9a16a7178374a224080ebb7efa550efe670fd0d80d4365655226";
 let savedInput;
 const consentService={
  async activeGrantForTask(input){return input.scope==="nsfas:case:write"?{consentId,scope:input.scope,purposeHash}:null;},
  async request(){return{outcome:"pending",requestId:"appeal-consent"};}
 };
 const nsfasCaseService={
  async getCase(){return{ok:true,version:4,record:{academicYear:2027,studentCategory:"CONTINUING_UNIVERSITY",portalStatus:"REJECTED",reason:"Academic progression outcome",noticeDate:null,outcomeReceivedAt:"2026-12-20T00:00:00.000Z",appealButtonVisible:true,appealGround:"INCORRECT_ACADEMIC_RESULTS"}};},
  async saveCase(input){savedInput=input;return{ok:true,version:5};}
 };
 const {core}=harness({proposal,requestContext:[{...nsfasContext[0],entities:changedEntities}],consentService,nsfasCaseService});
 const result=await core.handle({...base,eventType:"text",content:"The rejection reason was recorded incorrectly"});
 assert.equal(result.replyQueued,true);
 assert.equal(savedInput.expectedVersion,4);
 assert.equal(savedInput.reason,"Academic progression record is incorrect");
 assert.equal(savedInput.consentId,consentId);
 assert.equal(savedInput.purposeHash,purposeHash);
});

test("Core normalizes a plain-language NSFAS outcome before recording it",async()=>{
 const entities=[...nsfasEntities,
  {type:"nsfas_student_statement",value:"My academic results were recorded incorrectly."},
  {type:"nsfas_requested_outcome",value:"Please reassess."},
  {type:"nsfas_tracking_request",value:"YES"},
  {type:"nsfas_outcome_decision",value:"More information required"},
  {type:"nsfas_outcome_date",value:"2026-12-25T10:00:00.000Z"},
  {type:"nsfas_outcome_reference",value:"NSFAS-OUT-789"}
 ];
 const proposal={summary:"Track my NSFAS appeal",confidence:0.96,domainRef:"nsfas.student-funding-support",entities,requestDisposition:"continue",taskId:"task-evt-1"};
 let recorded;
 const consentService={async activeGrantForTask(input){return input.scope==="nsfas:appeal:prepare"?{consentId:"consent:appeal-1",scope:input.scope,purposeHash:"sha256:2133f261918ede429aa395919e0d539110dac71e3acbe3c8b0a27a9254466baf"}:null;}};
 const nsfasCaseService={
  async listCases(){return{ok:true,records:[
   {recordType:"nsfas-appeal-draft",recordId:"nsfas-appeal:task-evt-1",record:{caseRef:"nsfas:task-evt-1",status:"DRAFT_EVIDENCE_REVIEW_REQUIRED",evidenceComplete:true}},
   {recordType:"nsfas-submission",recordId:"nsfas-submission:task-evt-1",record:{caseRef:"nsfas:task-evt-1"}}
  ]};},
  async recordOutcome(input){recorded=input;return{ok:true,version:1};}
 };
 const {core}=harness({proposal,requestContext:[{...nsfasContext[0],entities}],consentService,nsfasCaseService});
 await core.handle({...base,eventType:"text",content:"NSFAS says more information is required. Please add it to my case."});
 assert.equal(recorded.decision,"MORE_INFORMATION_REQUIRED");
});

test("Core can show the latest student-reported NSFAS outcome without claiming independent verification",async()=>{
 const entities=[...nsfasEntities,{type:"nsfas_student_statement",value:"My results were recorded incorrectly."},{type:"nsfas_requested_outcome",value:"Please reassess."},{type:"nsfas_tracking_request",value:"YES"}];
 const proposal={summary:"Check my NSFAS appeal",confidence:0.96,domainRef:"nsfas.student-funding-support",entities,requestDisposition:"continue",taskId:"task-evt-1"};
 const consentService={async activeGrantForTask(input){return input.scope==="nsfas:appeal:prepare"?{consentId:"consent:appeal-1",scope:input.scope,purposeHash:"sha256:2133f261918ede429aa395919e0d539110dac71e3acbe3c8b0a27a9254466baf"}:null;}};
 const nsfasCaseService={async listCases(){return{ok:true,records:[
  {recordType:"nsfas-appeal-draft",recordId:"nsfas-appeal:task-evt-1",record:{caseRef:"nsfas:task-evt-1"}},
  {recordType:"nsfas-submission",recordId:"nsfas-submission:task-evt-1",record:{caseRef:"nsfas:task-evt-1"}},
  {recordType:"nsfas-outcome",recordId:"nsfas-outcome:task-evt-1:1",record:{caseRef:"nsfas:task-evt-1",submissionRef:"nsfas-submission:task-evt-1",decision:"MORE_INFORMATION_REQUIRED",decisionDate:"2026-12-24",reference:"NSFAS-OUT-123",recordedAt:"2026-12-24T10:00:00.000Z",status:"STUDENT_REPORTED_NOT_INDEPENDENTLY_VERIFIED"}}
 ]};}};
 const {core,calls}=harness({proposal,requestContext:[{...nsfasContext[0],entities}],consentService,nsfasCaseService});
 await core.handle({...base,eventType:"text",content:"What is the latest on my NSFAS appeal?"});
 assert.match(calls.sealed.at(-1).body,/more information required/);
 assert.match(calls.sealed.at(-1).body,/NSFAS-OUT-123/);
 assert.match(calls.sealed.at(-1).body,/not been independently verified/);
});

test("a returning government portal user is reconnected to the same task and never marked submitted",async()=>{
 const task={taskId:"task-gov",threadId:"thread-gov",ownerActorId:"actor-1",identityId:"identity-1",version:7,status:"PREPARING",domainRef:"government.service-assistance",entities:[{type:"government_operation",value:"open-official-portal"},{type:"government_portal_ref",value:"sassa.services"},{type:"government_portal_returned",value:"yes"}]};
 const calls=[];
 const {core,calls:ingressCalls}=harness({
  proposal:{summary:"I am back from the SASSA website",confidence:0.92,domainRef:"government.service-assistance",entities:task.entities,requestDisposition:"continue",taskId:"task-gov"},
  requestContext:[task],
  intakeResult:{outcome:"recorded",taskId:"task-gov",threadId:"thread-gov",taskStatus:"PREPARING",requestDisposition:"continue"},
  consentService:{async activeGrantForTask(args){calls.push(["grant",args]);return{consentId:"consent-gov",actorId:"actor-1",identityId:"identity-1",scope:"government:portal:handoff",purposeHash:"sha256:a33c705c2212f5bab320b178bc30ccfee68f536e8352a76cc2165d91b8717ed0"};}},
  governmentPortalHandoffService:{async recordReturn(args){calls.push(["return",args]);return{outcome:"return_recorded",submissionVerified:false};}}
 });
 const result=await core.handle({...base,eventId:"evt-gov-return",providerEventId:"provider-gov-return",eventType:"text",content:"I am back from the SASSA website"});
 assert.equal(calls[0][0],"grant");assert.equal(calls[0][1].identityId,"identity-1");assert.equal(calls[1][0],"return");assert.equal(calls[1][1].taskId,"task-gov");assert.equal(calls[1][1].taskVersion,7);assert.equal(calls[1][1].identityId,"identity-1");assert.equal(calls[1][1].consentAuthorization.identityId,"identity-1");
 assert.equal(result.outcome,"proposal_ready");
 assert.ok(ingressCalls.sealed.some(value=>typeof value?.body==="string"&&value.body.includes("not confirmed that anything was submitted or accepted")));
});

test("government outcome reports require separate exact permission before saving",async()=>{
 const task={taskId:"task-gov-report",threadId:"thread-gov-report",ownerActorId:"actor-1",version:8,status:"PREPARING",domainRef:"government.service-assistance",entities:[{type:"government_reported_status",value:"SUBMITTED"},{type:"government_portal_ref",value:"sassa.services"},{type:"government_receipt_reference",value:"SASSA-123"}]};
 const consentCalls=[],recordCalls=[];
 const {core,calls}=harness({
  proposal:{summary:"I submitted my SASSA application",confidence:0.93,domainRef:"government.service-assistance",entities:task.entities,requestDisposition:"continue",taskId:task.taskId},
  requestContext:[task],intakeResult:{outcome:"recorded",taskId:task.taskId,threadId:task.threadId,taskStatus:"PREPARING",requestDisposition:"continue"},
  consentService:{async request(args){consentCalls.push(args);return{outcome:"pending",requestId:"consent-request-1"};}},
  governmentCaseRecordService:{async recordUserReport(args){recordCalls.push(args);return{outcome:"reported_saved"};}}
 });
 const result=await core.handle({...base,eventId:"evt-gov-report",providerEventId:"provider-gov-report",eventType:"text",content:"I submitted my SASSA application. Receipt SASSA-123."});
 assert.equal(result.outcome,"proposal_ready");assert.equal(consentCalls.length,1);assert.equal(consentCalls[0].scope,"government:case:report");assert.equal(consentCalls[0].purposeHash,"sha256:792c9aa67f0fd9f512bd712e1364363beab20c269bbeb6ce985d8a9ae5abae39");assert.equal(recordCalls.length,0);
 assert.ok(calls.sealed.some(value=>Array.isArray(value?.buttons)&&value.buttons.some(button=>button.buttonId==="consent:grant:consent-request-1")));
});

test("a granted government case-report permission saves only the task-bound unverified report",async()=>{
 const task={taskId:"task-gov-grant",threadId:"thread-gov-grant",ownerActorId:"actor-1",version:9,status:"PREPARING",domainRef:"government.service-assistance",entities:[{type:"government_reported_status",value:"SUBMITTED"},{type:"government_portal_ref",value:"sassa.services"},{type:"government_receipt_reference",value:"SASSA-456"}]};
 const recordCalls=[];
 const consentService={async decide(args){return{outcome:"granted",consentId:"consent-gov-write",taskId:task.taskId,scope:"government:case:report",purposeHash:"sha256:f5cb046593b8b8cd1267b753329d914b688cfd526180c3f74efffe66c7b2390c"};}};
 const {core}=harness({requestContext:[task],consentService,governmentCaseRecordService:{async recordUserReport(args){recordCalls.push(args);return{outcome:"reported_saved",recordType:"government-submission-receipt"};}}});
 const hash="sha256:"+"b".repeat(64);
 const result=await core.handle({...base,eventId:"evt-gov-grant",providerEventId:"provider-gov-grant",eventType:"button",payload:{selectionId:"consent:grant:request-gov-1"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.outcome,"government_case_report_saved");assert.equal(recordCalls.length,1);assert.equal(recordCalls[0].taskId,task.taskId);assert.equal(recordCalls[0].taskVersion,9);assert.equal(recordCalls[0].status,"SUBMITTED");assert.equal(recordCalls[0].receiptReference,"SASSA-456");
 assert.equal(recordCalls[0].consentAuthorization.consentId,"consent-gov-write");
});

test("changed government report details invalidate the earlier consent grant",async()=>{
 const task={taskId:"task-gov-stale",threadId:"thread-gov-stale",ownerActorId:"actor-1",version:9,status:"PREPARING",domainRef:"government.service-assistance",entities:[{type:"government_reported_status",value:"SUBMITTED"},{type:"government_portal_ref",value:"sassa.services"},{type:"government_receipt_reference",value:"SASSA-NEW"}]};
 let recordCalls=0;
 const consentService={async decide(){return{outcome:"granted",consentId:"consent-old",taskId:task.taskId,scope:"government:case:report",purposeHash:"sha256:f5cb046593b8b8cd1267b753329d914b688cfd526180c3f74efffe66c7b2390c"};}};
 const {core,calls}=harness({requestContext:[task],consentService,governmentCaseRecordService:{async recordUserReport(){recordCalls++;return{outcome:"reported_saved"};}}});
 const hash="sha256:"+"d".repeat(64);
 const result=await core.handle({...base,eventId:"evt-gov-stale",providerEventId:"provider-gov-stale",eventType:"button",payload:{selectionId:"consent:grant:request-gov-stale"},payloadHash:hash,providerProof:{payloadHash:hash}});
 assert.equal(result.outcome,"government_case_report_unavailable");assert.equal(recordCalls,0);
 assert.ok(calls.sealed.some(value=>typeof value?.body==="string"&&value.body.includes("details have changed")));
});

test("government service discovery identifies the registered authority without opening a portal",async()=>{
 const entities=[{type:"government_service_ref",value:"sassa.social-assistance"}];
 const task={taskId:"task-gov-discovery",threadId:"thread-gov-discovery",ownerActorId:"actor-1",identityId:"identity-1",version:1,status:"PREPARING",domainRef:"government.service-assistance",entities};
 const {core,calls}=harness({
  proposal:{summary:"Help me with social assistance",confidence:0.92,domainRef:"government.service-assistance",entities,requestDisposition:"continue",taskId:task.taskId},
  requestContext:[task],
  intakeResult:{outcome:"recorded",taskId:task.taskId,threadId:task.threadId,taskStatus:"PREPARING",requestDisposition:"continue"}
 });
 const result=await core.handle({...base,eventId:"evt-gov-discovery",providerEventId:"provider-gov-discovery",eventType:"text",content:"I need help with a social grant"});
 assert.equal(result.outcome,"proposal_ready");
 assert.ok(calls.sealed.some(value=>typeof value?.replyOverride?.[0]==="string"&&value.replyOverride[0].includes("South African Social Security Agency")));
 assert.ok(calls.sealed.some(value=>typeof value?.replyOverride?.[0]==="string"&&value.replyOverride[0].includes("Nothing has been opened or submitted")));
 assert.equal(calls.consents.length,0);
});
