import {validateProfessionalProfileProposal} from "./professional-work-os.js";
const FREE_FORM_TYPES = new Set(["text", "voice_transcript"]);
const STRUCTURED_TYPES = new Set(["button", "list", "flow", "payment_callback", "delivery_callback", "media_document"]);
const NSFAS_SCOPE = "nsfas:case:write";
const NSFAS_PURPOSE_HASH = "sha256:2535756fe2dc9a16a7178374a224080ebb7efa550efe670fd0d80d4365655226";
const NSFAS_APPEAL_SCOPE = "nsfas:appeal:prepare";
const NSFAS_APPEAL_PURPOSE_HASH = "sha256:2133f261918ede429aa395919e0d539110dac71e3acbe3c8b0a27a9254466baf";
const NSFAS_MEDIA_STORAGE_PURPOSE_HASH = "sha256:3b5e2c4c31dad26dd22b9e518b6371b557813f5faea50efe12cb6850ab6262f5";
const GOVERNMENT_HANDOFF_SCOPE = "government:portal:handoff";
const GOVERNMENT_HANDOFF_PURPOSE_HASH = "sha256:a33c705c2212f5bab320b178bc30ccfee68f536e8352a76cc2165d91b8717ed0";
const GOVERNMENT_CASE_REPORT_SCOPE = "government:case:report";
async function governmentReportPurposeHash({taskId,taskVersion,identityId,entities}) {
  if (!validText(taskId) || !Number.isSafeInteger(taskVersion) || !validText(identityId) || !Array.isArray(entities) || !globalThis.crypto?.subtle) return null;
  const values = new Map(entities.filter(item => isRecord(item) && typeof item.type === "string" && typeof item.value === "string").map(item => [item.type,item.value.trim()]));
  const status = (values.get("government_reported_status") ?? "").toUpperCase().replace(/[ -]+/g,"_");
  if (!GOVERNMENT_REPORT_STATUSES.has(status)) return null;
  const payload = JSON.stringify({version:1,taskId,taskVersion,identityId,status,portalRef:values.get("government_portal_ref") ?? null,description:values.get("government_reported_description") ?? null,reportedAt:values.get("government_reported_date") ?? null,receiptReference:values.get("government_receipt_reference") ?? null});
  try { const digest = await globalThis.crypto.subtle.digest("SHA-256",new TextEncoder().encode(payload)); return "sha256:"+Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join(""); } catch { return null; }
}
const GOVERNMENT_REPORT_STATUSES = new Set(["SUBMITTED","PENDING","MORE_INFORMATION_REQUIRED","DECLINED","APPROVED","OTHER","UNKNOWN"]);
const NSFAS_GROUNDS = new Set(["HOUSEHOLD_INCOME_DROPPED","PARENT_OR_GUARDIAN_DIED","CHILD_HEADED_HOUSEHOLD","SASSA_GRANT_RECIPIENT","COURT_DECLARED_INDEPENDENT","ONE_PARENT_PAYS_AFTER_DIVORCE","SERIOUS_ILLNESS","GAVE_BIRTH_DURING_TERM","DISABILITY_AFFECTED_STUDIES","VIOLENT_CRIME","N_PLUS_RULE","FEW_TVET_SUBJECTS_LEFT","INCORRECT_ACADEMIC_RESULTS","OTHER"]);
const NSFAS_BASE_FIELDS = ["nsfas_student_category","nsfas_academic_year","nsfas_portal_status","nsfas_rejection_reason"];
const NSFAS_APPEAL_FIELDS = ["nsfas_appeal_option_visible","nsfas_appeal_ground"];
const NSFAS_EVIDENCE_LABELS = Object.freeze({
 "latest-SARS-ITA34":"your latest SARS income-tax assessment",
 "death-certificate":"the death certificate",
 "NSFAS-vulnerable-child-form":"the NSFAS vulnerable-child form",
 "court-order-declaring-independence":"the court order confirming independence",
 "divorce-decree-showing-one-parent-responsibility":"the divorce order showing which parent is responsible",
 "university-completed-and-signed-propensity-form":"the university's completed and signed propensity form",
 "TVET-college-completed-and-signed-propensity-form":"the TVET college's completed and signed propensity form",
 "official-medical-evidence-covering-at-least-two-months":"medical evidence covering the required period",
 "official-proof-of-childbirth":"official proof of childbirth",
 "official-disability-and-academic-impact-evidence":"official evidence of the disability and its effect on studies",
 "official-crime-and-academic-impact-evidence":"official evidence of the crime and its effect on studies",
 "college-confirmation-and-propensity-evidence":"college confirmation and propensity evidence",
 "official-institutional-academic-record":"an official academic record from your institution"
});
function nsfasEvidenceLabels(items){return Array.isArray(items)?items.map(item=>NSFAS_EVIDENCE_LABELS[item]??"the official document supporting your appeal").filter(Boolean):[];}
function nsfasDecision(value){
 const normalized=typeof value==="string"?value.trim().toUpperCase().replace(/[ -]+/g,"_"):"";
 const aliases={MORE_INFO_REQUIRED:"MORE_INFORMATION_REQUIRED",MORE_INFORMATION_NEEDED:"MORE_INFORMATION_REQUIRED",AWAITING:"PENDING",STILL_PENDING:"PENDING",UNSUCCESSFUL:"DECLINED",SUCCESSFUL:"APPROVED"};
 const decision=aliases[normalized]??normalized;
 return new Set(["APPROVED","DECLINED","MORE_INFORMATION_REQUIRED","PENDING","UNKNOWN"]).has(decision)?decision:null;
}

function nsfasRequiredFields(entities) {
  const status = Array.isArray(entities) ? entities.find(item => isRecord(item) && item.type === "nsfas_portal_status")?.value?.trim().toUpperCase().replace(/[ -]+/g,"_") : null;
  return status === "REJECTED" ? [...NSFAS_BASE_FIELDS,"nsfas_outcome_received_date",...NSFAS_APPEAL_FIELDS] : NSFAS_BASE_FIELDS;
}
function hasAllNsfasFields(entities) { return Array.isArray(entities) && nsfasRequiredFields(entities).every(type => entities.some(item => isRecord(item) && item.type === type && typeof item.value === "string" && item.value.trim().length > 0)); }
function nsfasDetails(entities) {
  if (!Array.isArray(entities)) return null;
  const values = new Map(entities.filter(x => isRecord(x) && typeof x.type === "string" && typeof x.value === "string").map(x => [x.type, x.value.trim()]));
  const categoryRaw = (values.get("nsfas_student_category") ?? "").toUpperCase().replace(/[ -]+/g, "_");
  const categoryAliases = {NEW:"NEW_APPLICANT",NEW_APPLICANT:"NEW_APPLICANT",CONTINUING_UNIVERSITY:"CONTINUING_UNIVERSITY",CONTINUING_TVET:"CONTINUING_TVET",UNKNOWN:"UNKNOWN"};
  const studentCategory = categoryAliases[categoryRaw];
  const academicYear = Number(values.get("nsfas_academic_year"));
  const statusRaw = (values.get("nsfas_portal_status") ?? "").toUpperCase().replace(/[ -]+/g, "_");
  const statuses = new Set(["REJECTED","CANCELLED","APPLICATION_IN_PROGRESS","MISSING_DOCUMENTS","ELIGIBLE","FUNDING_ELIGIBLE","FUNDING_STOPPED","REGISTRATION_RECEIVED","REGISTRATION_MISSING_OR_INCORRECT","UNKNOWN"]);
  const portalStatus = statuses.has(statusRaw) ? (statusRaw === "ELIGIBLE" ? "FUNDING_ELIGIBLE" : statusRaw) : null;
  const reason = values.get("nsfas_rejection_reason");
  const receivedRaw = values.get("nsfas_outcome_received_date");
  const receivedDate = receivedRaw && !Number.isNaN(Date.parse(receivedRaw)) ? new Date(receivedRaw).toISOString() : null;
  const appealRaw = (values.get("nsfas_appeal_option_visible") ?? "").toLowerCase();
  const appealButtonVisible = ["yes","true","visible"].includes(appealRaw) ? true : ["no","false","not visible"].includes(appealRaw) ? false : null;
  const groundRaw = (values.get("nsfas_appeal_ground") ?? "").toUpperCase().replace(/[ -]+/g, "_");
  const groundAliases = {INCOME_REDUCTION:"HOUSEHOLD_INCOME_DROPPED",HOUSEHOLD_INCOME_REDUCTION:"HOUSEHOLD_INCOME_DROPPED",PARENT_DIED:"PARENT_OR_GUARDIAN_DIED",GUARDIAN_DIED:"PARENT_OR_GUARDIAN_DIED",PARENT_GUARDIAN_DIED:"PARENT_OR_GUARDIAN_DIED",PARENT_GUARDIAN_DEATH:"PARENT_OR_GUARDIAN_DIED",SASSA:"SASSA_GRANT_RECIPIENT",SASSA_RECIPIENT:"SASSA_GRANT_RECIPIENT",ACADEMIC_RESULTS_INCORRECT:"INCORRECT_ACADEMIC_RESULTS",N_PLUS:"N_PLUS_RULE",DISABILITY:"DISABILITY_AFFECTED_STUDIES",DISABILITY_AFFECTING_STUDIES:"DISABILITY_AFFECTED_STUDIES",DISABILITY_AFFECTS_STUDIES:"DISABILITY_AFFECTED_STUDIES",CHILDBIRTH:"GAVE_BIRTH_DURING_TERM",ONE_PARENT_PAYING_AFTER_DIVORCE:"ONE_PARENT_PAYS_AFTER_DIVORCE",ONE_PARENT_SUPPORT_AFTER_DIVORCE:"ONE_PARENT_PAYS_AFTER_DIVORCE",FEW_TVET_SUBJECTS_LEFT:"FEW_TVET_SUBJECTS_LEFT",TVET_FEW_SUBJECTS_LEFT:"FEW_TVET_SUBJECTS_LEFT",COURT_ORDERED_INDEPENDENT:"COURT_DECLARED_INDEPENDENT",OTHER:"OTHER"};
  const appealGround = groundAliases[groundRaw] ?? groundRaw;
  if (!studentCategory || !Number.isInteger(academicYear) || academicYear < 2020 || academicYear > 2100 ||
      !portalStatus || !validText(reason,500) || (portalStatus === "REJECTED" && !receivedDate)) return null;
  if (portalStatus === "REJECTED" && (appealButtonVisible === null || !NSFAS_GROUNDS.has(appealGround))) return null;
  return {academicYear,studentCategory,portalStatus,reason,noticeDate:null,outcomeReceivedAt:receivedDate,appealButtonVisible:portalStatus === "REJECTED" ? appealButtonVisible : null,appealGround:portalStatus === "REJECTED" ? appealGround : null};
}

function reject(code) {
  return Object.freeze({ outcome: "rejected", code, sideEffects: false });
}
function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function validText(value, max = 200) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}
function validVerifiedIdentity(identity) {
  return isRecord(identity) && validText(identity.actorId) &&
    validText(identity.identityId) && validText(identity.channel, 80) &&
    typeof identity.verifiedAt === "string" && !Number.isNaN(Date.parse(identity.verifiedAt));
}
function validSealed(value) {
  return isRecord(value) && value.ciphertext instanceof Uint8Array &&
    value.ciphertext.byteLength > 0 && validText(value.hash, 256);
}

export function validateEnvelope(envelope) {
  if (!isRecord(envelope)) return "INVALID_ENVELOPE";
  if (!validText(envelope.eventId)) return "INVALID_EVENT_ID";
  if (!validText(envelope.providerEventId)) return "INVALID_PROVIDER_EVENT_ID";
  if (typeof envelope.eventType !== "string") return "INVALID_EVENT_TYPE";
  // The transport supplies opaque proof, never an actorId to be trusted.
  if (!isRecord(envelope.identityProof)) return "MISSING_CHANNEL_IDENTITY_PROOF";
  if (typeof envelope.receivedAt !== "string" || Number.isNaN(Date.parse(envelope.receivedAt))) return "INVALID_RECEIVED_AT";
  if (FREE_FORM_TYPES.has(envelope.eventType)) {
    if (typeof envelope.content !== "string" || envelope.content.length === 0 || envelope.content.length > 12000) return "INVALID_FREE_FORM_CONTENT";
    return null;
  }
  if (STRUCTURED_TYPES.has(envelope.eventType)) {
    if (!isRecord(envelope.payload) || !isRecord(envelope.providerProof) || !/^sha256:[a-f0-9]{64}$/i.test(envelope.payloadHash || "") || envelope.providerProof.payloadHash !== envelope.payloadHash || !["button","list","flow","payment_callback","delivery_callback","media_document"].includes(envelope.eventType)) return "INVALID_STRUCTURED_EVENT";
    if (envelope.eventType === "media_document" && (!validText(envelope.payload.downloadUrl,2048) || !validText(envelope.payload.fileName,180) || !["application/pdf","image/jpeg","image/png"].includes(envelope.payload.contentType))) return "INVALID_MEDIA_DOCUMENT";
    return null;
  }
  return "UNSUPPORTED_EVENT_TYPE";
}

function resultCode(result) {
  if (result.outcome === "proposal_ready") return "PROPOSAL_READY";
  if (result.outcome === "clarification_required") return result.code ?? "CLARIFICATION_REQUIRED";
  return "EVENT_PROCESSED";
}

export function createCore({
  interpreter,
  identityVerifier,
  protocolVerifier,
  inboundEvents,
  artifactSealer,
  replyComposer,
  responseIdFactory,
  audit,
  clock,
  requestIntakeCoordinator,
  approvalService,
  consentService,
  nsfasCaseService,
  nsfasMediaConfirmationService,
  mediaIntakeService,
  governmentPortalHandoffService,
  governmentCaseRecordService,
  capabilityRegistry = null
}) {
  if (!interpreter || typeof interpreter.interpret !== "function") throw new TypeError("interpreter.interpret is required");
  if (!identityVerifier || typeof identityVerifier.verify !== "function") throw new TypeError("identityVerifier.verify is required");
  if (!protocolVerifier || typeof protocolVerifier.verify !== "function") throw new TypeError("protocolVerifier.verify is required");
  if (!inboundEvents || typeof inboundEvents.claim !== "function" ||
      typeof inboundEvents.getByProviderEvent !== "function" ||
      typeof inboundEvents.claimProcessing !== "function" ||
      typeof inboundEvents.persistInterpretation !== "function" ||
      typeof inboundEvents.enqueueResponses !== "function" ||
      typeof inboundEvents.completeWithoutReply !== "function" ||
      typeof inboundEvents.markCompleted !== "function") throw new TypeError("Complete inbound event repository port is required");
  if (!artifactSealer || typeof artifactSealer.seal !== "function" ||
      typeof artifactSealer.open !== "function") throw new TypeError("artifactSealer seal/open are required");
  if (!replyComposer || typeof replyComposer.compose !== "function") throw new TypeError("replyComposer.compose is required");
  if (!responseIdFactory || typeof responseIdFactory.create !== "function") throw new TypeError("responseIdFactory.create is required");
  if (!audit || typeof audit.record !== "function") throw new TypeError("audit.record is required");
  if (!clock || typeof clock.now !== "function") throw new TypeError("clock.now is required");
  if (!requestIntakeCoordinator || typeof requestIntakeCoordinator.coordinate !== "function" || typeof requestIntakeCoordinator.contextFor !== "function" || typeof requestIntakeCoordinator.recordContext !== "function") throw new TypeError("requestIntakeCoordinator context, record and coordinate ports are required");

  async function queueReplies({ eventId, identity, result, repliesOverride = null }) {
    const replies = repliesOverride ?? await replyComposer.compose({
      actorId: identity.actorId,
      identityId: identity.identityId,
      channel: identity.channel,
      result
    });
    const validReply = reply => typeof reply === "string"
      ? reply.trim().length > 0 && reply.length <= 12000
      : isRecord(reply) && typeof reply.body === "string" && reply.body.trim().length > 0 &&
        reply.body.length <= 12000 && Array.isArray(reply.buttons) && reply.buttons.length >= 1 &&
        reply.buttons.length <= 3 && reply.buttons.every(button => isRecord(button) &&
          button.type === "reply" && validText(button.buttonId,256) &&
          validText(button.buttonText,25));
    if (!Array.isArray(replies) || replies.length > 20 || replies.some(reply => !validReply(reply))) {
      throw new Error("Reply composer returned an invalid response set");
    }
    if (replies.length === 0) {
      const completed = await inboundEvents.markCompleted({
        eventId,
        outcomeCode: resultCode(result),
        completedAt: clock.now()
      });
      if (!completed) throw new Error("Inbound event could not be completed");
      return 0;
    }

    const responses = [];
    for (let index = 0; index < replies.length; index += 1) {
      const messageId = responseIdFactory.create({ eventId, responseIndex: index });
      if (!validText(messageId)) throw new Error("Response ID factory returned an invalid ID");
      const reply = replies[index];
      const payload = typeof reply === "string" ? { body: reply } : { body: reply.body, buttons: reply.buttons };
      const sealed = await artifactSealer.seal(payload, {ownerId:identity.identityId,eventId,messageId,purpose:"outbound_reply"});
      if (!validSealed(sealed)) throw new Error("Reply encryption failed");
      responses.push({
        messageId,
        idempotencyKey: `${eventId}:response:${index}`,
        payloadCiphertext: sealed.ciphertext,
        payloadHash: sealed.hash
      });
    }

    const queued = await inboundEvents.enqueueResponses({
      eventId,
      channel: identity.channel,
      recipientIdentityId: identity.identityId,
      responses,
      createdAt: clock.now()
    });
    if (queued !== true) throw new Error("Outbound replies could not be durably queued");
    // This succeeds only when every outbox row already has verified SENT state.
    // A false result is expected while any reply remains READY or UNKNOWN.
    await inboundEvents.markCompleted({
      eventId,
      outcomeCode: resultCode(result),
      completedAt: clock.now()
    });
    return responses.length;
  }

  async function persistStructuredReply({eventId,workerId,fencingToken,identity,task=null,outcome,replies,sideEffects=false}) {
    const result={outcome,replyOverride:replies};
    let sealed;
    try{sealed=await artifactSealer.seal(result,{ownerId:identity.identityId,eventId,purpose:"interpretation_result"});}catch{return reject("INTERPRETATION_PERSISTENCE_UNAVAILABLE");}
    if(!validSealed(sealed))return reject("INTERPRETATION_PERSISTENCE_INVALID");
    let persisted=false;
    try{persisted=await inboundEvents.persistInterpretation({eventId,workerId,fencingToken,taskId:task?.taskId??null,threadId:task?.threadId??null,resultCiphertext:sealed.ciphertext,resultHash:sealed.hash});}catch{}
    if(!persisted)return reject("INBOUND_LEASE_LOST");
    try{
      const queued=await queueReplies({eventId,identity,result,repliesOverride:replies});
      return Object.freeze({outcome,replyQueued:queued>0,sideEffects});
    }catch{return reject("OUTBOUND_QUEUE_UNAVAILABLE");}
  }

  async function resumePending({ stored, identity }) {
    if (!(stored.result_ciphertext instanceof Uint8Array) || !validText(stored.result_hash, 256)) {
      return reject("PERSISTED_INTERPRETATION_UNAVAILABLE");
    }
    let result;
    try {
      result = await artifactSealer.open({
        ciphertext: stored.result_ciphertext,
        hash: stored.result_hash
      }, {ownerId:identity.identityId,eventId:stored.event_id,purpose:"interpretation_result"});
    } catch {
      return reject("PERSISTED_INTERPRETATION_UNAVAILABLE");
    }
    if (!isRecord(result) || !validText(result.outcome, 80)) {
      return reject("PERSISTED_INTERPRETATION_INVALID");
    }
    try {
      const queued = await queueReplies({ eventId: stored.event_id, identity, result, repliesOverride: Array.isArray(result.replyOverride) ? result.replyOverride : null });
      return Object.freeze({
        outcome: result.outcome,
        replyQueued: queued > 0,
        duplicate: true,
        sideEffects: false
      });
    } catch {
      return reject("OUTBOUND_QUEUE_UNAVAILABLE");
    }
  }

  return Object.freeze({
    async handle(envelope) {
      const invalid = validateEnvelope(envelope);
      if (invalid) return reject(invalid);

      let identity;
      try {
        identity = await identityVerifier.verify(envelope);
      } catch {
        return reject("CHANNEL_IDENTITY_VERIFICATION_FAILED");
      }
      if (!validVerifiedIdentity(identity)) return reject("CHANNEL_IDENTITY_UNVERIFIED");

      let claim;
      try {
        claim = await inboundEvents.claim({
          eventId: envelope.eventId,
          channel: identity.channel,
          providerEventId: envelope.providerEventId,
          actorId: identity.actorId,
          identityId: identity.identityId,
          eventType: envelope.eventType,
          receivedAt: envelope.receivedAt,
          payloadHash: envelope.payloadHash ?? null
        });
      } catch {
        return reject("INBOUND_PERSISTENCE_UNAVAILABLE");
      }
      if (claim?.outcome === "rejected") return reject(claim.code ?? "INVALID_INBOUND_EVENT");

      let stored;
      if (claim?.outcome === "duplicate") {
        try {
          stored = await inboundEvents.getByProviderEvent({
            channel: identity.channel,
            providerEventId: envelope.providerEventId
          });
        } catch {
          return reject("INBOUND_PERSISTENCE_UNAVAILABLE");
        }
        if (!stored || stored.actor_id !== identity.actorId || stored.identity_id !== identity.identityId) {
          return reject("INBOUND_EVENT_OWNERSHIP_MISMATCH");
        }
        if ((stored.payload_hash ?? null) !== (envelope.payloadHash ?? null)) {
          return reject("INBOUND_EVENT_PAYLOAD_MISMATCH");
        }
        if (stored.status === "COMPLETED") {
          return Object.freeze({ outcome: "already_completed", duplicate: true, sideEffects: false });
        }
        if (stored.status === "RESPONSE_PENDING") return resumePending({ stored, identity });
        if (stored.status === "UNKNOWN" || stored.status === "FAILED") {
          return reject("INBOUND_EVENT_REQUIRES_RECONCILIATION");
        }
      } else if (claim?.outcome !== "claimed") {
        return reject("INBOUND_CLAIM_OUTCOME_INVALID");
      }

      const eventId = stored?.event_id ?? envelope.eventId;
      let lease;
      try {
        const processingNow = clock.now();
        lease = await inboundEvents.claimProcessing({
          eventId,
          workerId: `ingress:${envelope.eventId}`,
          now: processingNow,
          leaseExpiresAt: new Date(Date.parse(processingNow) + 30000).toISOString()
        });
      } catch {
        return reject("INBOUND_PERSISTENCE_UNAVAILABLE");
      }
      if (!lease) return Object.freeze({ outcome: "in_progress", sideEffects: false });
      const workerId = lease.processing_owner;
      const fencingToken = lease.fencing_token;

      try {
        await audit.record({
          kind: "INGRESS_ACCEPTED",
          eventId,
          actorId: identity.actorId,
          identityId: identity.identityId,
          eventType: envelope.eventType
        });
      } catch {
        return reject("AUDIT_UNAVAILABLE");
      }

      if (FREE_FORM_TYPES.has(envelope.eventType)) {
        let result;
        let proposal;
        try {
          const requestContext = await requestIntakeCoordinator.contextFor(identity.actorId);
          // Search the declarative destination index to retrieve relevant rule-book
          // data. This is catalogue lookup only; the single AI gate still makes
          // the natural-language interpretation and Core validates its result.
          const destinationMatches = capabilityRegistry?.searchDestinations?.(envelope.content,{limit:50}) ?? [];
          const activeTaskDestinations = requestContext
            .map(task => capabilityRegistry?.resolveDestination?.(task.destinationRef))
            .filter(Boolean);
          const destinationByRef = new Map([...destinationMatches,...activeTaskDestinations].map(destination => [destination.ref,destination]));
          const registeredDestinations = [...destinationByRef.values()];
          const relevantDomainRefs = new Set(registeredDestinations.map(destination => destination.domainRef).filter(Boolean));
          const ruleBookInstructions = capabilityRegistry?.listDomainPacks?.()
            .filter(pack => relevantDomainRefs.has(pack.id))
            .flatMap(pack => (pack.interpretationInstructions ?? []).map(instruction => pack.id + ": " + instruction)) ?? [];
          proposal = await interpreter.interpret({
            requestContext,
            registeredDestinations,
            ruleBookInstructions,
            actorId: identity.actorId,
            identityId: identity.identityId,
            channel: identity.channel,
            modality: envelope.eventType,
            content: envelope.content
          });
          if (!isRecord(proposal) || typeof proposal.summary !== "string" ||
              typeof proposal.confidence !== "number" || !Number.isFinite(proposal.confidence)) {
            proposal = null;
            result = { outcome: "clarification_required", code: "INTERPRETATION_INVALID", sideEffects: false };
          } else {
            const selectedDestination = proposal.destinationRef
              ? capabilityRegistry?.resolveDestination?.(proposal.destinationRef) ?? null
              : null;
            if (proposal.destinationRef && !selectedDestination) {
              proposal = {...proposal,clarificationRequired:true,confidence:0,clarificationQuestion:"Which service or organisation do you mean?"};
            } else if (selectedDestination) {
              proposal = {...proposal,domainRef:selectedDestination.capabilityRef,destinationRef:selectedDestination.ref};
            } else {
              // AI cannot choose a capability directly. Only an exact registered
              // destination may select its capability; follow-ups recover the
              // already validated mapping from the encrypted task context.
              proposal = {...proposal,domainRef:null};
            }
            const profileDraft = proposal.professionalProfile == null
              ? null : validateProfessionalProfileProposal(proposal.professionalProfile);
            if (profileDraft && !profileDraft.valid) {
              proposal = null;
              result = { outcome: "clarification_required", code: profileDraft.code, sideEffects: false };
            } else {
              const needsProfileDetail = profileDraft?.nextQuestion != null;
              result = {
                outcome: proposal.confidence >= 0.75 && proposal.clarificationRequired !== true && !needsProfileDetail
                  ? "proposal_ready" : "clarification_required",
                proposal: {
                  summary: proposal.summary,
                  ...(proposal.domainRef && typeof requestIntakeCoordinator.isRegisteredDomainRef === "function" && requestIntakeCoordinator.isRegisteredDomainRef(proposal.domainRef) ? { domainRef: proposal.domainRef } : {}),
                  ...(proposal.destinationRef ? { destinationRef: proposal.destinationRef } : {}),
                  clarificationQuestion: typeof proposal.clarificationQuestion === "string" ? proposal.clarificationQuestion : null,
                  entities: Array.isArray(proposal.entities) ? proposal.entities : [],
                  clarificationRequired: proposal.clarificationRequired === true,
                  ...(profileDraft ? { professionalProfile: profileDraft.value, profileQuestion: profileDraft.nextQuestion } : {})
                },
                sideEffects: false
              };
            }
          }
        } catch {
          result = { outcome: "clarification_required", code: "INTERPRETATION_UNAVAILABLE", sideEffects: false };
        }

        let directReplies = null;
        let intake;
        try {
          intake = await requestIntakeCoordinator.coordinate({
            actorId: identity.actorId,
            eventId,
            outcome: result.outcome,
            requestDisposition: proposal?.requestDisposition ?? "ambiguous",
            taskId: proposal?.taskId ?? null,
            pauseTaskId: proposal?.pauseTaskId ?? null
          });
        } catch {
          return reject("REQUEST_TASK_UNAVAILABLE");
        }
        if (intake?.outcome === "clarification_required" && intake.taskId == null && intake.threadId == null) {
          result = { ...result, outcome: "clarification_required", code: intake.code ?? "REQUEST_CONTINUATION_AMBIGUOUS" };
        } else if (intake?.outcome !== "recorded" || !validText(intake.taskId) || !validText(intake.threadId)) {
          return reject(intake?.code ?? "REQUEST_TASK_UNAVAILABLE");
        } else {
          if (intake.taskStatus === "NEEDS_INPUT" && result.outcome !== "clarification_required") {
            result = { ...result, outcome: "clarification_required", code: "REQUEST_CONTINUATION_AMBIGUOUS" };
          }
          result = { ...result, taskId: intake.taskId, threadId: intake.threadId };

          let contextSaved;
          try {
            contextSaved = await requestIntakeCoordinator.recordContext({
              actorId: identity.actorId,
              taskId: intake.taskId,
              eventId,
              proposal
            });
          } catch {
            return reject("REQUEST_CONTEXT_PERSISTENCE_UNAVAILABLE");
          }
          if (contextSaved !== true) return reject("REQUEST_CONTEXT_PERSISTENCE_UNAVAILABLE");
          if (typeof requestIntakeCoordinator.contextForTask === "function") {
            let persistedTaskContext;
            try { persistedTaskContext = await requestIntakeCoordinator.contextForTask(identity.actorId,intake.taskId); }
            catch { return reject("REQUEST_CONTEXT_PERSISTENCE_UNAVAILABLE"); }
            if (!proposal?.domainRef && persistedTaskContext?.domainRef) {
              proposal = {...proposal,domainRef:persistedTaskContext.domainRef,destinationRef:persistedTaskContext.destinationRef??proposal.destinationRef};
              result = {...result,proposal:{...result.proposal,domainRef:proposal.domainRef,destinationRef:proposal.destinationRef}};
            }
          }
          if (proposal?.domainRef === "government.service-assistance") {
            let governmentTask;
            try {
              governmentTask = typeof requestIntakeCoordinator.contextForTask === "function"
                ? await requestIntakeCoordinator.contextForTask(identity.actorId,intake.taskId)
                : null;
            } catch { return reject("REQUEST_CONTEXT_PERSISTENCE_UNAVAILABLE"); }
            const entities = governmentTask?.domainRef === "government.service-assistance" ? governmentTask.entities ?? [] : [];
            const entityValue = type => entities.find(item => item?.type === type && typeof item.value === "string")?.value?.trim();
            const operation = entityValue("government_operation");
            const portalRef = entityValue("government_portal_ref");
            const returned = ["yes","true","returned","back"].includes((entityValue("government_portal_returned") ?? "").toLowerCase());
            const reportedStatus = (entityValue("government_reported_status") ?? "").toUpperCase().replace(/[ -]+/g,"_");
            if (result.outcome === "proposal_ready" && returned && portalRef && governmentTask?.status === "PREPARING" && governmentPortalHandoffService && consentService) {
              let grant = null, recorded = null;
              try {
                grant = await consentService.activeGrantForTask({actorId:identity.actorId,taskId:intake.taskId,identityId:identity.identityId,scope:GOVERNMENT_HANDOFF_SCOPE,purposeHash:GOVERNMENT_HANDOFF_PURPOSE_HASH});
                if (grant?.consentId) recorded = await governmentPortalHandoffService.recordReturn({
                  actorId:identity.actorId,identityId:identity.identityId,taskId:intake.taskId,
                  taskVersion:governmentTask.version,portalRef,eventId,
                  consentAuthorization:{scope:GOVERNMENT_HANDOFF_SCOPE,taskId:intake.taskId,identityId:identity.identityId,consentId:grant.consentId,purposeHash:GOVERNMENT_HANDOFF_PURPOSE_HASH}
                });
              } catch { recorded = null; }
              directReplies = recorded?.outcome === "return_recorded"
                ? ["Welcome back. I've reconnected you to the same government request. Your return is recorded as your report only; I have not confirmed that anything was submitted or accepted. What did the official website show?"]
                : ["I couldn't safely reconnect that website visit to your saved government request. Nothing has been marked as submitted or accepted. Please continue from your existing request and tell me what happened."];
            } else if (result.outcome === "proposal_ready" && GOVERNMENT_REPORT_STATUSES.has(reportedStatus) && consentService && typeof consentService.request === "function") {
              let reportRequest;
              const reportPurposeHash = await governmentReportPurposeHash({taskId:governmentTask.taskId,taskVersion:governmentTask.version,identityId:identity.identityId,entities});
              try {
                reportRequest = reportPurposeHash ? await consentService.request({actorId:identity.actorId,identityId:identity.identityId,taskId:intake.taskId,scope:GOVERNMENT_CASE_REPORT_SCOPE,purposeHash:reportPurposeHash,eventId}) : null;
              } catch { reportRequest = null; }
              directReplies = reportRequest?.outcome === "pending" ? [{
                body:"May I save this update in your private government case as information you reported? It will not be treated as confirmed by the department.",
                buttons:[
                  {type:"reply",buttonId:"consent:grant:"+reportRequest.requestId,buttonText:"Allow"},
                  {type:"reply",buttonId:"consent:deny:"+reportRequest.requestId,buttonText:"No"}
                ]
              }] : ["I couldn't ask permission to save this update just now. Nothing has been added to your government case."];
            } else if (result.outcome === "proposal_ready" && operation === "open-official-portal" && portalRef) {
              if (!consentService || typeof consentService.request !== "function") {
                directReplies = ["I couldn't ask for permission to open the official website just now. Nothing has been opened or submitted. Please try again."];
              } else {
                let handoffRequest;
                try {
                  handoffRequest = await consentService.request({actorId:identity.actorId,identityId:identity.identityId,taskId:intake.taskId,scope:GOVERNMENT_HANDOFF_SCOPE,purposeHash:GOVERNMENT_HANDOFF_PURPOSE_HASH,eventId});
                } catch { handoffRequest = null; }
                directReplies = handoffRequest?.outcome === "pending" ? [{
                  body:"May I open the official government website for this request and give you a secure link to continue there? You will enter any password or one-time code directly on that official website. I will not submit anything or make a payment.",
                  buttons:[
                    {type:"reply",buttonId:"consent:grant:"+handoffRequest.requestId,buttonText:"Allow"},
                    {type:"reply",buttonId:"consent:deny:"+handoffRequest.requestId,buttonText:"No"}
                  ]
                }] : ["I couldn't request permission to open the official website just now. Nothing has been opened or submitted. Please try again."];
              }
            } else if (result.outcome === "proposal_ready") {
              const service = capabilityRegistry?.resolveDestination?.(governmentTask?.destinationRef ?? entityValue("government_service_ref")) ?? null;
              directReplies = service
                ? [`This service is handled by ${service.authority}. I can help you prepare it and guide you to the official route. Nothing has been opened or submitted.`]
                : ["I understand that you need help with a government service. Which official service or website should we continue with? Nothing has been opened or submitted."];
            }
          }
          if (proposal?.domainRef === "nsfas.student-funding-support") {
            let activeTask;
            try {
              activeTask = typeof requestIntakeCoordinator.contextForTask === "function"
                ? await requestIntakeCoordinator.contextForTask(identity.actorId,intake.taskId)
                : (await requestIntakeCoordinator.contextFor(identity.actorId)).find(task => task.taskId === intake.taskId);
            } catch { return reject("REQUEST_CONTEXT_PERSISTENCE_UNAVAILABLE"); }
            if (activeTask?.domainRef !== "nsfas.student-funding-support") activeTask = null;
            const activeEntities = activeTask?.entities ?? [];
            if (result.proposal) result = {...result,proposal:{...result.proposal,entities:activeEntities}};
            const details = nsfasDetails(activeEntities);
            const studentStatement = activeEntities.find(item => item?.type === "nsfas_student_statement")?.value;
            const requestedOutcome = activeEntities.find(item => item?.type === "nsfas_requested_outcome")?.value;
            if (details && proposal.confidence >= 0.75) {
              if (!consentService || typeof consentService.activeGrantForTask !== "function") {
                directReplies = ["I couldn't verify your permission just now. Nothing has been saved or submitted. Please try again."];
              } else {
                let caseGrant = null;
                let appealGrant = null;
                try {
                  caseGrant = await consentService.activeGrantForTask({actorId:identity.actorId,taskId:intake.taskId,scope:NSFAS_SCOPE,purposeHash:NSFAS_PURPOSE_HASH});
                  if (details.portalStatus === "REJECTED") {
                    appealGrant = await consentService.activeGrantForTask({actorId:identity.actorId,taskId:intake.taskId,scope:NSFAS_APPEAL_SCOPE,purposeHash:NSFAS_APPEAL_PURPOSE_HASH});
                  }
                } catch {
                  directReplies = ["I couldn't verify your permission just now. Nothing has been saved or submitted. Please try again."];
                }
                if (!directReplies && caseGrant && nsfasCaseService &&
                    typeof nsfasCaseService.getCase === "function" &&
                    typeof nsfasCaseService.saveCase === "function") {
                  const caseId = "nsfas:" + intake.taskId;
                  let currentCase;
                  try {
                    currentCase = await nsfasCaseService.getCase({actorId:identity.actorId,caseId,taskId:intake.taskId,consentId:caseGrant.consentId,purposeHash:caseGrant.purposeHash});
                  } catch {
                    directReplies = ["I couldn't safely check your saved NSFAS case. Nothing has been changed. Please try again."];
                  }
                  if (!directReplies) {
                    const currentRecord = currentCase?.ok === true ? currentCase.record : null;
                    const missing = currentCase?.ok !== true && currentCase?.code !== "WORK_RECORD_NOT_FOUND";
                    if (missing) {
                      directReplies = ["I couldn't safely check your saved NSFAS case. Nothing has been changed. Please try again."];
                    } else {
                      const fields = ["academicYear","studentCategory","portalStatus","reason","noticeDate","outcomeReceivedAt","appealButtonVisible","appealGround"];
                      const unchanged = currentRecord && fields.every(field => currentRecord[field] === details[field]);
                      if (!unchanged) {
                        let savedCase;
                        try {
                          savedCase = await nsfasCaseService.saveCase({
                            actorId:identity.actorId,eventId,taskId:intake.taskId,caseId,
                            expectedVersion:currentCase?.ok === true ? currentCase.version : 0,
                            ...details,ownerConfirmed:true,consentId:caseGrant.consentId,purposeHash:caseGrant.purposeHash
                          });
                        } catch {
                          savedCase = null;
                        }
                        if (!savedCase?.ok) {
                          directReplies = ["I couldn't safely update your NSFAS case. Your existing details have been left unchanged. Please try again."];
                        }
                      }
                    }
                  }
                }
                if (!directReplies && appealGrant) {
                  let existingRecords = null;
                  try { existingRecords = await nsfasCaseService?.listCases?.({actorId:identity.actorId}); } catch {}
                  const existingDraft = existingRecords?.ok === true ? existingRecords.records.find(item => item.recordType === "nsfas-appeal-draft" && item.recordId === "nsfas-appeal:" + intake.taskId) : null;
                  const existingSubmission = existingRecords?.ok === true ? existingRecords.records.find(item => item.recordType === "nsfas-submission" && item.record?.caseRef === "nsfas:" + intake.taskId) : null;
                  const entityValue = type => activeEntities.find(item => item?.type === type)?.value;
                  const submissionStatus = entityValue("nsfas_submission_status")?.trim().toUpperCase();
                  const trackingRequested = entityValue("nsfas_tracking_request")?.trim().toUpperCase() === "YES";
                  const evidenceSource = entityValue("nsfas_evidence_source")?.trim().toUpperCase();
                  const externalEvidenceTypes = [...new Set(activeEntities.filter(item=>item?.type==="nsfas_evidence_type"&&typeof item.value==="string").map(item=>item.value.trim()).filter(Boolean))];
                  const externalEvidenceDescription = entityValue("nsfas_evidence_description")?.trim() || "Student reports uploading this document directly to myNSFAS.";
                  if (existingDraft && evidenceSource === "MYNSFAS" && externalEvidenceTypes.length===0) {
                    directReplies = ["Which supporting documents did you upload directly on myNSFAS? Tell me their names so I can update the correct items in your checklist."];
                  } else if (existingDraft && evidenceSource === "MYNSFAS" && externalEvidenceTypes.length && typeof nsfasCaseService?.recordStudentReportedEvidence === "function") {
                    const evidenceCheck = await nsfasCaseService.checkEvidence({actorId:identity.actorId,caseId:"nsfas:"+intake.taskId,appealGround:existingDraft.record.appealGround});
                    const stillMissing = evidenceCheck?.ok===true && Array.isArray(evidenceCheck.missingEvidence) ? evidenceCheck.missingEvidence : [];
                    const alreadyReportedTypes = new Set(existingRecords.records
                      .filter(item=>item.recordType==="nsfas-evidence"&&item.record?.caseRef==="nsfas:"+intake.taskId&&item.record?.source==="MYNSFAS_STUDENT_REPORTED")
                      .map(item=>item.record.evidenceType));
                    const typesToRecord = externalEvidenceTypes.filter(type=>!alreadyReportedTypes.has(type));
                    if (!externalEvidenceTypes.every(type=>stillMissing.includes(type)||alreadyReportedTypes.has(type))) {
                      directReplies = ["I couldn't match every document you named to an item still missing from this appeal. I haven't changed your checklist. Please tell me which of the outstanding documents you uploaded."];
                    } else if (typesToRecord.length===0) {
                      directReplies = ["I already have your report of those myNSFAS uploads in this case. They remain marked as not independently verified. Your saved checklist has not been changed."];
                    } else {
                      const recordedTypes=[];
                      let failedType=null;
                      for (const [index,evidenceType] of typesToRecord.entries()) {
                        const recorded = await nsfasCaseService.recordStudentReportedEvidence({actorId:identity.actorId,eventId,taskId:intake.taskId,caseId:"nsfas:"+intake.taskId,evidenceId:"nsfas-evidence-external:"+eventId+":"+index,evidenceType,description:externalEvidenceDescription,source:"MYNSFAS_STUDENT_REPORTED",ownerConfirmed:true,consentId:appealGrant.consentId,purposeHash:appealGrant.purposeHash});
                        if (!recorded?.ok) { failedType=evidenceType; break; }
                        recordedTypes.push(evidenceType);
                      }
                      const refreshed = recordedTypes.length ? await nsfasCaseService.refreshAppealDraftEvidence({actorId:identity.actorId,eventId,taskId:intake.taskId,caseId:"nsfas:"+intake.taskId,draftId:existingDraft.recordId,consentId:appealGrant.consentId,purposeHash:appealGrant.purposeHash}) : null;
                      if (failedType) directReplies = ["I recorded "+recordedTypes.length+" of the documents you reported, but couldn't record "+failedType.replaceAll("_"," ")+". The saved checklist has been refreshed where possible. These reports are not independently verified."];
                      else directReplies = refreshed?.ok
                        ? ["I have recorded your report that you uploaded "+recordedTypes.map(type=>type.replaceAll("_"," ")).join(", ")+" directly on myNSFAS. These reports have not been independently verified. Your checklist now shows: "+(refreshed.missingEvidence?.length?nsfasEvidenceLabels(refreshed.missingEvidence).join("; ")+" still needed.":"all listed evidence received; please review the appeal before submitting.")]
                        : ["I have recorded your report of the myNSFAS uploads, but could not refresh the checklist yet. The reports remain marked as unverified."];
                    }
                  } else if (existingDraft && submissionStatus === "SUBMITTED" && !existingSubmission) {
                    const submittedAt = entityValue("nsfas_submission_date");
                    const channel = entityValue("nsfas_submission_channel");
                    const receiptReference = entityValue("nsfas_receipt_reference");
                    if (!submittedAt) directReplies = ["What date did you submit the appeal?"];
                    else if (!channel) directReplies = ["Where did you submit it, for example through myNSFAS or another channel?"];
                    else if (!receiptReference) directReplies = ["What receipt number or reference did NSFAS give you?"];
                    else if (typeof nsfasCaseService?.recordSubmission === "function") {
                      const recorded = await nsfasCaseService.recordSubmission({actorId:identity.actorId,eventId,taskId:intake.taskId,caseId:"nsfas:"+intake.taskId,draftId:"nsfas-appeal:"+intake.taskId,submissionId:"nsfas-submission:"+intake.taskId,submittedAt,channel,receiptReference,ownerConfirmed:true,consentId:appealGrant.consentId,purposeHash:appealGrant.purposeHash});
                      directReplies = recorded?.ok ? ["I have recorded the submission details and receipt you provided against your existing NSFAS case. This is your report, not independent confirmation from NSFAS. Keep the original receipt safe."] : ["I couldn't safely record that submission receipt. Your existing case and draft remain unchanged. Please check the date and receipt details and try again."];
                    } else directReplies = ["I can't record the submission receipt safely just now. Your existing case and draft remain unchanged."];
                  } else if (existingSubmission && trackingRequested) {
                    const decision = nsfasDecision(entityValue("nsfas_outcome_decision"));
                    const decisionDate = entityValue("nsfas_outcome_date");
                    const reference = entityValue("nsfas_outcome_reference");
                    const priorOutcome = existingRecords.records.find(item => item.recordType === "nsfas-outcome" && item.record?.submissionRef === existingSubmission.recordId && item.record?.decisionDate === decisionDate);
                    const reportedOutcomes = existingRecords.records.filter(item => item.recordType === "nsfas-outcome" && item.record?.submissionRef === existingSubmission.recordId).sort((a,b)=>String(b.record?.recordedAt??"").localeCompare(String(a.record?.recordedAt??"")));
                    const latestOutcome = reportedOutcomes[0]?.record;
                    const decisionLabels = {APPROVED:"approved",DECLINED:"declined",MORE_INFORMATION_REQUIRED:"more information required",PENDING:"pending",UNKNOWN:"unclear"};
                    if (!entityValue("nsfas_outcome_decision") && latestOutcome) directReplies = ["The latest NSFAS update saved in your case is: "+(decisionLabels[latestOutcome.decision]??"an update")+", dated "+latestOutcome.decisionDate+", reference "+latestOutcome.reference+". This is information you reported; it has not been independently verified. Has NSFAS sent you a newer update?"];
                    else if (priorOutcome && decision && reference && priorOutcome.record?.decision === decision && priorOutcome.record?.reference === reference && priorOutcome.record?.decisionDate === decisionDate) directReplies = ["That NSFAS update is already recorded in your case as information you reported. It has not been independently verified. Keep the official message for your records."];
                    else if (priorOutcome && decision && reference) directReplies = ["I already have a different NSFAS update recorded for that date. I haven't overwritten it. Please check the date, decision and reference on the official NSFAS message, then tell me which detail needs correcting."];
                    else if (!decision) directReplies = ["What outcome does your NSFAS message show: approved, declined, more information required, or still pending?"];
                    else if (!decisionDate) directReplies = ["What date did NSFAS issue that update?"];
                    else if (!reference) directReplies = ["What reference number appears on the NSFAS update?"];
                    else if (typeof nsfasCaseService?.recordOutcome === "function") {
                      const recorded = await nsfasCaseService.recordOutcome({actorId:identity.actorId,eventId,taskId:intake.taskId,caseId:"nsfas:"+intake.taskId,submissionId:existingSubmission.recordId,outcomeId:"nsfas-outcome:"+intake.taskId+":"+Date.parse(decisionDate),decision,decisionDate,reference,ownerConfirmed:true,consentId:appealGrant.consentId,purposeHash:appealGrant.purposeHash});
                      directReplies = recorded?.ok ? ["I have added the NSFAS update to your case as information you reported. It has not been independently verified. Keep the official message for your records."] : ["I couldn't safely add that NSFAS update. Your existing case and receipt remain unchanged."];
                    } else directReplies = ["I can't record the NSFAS update safely just now. Your existing case remains unchanged."];
                  } else if (existingSubmission) {
                    const submittedAt = entityValue("nsfas_submission_date");
                    const channel = entityValue("nsfas_submission_channel");
                    const receiptReference = entityValue("nsfas_receipt_reference");
                    const savedReceipt = existingSubmission.record;
                    const hasReceiptDetails = !!(submittedAt && channel && receiptReference);
                    const matchesSavedReceipt = hasReceiptDetails && savedReceipt?.submittedAt === submittedAt && savedReceipt?.channel === channel.trim() && savedReceipt?.receiptReference === receiptReference.trim();
                    directReplies = hasReceiptDetails && !matchesSavedReceipt
                      ? ["I already have a different submission receipt saved for this case. I haven't replaced it. Please check the date, submission channel and receipt number on your official receipt, then tell me which detail needs correcting."]
                      : ["Your submission receipt is saved in your NSFAS case as information you provided. It is not independently verified. If NSFAS has sent you an update, tell me and I can add it to the same case."];
                  } else if (existingDraft) {
                    let draftState = existingDraft.record;
                    if (typeof nsfasCaseService?.refreshAppealDraftEvidence === "function") {
                      try {
                        const refreshed = await nsfasCaseService.refreshAppealDraftEvidence({actorId:identity.actorId,eventId,taskId:intake.taskId,caseId:"nsfas:"+intake.taskId,draftId:existingDraft.recordId,consentId:appealGrant.consentId,purposeHash:appealGrant.purposeHash});
                        if (refreshed?.ok) draftState = {...draftState,status:refreshed.status,missingEvidence:refreshed.missingEvidence,evidenceComplete:refreshed.evidenceComplete};
                      } catch {}
                    }
                    const missing = Array.isArray(draftState?.missingEvidence) ? nsfasEvidenceLabels(draftState.missingEvidence) : [];
                    directReplies = [draftState?.evidenceComplete === true && draftState?.status === "DRAFT_EVIDENCE_REVIEW_REQUIRED"
                      ? "Your appeal draft and supporting-document checklist are saved. Please review every detail, then submit it yourself on myNSFAS at https://my.nsfas.org.za/. I cannot submit it for you. Nothing has been submitted by me."
                      : "Your existing appeal draft is still being prepared. The supporting documents still needed are: "+(missing.length?missing.join("; "):"not yet confirmed")+". Once you have them, review your appeal and submit it yourself on myNSFAS at https://my.nsfas.org.za/. Nothing has been submitted by me."];
                  } else if (typeof studentStatement !== "string" || !studentStatement.trim()) {
                    directReplies = ["In your own words, what happened that makes you believe NSFAS should reconsider its decision?"];
                  } else if (typeof requestedOutcome !== "string" || !requestedOutcome.trim()) {
                    directReplies = ["What would you like NSFAS to do after reviewing your case?"];
                  } else if (nsfasCaseService && typeof nsfasCaseService.saveAppealDraft === "function") {
                    const draft = await nsfasCaseService.saveAppealDraft({
                      actorId:identity.actorId,eventId,taskId:intake.taskId,caseId:"nsfas:"+intake.taskId,
                      draftId:"nsfas-appeal:"+intake.taskId,appealGround:details.appealGround,
                      studentStatement,requestedOutcome,evidenceRefs:[],ownerConfirmed:true,
                      consentId:appealGrant.consentId,purposeHash:appealGrant.purposeHash,consentScope:NSFAS_APPEAL_SCOPE
                    });
                    if (draft?.ok) {
                      const missingEvidence = nsfasEvidenceLabels(draft.missingEvidence);
                      const evidenceNote = missingEvidence.length ? "\n\nTo support this appeal, I still need: "+missingEvidence.join("; ")+".": "\n\nThe supporting documents still need to be checked.";
                      directReplies = ["I've prepared an NSFAS appeal draft from your own words. It is not ready to submit until the supporting documents are gathered and you review it. Nothing has been submitted."+evidenceNote+"\n\nYour statement:\n"+studentStatement.trim()+"\n\nWhat you are asking NSFAS to do:\n"+requestedOutcome.trim()+"\n\nPlease check that every detail is accurate. When ready, submit it yourself on myNSFAS at https://my.nsfas.org.za/."];
                      if(missingEvidence.length){
                        const storageRequest=await consentService.request({actorId:identity.actorId,identityId:identity.identityId,taskId:intake.taskId,scope:NSFAS_APPEAL_SCOPE,purposeHash:NSFAS_MEDIA_STORAGE_PURPOSE_HASH,eventId});
                        if(storageRequest?.outcome==="pending"){
                          directReplies=[{
                            body:directReplies[0]+"\n\nYou can either send the documents here for secure storage, or upload them yourself on myNSFAS and tell me which ones you uploaded. If you choose WhatsApp, I will ask you to confirm each exact file before downloading it. This does not submit your appeal.",
                            buttons:[
                              {type:"reply",buttonId:"consent:grant:"+storageRequest.requestId,buttonText:"Allow document storage"},
                              {type:"reply",buttonId:"consent:deny:"+storageRequest.requestId,buttonText:"Upload on myNSFAS"}
                            ]
                          }];
                        }else{
                          directReplies[0]+="\n\nI couldn't request permission to store documents in this chat just now. You can still upload them directly on myNSFAS at https://my.nsfas.org.za/.";
                        }
                      }
                    } else {
                      directReplies = ["I couldn't safely prepare the draft yet. Nothing was submitted or changed. Please check the details and try again."];
                    }
                  } else {
                    directReplies = ["I couldn't prepare the draft just now. Nothing was submitted or changed. Please try again."];
                  }
                } else if (!directReplies && caseGrant && details.portalStatus === "REJECTED" && proposal.clarificationRequired !== true && result.outcome === "proposal_ready") {
                  const appealRequest = await consentService.request({actorId:identity.actorId,identityId:identity.identityId,taskId:intake.taskId,scope:NSFAS_APPEAL_SCOPE,purposeHash:NSFAS_APPEAL_PURPOSE_HASH,eventId});
                  if (appealRequest.outcome === "pending") {
                    directReplies = [{
                      body:"May I use these details to prepare an appeal draft for you to review? This is separate permission. I will not submit it.",
                      buttons:[
                        {type:"reply",buttonId:"consent:grant:"+appealRequest.requestId,buttonText:"Allow"},
                        {type:"reply",buttonId:"consent:deny:"+appealRequest.requestId,buttonText:"No"}
                      ]
                    }];
                  } else {
                    directReplies = ["Your private case is saved. I couldn't request permission to prepare an appeal draft just now. Nothing has been submitted; please ask me to continue when ready."];
                  }
                } else if (!directReplies && caseGrant) {
                  directReplies = ["Your NSFAS details are saved privately. This is not recorded as a rejected application, so I won't start an appeal. I'll help identify the correct next step first."];
                } else if (!directReplies && proposal.clarificationRequired !== true && result.outcome === "proposal_ready") {
                  const request = await consentService.request({actorId:identity.actorId,identityId:identity.identityId,taskId:intake.taskId,scope:NSFAS_SCOPE,purposeHash:NSFAS_PURPOSE_HASH,eventId});
                  if (request.outcome === "pending") {
                    directReplies = [{
                      body:"May I save these NSFAS details in your private case so I can help prepare the next steps? This does not submit an appeal.",
                      buttons:[
                        {type:"reply",buttonId:"consent:grant:"+request.requestId,buttonText:"Allow"},
                        {type:"reply",buttonId:"consent:deny:"+request.requestId,buttonText:"No"}
                      ]
                    }];
                  } else {
                    directReplies = ["I couldn't ask for permission just now, so I haven't saved anything. Please try again."];
                  }
                }
              }
            } else if (!directReplies && !details && hasAllNsfasFields(activeEntities)) {
              directReplies = ["One of the details isn't clear enough to save safely. Could you check it and tell me the exact wording?"];
            }
          }
        }

        if (directReplies) result = { ...result, replyOverride: directReplies };
        let sealed;
        try { sealed = await artifactSealer.seal(result, {ownerId:identity.identityId,eventId,purpose:"interpretation_result"}); }
        catch { return reject("INTERPRETATION_PERSISTENCE_UNAVAILABLE"); }
        if (!validSealed(sealed)) return reject("INTERPRETATION_PERSISTENCE_INVALID");

        try {
          const persisted = await inboundEvents.persistInterpretation({
            eventId,
            workerId,
            fencingToken,
            taskId: intake.taskId,
            threadId: intake.threadId,
            resultCiphertext: sealed.ciphertext,
            resultHash: sealed.hash
          });
          if (persisted !== true) return reject("INBOUND_LEASE_LOST");
        } catch {
          return reject("INTERPRETATION_PERSISTENCE_UNAVAILABLE");
        }

        try {
          await audit.record({ kind: "INTERPRETATION_PERSISTED", eventId, actorId: identity.actorId });
        } catch {
          return reject("AUDIT_UNAVAILABLE");
        }

        try {
          const queued = await queueReplies({ eventId, identity, result, repliesOverride: directReplies });
          return Object.freeze({
            outcome: result.outcome,
            ...(result.code ? { code: result.code } : {}),
            replyQueued: queued > 0,
            sideEffects: false
          });
        } catch {
          return reject("OUTBOUND_QUEUE_UNAVAILABLE");
        }
      }

      let verified = false;
      let structuredOutcome = null;
      let consentDecision = null;
      let mediaDecision = null;
      try {
        if (envelope.eventType === "media_document") {
          verified = true;
          structuredOutcome = "MEDIA_DOCUMENT_RECEIVED";
        } else if (["button", "list"].includes(envelope.eventType) &&
            typeof envelope.payload.selectionId === "string" &&
            envelope.payload.selectionId.startsWith("media:")) {
          if (nsfasMediaConfirmationService && typeof nsfasMediaConfirmationService.decide === "function") {
            mediaDecision = await nsfasMediaConfirmationService.decide({actorId:identity.actorId,identityId:identity.identityId,selectionId:envelope.payload.selectionId,eventId});
            if (mediaDecision?.outcome === "unavailable") return reject("MEDIA_CONFIRMATION_PERSISTENCE_UNAVAILABLE");
            if (mediaDecision?.outcome === "confirmed" || mediaDecision?.outcome === "declined") {
              verified = true;
              structuredOutcome = mediaDecision.outcome === "confirmed" ? "MEDIA_FILE_CONFIRMED" : "MEDIA_FILE_DECLINED";
            }
          }
        } else if (["button", "list"].includes(envelope.eventType) &&
            typeof envelope.payload.selectionId === "string" &&
            envelope.payload.selectionId.startsWith("consent:")) {
          const match = /^consent:(grant|deny):(.+)$/.exec(envelope.payload.selectionId);
          if (match && consentService && typeof consentService.decide === "function") {
            const decision = await consentService.decide({
              requestId: match[2],
              actorId: identity.actorId,
              identityId: identity.identityId,
              selectionId: match[1] === "grant" ? "consent:grant" : "consent:deny",
              eventId
            });
            consentDecision = decision;
            if (decision?.outcome === "unavailable") return reject("CONSENT_PERSISTENCE_UNAVAILABLE");
            if (decision?.outcome === "granted") {
              verified = true;
              structuredOutcome = "CONSENT_GRANTED";
            } else if (decision?.outcome === "denied") {
              verified = true;
              structuredOutcome = "CONSENT_DENIED";
            }
          }
        } else if (["button", "list"].includes(envelope.eventType) && approvalService) {
          const approvalOutcome = await approvalService.consumeSelection({
            identity,
            payload: envelope.payload,
            eventId
          });
          if (approvalOutcome === "unavailable") return reject("APPROVAL_PERSISTENCE_UNAVAILABLE");
          verified = approvalOutcome === "consumed";
          if (verified) structuredOutcome = "APPROVAL_CONSUMED";
        } else {
          verified = await protocolVerifier.verify(envelope, identity);
          if (verified) structuredOutcome = "STRUCTURED_EVENT_VERIFIED";
        }
      } catch {
        verified = false;
      }
      if (verified !== true) {
        try {
          await inboundEvents.completeWithoutReply({
            eventId, workerId, fencingToken,
            outcomeCode: "STRUCTURED_EVENT_REJECTED",
            completedAt: clock.now()
          });
        } catch {}
        return reject("STRUCTURED_EVENT_UNVERIFIED");
      }

      try {
        await audit.record({ kind: structuredOutcome ?? "STRUCTURED_EVENT_VERIFIED", eventId, actorId: identity.actorId, identityId: identity.identityId });
      } catch {
        return reject("AUDIT_UNAVAILABLE");
      }
      if (envelope.eventType === "media_document") {
        let matchedTask=null;
        let replies=["I can't safely accept this document yet. Nothing was downloaded or saved."];
        let outcome="media_document_not_processed";
        try {
          if (!mediaIntakeService || !nsfasMediaConfirmationService || !consentService || !nsfasCaseService) {
            replies=["I can't store documents sent in this WhatsApp chat yet. Please upload the document directly to your appeal on myNSFAS at https://my.nsfas.org.za/. Nothing was downloaded or saved here."];
          } else {
            const tasks=await requestIntakeCoordinator.contextFor(identity.actorId);
            const candidates=tasks.filter(task=>task.ownerActorId===identity.actorId&&task.domainRef==="nsfas.student-funding-support"&&["UNDERSTANDING","NEEDS_INPUT","PREPARING"].includes(task.status));
            if(candidates.length!==1){
              replies=["I couldn't safely match this document to one open NSFAS appeal. Nothing was downloaded or saved. Please continue in the correct NSFAS appeal and send the document again."];
            }else{
              matchedTask=candidates[0];
              const grant=await consentService.activeGrantForTask({actorId:identity.actorId,taskId:matchedTask.taskId,scope:NSFAS_APPEAL_SCOPE,purposeHash:NSFAS_MEDIA_STORAGE_PURPOSE_HASH});
              if(!grant||grant.actorId!==identity.actorId||grant.scope!==NSFAS_APPEAL_SCOPE||grant.purposeHash!==NSFAS_MEDIA_STORAGE_PURPOSE_HASH||!validText(grant.consentId)){
                replies=["I don't have active permission to store documents for this NSFAS appeal. Nothing was downloaded or saved. Please give permission first, then send the document again."];
              }else{
                const records=await nsfasCaseService.listCases({actorId:identity.actorId});
                const caseId="nsfas:"+matchedTask.taskId,draftId="nsfas-appeal:"+matchedTask.taskId;
                const caseRecord=records?.ok===true?records.records.find(item=>item.recordType==="nsfas-case"&&item.recordId===caseId):null;
                const draftRecord=records?.ok===true?records.records.find(item=>item.recordType==="nsfas-appeal-draft"&&item.recordId===draftId):null;
                if(!caseRecord||!draftRecord||draftRecord.record?.caseRef!==caseId||draftRecord.record?.submissionStatus!=="NOT_SUBMITTED"){
                  replies=["I couldn't find the saved NSFAS case and draft for this request. Nothing was downloaded or saved. Please continue with the existing case first."];
                }else{
                  const evidenceCheck=await nsfasCaseService.checkEvidence({actorId:identity.actorId,caseId,appealGround:draftRecord.record.appealGround});
                  if(evidenceCheck?.ok!==true){
                    replies=["I couldn't verify which supporting document is still missing. Nothing was downloaded or saved. Please try again later."];
                  }else{
                  const missing=Array.isArray(evidenceCheck.missingEvidence)?evidenceCheck.missingEvidence.filter(value=>typeof value==="string"&&value.trim()):[];
                  const selectedEvidenceType=matchedTask.entities?.find(item=>item?.type==="nsfas_evidence_type")?.value?.trim();
                  const evidenceType=missing.length===1?missing[0]:missing.includes(selectedEvidenceType)?selectedEvidenceType:null;
                  if(!evidenceType){
                    replies=[missing.length===0?"Your saved appeal currently has no outstanding document requirement to attach. Nothing was downloaded or saved.":"Your appeal still needs: "+nsfasEvidenceLabels(missing).join("; ")+". Which one does this file contain? Tell me the document name, then send the file again. Nothing was downloaded or saved."];
                  }else{
                    const description=NSFAS_EVIDENCE_LABELS[evidenceType]??"the official document supporting your appeal";
                    const evidenceId="nsfas-evidence:"+matchedTask.taskId+":"+evidenceType;
                    const prepared=await nsfasMediaConfirmationService.prepare({
                      actorId:identity.actorId,identityId:identity.identityId,taskId:matchedTask.taskId,eventId,
                      providerEventId:envelope.providerEventId,downloadUrl:envelope.payload.downloadUrl,fileName:envelope.payload.fileName,contentType:envelope.payload.contentType,
                      consentId:grant.consentId,consentScope:NSFAS_APPEAL_SCOPE,consentPurposeHash:NSFAS_MEDIA_STORAGE_PURPOSE_HASH,
                      nsfasEvidence:{caseId,evidenceId,evidenceType,description,appealGround:draftRecord.record.appealGround,evidenceEventId:envelope.providerEventId}
                    });
                    if(prepared?.outcome==="pending"){
                      outcome="media_document_confirmation_pending";
                      replies=[{body:"I received "+envelope.payload.fileName+". It matches the only document still missing from this NSFAS appeal. I have not downloaded or saved it. Do you want me to download and store this exact file?",buttons:[
                        {type:"reply",buttonId:prepared.allowSelectionId,buttonText:"Confirm file"},
                        {type:"reply",buttonId:prepared.declineSelectionId,buttonText:"Don't save"}
                      ]}];
                    }else{
                      replies=["I couldn't prepare a safe confirmation for this file. Nothing was downloaded or saved. Please send it again later."];
                    }
                  }
                  }
                }
              }
            }
          }
        } catch {
          replies=["I couldn't safely check this document against your NSFAS case. Nothing was downloaded or saved. Please try again later."];
        }
        return persistStructuredReply({eventId,workerId,fencingToken,identity,task:matchedTask,outcome,replies});
      }

      if (mediaDecision?.outcome === "declined" || mediaDecision?.outcome === "confirmed") {
        let outcome=mediaDecision.outcome==="declined"?"nsfas_document_not_saved":"nsfas_document_storage_failed";
        let replies=["I couldn't safely complete this document request. No document was added to your NSFAS case."];
        let sideEffects=false;
        let task=null;
        try{task=await requestIntakeCoordinator.contextForTask(identity.actorId,mediaDecision.taskId);}catch{}
        if(mediaDecision.outcome==="declined"){
          replies=["You chose not to save this file. It was not downloaded, and your NSFAS case and draft remain unchanged."];
        }else{
          const activeTask=task&&task.ownerActorId===identity.actorId&&task.domainRef==="nsfas.student-funding-support"&&["UNDERSTANDING","NEEDS_INPUT","PREPARING"].includes(task.status);
          if(!activeTask||!mediaIntakeService){
            replies=["I couldn't verify that this NSFAS request is still active or that secure storage is ready. This file was not downloaded."];
          }else{
            const metadata=mediaDecision.metadata;
            let evidenceCheck=null;
            try{evidenceCheck=await nsfasCaseService.checkEvidence({actorId:identity.actorId,caseId:metadata.nsfasEvidence.caseId,appealGround:metadata.nsfasEvidence.appealGround});}catch{}
            if(evidenceCheck?.ok!==true||!Array.isArray(evidenceCheck.missingEvidence)||!evidenceCheck.missingEvidence.includes(metadata.nsfasEvidence.evidenceType)){
              replies=["This document is no longer listed as missing from the appeal, or I couldn't verify the requirement again. I did not download it. Your case remains unchanged."];
            }else{
            const ingestInput={actorId:identity.actorId,taskId:mediaDecision.taskId,eventId:mediaDecision.providerEventId,downloadUrl:metadata.downloadUrl,fileName:metadata.fileName,contentType:metadata.contentType,scope:mediaDecision.consentScope,purposeHash:mediaDecision.consentPurposeHash,consentId:mediaDecision.consentId,nsfasEvidence:{...metadata.nsfasEvidence,ownerConfirmed:true}};
            let stored=null;
            try{
              stored=await mediaIntakeService.ingest(ingestInput);
              if(!stored?.ok&&stored?.code==="MEDIA_EVIDENCE_LINK_PENDING")stored=await mediaIntakeService.ingest(ingestInput);
            }catch{stored={ok:false,code:"MEDIA_INTAKE_UNAVAILABLE"};}
            if(stored?.ok){
              sideEffects=true;
              let refreshed=null;
              try{
                refreshed=await nsfasCaseService.refreshAppealDraftEvidence({actorId:identity.actorId,eventId,taskId:mediaDecision.taskId,caseId:metadata.nsfasEvidence.caseId,draftId:"nsfas-appeal:"+mediaDecision.taskId,consentId:mediaDecision.consentId,purposeHash:mediaDecision.consentPurposeHash});
              }catch{}
              if(refreshed?.ok){
                outcome="nsfas_document_saved";
                replies=["I have stored "+metadata.fileName+" privately and updated your appeal supporting-document checklist. The document still needs review. Nothing has been submitted."];
              }else{
                outcome="nsfas_document_saved_checklist_update_pending";
                replies=["I have stored "+metadata.fileName+" privately and linked it to your NSFAS case, but I could not refresh the appeal checklist yet. It is not marked as complete. I will retry that update when you continue. Nothing has been submitted."];
              }
            }else if(stored?.code==="MEDIA_EVIDENCE_LINK_PENDING"){
              outcome="nsfas_document_link_pending";
              sideEffects=true;
              replies=["The file was stored privately, but I couldn't finish linking it to your NSFAS appeal. It has not been treated as submitted. I need to finish that link before it can be used."];
            }else if(stored?.code==="VAULT_ACCESS_AUTHENTICATION_REQUIRED"){
              outcome="nsfas_document_vault_unlock_unavailable";
              replies=["Your private Vault unlock is not available in this WhatsApp journey yet, so I did not download or save the file. For now, upload the document directly to your NSFAS appeal on myNSFAS at https://my.nsfas.org.za/."];
            }else{
              replies=["I couldn't safely download, scan and store this file. Nothing was added to your NSFAS case. Please try again later."];
            }
            }
          }
        }
        return persistStructuredReply({eventId,workerId,fencingToken,identity,task:task??null,outcome,replies,sideEffects});
      }

      if (consentDecision?.outcome === "denied" || consentDecision?.outcome === "granted") {
        let consentTask = null;
        try {
          consentTask = typeof requestIntakeCoordinator.contextForTask === "function"
            ? await requestIntakeCoordinator.contextForTask(identity.actorId,consentDecision.taskId)
            : (await requestIntakeCoordinator.contextFor(identity.actorId)).find(item => item.taskId === consentDecision.taskId) ?? null;
        } catch {}
        let saved = false;
        let outcome = "consent_denied";
        let message = "I haven't saved anything. If you still want help, you can ask me to continue.";
        let replyOverride = null;
        if (consentDecision.scope === GOVERNMENT_CASE_REPORT_SCOPE) {
          if (consentDecision.outcome === "denied") {
            outcome = "government_case_report_declined";
            message = "No problem. I haven't saved that update. Your government request remains unchanged.";
          } else {
            outcome = "government_case_report_unavailable";
            message = "I couldn't safely save that update. Your government request remains unchanged.";
            const values = new Map((consentTask?.domainRef === "government.service-assistance" ? consentTask.entities ?? [] : []).filter(item => item && typeof item.type === "string" && typeof item.value === "string").map(item => [item.type,item.value.trim()]));
            const status = (values.get("government_reported_status") ?? "").toUpperCase().replace(/[ -]+/g,"_");
            const expectedReportPurposeHash = consentTask ? await governmentReportPurposeHash({taskId:consentTask.taskId,taskVersion:consentTask.version,identityId:identity.identityId,entities:consentTask.entities}) : null;
            if (expectedReportPurposeHash && expectedReportPurposeHash === consentDecision.purposeHash && governmentCaseRecordService && GOVERNMENT_REPORT_STATUSES.has(status) && consentTask?.status && ["PREPARING","NEEDS_INPUT"].includes(consentTask.status)) {
              let recorded;
              try {
                recorded = await governmentCaseRecordService.recordUserReport({
                  actorId:identity.actorId,identityId:identity.identityId,taskId:consentTask.taskId,taskVersion:consentTask.version,eventId,status,portalRef:values.get("government_portal_ref") ?? null,
                  description:values.get("government_reported_description") ?? null,
                  reportedAt:values.get("government_reported_date") ?? null,
                  receiptReference:values.get("government_receipt_reference") ?? null,
                  recordedAt:envelope.receivedAt,
                  consentAuthorization:{scope:GOVERNMENT_CASE_REPORT_SCOPE,taskId:consentTask.taskId,identityId:identity.identityId,consentId:consentDecision.consentId,purposeHash:consentDecision.purposeHash}
                });
              } catch { recorded = null; }
              if (recorded?.outcome === "reported_saved") {
                outcome = "government_case_report_saved";
                message = status === "SUBMITTED"
                  ? "I've saved your report that you submitted the application. This is your report only; I have not confirmed it with the department. If you received a receipt or reference number, tell me so I can add it to the same case."
                  : "I've saved the update in your government case as information you reported. It has not been independently verified with the department.";
              }
            } else {
              message = "Those details have changed since you were asked. I haven't saved anything. Please tell me the current update again so I can ask permission for the exact details.";
            }
          }
        } else if (consentDecision.scope === GOVERNMENT_HANDOFF_SCOPE &&
            consentDecision.purposeHash === GOVERNMENT_HANDOFF_PURPOSE_HASH) {
          if (consentDecision.outcome === "denied") {
            outcome = "government_portal_handoff_declined";
            message = "No problem. I haven't opened the website or changed anything. Your request remains here if you want to continue later.";
          } else {
            outcome = "government_portal_handoff_unavailable";
            message = "I couldn't safely open the official website just now. Nothing was submitted or changed. Please try again.";
            const portalRef = consentTask?.domainRef === "government.service-assistance"
              ? consentTask.entities?.find(item => item?.type === "government_portal_ref" && typeof item.value === "string")?.value?.trim()
              : null;
            const operation = consentTask?.entities?.find(item => item?.type === "government_operation" && typeof item.value === "string")?.value?.trim();
            if (governmentPortalHandoffService && consentTask?.status === "PREPARING" && operation === "open-official-portal" && portalRef) {
              let handoff;
              try {
                handoff = await governmentPortalHandoffService.open({
                  actorId:identity.actorId,identityId:identity.identityId,taskId:consentTask.taskId,
                  taskVersion:consentTask.version,portalRef,eventId,
                  consentAuthorization:{scope:GOVERNMENT_HANDOFF_SCOPE,taskId:consentTask.taskId,identityId:identity.identityId,consentId:consentDecision.consentId,purposeHash:consentDecision.purposeHash}
                });
              } catch { handoff = null; }
              if (handoff?.outcome === "handoff_ready" && typeof handoff.handoffUrl === "string" && handoff.handoffUrl.startsWith("https://live.browser.run/")) {
                outcome = "government_portal_handoff_ready";
                message = "Here is your secure link to continue on the official website:\n" + handoff.handoffUrl + "\n\nEnter your password or one-time code only on that official website, not in this chat. I have not submitted anything or made a payment.";
              }
            }
          }
        } else if (consentDecision.scope === NSFAS_APPEAL_SCOPE &&
            consentDecision.purposeHash === NSFAS_MEDIA_STORAGE_PURPOSE_HASH) {
          if(consentDecision.outcome==="granted"){
            outcome="nsfas_document_storage_allowed";
            message="You allowed me to store supporting documents for this NSFAS appeal and link them to your existing case. Send the missing document here. I will check it against your appeal and ask you to confirm that exact file before downloading or saving it. No document has been received or stored yet.";
          }else{
            outcome="nsfas_document_storage_declined";
            message="No problem. You can upload the missing document directly on myNSFAS at https://my.nsfas.org.za/. Then tell me which document you uploaded, and I will add your report to this same NSFAS case and update the checklist. I will mark it as your report, not independently verified.";
          }
        } else if (consentDecision.outcome === "denied" && consentDecision.scope === NSFAS_APPEAL_SCOPE &&
            consentDecision.purposeHash === NSFAS_APPEAL_PURPOSE_HASH) {
          outcome = "nsfas_appeal_preparation_declined";
          message = "Your NSFAS case remains saved privately. I won't prepare an appeal draft. Nothing has been submitted.";
        } else if (consentDecision.outcome === "granted" && consentDecision.scope === NSFAS_APPEAL_SCOPE &&
            consentDecision.purposeHash === NSFAS_APPEAL_PURPOSE_HASH) {
          const details = consentTask?.domainRef === "nsfas.student-funding-support" ? nsfasDetails(consentTask.entities) : null;
          if (details?.portalStatus === "REJECTED") {
            outcome = "nsfas_appeal_preparation_allowed";
            message = "I can prepare the draft for you. In your own words, what happened that makes you believe NSFAS should reconsider its decision?";
          } else {
            outcome = "nsfas_appeal_preparation_unavailable";
            message = "I couldn't confirm that this case is a rejected application, so I won't prepare an appeal draft. Your saved details remain private and nothing has been submitted.";
          }
        } else if (consentDecision.outcome === "granted") {
          outcome = "nsfas_case_not_saved";
          message = "I couldn't safely save your NSFAS case. Nothing was changed. Please try again or send the details again.";
          const details = consentTask?.domainRef === "nsfas.student-funding-support" ? nsfasDetails(consentTask.entities) : null;
          if (details && consentDecision.scope === NSFAS_SCOPE && consentDecision.purposeHash === NSFAS_PURPOSE_HASH &&
              nsfasCaseService && typeof nsfasCaseService.saveCase === "function") {
            try {
              const result = await nsfasCaseService.saveCase({
                actorId:identity.actorId,eventId,taskId:consentDecision.taskId,caseId:"nsfas:"+consentDecision.taskId,
                ...details,ownerConfirmed:true,consentId:consentDecision.consentId,purposeHash:consentDecision.purposeHash
              });
              saved = result?.ok === true;
            } catch {}
          }
          if (saved) {
            outcome = "nsfas_case_saved";
            if (details.portalStatus !== "REJECTED") {
              message = "Your NSFAS details are saved privately. This is not recorded as a rejected application, so I won't start an appeal. I'll help identify the correct next step first.";
            } else {
              message = "Your NSFAS details have been saved in your private case. I haven't submitted an appeal.";
              const appealRequest = consentService ? await consentService.request({actorId:identity.actorId,identityId:identity.identityId,taskId:consentDecision.taskId,scope:NSFAS_APPEAL_SCOPE,purposeHash:NSFAS_APPEAL_PURPOSE_HASH,eventId}) : {outcome:"unavailable"};
              if (appealRequest.outcome === "pending") {
                replyOverride = [{
                  body:"May I use these details to prepare an appeal draft for you to review? This is separate permission. I will not submit it.",
                  buttons:[
                    {type:"reply",buttonId:"consent:grant:"+appealRequest.requestId,buttonText:"Allow"},
                    {type:"reply",buttonId:"consent:deny:"+appealRequest.requestId,buttonText:"No"}
                  ]
                }];
                message = "Your private case is saved. I haven't submitted an appeal.";
              } else {
                message = "Your private case is saved. I couldn't request appeal-preparation permission just now, so I haven't prepared a draft. You can ask me to continue when ready.";
              }
            }
          }
        }
        const result = {outcome,replyOverride:replyOverride??[message]};
        let sealed;
        try { sealed = await artifactSealer.seal(result,{ownerId:identity.identityId,eventId,purpose:"interpretation_result"}); }
        catch { return reject("INTERPRETATION_PERSISTENCE_UNAVAILABLE"); }
        if (!validSealed(sealed)) return reject("INTERPRETATION_PERSISTENCE_INVALID");
        let persisted = false;
        try {
          persisted = await inboundEvents.persistInterpretation({
            eventId,workerId,fencingToken,
            taskId:consentTask?.taskId??null,threadId:consentTask?.threadId??null,
            resultCiphertext:sealed.ciphertext,resultHash:sealed.hash
          });
        } catch {}
        if (!persisted) return reject("INBOUND_LEASE_LOST");
        try {
          const queued = await queueReplies({eventId,identity,result,repliesOverride:result.replyOverride});
          return Object.freeze({outcome,replyQueued:queued>0,sideEffects:saved});
        } catch { return reject("OUTBOUND_QUEUE_UNAVAILABLE"); }
      }
      let completed = false;
      try {
        completed = await inboundEvents.completeWithoutReply({
          eventId,
          workerId,
          fencingToken,
          outcomeCode: structuredOutcome ?? "STRUCTURED_EVENT_VERIFIED",
          completedAt: clock.now()
        });
      } catch {}
      if (!completed) return reject("INBOUND_FINALISATION_FAILED");
      return Object.freeze({ outcome: "verified_event_received", sideEffects: false });
    }
  });
}
