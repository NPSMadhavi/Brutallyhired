/**
 * Intelligent Incident Lifecycle & Deduplication Engine.
 * Separates raw model detections from confirmed examiner-visible incidents.
 *
 * Lifecycle:
 *   DETECTED -> ONGOING -> RESOLVED
 *
 * Features:
 * - Deduplicates repeated detections of the same behaviour/object by `incidentKey`.
 * - Tracks `occurrenceCount`, `firstDetectedAt`, `lastUpdatedAt`, `resolvedAt`, `durationMs`.
 * - Enforces per-event cooldowns and configurable hysteresis before resolving.
 * - Never floods the examiner feed with frame-by-frame duplicate alerts.
 */

import type {
  AlertSeverity,
  ProctoringAlertRecord,
} from "@verity/proctoring-contracts";

export interface IncidentSignal {
  incidentKey: string;
  type: string;
  severity: AlertSeverity;
  confidence: number;
  message: string;
  evidence: Record<string, unknown>;
  /** Minimum ms between Socket.IO updates while ONGOING (default 4000ms) */
  updateCooldownMs?: number;
  /** Minimum ms condition must remain absent before transitioning to RESOLVED (default 2500ms) */
  resolutionGraceMs?: number;
}

interface ManagedIncident {
  record: ProctoringAlertRecord;
  lastEmittedAt: number;
  lastActiveAt: number;
  clearSince: number | null;
  updateCooldownMs: number;
  resolutionGraceMs: number;
}

const sessionIncidents = new Map<string, Map<string, ManagedIncident>>();
const resolvedHistory = new Map<string, ProctoringAlertRecord[]>();
let incidentSeq = 0;

export function clearIncidentEngine(sessionId: string): void {
  sessionIncidents.delete(sessionId);
  resolvedHistory.delete(sessionId);
}

export function getActiveIncidents(sessionId: string): ProctoringAlertRecord[] {
  const map = sessionIncidents.get(sessionId);
  if (!map) return [];
  return Array.from(map.values()).map((m) => m.record);
}

export function getResolvedIncidents(sessionId: string): ProctoringAlertRecord[] {
  return resolvedHistory.get(sessionId) || [];
}

/**
 * Processes the current frame/tick's active incident signals and returns
 * only the meaningful state transitions or throttled ongoing updates that
 * should be emitted over Socket.IO / persisted to the audit log.
 */
export function processIncidentSignals(
  sessionId: string,
  signals: IncidentSignal[],
  now = Date.now(),
): {
  emitted: Array<{ record: ProctoringAlertRecord; isNew: boolean; isResolution: boolean }>;
  activeIncidents: ProctoringAlertRecord[];
  resolvedIncidents: ProctoringAlertRecord[];
} {
  let map = sessionIncidents.get(sessionId);
  if (!map) {
    map = new Map();
    sessionIncidents.set(sessionId, map);
  }
  let resolvedList = resolvedHistory.get(sessionId);
  if (!resolvedList) {
    resolvedList = [];
    resolvedHistory.set(sessionId, resolvedList);
  }

  const activeKeysThisTick = new Set<string>();
  const emitted: Array<{ record: ProctoringAlertRecord; isNew: boolean; isResolution: boolean }> = [];

  for (const sig of signals) {
    activeKeysThisTick.add(sig.incidentKey);
    const existing = map.get(sig.incidentKey);
    const isoNow = new Date(now).toISOString();
    const cooldown = sig.updateCooldownMs ?? 4000;
    const grace = sig.resolutionGraceMs ?? 2500;

    if (!existing) {
      const record: ProctoringAlertRecord = {
        id: `inc-${++incidentSeq}-${now.toString(36)}`,
        incidentKey: sig.incidentKey,
        sessionId,
        type: sig.type,
        severity: sig.severity,
        state: "DETECTED",
        occurrenceCount: 1,
        firstDetectedAt: isoNow,
        lastUpdatedAt: isoNow,
        resolvedAt: null,
        durationMs: 0,
        confidence: Number(sig.confidence.toFixed(2)),
        message: sig.message,
        timestamp: isoNow,
        evidence: sig.evidence,
      };
      map.set(sig.incidentKey, {
        record,
        lastEmittedAt: now,
        lastActiveAt: now,
        clearSince: null,
        updateCooldownMs: cooldown,
        resolutionGraceMs: grace,
      });
      emitted.push({ record: { ...record }, isNew: true, isResolution: false });
    } else {
      existing.lastActiveAt = now;
      existing.clearSince = null;
      existing.record.state = "ONGOING";
      existing.record.occurrenceCount += 1;
      existing.record.lastUpdatedAt = isoNow;
      existing.record.timestamp = isoNow;
      existing.record.durationMs = now - new Date(existing.record.firstDetectedAt).getTime();
      existing.record.confidence = Number(
        Math.max(existing.record.confidence, sig.confidence).toFixed(2)
      );
      existing.record.message = sig.message;
      existing.record.evidence = { ...existing.record.evidence, ...sig.evidence };

      if (now - existing.lastEmittedAt >= existing.updateCooldownMs) {
        existing.lastEmittedAt = now;
        emitted.push({ record: { ...existing.record }, isNew: false, isResolution: false });
      }
    }
  }

  // Check hysteresis for incidents no longer triggered this tick
  for (const [key, managed] of Array.from(map.entries())) {
    if (activeKeysThisTick.has(key)) continue;

    if (managed.clearSince === null) {
      managed.clearSince = now;
    }

    if (now - managed.clearSince >= managed.resolutionGraceMs) {
      const isoNow = new Date(now).toISOString();
      managed.record.state = "RESOLVED";
      managed.record.resolvedAt = isoNow;
      managed.record.lastUpdatedAt = isoNow;
      managed.record.timestamp = isoNow;
      managed.record.durationMs = now - new Date(managed.record.firstDetectedAt).getTime();

      map.delete(key);
      resolvedList.unshift({ ...managed.record });
      if (resolvedList.length > 100) resolvedList.pop();

      emitted.push({ record: { ...managed.record }, isNew: false, isResolution: true });
    }
  }

  return {
    emitted,
    activeIncidents: Array.from(map.values()).map((m) => ({ ...m.record })),
    resolvedIncidents: [...resolvedList],
  };
}

