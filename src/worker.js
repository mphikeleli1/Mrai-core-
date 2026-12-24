/**
 * Deployment entrypoint for the independent mrAI runtime.
 * WhatsApp authentication and the Core composition root are intentionally
 * not wired until their complete verification contracts are implemented.
 */
export default {
  async fetch() {
    return new Response("mrAI Core is not configured", {
      status: 503,
      headers: { "content-type": "text/plain; charset=utf-8" }
    });
  }
};
