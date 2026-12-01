/**
 * Hardware Monitoring & Browser Capability Ingestion Service.
 * Manages per-session HardwareMonitoringSnapshot and BrowserCapabilityTelemetry,
 * feeds confirmed hardware/browser anomalies through the unified IncidentEngine
 * and Composite Risk Aggregator, and broadcasts updates to the Examiner Dashboard.
 */

import type {
  BrowserCapabilityTelemetry,
  HardwareEventRecord,
  HardwareMonitoringSnapshot,
} from "@verity/proctoring-contracts";
import { SOCKET_EVENTS } from "@verity/shared";
import { emitToAttempt } from "../realtime.service.js";
import { processIncidentSignals, getActiveIncidents, getResolvedIncidents, type IncidentSignal } from "./incident-engine.service.js";
import { evaluateCompositeRisk } from "./risk-scoring.service.js";
import { updateSessionBrowserCapabilities, updateSessionHardwareMonitoring } from "./ai-worker.service.js";
import { logLabEvent } from "./lab-session.service.js";

const hardwareSnapshots = new Map<string, HardwareMonitoringSnapshot>();
const browserTelemetry = new Map<string, BrowserCapabilityTelemetry>();

export function clearHardwareAndBrowserState(sessionId: string): void {
  hardwareSnapshots.delete(sessionId);
  browserTelemetry.delete(sessionId);
}

export function getDefaultHardwareSnapshot(consentGranted = false): HardwareMonitoringSnapshot {
  return {
    status: consentGranted ? "INACTIVE" : "INACTIVE",
    consentGranted,
    platform: process.platform,
    companionConnected: false,
    lastHeartbeatAt: null,
    sensorStatus: {
      USB: "UNKNOWN",
      DISPLAY: "UNKNOWN",
      ETHERNET: "UNKNOWN",
      HIGH_SPEED_BUS: "UNKNOWN",
      REMOVABLE_STORAGE: "UNKNOWN",
      POWER: "UNKNOWN",
    },
    startupInventory: [],
    liveDevices: [],
    recentEvents: [],
    limitationNotice:
      "Hardware monitor companion not connected. OS reports connected devices/links only; unsupported queries report UNKNOWN.",
  };
}

export function getHardwareSnapshot(sessionId: string): HardwareMonitoringSnapshot {
  return hardwareSnapshots.get(sessionId) || getDefaultHardwareSnapshot(false);
}

export function ingestHardwareSnapshot(sessionId: string, snapshot: HardwareMonitoringSnapshot): HardwareMonitoringSnapshot {
  hardwareSnapshots.set(sessionId, snapshot);
  updateSessionHardwareMonitoring(sessionId, snapshot);
  emitToAttempt(sessionId, "proctoring:hardware_snapshot", snapshot);
  return snapshot;
}

export function ingestHardwareEvents(
  sessionId: string,
  events: HardwareEventRecord[],
  snapshot?: HardwareMonitoringSnapshot,
): void {
  if (snapshot) {
    hardwareSnapshots.set(sessionId, snapshot);
    updateSessionHardwareMonitoring(sessionId, snapshot);
    emitToAttempt(sessionId, "proctoring:hardware_snapshot", snapshot);
  }

  const now = Date.now();
  const signals: IncidentSignal[] = [];

  for (const ev of events) {
    emitToAttempt(sessionId, "proctoring:hardware_event", ev);
    logLabEvent(sessionId, `hardware_${ev.category.toLowerCase()}_${ev.action.toLowerCase()}`, {
      category: ev.category,
      action: ev.action,
      deviceName: ev.deviceName,
      vidPid: ev.vidPid,
      connectedAtStartup: ev.connectedAtStartup,
    });

    // Only raise integrity incidents for newly connected external devices during the exam
    if (!ev.connectedAtStartup && ev.action === "CONNECTED" && ev.category !== "POWER") {
      const severity = ev.category === "DISPLAY" || ev.category === "REMOVABLE_STORAGE" ? "HIGH" : "MEDIUM";
      signals.push({
        incidentKey: `HW_${ev.category}_${ev.deviceId}`,
        type: "HARDWARE_DEVICE_CONNECTED",
        severity,
        confidence: 0.98,
        message: `External ${ev.category} connected: ${ev.deviceName}`,
        evidence: {
          category: ev.category,
          deviceId: ev.deviceId,
          deviceName: ev.deviceName,
          vidPid: ev.vidPid,
        },
        updateCooldownMs: 10_000,
        resolutionGraceMs: 1_000,
      });
    }
  }

  if (signals.length > 0) {
    const res = processIncidentSignals(sessionId, signals, now);
    for (const item of res.emitted) {
      emitToAttempt(sessionId, SOCKET_EVENTS.proctoringIncident, item.record);
    }
    evaluateCompositeRisk(sessionId, res.activeIncidents, res.resolvedIncidents, now);
  }
}

export function ingestBrowserCapabilityEvent(
  sessionId: string,
  payload: {
    eventType: "TAB_HIDDEN" | "TAB_VISIBLE" | "WINDOW_BLUR" | "WINDOW_FOCUS" | "FULLSCREEN_EXIT" | "SCREEN_SHARE_STOPPED" | "HEARTBEAT";
    capabilities: BrowserCapabilityTelemetry;
  },
  sameBrowserTestMode = false,
): void {
  const enrichedCaps = {
    ...payload.capabilities,
    sameBrowserTestMode,
  };
  browserTelemetry.set(sessionId, enrichedCaps);
  updateSessionBrowserCapabilities(sessionId, enrichedCaps);

  const now = Date.now();
  const signals: IncidentSignal[] = [];

  if (payload.eventType === "TAB_HIDDEN") {
    logLabEvent(sessionId, "tab_hidden", {
      tabSwitchCount: payload.capabilities.tabSwitchCount,
      sameBrowserTestMode,
      source: sameBrowserTestMode ? "same_browser_test_mode" : "browser_visibility",
    }, sameBrowserTestMode);
    if (!sameBrowserTestMode) {
      signals.push({
        incidentKey: "TAB_SWITCH",
        type: "TAB_SWITCH",
        severity: "HIGH",
        confidence: 0.99,
        message: `Candidate switched away from examination tab (count: ${payload.capabilities.tabSwitchCount})`,
        evidence: { tabSwitchCount: payload.capabilities.tabSwitchCount },
        resolutionGraceMs: 1500,
      });
    }
  } else if (payload.eventType === "WINDOW_BLUR") {
    logLabEvent(sessionId, "window_blur", {
      focusLossCount: payload.capabilities.focusLossCount,
      sameBrowserTestMode,
      source: sameBrowserTestMode ? "same_browser_test_mode" : "window_focus",
    }, sameBrowserTestMode);
    if (!sameBrowserTestMode) {
      signals.push({
        incidentKey: "WINDOW_BLUR",
        type: "WINDOW_BLUR",
        severity: "MEDIUM",
        confidence: 0.95,
        message: `Examination window lost focus (count: ${payload.capabilities.focusLossCount})`,
        evidence: { focusLossCount: payload.capabilities.focusLossCount },
        resolutionGraceMs: 1500,
      });
    }
  } else if (payload.eventType === "SCREEN_SHARE_STOPPED") {
    logLabEvent(sessionId, "screen_capture_stopped", {}, false);
    signals.push({
      incidentKey: "SCREEN_SHARE_STOPPED",
      type: "SCREEN_SHARE_STOPPED",
      severity: "CRITICAL",
      confidence: 1.0,
      message: "Candidate screen sharing stopped or track ended",
      evidence: { displaySurface: payload.capabilities.displaySurface },
      resolutionGraceMs: 2000,
    });
  }

  // If TAB_VISIBLE or WINDOW_FOCUS, process empty signals so active TAB_SWITCH / WINDOW_BLUR can resolve after hysteresis
  const res = processIncidentSignals(sessionId, signals, now);
  for (const item of res.emitted) {
    emitToAttempt(sessionId, SOCKET_EVENTS.proctoringIncident, item.record);
  }
  evaluateCompositeRisk(
    sessionId,
    getActiveIncidents(sessionId),
    getResolvedIncidents(sessionId),
    now,
  );
}
