export * from "./enums.js";
export * from "./journey.js";
export * from "./dto.js";
export * from "./schemas/common.js";
export * from "./schemas/auth.js";
export * from "./schemas/candidate.js";
export * from "./schemas/journey.js";
export * from "./schemas/admin.js";

/** Socket.IO event names shared by server and client. */
export const SOCKET_EVENTS = {
  notification: "notification:new",
  applicationUpdated: "application:updated",
  examPaused: "exam:paused",
  examResumed: "exam:resumed",
  examTerminated: "exam:terminated",
  examWarning: "exam:warning",
  proctoringIncident: "proctoring:incident",
  proctoringHealth: "proctoring:health",
  proctorChunkReceived: "proctor:chunk_received",
  proctorEventReceived: "proctor:event_received",
} as const;

export function resolveProctoringRoomName(tenantId: string, attemptId: string): string {
  return `exam-${tenantId}-${attemptId}`;
}
