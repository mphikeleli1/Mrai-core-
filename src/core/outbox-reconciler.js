function valid(value, max = 200) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}
function validTime(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

/**
 * Resolves uncertain provider sends using authoritative lookup only.
 * This service never sends messages. "not_found" is actionable only when
 * the provider explicitly attests the lookup is final and complete.
 */
export function createOutboxReconciler({ inboundEvents, deliveryPort, clock }) {
  if (!inboundEvents ||
      typeof inboundEvents.listUnknownForReconciliation !== "function" ||
      typeof inboundEvents.claimReconciliation !== "function" ||
      typeof inboundEvents.markReconciledSent !== "function" ||
      typeof inboundEvents.markReconciledNotSent !== "function" ||
      typeof inboundEvents.markReconciliationInconclusive !== "function" ||
      typeof inboundEvents.markCompleted !== "function") {
    throw new TypeError("Complete outbox reconciliation repository port is required");
  }
  if (!deliveryPort || typeof deliveryPort.readiness !== "function" ||
      typeof deliveryPort.reconcile !== "function") {
    throw new TypeError("deliveryPort readiness/reconcile are required");
  }
  if (!clock || typeof clock.now !== "function") throw new TypeError("clock.now is required");

  return Object.freeze({
    async reconcileBatch({ workerId, limit = 25 }) {
      if (!valid(workerId) || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        return Object.freeze({ outcome: "rejected", code: "INVALID_RECONCILIATION_REQUEST" });
      }

      let readiness;
      try { readiness = await deliveryPort.readiness(); }
      catch { return Object.freeze({ outcome: "provider_unavailable", checked: 0 }); }
      if (readiness !== "VERIFIED") {
        return Object.freeze({ outcome: "provider_not_ready", readiness, checked: 0 });
      }

      let messages;
      try { messages = await inboundEvents.listUnknownForReconciliation({ limit }); }
      catch { return Object.freeze({ outcome: "outbox_unavailable", checked: 0 }); }

      const counts = { checked: 0, confirmedSent: 0, confirmedNotSent: 0, inconclusive: 0, claimErrors: 0, leaseLost: 0, finaliseErrors: 0 };
      for (const message of messages) {
        const now = clock.now();
        if (!validTime(now)) break;
        let lease;
        try {
          lease = await inboundEvents.claimReconciliation({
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

        let result;
        try {
          result = await deliveryPort.reconcile({
            channel: lease.channel,
            recipientIdentityId: lease.recipient_identity_id,
            idempotencyKey: lease.idempotency_key,
            payloadHash: lease.payload_hash,
            priorAttemptCount: lease.attempt_count
          });
        } catch {
          result = null;
        }
        counts.checked += 1;
        const reconciledAt = clock.now();

        if (result?.outcome === "delivered" &&
            result.authoritative === true && valid(result.providerMessageId) && valid(result.providerAccountId)) {
          const saved = await inboundEvents.markReconciledSent({
            messageId: lease.message_id,
            workerId,
            fencingToken: lease.fencing_token,
            providerMessageId: result.providerMessageId,
            providerAccountId: result.providerAccountId,
            reconciledAt
          });
          if (saved) {
            counts.confirmedSent += 1;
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

        if (result?.outcome === "not_delivered" &&
            result.authoritative === true && result.final === true) {
          const saved = await inboundEvents.markReconciledNotSent({
            messageId: lease.message_id,
            workerId,
            fencingToken: lease.fencing_token,
            reconciledAt
          });
          if (saved) counts.confirmedNotSent += 1;
          else counts.leaseLost += 1;
          continue;
        }

        const saved = await inboundEvents.markReconciliationInconclusive({
          messageId: lease.message_id,
          workerId,
          fencingToken: lease.fencing_token,
          reconciledAt
        });
        if (saved) counts.inconclusive += 1;
        else counts.leaseLost += 1;
      }

      return Object.freeze({ outcome: "processed", ...counts });
    }
  });
}
