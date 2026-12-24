function valid(value, max = 200) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

/**
 * WhatsApp Cloud API delivery adapter. Secrets and recipient addresses are
 * injected at runtime; only opaque identity IDs cross the Core boundary.
 */
export function createWhatsAppCloudDeliveryPort({
  apiVersion,
  phoneNumberId,
  accessToken,
  fetchImpl,
  readinessPort,
  recipientResolver,
  deliveryEvidence
}) {
  if (!/^v\d+\.\d+$/.test(apiVersion ?? "")) throw new TypeError("A pinned Graph API version is required");
  if (!valid(phoneNumberId) || !valid(accessToken, 8192)) throw new TypeError("WhatsApp Cloud API credentials are required");
  if (typeof fetchImpl !== "function") throw new TypeError("fetchImpl is required");
  if (!readinessPort || typeof readinessPort.getStatus !== "function") throw new TypeError("readinessPort.getStatus is required");
  if (!recipientResolver || typeof recipientResolver.resolve !== "function") throw new TypeError("recipientResolver.resolve is required");
  if (!deliveryEvidence || typeof deliveryEvidence.findByIdempotencyKey !== "function") {
    throw new TypeError("deliveryEvidence.findByIdempotencyKey is required");
  }

  const endpoint = `https://graph.facebook.com/${apiVersion}/${encodeURIComponent(phoneNumberId)}/messages`;

  return Object.freeze({
    async readiness() {
      try {
        const status = await readinessPort.getStatus();
        return ["VERIFIED", "CONFIGURED", "PREPARATION_ONLY", "NOT_CONFIGURED", "UNAVAILABLE", "RETIRED"].includes(status)
          ? status : "NOT_CONFIGURED";
      } catch {
        return "UNAVAILABLE";
      }
    },

    async send({ channel, recipientIdentityId, body, idempotencyKey }) {
      if (channel !== "whatsapp" || !valid(recipientIdentityId) ||
          typeof body !== "string" || body.length < 1 || body.length > 12000 ||
          !valid(idempotencyKey, 512)) {
        return { outcome: "definitely_not_sent", definitive: true, code: "INVALID_WHATSAPP_MESSAGE" };
      }

      let recipient;
      try {
        recipient = await recipientResolver.resolve({ identityId: recipientIdentityId, channel: "whatsapp" });
      } catch {
        return { outcome: "definitely_not_sent", definitive: true, code: "RECIPIENT_RESOLUTION_FAILED" };
      }
      if (!recipient || !valid(recipient.waId, 80)) {
        return { outcome: "definitely_not_sent", definitive: true, code: "WHATSAPP_RECIPIENT_UNAVAILABLE" };
      }

      let response;
      try {
        response = await fetchImpl(endpoint, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            recipient_type: "individual",
            to: recipient.waId,
            type: "text",
            text: { preview_url: false, body },
            biz_opaque_callback_data: idempotencyKey
          })
        });
      } catch {
        return { outcome: "unknown" };
      }

      let payload;
      try { payload = await response.json(); }
      catch { return { outcome: "unknown" }; }

      if (response.ok === true && valid(payload?.messages?.[0]?.id, 200)) {
        return { outcome: "accepted", providerMessageId: payload.messages[0].id };
      }

      if (Number.isInteger(response.status) && response.status >= 400 && response.status < 500 &&
          payload?.error && (typeof payload.error.code === "number" || valid(payload.error.code, 80))) {
        return {
          outcome: "definitely_not_sent",
          definitive: true,
          code: `META_${String(payload.error.code)}`
        };
      }
      return { outcome: "unknown" };
    },

    async reconcile({ idempotencyKey }) {
      if (!valid(idempotencyKey, 512)) return { outcome: "inconclusive" };
      let evidence;
      try {
        evidence = await deliveryEvidence.findByIdempotencyKey({
        idempotencyKey,
        providerAccountId: phoneNumberId
      });
      } catch {
        return { outcome: "inconclusive" };
      }
      if (!Array.isArray(evidence) || evidence.length === 0) return { outcome: "inconclusive" };

      const ordered = [...evidence].sort((a, b) =>
        Date.parse(b.provider_timestamp) - Date.parse(a.provider_timestamp)
      );
      const latest = ordered[0];
      if (["sent", "delivered", "read"].includes(latest?.status) && valid(latest.provider_message_id)) {
        return {
          outcome: "delivered",
          authoritative: true,
          providerMessageId: latest.provider_message_id
        };
      }
      if (latest?.status === "failed" && valid(latest.provider_message_id)) {
        return { outcome: "not_delivered", authoritative: true, final: true };
      }
      return { outcome: "inconclusive" };
    }
  });
}
