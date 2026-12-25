import {createCore} from "./handle-event.js";\nimport {createCloudflareBrowserRunAdapter} from "./cloudflare-browser-run-adapter.js";
import {createTaskService} from "./task-service.js";
import {createApprovalService} from "./approval-service.js";
import {createD1ApprovalRepository} from "../infrastructure/d1-approval-repository.js";
import {createCapabilityRegistry} from "./capability-registry.js";
import {PROFESSIONAL_WORK_CAPABILITIES,PROFESSIONAL_WORK_DOMAIN_PACK} from "./professional-work-os.js";
import {TRADES_OS_CAPABILITIES,TRADES_OS_DOMAIN_PACK} from "./trades-os.js";
import {NSFAS_CAPABILITY,NSFAS_DOMAIN_PACK} from "./nsfas-student-support.js";
import {GOVERNMENT_SERVICE_CAPABILITY,SOUTH_AFRICAN_GOVERNMENT_DOMAIN_PACK} from "./government-services.js";
import {createDefaultCapabilityCatalogue} from "./default-capability-catalogue.js";
import {createRequestIntakeCoordinator} from "./request-intake-coordinator.js";
import {createD1TaskRepository} from "../infrastructure/d1-task-repository.js";
import {createD1TaskContextRepository} from "../infrastructure/d1-task-context-repository.js";
import {createIdentityVerifier} from "./identity-verifier.js";
import {createD1IdentityRepository} from "../infrastructure/d1-identity-repository.js";
import {createIdentityAccountService} from "./identity-account-service.js";
import {createD1IdentityAccountRepository} from "../infrastructure/d1-identity-account-repository.js";
import {createVaultAccessSessionService} from "./vault-access-session-service.js";
import {createD1VaultAccessSessionRepository} from "../infrastructure/d1-vault-access-session-repository.js";
import {createD1InboundEventRepository} from "../infrastructure/d1-inbound-event-repository.js";
import {createD1WhatsAppDeliveryEvidenceRepository} from "../infrastructure/d1-whatsapp-delivery-evidence-repository.js";
import {createD1AuditRepository} from "../infrastructure/d1-audit-repository.js";
import {createAesGcmArtifactSealer} from "./aes-gcm-artifact-sealer.js";
import {createProfessionalWorkService} from "./professional-work-service.js";
import {createTradesWorkService} from "./trades-work-service.js";
import {createDomainWorkflows} from "./domain-workflows.js";
import {createChiefOfStaffService} from "./chief-of-staff-service.js";
import {createOsAgentService} from "./os-agent-service.js";
import {createD1ProfessionalProfileRepository} from "../infrastructure/d1-professional-profile-repository.js";
import {createEncryptedWorkRecordService} from "./encrypted-work-record-service.js";
import {createD1WorkRecordRepository} from "../infrastructure/d1-work-record-repository.js";
import {createD1InvoiceNumberRepository} from "../infrastructure/d1-invoice-number-repository.js";
import {createKnowledgeBaseService} from "./knowledge-base-service.js";
import {createD1KnowledgeRepository} from "../infrastructure/d1-knowledge-repository.js";
import {createD1ConsentRepository} from "../infrastructure/d1-consent-repository.js";
import {createConsentService} from "./consent-service.js";
import {createCloudflareAiInterpreter} from "./cloudflare-ai-interpreter.js";
import {createDefaultReplyComposer} from "./default-reply-composer.js";
import {createGreenApiIdentityProofIssuer,createGreenApiIdentityProofVerifier,createGreenApiWebhookHandler,createGreenApiEventIdFactory} from "../providers/green-api-webhook-handler.js";
import {createGreenApiWebhookRouter} from "../transport/whatsapp-webhook-router.js";
import {createD1ChannelRouteRepository,createEncryptedWhatsAppRecipientResolver,createEncryptedWhatsAppRouteProvisioner,createEncryptedWhatsAppRouteRevoker} from "../infrastructure/d1-channel-route-repository.js";
import {createGreenApiWhatsAppDeliveryPort} from "../providers/green-api-whatsapp-delivery-port.js";
import {createGreenApiReadinessPort} from "../providers/green-api-readiness-port.js";
import {createOutboundDispatcher} from "./outbound-dispatcher.js";
import {createOutboxReconciler} from "./outbox-reconciler.js";
import {createD1ExecutionRepository} from "../infrastructure/d1-execution-repository.js";
import {createNsfasCaseService} from "./nsfas-case-service.js";
import {createVaultService} from "./vault-service.js";
import {createMalwareScanService} from "./malware-scan-service.js";
import {createGreenApiMediaIntakeService} from "../providers/green-api-media-intake.js";
import {createD1VaultRepository} from "../infrastructure/d1-vault-repository.js";
import {createD1NsfasMediaConfirmationRepository} from "../infrastructure/d1-nsfas-media-confirmation-repository.js";
import {createNsfasMediaConfirmationService} from "./nsfas-media-confirmation-service.js";
import {createExecutionService} from "./execution-service.js";
import {createGovernmentPortalHandoffService} from "./government-portal-handoff-service.js";
import {createGovernmentCaseRecordService} from "./government-case-record-service.js";

/**
 * Composes the Green API transport into the one authoritative Core ingress.
 * All interpretation, identity lookup, inbox persistence, encryption, audit
 * and reply composition remain owned by their shared Core ports.
 */
export function createGreenApiCoreComposition({
 db,webhookToken,instanceId,subjectHashKey,proofSigningKey,apiUrl,apiToken,fetchImpl=fetch,executionAdapters={},browserRunAdapter=null,vaultBucket=null,vaultKeyHex=null,vaultMalwareScanner=null,vaultAccessVerifier=null,
 secureInteractionVerifier,pinHasher,professionalReviewAuthority,coreApprovalAuthority,knowledgeReviewAuthority,
 ai,interpreterModel,interpreter,protocolVerifier,artifactSealer,artifactKeyHex,replyComposer,responseIdFactory,ruleBookCapabilities=[],ruleBooks=[],browserBinding=null,puppeteer=null,
 audit,auditIdFactory,clock,randomUUID
}){
 if(!db||typeof db.prepare!=="function"||typeof db.batch!=="function")throw new TypeError("Core D1 database is required");
 const inboundEvents=createD1InboundEventRepository(db);
 const identityRepository=createD1IdentityRepository(db);
 if(!!secureInteractionVerifier!==!!pinHasher)throw new TypeError("Secure identity interaction verifier and Argon2id PIN adapter must be configured together");
 const identityAccountRepository=createD1IdentityAccountRepository(db);
 const vaultAccessSessionService=createVaultAccessSessionService({repository:createD1VaultAccessSessionRepository(db),clock:()=>clock?.now?.()??new Date().toISOString()});
 const effectiveVaultAccessVerifier=vaultAccessVerifier??vaultAccessSessionService;
 const taskRepository=createD1TaskRepository(db);
 const taskContextRepository=createD1TaskContextRepository(db);
 const approvalRepository=createD1ApprovalRepository(db);
 const executionRepository=createD1ExecutionRepository(db);
 const capabilityRegistry=createDefaultCapabilityCatalogue(createCapabilityRegistry,{
  capabilities:[...PROFESSIONAL_WORK_CAPABILITIES,...TRADES_OS_CAPABILITIES,NSFAS_CAPABILITY,GOVERNMENT_SERVICE_CAPABILITY,...ruleBookCapabilities],
  domainPacks:[PROFESSIONAL_WORK_DOMAIN_PACK,TRADES_OS_DOMAIN_PACK,NSFAS_DOMAIN_PACK,SOUTH_AFRICAN_GOVERNMENT_DOMAIN_PACK,...ruleBooks]
 });
 const browserRunAdapter=browserBinding&&puppeteer?createCloudflareBrowserRunAdapter({browserBinding,puppeteer,portalRegistry:capabilityRegistry,fetchImpl,clock}):null;\n const taskService=createTaskService({
  repository:taskRepository,
  clock,
  idGenerator:{next:(context={})=>(context.kind??"task_event")+":"+(randomUUID?randomUUID():crypto.randomUUID())},
  transitionPolicy:{async authorize({task,actorId,nextStatus,evidence}){
   return task.ownerActorId===actorId&&task.capabilityRef==="core.request.intake"&&evidence===null&&
    ((task.status==="RECEIVED"&&nextStatus==="UNDERSTANDING")||
     (task.status==="UNDERSTANDING"&&["NEEDS_INPUT","PREPARING","PAUSED"].includes(nextStatus))||
     (task.status==="NEEDS_INPUT"&&["UNDERSTANDING","PAUSED"].includes(nextStatus))||
     (task.status==="PREPARING"&&["NEEDS_INPUT","PAUSED"].includes(nextStatus))||
     (task.status==="PAUSED"&&nextStatus===task.pausedFromStatus));
  }}
 });
 const sealer=artifactSealer??createAesGcmArtifactSealer({keyHex:artifactKeyHex});
 const requestIntakeCoordinator=createRequestIntakeCoordinator({taskService,capabilityRegistry,contextRepository:taskContextRepository,artifactSealer:sealer,clock});
 const professionalProfileRepository=createD1ProfessionalProfileRepository(db);
 const workRecordRepository=createD1WorkRecordRepository(db);
 const malwareScanService=createMalwareScanService({scanner:vaultMalwareScanner,clock:()=>clock?.now?.()??new Date().toISOString()});
 const vaultService=vaultBucket&&typeof vaultKeyHex==="string"?createVaultService({bucket:vaultBucket,repository:createD1VaultRepository(db),consentRepository:createD1ConsentRepository(db),vaultAccessVerifier:effectiveVaultAccessVerifier,malwareScanner:malwareScanService,keyHex:vaultKeyHex,clock:()=>clock?.now?.()??new Date().toISOString()}):null;
 const invoiceNumberRepository=createD1InvoiceNumberRepository(db);
 const knowledgeRepository=createD1KnowledgeRepository(db);
 const knowledgeBaseService=createKnowledgeBaseService({repository:knowledgeRepository,consentRepository:createD1ConsentRepository(db),artifactSealer:sealer,reviewAuthority:knowledgeReviewAuthority,clock});
 const workRecordService=createEncryptedWorkRecordService({repository:workRecordRepository,consentRepository:createD1ConsentRepository(db),artifactSealer:sealer,clock});
 const consentRepository=createD1ConsentRepository(db);
 const consentService=createConsentService({repository:consentRepository,clock,idGenerator:{next:(context={})=>(context.kind??"consent")+":"+(randomUUID?randomUUID():crypto.randomUUID())}});
 const approvalService=createApprovalService({repository:approvalRepository,consentRepository,artifactSealer:sealer,capabilityRegistry,clock,idGenerator:{next:(context={})=>(context.kind??"approval")+":"+(randomUUID?randomUUID():crypto.randomUUID())}});
 const executionService=createExecutionService({repository:executionRepository,consentRepository,artifactSealer:sealer,capabilityRegistry,adapters:executionAdapters,clock,idGenerator:{next:(context={})=>(context.kind??"execution")+":"+(randomUUID?randomUUID():crypto.randomUUID())}});
 const professionalWorkService=createProfessionalWorkService({profileRepository:professionalProfileRepository,consentRepository,artifactSealer:sealer,workRecordService,knowledgeBaseService,clock});
 const tradesWorkService=createTradesWorkService({workRecordService,knowledgeBaseService});
 const nsfasCaseService=createNsfasCaseService({workRecordService,vaultReferenceVerifier:vaultService?args=>vaultService.verifyReference(args):null,clock});
 const governmentPortalHandoffService=browserRunAdapter?createGovernmentPortalHandoffService({browserRunAdapter,requestIntakeCoordinator,workRecordService,consentService,clock}):null;
 const governmentCaseRecordService=createGovernmentCaseRecordService({requestIntakeCoordinator,workRecordService,consentService,clock});
 // NSFAS uploads use exact task-bound appeal consent and per-file confirmation.
 // The Vault service permits this one upload scope without a PIN session; reads
 // and deletes remain behind normal Vault authentication.
 const mediaIntakeService=vaultService?createGreenApiMediaIntakeService({consentService,vaultService,nsfasCaseService,fetchImpl}):null;
 const nsfasMediaConfirmationService=createNsfasMediaConfirmationService({repository:createD1NsfasMediaConfirmationRepository(db),artifactSealer:sealer,clock,idGenerator:{next:(context={})=>(context.kind??"media_confirmation")+":"+(randomUUID?randomUUID():crypto.randomUUID())}});
 const domainApprovalAuthority=Object.freeze({verifyExactApproval(args){if(args?.action==="trades.invoice.issue")return approvalService.verifyExactApproval(args);return coreApprovalAuthority?.verifyExactApproval?coreApprovalAuthority.verifyExactApproval(args):Promise.resolve({valid:false,code:"CORE_APPROVAL_AUTHORITY_NOT_CONFIGURED"});}});
  const domainWorkflows=createDomainWorkflows({workRecordService,reviewAuthority:professionalReviewAuthority,coreApprovalAuthority:domainApprovalAuthority,invoiceNumberRepository,clock});
 const osAgentService=createOsAgentService({workRecordService,knowledgeBaseService,tradesWorkService,domainWorkflows,clock});
 const chiefOfStaffService=createChiefOfStaffService({workRecordService,agentService:osAgentService,clock});
 const proofVerifier=createGreenApiIdentityProofVerifier({proofSigningKey});
 const identityVerifier=createIdentityVerifier({proofVerifier,identityRepository});
 const identityAccountService=secureInteractionVerifier?createIdentityAccountService({
  repository:identityAccountRepository,secureInteractionVerifier,pinHasher,vaultAccessSessionService:vaultAccessVerifier?null:vaultAccessSessionService,clock,
  idGenerator:{next:(context={})=>(context.kind??"identity") + ":" + (randomUUID?randomUUID():crypto.randomUUID())}
 }):null;
 const auditPort=audit??createD1AuditRepository(db,{idFactory:auditIdFactory??{create:({eventId,kind})=>eventId+":"+kind},clock});
 const intentInterpreter=interpreter??createCloudflareAiInterpreter({ai,model:interpreterModel});
 const deterministicReplyComposer=replyComposer??createDefaultReplyComposer();
 const noUnconfiguredProtocolEvents={async verify(){return false;}};
 const stableResponseIds=responseIdFactory??{create:({eventId,responseIndex})=>eventId+":response:"+responseIndex};
 const core=createCore({interpreter:intentInterpreter,identityVerifier,protocolVerifier:protocolVerifier??noUnconfiguredProtocolEvents,inboundEvents,artifactSealer:sealer,replyComposer:deterministicReplyComposer,responseIdFactory:stableResponseIds,audit:auditPort,clock,requestIntakeCoordinator,approvalService,consentService,nsfasCaseService,nsfasMediaConfirmationService,mediaIntakeService,governmentPortalHandoffService,governmentCaseRecordService,capabilityRegistry});
 const identityProofIssuer=createGreenApiIdentityProofIssuer({subjectHashKey,proofSigningKey});
 const eventIdFactory=createGreenApiEventIdFactory(randomUUID?{randomUUID}:{});
 const deliveryEvidence=createD1WhatsAppDeliveryEvidenceRepository(db);
 const routeRepository=createD1ChannelRouteRepository(db);
 const recipientResolver=createEncryptedWhatsAppRecipientResolver({routeRepository,artifactSealer:sealer,providerAccountId:instanceId});
 const routeProvisioner=createEncryptedWhatsAppRouteProvisioner({routeRepository,identityRepository,artifactSealer:sealer,subjectHashKey,providerAccountId:instanceId,audit:auditPort,clock});
 const routeRevoker=createEncryptedWhatsAppRouteRevoker({routeRepository,identityRepository,providerAccountId:instanceId,audit:auditPort,clock});
 const readinessPort=createGreenApiReadinessPort({apiUrl,instanceId,apiToken,fetchImpl});
 const deliveryPort=createGreenApiWhatsAppDeliveryPort({apiUrl,instanceId,apiToken,fetchImpl,readinessPort,recipientResolver,deliveryEvidence});
 const outboundDispatcher=createOutboundDispatcher({inboundEvents,artifactSealer:sealer,deliveryPort,clock});
 const outboxReconciler=createOutboxReconciler({inboundEvents,deliveryPort,clock});
 const handler=createGreenApiWebhookHandler({webhookToken,expectedInstanceId:instanceId,deliveryEvidence,inboundCore:core,identityProofIssuer,eventIdFactory,clock});
 const router=createGreenApiWebhookRouter({handler});
 const runtimeReadiness=Object.freeze({browserRun:browserRunAdapter?.readiness??"NOT_CONFIGURED",malwareScanning:malwareScanService.readiness,fileUploads:vaultService&&malwareScanService.readiness==="CONFIGURED"&&vaultService.readiness==="CONFIGURED"?"CONFIGURED":"BLOCKED",vault:vaultService?.readiness??"NOT_CONFIGURED",vaultAccess:typeof effectiveVaultAccessVerifier?.verify==="function"?"CONFIGURED":"NOT_CONFIGURED",ingress:"CONFIGURED",identityPin:identityAccountService?"CONFIGURED":"NOT_CONFIGURED",approvalPresentation:"NOT_CONFIGURED",executionProviders:executionService.configuredProviders().length?"CONFIGURED":"NOT_CONFIGURED",externalExecution:executionService.configuredProviders().length?"GATED_BY_CAPABILITY_AND_CONSENT":"PREPARATION_ONLY"});
 return Object.freeze({runtimeReadiness,browserRunAdapter,governmentPortalHandoffService,governmentCaseRecordService,malwareScanService,core,handler,router,inboundEvents,approvalRepository,approvalService,executionRepository,executionService,identityRepository,identityAccountRepository,identityAccountService,vaultAccessSessionService,taskRepository,taskContextRepository,taskService,capabilityRegistry,requestIntakeCoordinator,professionalProfileRepository,workRecordRepository,workRecordService,vaultService,mediaIntakeService,nsfasMediaConfirmationService,invoiceNumberRepository,knowledgeRepository,knowledgeBaseService,consentRepository,consentService,professionalWorkService,tradesWorkService,nsfasCaseService,domainWorkflows,chiefOfStaffService,osAgentService,deliveryEvidence,routeProvisioner,routeRevoker,recipientResolver,readinessPort,deliveryPort,outboundDispatcher,outboxReconciler,artifactSealer:sealer,audit:auditPort});
}
