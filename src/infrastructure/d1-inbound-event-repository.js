function changedExactlyOnce(result) {
  return result !== null && typeof result === "object" &&
    result.success !== false && result.meta !== null &&
    typeof result.meta === "object" && result.meta.changes === 1;
}

function valid(value, max = 200) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

function validTime(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value));
}

function validCiphertext(value) {
  return value instanceof Uint8Array && value.byteLength > 0;
}

function statement(db, sql, values) {
  return db.prepare(sql).bind(...values);
}

/**
 * Durable inbox and reply-outbox persistence.
 *
 * Processing and dispatch claims return their fencing token from the same
 * UPDATE ... RETURNING statement that acquires the lease. Every subsequent
 * mutation checks both owner and token. Provider sends are deliberately
 * outside this repository; callers must persist before dispatch and reconcile
 * UNKNOWN outcomes before any retry.
 */
export function createD1InboundEventRepository(db) {
  if (!db || typeof db.prepare !== "function" || typeof db.batch !== "function") {
    throw new TypeError("A Cloudflare D1 database binding is required");
  }

  return Object.freeze({
    async claim({ eventId, channel, providerEventId, actorId, identityId, eventType, receivedAt, payloadHash = null }) {
      if (!valid(eventId) || !valid(channel, 80) || !valid(providerEventId) ||
          !valid(actorId) || !valid(identityId) || !valid(eventType, 80) ||
          !validTime(receivedAt) || (payloadHash !== null && !/^sha256:[a-f0-9]{64}$/i.test(payloadHash))) {
        return Object.freeze({ outcome: "rejected", code: "INVALID_INBOUND_EVENT" });
      }

      const result = await statement(db,
        "INSERT INTO inbound_events (event_id,channel,provider_event_id,actor_id,identity_id,event_type,payload_hash,received_at,status) " +
        "VALUES (?,?,?,?,?,?,?,?,'RECEIVED') ON CONFLICT(channel,provider_event_id) DO NOTHING",
        [eventId, channel, providerEventId, actorId, identityId, eventType, payloadHash, receivedAt]
      ).run();

      if (changedExactlyOnce(result)) return Object.freeze({ outcome: "claimed" });
      if (result?.success === false) throw new Error("D1 inbound event claim failed");
      if (result?.meta?.changes === 0) return Object.freeze({ outcome: "duplicate" });
      throw new Error("D1 inbound event claim outcome is ambiguous");
    },

    async getByProviderEvent({ channel, providerEventId }) {
      if (!valid(channel, 80) || !valid(providerEventId)) return null;
      return await statement(db,
        "SELECT event_id,actor_id,identity_id,event_type,payload_hash,thread_id,task_id,status,outcome_code,result_ciphertext,result_hash,fencing_token,lease_expires_at " +
        "FROM inbound_events WHERE channel=? AND provider_event_id=?",
        [channel, providerEventId]
      ).first() ?? null;
    },

    async claimProcessing({ eventId, workerId, now, leaseExpiresAt }) {
      if (!valid(eventId) || !valid(workerId) || !validTime(now) ||
          !validTime(leaseExpiresAt) || Date.parse(leaseExpiresAt) <= Date.parse(now)) return null;

      // RETURNING couples the acquired fencing token to this exact atomic claim.
      return await statement(db,
        "UPDATE inbound_events SET status='PROCESSING',processing_owner=?,fencing_token=fencing_token+1,lease_expires_at=? " +
        "WHERE event_id=? AND (status='RECEIVED' OR (status='PROCESSING' AND lease_expires_at<=?)) " +
        "RETURNING event_id,fencing_token,processing_owner,lease_expires_at",
        [workerId, leaseExpiresAt, eventId, now]
      ).first() ?? null;
    },

    async persistInterpretation({ eventId, workerId, fencingToken, taskId, threadId, resultCiphertext, resultHash }) {
      const hasNoTaskAssociation = taskId == null && threadId == null;
      const hasTaskAssociation = valid(taskId) && valid(threadId);
      if (!valid(eventId) || !valid(workerId) || !Number.isSafeInteger(fencingToken) ||
          fencingToken < 1 || (!hasNoTaskAssociation && !hasTaskAssociation) ||
          !validCiphertext(resultCiphertext) || !valid(resultHash, 256)) return false;

      const result = await statement(db,
        "UPDATE inbound_events SET task_id=?,thread_id=?,result_ciphertext=?,result_hash=?,status='RESPONSE_PENDING',processing_owner=NULL,lease_expires_at=NULL " +
        "WHERE event_id=? AND status='PROCESSING' AND processing_owner=? AND fencing_token=? AND result_ciphertext IS NULL",
        [taskId, threadId, resultCiphertext, resultHash, eventId, workerId, fencingToken]
      ).run();
      return changedExactlyOnce(result);
    },

    async enqueueResponses({ eventId, channel, recipientIdentityId, responses, createdAt }) {
      if (!valid(eventId) || !valid(channel, 80) || !valid(recipientIdentityId) ||
          !validTime(createdAt) || !Array.isArray(responses) || responses.length < 1 ||
          responses.length > 20) return false;

      const seen = new Set();
      const statements = [];
      for (let i = 0; i < responses.length; i += 1) {
        const response = responses[i];
        if (!response || !valid(response.messageId) || !valid(response.idempotencyKey, 512) ||
            !valid(response.payloadHash, 256) || !validCiphertext(response.payloadCiphertext) ||
            seen.has(response.idempotencyKey)) return false;
        seen.add(response.idempotencyKey);
        statements.push(statement(db,
          "INSERT INTO outbound_messages (message_id,inbound_event_id,response_index,channel,recipient_identity_id,payload_ciphertext,payload_hash,idempotency_key,status,created_at,updated_at) " +
          "SELECT ?,?,?,?,?,?,?,?,'READY',?,? FROM inbound_events WHERE event_id=? AND status='RESPONSE_PENDING' AND channel=? AND identity_id=? " +
          "ON CONFLICT(inbound_event_id,response_index) DO NOTHING",
          [response.messageId, eventId, i, channel, recipientIdentityId, response.payloadCiphertext,
            response.payloadHash, response.idempotencyKey, createdAt, createdAt, eventId, channel, recipientIdentityId]
        ));
      }

      const results = await db.batch(statements);
      if (!Array.isArray(results) || results.length !== statements.length) {
        throw new Error("D1 outbox batch outcome is ambiguous");
      }
      // A zero-change insert may mean either an idempotent duplicate or that
      // the parent event was not RESPONSE_PENDING. Read back every row and
      // compare immutable identifiers/hashes before accepting either case.
      for (let i = 0; i < results.length; i += 1) {
        const result = results[i];
        if (result?.success === false || ![0, 1].includes(result?.meta?.changes)) {
          throw new Error("D1 outbox insert failed or was ambiguous");
        }
        const response = responses[i];
        const stored = await statement(db,
          "SELECT o.message_id,o.channel,o.recipient_identity_id,o.idempotency_key,o.payload_hash,e.status AS event_status " +
          "FROM outbound_messages o JOIN inbound_events e ON e.event_id=o.inbound_event_id " +
          "WHERE o.inbound_event_id=? AND o.response_index=?",
          [eventId, i]
        ).first();
        if (!stored || stored.event_status !== "RESPONSE_PENDING" ||
            stored.message_id !== response.messageId ||
            stored.channel !== channel ||
            stored.recipient_identity_id !== recipientIdentityId ||
            stored.idempotency_key !== response.idempotencyKey ||
            stored.payload_hash !== response.payloadHash) return false;
      }
      return true;
    },

    async listReadyForDispatch({ limit = 25 }) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) return [];
      const result = await db.prepare(
        "SELECT message_id,inbound_event_id,response_index,channel,recipient_identity_id,payload_hash,idempotency_key,created_at " +
        "FROM outbound_messages WHERE status='READY' ORDER BY created_at,message_id LIMIT ?"
      ).bind(limit).all();
      if (result?.success === false || !Array.isArray(result?.results)) {
        throw new Error("D1 ready outbox query failed or was ambiguous");
      }
      return result.results;
    },

    async listUnknownForReconciliation({ limit = 25 }) {
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) return [];
      const result = await db.prepare(
        "SELECT message_id,inbound_event_id,response_index,channel,recipient_identity_id,payload_hash,idempotency_key,attempt_count,updated_at " +
        "FROM outbound_messages WHERE status='UNKNOWN' ORDER BY updated_at,message_id LIMIT ?"
      ).bind(limit).all();
      if (result?.success === false || !Array.isArray(result?.results)) {
        throw new Error("D1 unknown outbox query failed or was ambiguous");
      }
      return result.results;
    },

    async claimDispatch({ messageId, workerId, now, leaseExpiresAt }) {
      if (!valid(messageId) || !valid(workerId) || !validTime(now) ||
          !validTime(leaseExpiresAt) || Date.parse(leaseExpiresAt) <= Date.parse(now)) return null;

      return await statement(db,
        "UPDATE outbound_messages SET status='DISPATCHING',dispatch_owner=?,fencing_token=fencing_token+1," +
        "lease_expires_at=?,attempt_count=attempt_count+1,updated_at=? " +
        "WHERE message_id=? AND status='READY' " +
        "RETURNING message_id,inbound_event_id,channel,recipient_identity_id,payload_ciphertext,payload_hash,idempotency_key,fencing_token,dispatch_owner,attempt_count",
        [workerId, leaseExpiresAt, now, messageId]
      ).first() ?? null;
    },

    async expireDispatchLeases({ now }) {
      if (!validTime(now)) return 0;
      const result = await statement(db,
        "UPDATE outbound_messages SET status='UNKNOWN',dispatch_owner=NULL,lease_expires_at=NULL,updated_at=? " +
        "WHERE status IN ('DISPATCHING','RECONCILING') AND lease_expires_at<=?",
        [now, now]
      ).run();
      if (result?.success === false || !Number.isSafeInteger(result?.meta?.changes)) {
        throw new Error("D1 expired dispatch lease reconciliation is ambiguous");
      }
      return result.meta.changes;
    },

    async claimReconciliation({ messageId, workerId, now, leaseExpiresAt }) {
      if (!valid(messageId) || !valid(workerId) || !validTime(now) ||
          !validTime(leaseExpiresAt) || Date.parse(leaseExpiresAt) <= Date.parse(now)) return null;
      return await statement(db,
        "UPDATE outbound_messages SET status='RECONCILING',dispatch_owner=?,fencing_token=fencing_token+1," +
        "lease_expires_at=?,updated_at=? WHERE message_id=? AND status='UNKNOWN' " +
        "RETURNING message_id,inbound_event_id,channel,recipient_identity_id,payload_hash,idempotency_key,fencing_token,dispatch_owner,attempt_count",
        [workerId, leaseExpiresAt, now, messageId]
      ).first() ?? null;
    },

    async markReconciledSent({ messageId, workerId, fencingToken, providerMessageId, providerAccountId, reconciledAt }) {
      if (!valid(messageId) || !valid(workerId) || !Number.isSafeInteger(fencingToken) ||
          fencingToken < 1 || !valid(providerMessageId) || !valid(providerAccountId) || !validTime(reconciledAt)) return false;
      const result = await statement(db,
        "UPDATE outbound_messages SET status='SENT',provider_message_id=?,provider_account_id=?,sent_at=?,updated_at=?,dispatch_owner=NULL,lease_expires_at=NULL " +
        "WHERE message_id=? AND status='RECONCILING' AND dispatch_owner=? AND fencing_token=?",
        [providerMessageId, providerAccountId, reconciledAt, reconciledAt, messageId, workerId, fencingToken]
      ).run();
      return changedExactlyOnce(result);
    },

    async markReconciledNotSent({ messageId, workerId, fencingToken, reconciledAt }) {
      if (!valid(messageId) || !valid(workerId) || !Number.isSafeInteger(fencingToken) ||
          fencingToken < 1 || !validTime(reconciledAt)) return false;
      const result = await statement(db,
        "UPDATE outbound_messages SET status='READY',provider_message_id=NULL,provider_account_id=NULL,sent_at=NULL,updated_at=?,dispatch_owner=NULL,lease_expires_at=NULL " +
        "WHERE message_id=? AND status='RECONCILING' AND dispatch_owner=? AND fencing_token=?",
        [reconciledAt, messageId, workerId, fencingToken]
      ).run();
      return changedExactlyOnce(result);
    },

    async markReconciliationInconclusive({ messageId, workerId, fencingToken, reconciledAt }) {
      if (!valid(messageId) || !valid(workerId) || !Number.isSafeInteger(fencingToken) ||
          fencingToken < 1 || !validTime(reconciledAt)) return false;
      const result = await statement(db,
        "UPDATE outbound_messages SET status='UNKNOWN',updated_at=?,dispatch_owner=NULL,lease_expires_at=NULL " +
        "WHERE message_id=? AND status='RECONCILING' AND dispatch_owner=? AND fencing_token=?",
        [reconciledAt, messageId, workerId, fencingToken]
      ).run();
      return changedExactlyOnce(result);
    },

    async markSent({ messageId, workerId, fencingToken, providerMessageId, providerAccountId, sentAt }) {
      if (!valid(messageId) || !valid(workerId) || !Number.isSafeInteger(fencingToken) ||
          fencingToken < 1 || !valid(providerMessageId) || !valid(providerAccountId) || !validTime(sentAt)) return false;
      const result = await statement(db,
        "UPDATE outbound_messages SET status='SENT',provider_message_id=?,provider_account_id=?,sent_at=?,updated_at=?,dispatch_owner=NULL,lease_expires_at=NULL " +
        "WHERE message_id=? AND status='DISPATCHING' AND dispatch_owner=? AND fencing_token=?",
        [providerMessageId, providerAccountId, sentAt, sentAt, messageId, workerId, fencingToken]
      ).run();
      return changedExactlyOnce(result);
    },

    async releaseDispatch({ messageId, workerId, fencingToken, updatedAt }) {
      if (!valid(messageId) || !valid(workerId) || !Number.isSafeInteger(fencingToken) ||
          fencingToken < 1 || !validTime(updatedAt)) return false;
      const result = await statement(db,
        "UPDATE outbound_messages SET status='READY',updated_at=?,dispatch_owner=NULL,lease_expires_at=NULL " +
        "WHERE message_id=? AND status='DISPATCHING' AND dispatch_owner=? AND fencing_token=?",
        [updatedAt, messageId, workerId, fencingToken]
      ).run();
      return changedExactlyOnce(result);
    },

    async markFailed({ messageId, workerId, fencingToken, failureCode, failedAt }) {
      if (!valid(messageId) || !valid(workerId) || !Number.isSafeInteger(fencingToken) ||
          fencingToken < 1 || !valid(failureCode, 120) || !validTime(failedAt)) return false;
      const result = await statement(db,
        "UPDATE outbound_messages SET status='FAILED',updated_at=?,dispatch_owner=NULL,lease_expires_at=NULL " +
        "WHERE message_id=? AND status='DISPATCHING' AND dispatch_owner=? AND fencing_token=?",
        [failedAt, messageId, workerId, fencingToken]
      ).run();
      return changedExactlyOnce(result);
    },

    async markUnknown({ messageId, workerId, fencingToken, updatedAt }) {
      if (!valid(messageId) || !valid(workerId) || !Number.isSafeInteger(fencingToken) ||
          fencingToken < 1 || !validTime(updatedAt)) return false;
      const result = await statement(db,
        "UPDATE outbound_messages SET status='UNKNOWN',updated_at=?,dispatch_owner=NULL,lease_expires_at=NULL " +
        "WHERE message_id=? AND status='DISPATCHING' AND dispatch_owner=? AND fencing_token=?",
        [updatedAt, messageId, workerId, fencingToken]
      ).run();
      return changedExactlyOnce(result);
    },

    async completeWithoutReply({ eventId, workerId, fencingToken, outcomeCode, completedAt }) {
      if (!valid(eventId) || !valid(workerId) || !Number.isSafeInteger(fencingToken) ||
          fencingToken < 1 || !valid(outcomeCode, 120) || !validTime(completedAt)) return false;
      const result = await statement(db,
        "UPDATE inbound_events SET status='COMPLETED',outcome_code=?,completed_at=?,processing_owner=NULL,lease_expires_at=NULL " +
        "WHERE event_id=? AND status='PROCESSING' AND processing_owner=? AND fencing_token=? " +
        "AND NOT EXISTS (SELECT 1 FROM outbound_messages WHERE inbound_event_id=?)",
        [outcomeCode, completedAt, eventId, workerId, fencingToken, eventId]
      ).run();
      return changedExactlyOnce(result);
    },

    async markCompleted({ eventId, outcomeCode, completedAt }) {
      if (!valid(eventId) || !valid(outcomeCode, 120) || !validTime(completedAt)) return false;
      const result = await statement(db,
        "UPDATE inbound_events SET status='COMPLETED',outcome_code=?,completed_at=? " +
        "WHERE event_id=? AND status='RESPONSE_PENDING' " +
        "AND NOT EXISTS (SELECT 1 FROM outbound_messages WHERE inbound_event_id=? AND status<>'SENT')",
        [outcomeCode, completedAt, eventId, eventId]
      ).run();
      return changedExactlyOnce(result);
    }
  });
}
