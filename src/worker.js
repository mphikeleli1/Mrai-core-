import { createD1WhatsAppDeliveryEvidenceRepository } from "./infrastructure/d1-whatsapp-delivery-evidence-repository.js";
import {
  createMetaWebhookSignatureVerifier,
  createWhatsAppStatusWebhookHandler
} from "./providers/whatsapp-status-webhook.js";
import { createWhatsAppWebhookRouter } from "./transport/whatsapp-webhook-router.js";

/**
 * The only Worker entrypoint. The signed provider-status route is wired here.
 * User-message ingress remains closed until the complete Core composition is
 * configured; no partially configured runtime accepts user work.
 */
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== "/webhooks/whatsapp") {
      return new Response("mrAI Core is not configured", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8" }
      });
    }

    if (!env?.MRAI_DB || !env.META_APP_SECRET || !env.WHATSAPP_VERIFY_TOKEN ||
        !env.WHATSAPP_WABA_ID || !env.WHATSAPP_PHONE_NUMBER_ID) {
      return new Response("WhatsApp webhook is not configured", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8" }
      });
    }

    try {
      const evidence = createD1WhatsAppDeliveryEvidenceRepository(env.MRAI_DB);
      const statusHandler = createWhatsAppStatusWebhookHandler({
        verifySignature: createMetaWebhookSignatureVerifier({ appSecret: env.META_APP_SECRET }),
        deliveryEvidence: evidence,
        expectedWabaId: env.WHATSAPP_WABA_ID,
        expectedPhoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID,
        clock: { now: () => new Date().toISOString() }
      });
      const router = createWhatsAppWebhookRouter({
        verifyToken: env.WHATSAPP_VERIFY_TOKEN,
        statusHandler
      });
      return await router.fetch(request);
    } catch {
      return new Response("WhatsApp webhook is temporarily unavailable", {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8" }
      });
    }
  }
};
