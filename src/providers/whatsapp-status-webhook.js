function valid(value, max = 200) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}
function validTime(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}
function hex(bytes) {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}
async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return "sha256:" + hex(new Uint8Array(digest));
}

/** Verify and persist WhatsApp message-status callbacks without retaining raw PII. */
export function createWhatsAppStatusWebhookHandler({
  verifySignature,
  deliveryEvidence,
  clock,
  hash = sha256,
  expectedWabaId,
  expectedPhoneNumberId
}) {
  if (!verifySignature || typeof verifySignature.verify !== "function") {
    throw new TypeError("verifySignature.verify is required");
  }
  if (!deliveryEvidence || typeof deliveryEvidence.record !== "function") {
    throw new TypeError("deliveryEvidence.record is required");
  }
  if (!clock || typeof clock.now !== "function") throw new TypeError("clock.now is required");
  if (!valid(expectedWabaId) || !valid(expectedPhoneNumberId)) {
    throw new TypeError("Expected WhatsApp Business Account and phone number IDs are required");
  }
  if (typeof hash !== "function") throw new TypeError("hash function is required");

  return Object.freeze({
    async handle({ rawBody, signatureHeader }) {
      if (!(rawBody instanceof Uint8Array) || rawBody.byteLength === 0 || rawBody.byteLength > 1024 * 1024) {
        return Object.freeze({ outcome: "rejected", code: "INVALID_WEBHOOK_BODY" });
      }
      let authentic = false;
      try {
        authentic = await verifySignature.verify({ rawBody, signatureHeader });
      } catch {
        authentic = false;
      }
      if (authentic !== true) {
        return Object.freeze({ outcome: "rejected", code: "INVALID_PROVIDER_SIGNATURE" });
      }

      let payload;
      try {
        payload = JSON.parse(new TextDecoder().decode(rawBody));
      } catch {
        return Object.freeze({ outcome: "rejected", code: "INVALID_PROVIDER_JSON" });
      }
      if (!payload || payload.object !== "whatsapp_business_account" || !Array.isArray(payload.entry)) {
        return Object.freeze({ outcome: "rejected", code: "UNSUPPORTED_PROVIDER_WEBHOOK" });
      }

      const statuses = [];
      for (const entry of payload.entry) {
        if (!Array.isArray(entry?.changes)) continue;
        for (const change of entry.changes) {
          if (entry.id !== expectedWabaId ||
              change?.field !== "messages" ||
              change?.value?.metadata?.phone_number_id !== expectedPhoneNumberId ||
              !Array.isArray(change?.value?.statuses)) continue;
          statuses.push(...change.value.statuses);
        }
      }

      const receivedAt = clock.now();
      if (!validTime(receivedAt)) return Object.freeze({ outcome: "unavailable", code: "CLOCK_UNAVAILABLE" });
      let recorded = 0;
      let duplicates = 0;
      let ignored = 0;
      for (const status of statuses) {
        const idempotencyKey = status?.biz_opaque_callback_data;
        const providerMessageId = status?.id;
        const state = status?.status;
        const seconds = typeof status?.timestamp === "string" && /^\d{1,12}$/.test(status.timestamp)
          ? Number(status.timestamp) : NaN;
        if (!valid(idempotencyKey, 512) || !valid(providerMessageId) ||
            !["sent", "delivered", "read", "failed"].includes(state) ||
            !Number.isSafeInteger(seconds) || seconds < 1 || seconds > 253402300799) {
          ignored += 1;
          continue;
        }

        const providerTimestamp = new Date(seconds * 1000).toISOString();
        const canonical = JSON.stringify({
          idempotencyKey, providerMessageId, status: state, providerTimestamp
        });
        let evidenceHash;
        try { evidenceHash = await hash(canonical); }
        catch { return Object.freeze({ outcome: "unavailable", code: "EVIDENCE_HASH_UNAVAILABLE" }); }
        if (!valid(evidenceHash, 256)) {
          return Object.freeze({ outcome: "unavailable", code: "EVIDENCE_HASH_INVALID" });
        }
        const evidenceId = "wa-status:" + evidenceHash.slice(7);
        let result;
        try {
          result = await deliveryEvidence.record({
            evidenceId,
            idempotencyKey,
            providerAccountId: expectedPhoneNumberId,
            providerMessageId,
            status: state,
            providerTimestamp,
            receivedAt,
            evidenceHash
          });
        } catch {
          return Object.freeze({ outcome: "unavailable", code: "EVIDENCE_PERSISTENCE_UNAVAILABLE" });
        }
        if (result?.outcome === "recorded") recorded += 1;
        else if (result?.outcome === "duplicate") duplicates += 1;
        else if (result?.outcome === "unmatched") ignored += 1;
        else return Object.freeze({ outcome: "rejected", code: result?.code ?? "EVIDENCE_REJECTED" });
      }

      return Object.freeze({ outcome: "accepted", recorded, duplicates, ignored });
    }
  });
}

/** Meta X-Hub-Signature-256 verification over the exact raw request bytes. */
export function createMetaWebhookSignatureVerifier({ appSecret }) {
  if (!valid(appSecret, 4096)) throw new TypeError("Meta app secret is required");
  return Object.freeze({
    async verify({ rawBody, signatureHeader }) {
      if (!(rawBody instanceof Uint8Array) || typeof signatureHeader !== "string" ||
          !/^sha256=[0-9a-f]{64}$/i.test(signatureHeader)) return false;
      const key = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(appSecret),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"]
      );
      const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, rawBody));
      const supplied = signatureHeader.slice(7).toLowerCase();
      const expected = hex(digest);
      let mismatch = supplied.length ^ expected.length;
      for (let i = 0; i < expected.length; i += 1) {
        mismatch |= expected.charCodeAt(i) ^ (supplied.charCodeAt(i) || 0);
      }
      return mismatch === 0;
    }
  });
}
