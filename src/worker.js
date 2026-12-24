import { createD1WhatsAppDeliveryEvidenceRepository } from "./infrastructure/d1-whatsapp-delivery-evidence-repository.js";
import { createGreenApiWebhookHandler } from "./providers/green-api-webhook-handler.js";
import { createGreenApiWebhookRouter } from "./transport/whatsapp-webhook-router.js";

/**
 * Green API transport boundary. Incoming user messages remain unacknowledged
 * until the complete shared Core composition can durably accept them.
 */
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname!=="/api/v25/webhook/greenapi")return new Response("mrAI Core is not configured",{status:503,headers:{"content-type":"text/plain; charset=utf-8"}});
    if(!env?.MRAI_DB||!env.GREEN_API_WEBHOOK_TOKEN||!env.GREEN_API_INSTANCE_ID)return new Response("Green API webhook is not configured",{status:503});
    try{
      const evidence=createD1WhatsAppDeliveryEvidenceRepository(env.MRAI_DB);
      const handler=createGreenApiWebhookHandler({
        webhookToken:env.GREEN_API_WEBHOOK_TOKEN,
        expectedInstanceId:env.GREEN_API_INSTANCE_ID,
        deliveryEvidence:evidence,
        clock:{now:()=>new Date().toISOString()}
      });
      return await createGreenApiWebhookRouter({handler}).fetch(request);
    }catch{return new Response("Green API webhook is temporarily unavailable",{status:503});}
  }
};
