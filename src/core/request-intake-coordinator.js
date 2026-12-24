import { CORE_INTAKE_CAPABILITY_REF } from "./default-capability-catalogue.js";

/**
 * Creates one durable intake task per inbound event. This is not a domain
 * capability resolution and cannot authorise preparation or external actions.
 */
export function createRequestIntakeCoordinator({ taskService, capabilityRegistry }) {
  if (!taskService || typeof taskService.create !== "function" || typeof taskService.transition !== "function") {
    throw new TypeError("Shared task service is required");
  }
  if (!capabilityRegistry || typeof capabilityRegistry.resolveCapability !== "function") {
    throw new TypeError("Runtime capability registry is required");
  }
  if (!capabilityRegistry.resolveCapability(CORE_INTAKE_CAPABILITY_REF)) {
    throw new TypeError("Core intake capability is not registered");
  }

  return Object.freeze({
    async coordinate({ actorId, eventId, outcome }) {
      const created = await taskService.create({
        actorId,
        capabilityRef: CORE_INTAKE_CAPABILITY_REF,
        correlationId: eventId
      });
      if (!created || !["created", "existing"].includes(created.outcome) || !created.task) {
        return Object.freeze({ outcome: "rejected", code: created?.code ?? "INTAKE_TASK_UNAVAILABLE" });
      }

      let task = created.task;
      if (task.status === "RECEIVED") {
        const understood = await taskService.transition({
          task, actorId, expectedVersion: task.version, nextStatus: "UNDERSTANDING"
        });
        if (understood?.outcome !== "transitioned") {
          return Object.freeze({ outcome: "rejected", code: understood?.code ?? "INTAKE_TASK_TRANSITION_FAILED" });
        }
        task = understood.task;
      }
      if (outcome === "clarification_required" && task.status === "UNDERSTANDING") {
        const needsInput = await taskService.transition({
          task, actorId, expectedVersion: task.version, nextStatus: "NEEDS_INPUT"
        });
        if (needsInput?.outcome !== "transitioned") {
          return Object.freeze({ outcome: "rejected", code: needsInput?.code ?? "INTAKE_TASK_TRANSITION_FAILED" });
        }
        task = needsInput.task;
      }
      return Object.freeze({ outcome: "recorded", taskId: task.taskId, taskStatus: task.status });
    }
  });
}
