function valid(value, max = 4096) {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}
function constantTimeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  let mismatch = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    mismatch |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
  }
  return mismatch === 0;
}

/** Minimal Meta webhook challenge and signed-status HTTP boundary. */
export function createWhatsAppWebhookRouter({ verifyToken, statusHandler, path = "/webhooks/whatsapp" }) {
  if (!valid(verifyToken) || !statusHandler || typeof statusHandler.handle !== "function") {
    throw new TypeError("Webhook verification token and status handler are required");
  }
  if (typeof path !== "string" || !path.startsWith("/") || path.length > 200) {
    throw new TypeError("A fixed webhook path is required");
  }

  return Object.freeze({
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname !== path) return new Response("Not found", { status: 404 });

      if (request.method === "GET") {
        const mode = url.searchParams.get("hub.mode");
        const token = url.searchParams.get("hub.verify_token");
        const challenge = url.searchParams.get("hub.challenge");
        if (mode !== "subscribe" || !constantTimeEqual(token, verifyToken) || !valid(challenge, 4096)) {
          return new Response("Forbidden", { status: 403 });
        }
        return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain; charset=utf-8" } });
      }

      if (request.method !== "POST") {
        return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, POST" } });
      }
      const contentLength = request.headers.get("content-length");
      if (contentLength && (!/^\d+$/.test(contentLength) || Number(contentLength) > 1024 * 1024)) {
        return new Response("Payload too large", { status: 413 });
      }

      let rawBody;
      try { rawBody = new Uint8Array(await request.arrayBuffer()); }
      catch { return new Response("Invalid request body", { status: 400 }); }

      let result;
      try {
        result = await statusHandler.handle({
          rawBody,
          signatureHeader: request.headers.get("x-hub-signature-256")
        });
      } catch {
        return new Response("Temporarily unavailable", { status: 503 });
      }
      if (result?.outcome === "accepted") {
        return new Response("EVENT_RECEIVED", { status: 200 });
      }
      if (result?.outcome === "unavailable") {
        return new Response("Temporarily unavailable", { status: 503 });
      }
      if (result?.code === "INVALID_PROVIDER_SIGNATURE") {
        return new Response("Unauthorized", { status: 401 });
      }
      if (result?.outcome === "rejected") {
        return new Response("Invalid webhook", { status: 400 });
      }
      return new Response("Temporarily unavailable", { status: 503 });
    }
  });
}
