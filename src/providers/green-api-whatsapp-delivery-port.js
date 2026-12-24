function valid(value, max = 200) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

/** Green API adapter. Internal idempotency keys are never sent as undocumented provider fields. */
export function createGreenApiWhatsAppDeliveryPort({
  apiUrl, instanceId, apiToken, fetchImpl, readinessPort, recipientResolver, deliveryEvidence
}) {
  if (!valid(apiUrl, 2048) || !/^https:\/\//i.test(apiUrl)) throw new TypeError("Green API HTTPS URL is required");
  if (!valid(instanceId) || !valid(apiToken, 8192)) throw new TypeError("Green API instance credentials are required");
  if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl is required");
  if (!readinessPort || typeof readinessPort.getStatus !== "function") throw new TypeError("readinessPort.getStatus is required");
  if (!recipientResolver || typeof recipientResolver.resolve !== "function") throw new TypeError("recipientResolver.resolve is required");
  if (!deliveryEvidence || typeof deliveryEvidence.findByIdempotencyKey !== "function") throw new TypeError("deliveryEvidence.findByIdempotencyKey is required");
  const base = apiUrl.replace(/\/+$/, "");
  const endpoint = `${base}/waInstance${encodeURIComponent(instanceId)}/sendMessage/${encodeURIComponent(apiToken)}`;
  const replyButtonsEndpoint = `${base}/waInstance${encodeURIComponent(instanceId)}/sendInteractiveButtonsReply/${encodeURIComponent(apiToken)}`;
  return Object.freeze({
    async readiness() {
      try {
        const status = await readinessPort.getStatus();
        return ["VERIFIED","CONFIGURED","PREPARATION_ONLY","NOT_CONFIGURED","UNAVAILABLE","RETIRED"].includes(status) ? status : "NOT_CONFIGURED";
      } catch { return "UNAVAILABLE"; }
    },
    async send({ channel, recipientIdentityId, body, buttons, idempotencyKey }) {
      const validButtons = buttons === undefined || (Array.isArray(buttons) && buttons.length >= 1 && buttons.length <= 3 &&
        buttons.every(button => button && button.type === "reply" && valid(button.buttonId,256) &&
          valid(button.buttonText,25)));
      if (channel !== "whatsapp" || !valid(recipientIdentityId) || typeof body !== "string" ||
          body.length < 1 || body.length > 12000 || !valid(idempotencyKey,512) || !validButtons) {
        return { outcome:"definitely_not_sent", definitive:true, code:"INVALID_WHATSAPP_MESSAGE" };
      }
      let recipient;
      try { recipient = await recipientResolver.resolve({identityId:recipientIdentityId,channel:"whatsapp"}); }
      catch { return { outcome:"retryable_not_sent",definitive:true,code:"RECIPIENT_RESOLUTION_UNAVAILABLE" }; }
      if (!valid(recipient?.chatId,120)) return { outcome:"definitely_not_sent",definitive:true,code:"GREEN_API_CHAT_ID_UNAVAILABLE" };
      let response;
      try {
        const interactive = buttons !== undefined;
        response = await fetchImpl(interactive ? replyButtonsEndpoint : endpoint,{
          method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify(interactive
            ? {chatId:recipient.chatId,body,buttons}
            : {chatId:recipient.chatId,message:body})
        });
      } catch { return { outcome:"unknown" }; }
      let payload;
      try { payload = await response.json(); } catch { return { outcome:"unknown" }; }
      if (response.ok === true && valid(payload?.idMessage,200)) return { outcome:"accepted",providerMessageId:payload.idMessage,providerAccountId:instanceId };
      // Provider errors are not assumed safe to retry: Green API error semantics vary by code.
      return { outcome:"unknown" };
    },
    async reconcile({ idempotencyKey }) {
      if (!valid(idempotencyKey,512)) return { outcome:"inconclusive" };
      let evidence;
      try { evidence = await deliveryEvidence.findByIdempotencyKey({idempotencyKey,providerAccountId:instanceId}); }
      catch { return { outcome:"inconclusive" }; }
      if (!Array.isArray(evidence) || evidence.length===0) return { outcome:"inconclusive" };
      const ordered=[...evidence].sort((a,b)=>Date.parse(b.provider_timestamp)-Date.parse(a.provider_timestamp));
      const latest=ordered[0];
      if (["sent","delivered","read"].includes(latest?.status) && valid(latest.provider_message_id)) {
        return { outcome:"delivered",authoritative:true,providerMessageId:latest.provider_message_id,providerAccountId:instanceId };
      }
      // A failed/noAccount status is not automatically proof of final non-delivery.
      return { outcome:"inconclusive" };
    }
  });
}
