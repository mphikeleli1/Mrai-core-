function valid(value, max = 200) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}
function validTime(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

/**
 * Provider-neutral outbox dispatcher. It never interprets messages or creates
 * tasks. It sends only durable, encrypted replies after a provider adapter
 * reports VERIFIED readiness. Any uncertain send is quarantined as UNKNOWN.
 */
export function createOutboundDispatcher({
  inboundEvents,
  artifactSealer,
  deliveryPort,
  clock
}) {
  if (!inboundEvents ||
      typeof inboundEvents.listReadyForDispatch !== "function" ||
      typeof inboundEvents.claimDispatch !== "function" ||
      typeof inboundEvents.markSent !== "function" ||
      typeof inboundEvents.markFailed !== "function" ||
      typeof inboundEvents.releaseDispatch !== "function" ||
      typeof inboundEvents.markUnknown !== "function" ||
      typeof inboundEvents.markCompleted !== "function") {
    throw new TypeError("Complete outbound event repository port is required");
  }
  if (!artifactSealer || typeof artifactSealer.open !== "function") {
    throw new TypeError("artifactSealer.open is required");
  }
  if (!deliveryPort || typeof deliveryPort.readiness !== "function" ||
      typeof deliveryPort.send !== "function") {
    throw new TypeError("deliveryPort readiness/send are required");
  }
  if (!clock || typeof clock.now !== "function") throw new TypeError("clock.now is required");

  return Object.freeze({
    async dispatchBatch({ workerId, limit = 25 }) {
      if (!valid(workerId) || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        return Object.freeze({ outcome: "rejected", code: "INVALID_DISPATCH_REQUEST" });
      }

      let readiness;
      try { readiness = await deliveryPort.readiness(); }
      catch { return Object.freeze({ outcome: "provider_unavailable", attempted: 0 }); }
      if (readiness !== "VERIFIED") {
        return Object.freeze({ outcome: "provider_not_ready", readiness, attempted: 0 });
      }

      let messages;
      try { messages = await inboundEvents.listReadyForDispatch({ limit }); }
      catch { return Object.freeze({ outcome: "outbox_unavailable", attempted: 0 }); }

      const counts = { attempted: 0, sent: 0, failed: 0, unknown: 0, requeued: 0, leaseLost: 0, claimErrors: 0, finaliseErrors: 0 };
      for (const message of messages) {
        const now = clock.now();
        if (!validTime(now)) break;
        let lease;
        try {
          lease = await inboundEvents.claimDispatch({
            messageId: message.message_id,
            workerId,
            now,
            leaseExpiresAt: new Date(Date.parse(now) + 30000).toISOString()
          });
        } catch {
          counts.claimErrors += 1;
          continue;
        }
        if (!lease) continue;

        let body;
        let opened;
        try {
          opened = await artifactSealer.open({
            ciphertext: lease.payload_ciphertext,
            hash: lease.payload_hash
          }, {ownerId:lease.recipient_identity_id,eventId:lease.inbound_event_id,messageId:lease.message_id,purpose:"outbound_reply"});
          const buttonsValid = opened?.buttons === undefined || (Array.isArray(opened.buttons) &&
            opened.buttons.length >= 1 && opened.buttons.length <= 3 &&
            opened.buttons.every(button => button && button.type === "reply" &&
              valid(button.buttonId,256) && valid(button.buttonText,25)));
          if (!opened || typeof opened.body !== "string" ||
              opened.body.length === 0 || opened.body.length > 12000 || !buttonsValid) {
            throw new Error("Invalid sealed reply");
          }
          body = opened.body;
        } catch {
          const failed = await inboundEvents.markFailed({
            messageId: lease.message_id,
            workerId,
            fencingToken: lease.fencing_token,
            failureCode: "OUTBOUND_PAYLOAD_UNREADABLE",
            failedAt: clock.now()
          });
          if (failed) counts.failed += 1;
          else counts.leaseLost += 1;
          continue;
        }

        counts.attempted += 1;
        let sendResult;
        try {
          sendResult = await deliveryPort.send({
            channel: lease.channel,
            recipientIdentityId: lease.recipient_identity_id,
            body,
            ...(opened.buttons ? { buttons: opened.buttons } : {}),
            idempotencyKey: lease.idempotency_key
          });
        } catch {
          sendResult = null;
        }

        if (sendResult?.outcome === "accepted" && valid(sendResult.providerMessageId) && valid(sendResult.providerAccountId)) {
          const saved = await inboundEvents.markSent({
            messageId: lease.message_id,
            workerId,
            fencingToken: lease.fencing_token,
            providerMessageId: sendResult.providerMessageId,
            providerAccountId: sendResult.providerAccountId,
            sentAt: clock.now()
          });
          if (saved) {
            counts.sent += 1;
            try {
              await inboundEvents.markCompleted({
                eventId: lease.inbound_event_id,
                outcomeCode: "REPLY_DELIVERED",
                completedAt: clock.now()
              });
            } catch {
              counts.finaliseErrors += 1;
            }
          } else counts.leaseLost += 1;
          continue;
        }

        if (sendResult?.outcome === "retryable_not_sent" && sendResult.definitive === true) {
          const released = await inboundEvents.releaseDispatch({messageId:lease.message_id,workerId,fencingToken:lease.fencing_token,updatedAt:clock.now()});
          if (released) counts.requeued += 1;
          else counts.leaseLost += 1;
          continue;
        }

        if (sendResult?.outcome === "definitely_not_sent" && sendResult.definitive === true) {
          const failed = await inboundEvents.markFailed({
            messageId: lease.message_id,
            workerId,
            fencingToken: lease.fencing_token,
            failureCode: valid(sendResult.code, 120) ? sendResult.code : "PROVIDER_REJECTED_BEFORE_SEND",
            failedAt: clock.now()
          });
          if (failed) counts.failed += 1;
          else counts.leaseLost += 1;
          continue;
        }

        const unknown = await inboundEvents.markUnknown({
          messageId: lease.message_id,
          workerId,
          fencingToken: lease.fencing_token,
          updatedAt: clock.now()
        });
        if (unknown) counts.unknown += 1;
        else counts.leaseLost += 1;
      }

      return Object.freeze({ outcome: "processed", ...counts });
    }
  });
}
