import {createCore} from "./handle-event.js";
import {createIdentityVerifier} from "./identity-verifier.js";
import {createD1IdentityRepository} from "../infrastructure/d1-identity-repository.js";
import {createD1InboundEventRepository} from "../infrastructure/d1-inbound-event-repository.js";
import {createD1WhatsAppDeliveryEvidenceRepository} from "../infrastructure/d1-whatsapp-delivery-evidence-repository.js";
import {createD1AuditRepository} from "../infrastructure/d1-audit-repository.js";
import {createAesGcmArtifactSealer} from "./aes-gcm-artifact-sealer.js";
import {createCloudflareAiInterpreter} from "./cloudflare-ai-interpreter.js";
import {createDefaultReplyComposer} from "./default-reply-composer.js";
import {createGreenApiIdentityProofIssuer,createGreenApiIdentityProofVerifier,createGreenApiWebhookHandler,createGreenApiEventIdFactory} from "../providers/green-api-webhook-handler.js";
import {createGreenApiWebhookRouter} from "../transport/whatsapp-webhook-router.js";

/**
 * Composes the Green API transport into the one authoritative Core ingress.
 * All interpretation, identity lookup, inbox persistence, encryption, audit
 * and reply composition remain owned by their shared Core ports.
 */
export function createGreenApiCoreComposition({
 db,webhookToken,instanceId,subjectHashKey,proofSigningKey,
 ai,interpreterModel,interpreter,protocolVerifier,artifactSealer,artifactKeyHex,replyComposer,responseIdFactory,
 audit,auditIdFactory,clock,randomUUID
}){
 if(!db||typeof db.prepare!=="function"||typeof db.batch!=="function")throw new TypeError("Core D1 database is required");
 const inboundEvents=createD1InboundEventRepository(db);
 const identityRepository=createD1IdentityRepository(db);
 const proofVerifier=createGreenApiIdentityProofVerifier({proofSigningKey});
 const identityVerifier=createIdentityVerifier({proofVerifier,identityRepository});
 const sealer=artifactSealer??createAesGcmArtifactSealer({keyHex:artifactKeyHex});
 const auditPort=audit??createD1AuditRepository(db,{idFactory:auditIdFactory??{create:({eventId,kind})=>eventId+":"+kind},clock});
 const intentInterpreter=interpreter??createCloudflareAiInterpreter({ai,model:interpreterModel});
 const deterministicReplyComposer=replyComposer??createDefaultReplyComposer();
 const noUnconfiguredProtocolEvents={async verify(){return false;}};
 const stableResponseIds=responseIdFactory??{create:({eventId,responseIndex})=>eventId+":response:"+responseIndex};
 const core=createCore({interpreter:intentInterpreter,identityVerifier,protocolVerifier:protocolVerifier??noUnconfiguredProtocolEvents,inboundEvents,artifactSealer:sealer,replyComposer:deterministicReplyComposer,responseIdFactory:stableResponseIds,audit:auditPort,clock});
 const identityProofIssuer=createGreenApiIdentityProofIssuer({subjectHashKey,proofSigningKey});
 const eventIdFactory=createGreenApiEventIdFactory(randomUUID?{randomUUID}:{});
 const deliveryEvidence=createD1WhatsAppDeliveryEvidenceRepository(db);
 const handler=createGreenApiWebhookHandler({webhookToken,expectedInstanceId:instanceId,deliveryEvidence,inboundCore:core,identityProofIssuer,eventIdFactory,clock});
 const router=createGreenApiWebhookRouter({handler});
 return Object.freeze({core,handler,router,inboundEvents,identityRepository,deliveryEvidence,artifactSealer:sealer,audit:auditPort});
}
