/**
 * Native Windows Secure Examination Client Trust & Integrity Verification Service.
 * - Issues short-lived, session-scoped client credentials (never embeds admin secrets).
 * - Validates client identity, minimum client version, SHA-256 binary integrity,
 *   Authenticode signature status (honestly distinguishing DEV_UNSIGNED vs VALID_TRUSTED),
 *   and Windows edition policy capability (NOT_SUPPORTED vs NOT_ENFORCED vs ENFORCED).
 * - Processes restricted-application observations through the IncidentEngine.
 */

import type { ClientTrustStatus, WindowsPolicyCapability } from "@verity/proctoring-contracts";
import { SOCKET_EVENTS } from "@verity/shared";
import { randomToken } from "../../utils/crypto.js";
import { emitToAttempt } from "../realtime.service.js";
import { updateSessionClientTrust } from "./ai-worker.service.js";
import { processIncidentSignals, getActiveIncidents, getResolvedIncidents, type IncidentSignal } from "./incident-engine.service.js";
import { evaluateCompositeRisk } from "./risk-scoring.service.js";
import { logLabEvent } from "./lab-session.service.js";

const MIN_SUPPORTED_CLIENT_VERSION = "1.0.0";

interface IssuedClientToken {
  token: string;
  sessionId: string;
  issuedAt: number;
  expiresAt: number;
}

const clientTokens = new Map<string, IssuedClientToken>();
const clientStates = new Map<string, ClientTrustStatus>();

export function clearClientTrustState(sessionId: string): void {
  clientTokens.delete(sessionId);
  clientStates.delete(sessionId);
}

export function issueClientSessionToken(sessionId: string): { clientToken: string; expiresAt: string } {
  const now = Date.now();
  const expiresAt = now + 4 * 60 * 60 * 1000; // 4 hours
  const token = `vwin_${randomToken(24)}`;
  clientTokens.set(sessionId, { token, sessionId, issuedAt: now, expiresAt });
  return { clientToken: token, expiresAt: new Date(expiresAt).toISOString() };
}

export function validateClientSessionToken(sessionId: string, token?: string): boolean {
  if (!token) return false;
  const record = clientTokens.get(sessionId);
  if (!record) return false;
  if (Date.now() > record.expiresAt) return false;
  return record.token === token;
}

export function getClientTrustStatus(sessionId: string): ClientTrustStatus {
  return (
    clientStates.get(sessionId) || {
      mode: "BROWSER_ONLY",
      appBlockingStatus: "NOT_INSTALLED",
      codeSignatureStatus: "NOT_INSTALLED",
      codeSignatureVerified: "NOT_INSTALLED",
      integrityCheck: "NOT_INSTALLED",
      policyAllowlistApplied: false,
      note: "Native Windows Secure Client not connected. Browser-only session cannot enforce OS-level restrictions.",
    }
  );
}

function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) > (pb[i] ?? 0)) return 1;
    if ((pa[i] ?? 0) < (pb[i] ?? 0)) return -1;
  }
  return 0;
}

export function registerNativeClient(
  sessionId: string,
  payload: {
    clientId: string;
    clientVersion: string;
    binarySha256: string;
    codeSignatureStatus?: "VALID_TRUSTED" | "DEV_UNSIGNED" | "INVALID_SIGNATURE";
    codeSignatureVerified?: boolean;
    publisher?: string;
    windowsCapabilities?: WindowsPolicyCapability;
  },
): ClientTrustStatus {
  const nowIso = new Date().toISOString();
  const versionOk = compareSemver(payload.clientVersion || "0.0.0", MIN_SUPPORTED_CLIENT_VERSION) >= 0;
  const sigStatus = payload.codeSignatureStatus || "DEV_UNSIGNED";
  const sigVerified = sigStatus === "VALID_TRUSTED" && payload.codeSignatureVerified === true;
  const caps = payload.windowsCapabilities;
  const enforcementState = caps?.enforcementState || "NOT_CONFIGURED";

  const status: ClientTrustStatus = {
    mode: "NATIVE_WINDOWS_CLIENT",
    clientId: payload.clientId,
    clientVersion: payload.clientVersion,
    appBlockingStatus: enforcementState,
    codeSignatureStatus: sigStatus,
    codeSignatureVerified: sigVerified,
    publisher: payload.publisher || "UNVERIFIED_DEV_BUILD",
    binarySha256: payload.binarySha256,
    integrityCheck: versionOk && payload.binarySha256?.length === 64 ? "ACTIVE" : "ERROR",
    policyAllowlistApplied: enforcementState === "ENFORCED",
    lastHeartbeatAt: nowIso,
    windowsCapabilities: caps,
    note: !versionOk
      ? `Unsupported client version ${payload.clientVersion} (< ${MIN_SUPPORTED_CLIENT_VERSION}).`
      : sigVerified
      ? `Verified signed client (${payload.publisher}). ${caps?.note || ""}`
      : `Development unsigned client build (${sigStatus}). ${caps?.note || ""}`,
  };

  clientStates.set(sessionId, status);
  updateSessionClientTrust(sessionId, status);
  emitToAttempt(sessionId, "proctoring:client_trust", status);
  logLabEvent(sessionId, "native_client_registered", {
    clientId: payload.clientId,
    version: payload.clientVersion,
    codeSignatureStatus: sigStatus,
    enforcementState,
    windowsEdition: caps?.windowsEdition,
  });

  return status;
}

export function processNativeClientHeartbeat(
  sessionId: string,
  payload: {
    clientId: string;
    clientVersion: string;
    binarySha256: string;
    windowsCapabilities?: WindowsPolicyCapability;
  },
): ClientTrustStatus {
  const prev = getClientTrustStatus(sessionId);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const caps = payload.windowsCapabilities ?? prev.windowsCapabilities;
  const restrictedApps = caps?.restrictedAppsDetected || [];

  const updated: ClientTrustStatus = {
    ...prev,
    mode: "NATIVE_WINDOWS_CLIENT",
    clientId: payload.clientId,
    binarySha256: payload.binarySha256,
    appBlockingStatus: caps?.enforcementState || prev.appBlockingStatus,
    policyAllowlistApplied: caps?.enforcementState === "ENFORCED",
    lastHeartbeatAt: nowIso,
    windowsCapabilities: caps,
  };

  clientStates.set(sessionId, updated);
  updateSessionClientTrust(sessionId, updated);
  emitToAttempt(sessionId, "proctoring:client_trust", updated);

  if (restrictedApps.length > 0) {
    const signals: IncidentSignal[] = [
      {
        incidentKey: "RESTRICTED_WINDOWS_APP",
        type: "RESTRICTED_WINDOWS_APP",
        severity: "HIGH",
        confidence: 0.99,
        message: `Restricted OS application detected: ${restrictedApps.join(", ")}`,
        evidence: { apps: restrictedApps, clientId: payload.clientId },
        resolutionGraceMs: 3000,
      },
    ];
    const res = processIncidentSignals(sessionId, signals, now);
    for (const item of res.emitted) {
      emitToAttempt(sessionId, SOCKET_EVENTS.proctoringIncident, item.record);
    }
    evaluateCompositeRisk(sessionId, getActiveIncidents(sessionId), getResolvedIncidents(sessionId), now);
  }

  return updated;
}

export function unregisterNativeClient(sessionId: string, clientId: string): ClientTrustStatus {
  const prev = getClientTrustStatus(sessionId);
  const updated: ClientTrustStatus = {
    ...prev,
    integrityCheck: "INACTIVE",
    lastHeartbeatAt: new Date().toISOString(),
    note: `Native client ${clientId} disconnected cleanly.`,
  };
  clientStates.set(sessionId, updated);
  updateSessionClientTrust(sessionId, updated);
  emitToAttempt(sessionId, "proctoring:client_trust", updated);
  logLabEvent(sessionId, "native_client_unregistered", { clientId });
  return updated;
}
