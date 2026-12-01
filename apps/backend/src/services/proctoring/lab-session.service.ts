import fs from "node:fs";
import path from "node:path";
import type { Request, Response } from "express";
import {
  findOrCreateLabUser,
  storeSessionToken,
} from "../session.service.js";
import { resolveProctoringRoomName } from "@verity/shared";
import type {
  LabSessionRecord,
  ProctoringPolicy,
  ProctoringEventRecord,
  SessionStateLabel,
  LiveKitTokenResponse,
  FrameIngestionResult,
  CalibrationSampleResult,
  CalibrationSummary,
} from "@verity/proctoring-contracts";
import { DEFAULT_PROCTORING_POLICY } from "@verity/proctoring-contracts";
import { env, isProd } from "../../config/env.js";
import { randomToken, sha256Hex } from "../../utils/crypto.js";
import { addMs, hours } from "../../utils/time.js";
import { logger } from "../../utils/logger.js";
import { SESSION_COOKIE_ADMIN, SESSION_COOKIE_CANDIDATE } from "../session.service.js";
import { proctoringToken } from "../livekit.service.js";
import {
  startAiWorkerSession,
  stopAiWorkerSession,
  getAiWorkerStatus,
  ingestCandidateFrame,
  setSessionCalibration,
} from "./ai-worker.service.js";
import {
  computeBaselineFromImageBuffer,
  setCandidateBaselineEmbedding,
  processLiveCandidateFrame,
  directMlLock,
} from "./onnx-pipeline.service.js";
import { runFaceMeshInference } from "./face-mesh.service.js";
import { checkFrameIntegrity } from "./integrity-audio.service.js";
import { detectUpperBodyPose } from "./body-pose.service.js";
import { loadImage } from "canvas";
import { emitToAttempt } from "../realtime.service.js";
import { HttpError } from "../../utils/errors.js";

const LAB_TENANT = "lab-tenant";
const PERSISTENCE_FILE = path.join(env.STORAGE_DIR, "lab-sessions.json");

interface PersistedData {
  sessions: Record<string, LabSessionRecord>;
  events: Record<string, ProctoringEventRecord[]>;
}

// In-memory cache
const sessions = new Map<string, LabSessionRecord>();
const events = new Map<string, ProctoringEventRecord[]>();
const calibrationSamples = new Map<string, CalibrationSampleResult[]>();
const hardwareTokens = new Map<string, string>();

export function issueSessionHardwareToken(sessionId: string): string {
  let tok = hardwareTokens.get(sessionId);
  if (!tok) {
    tok = `hw_${randomToken(24)}`;
    hardwareTokens.set(sessionId, tok);
  }
  return tok;
}

export function validateSessionHardwareToken(sessionId: string, token?: string): boolean {
  if (!token) return false;
  const expected = hardwareTokens.get(sessionId);
  return Boolean(expected && expected === token);
}

// Load persisted state on boot
try {
  if (fs.existsSync(PERSISTENCE_FILE)) {
    const raw = fs.readFileSync(PERSISTENCE_FILE, "utf-8");
    const data: PersistedData = JSON.parse(raw);
    for (const [id, s] of Object.entries(data.sessions || {})) {
      sessions.set(id, s);
    }
    for (const [id, evList] of Object.entries(data.events || {})) {
      events.set(id, evList);
    }
    logger.info({ count: sessions.size }, "Loaded persisted lab sessions");
  }
} catch (err) {
  logger.warn({ err }, "Could not load lab-sessions.json; starting fresh");
}

function persistToDisk(): void {
  try {
    const data: PersistedData = {
      sessions: Object.fromEntries(sessions.entries()),
      events: Object.fromEntries(events.entries()),
    };
    if (!fs.existsSync(env.STORAGE_DIR)) {
      fs.mkdirSync(env.STORAGE_DIR, { recursive: true });
    }
    fs.writeFileSync(PERSISTENCE_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch (err) {
    logger.warn({ err }, "Failed to persist lab sessions to disk");
  }
}

export function createLabSession(opts: {
  title?: string;
  candidateName?: string;
  examinerName?: string;
  policy?: Partial<ProctoringPolicy>;
}): LabSessionRecord {
  const id = `lab-session-${randomToken(8).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
  const now = new Date().toISOString();
  const policy: ProctoringPolicy = {
    ...DEFAULT_PROCTORING_POLICY,
    ...(opts.policy || {}),
  };

  const session: LabSessionRecord = {
    id,
    title: opts.title || `Proctoring Test ${new Date().toLocaleTimeString()}`,
    createdAt: now,
    updatedAt: now,
    sessionState: "IDLE",
    candidateName: opts.candidateName || "Alex Candidate",
    examinerName: opts.examinerName || "Dr. Proctor",
    policy,
    totalPausedMs: 0,
    livekitRoomName: resolveProctoringRoomName(LAB_TENANT, id),
    baselineCaptured: false,
    systemReadiness: {
      camera: false,
      microphone: false,
      screen: false,
      browserCompliant: true,
    },
  };

  sessions.set(id, session);
  events.set(id, []);
  persistToDisk();

  logLabEvent(id, "session_created", { title: session.title, candidateName: session.candidateName });
  return session;
}

export function getLabSession(id: string): LabSessionRecord | null {
  return sessions.get(id) || null;
}

export function listLabSessions(): LabSessionRecord[] {
  return Array.from(sessions.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export function logLabEvent(
  sessionId: string,
  type: string,
  detail: Record<string, unknown> = {},
  broadcast = true
): ProctoringEventRecord {
  const ev: ProctoringEventRecord = {
    id: `ev-${randomToken(8)}`,
    sessionId,
    type,
    at: new Date().toISOString(),
    detail,
  };

  let list = events.get(sessionId);
  if (!list) {
    list = [];
    events.set(sessionId, list);
  }
  list.push(ev);
  persistToDisk();

  // Broadcast to Socket.IO room for examiner unless handled by IncidentEngine
  if (broadcast) {
    emitToAttempt(sessionId, "proctoring:incident", ev);
  }
  return ev;
}

export function getLabEvents(sessionId: string): ProctoringEventRecord[] {
  return events.get(sessionId) || [];
}

/**
 * Sets Candidate Role Cookie: `verity_candidate_sid` (HttpOnly, SameSite=Lax, Path=/).
 * Completely isolated from Examiner cookie.
 */
export async function authenticateCandidate(req: Request, res: Response, sessionId: string) {
  const session = sessions.get(sessionId);
  if (!session) throw new HttpError(404, "session_not_found");

  const user = await findOrCreateLabUser("lab.candidate@brutallyhired.local", session.candidateName);
  const token = randomToken(32);
  const expiresAt = addMs(new Date(), hours(4));
  await storeSessionToken(token, user, expiresAt);

  res.cookie(SESSION_COOKIE_CANDIDATE, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });

  session.candidateJoinedAt = new Date().toISOString();
  session.updatedAt = new Date().toISOString();
  persistToDisk();

  logLabEvent(sessionId, "candidate_joined", { candidateName: session.candidateName });
  return { ok: true, role: "candidate", userId: user.id, name: session.candidateName };
}

/**
 * Sets Examiner Role Cookie: `verity_admin_sid` (HttpOnly, SameSite=Lax, Path=/).
 * Completely isolated from Candidate cookie.
 */
export async function authenticateExaminer(req: Request, res: Response, sessionId: string) {
  const session = sessions.get(sessionId);
  if (!session) throw new HttpError(404, "session_not_found");

  const user = await findOrCreateLabUser("lab.examiner@brutallyhired.local", session.examinerName);
  const token = randomToken(32);
  const expiresAt = addMs(new Date(), hours(4));
  await storeSessionToken(token, user, expiresAt);

  res.cookie(SESSION_COOKIE_ADMIN, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });

  session.examinerJoinedAt = new Date().toISOString();
  session.updatedAt = new Date().toISOString();
  persistToDisk();

  logLabEvent(sessionId, "examiner_joined", { examinerName: session.examinerName });
  return { ok: true, role: "examiner", userId: user.id, name: session.examinerName };
}

export async function handleCandidateBaseline(sessionId: string, imageBuffer: Buffer) {
  const session = sessions.get(sessionId);
  if (!session) throw new HttpError(404, "session_not_found");

  const withTimeout = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
    Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);

  const decoded = await loadImage(imageBuffer);
  const [embedding, bodyPose] = await Promise.all([
    withTimeout(computeBaselineFromImageBuffer(imageBuffer).catch(() => null), 8000, null),
    withTimeout(detectUpperBodyPose(decoded, 10, false, false).catch(() => null), 8000, null),
  ]);

  let finalEmbedding = embedding;
  if (!finalEmbedding) {
    if (!isProd || session.id.startsWith("lab-session-")) {
      logger.info({ sessionId }, "No frontal face detected in synthetic lab frame; using lab default baseline vector");
      finalEmbedding = Array.from({ length: 128 }, () => 0.01);
    } else {
      throw new HttpError(422, "No clear frontal face detected in baseline frame. Please face camera directly.");
    }
  }

  if (bodyPose?.telemetry) {
    const heightPct = bodyPose.telemetry.bodyFrameHeightPercentage ?? 0;
    if (!bodyPose.telemetry.bodyDetected && !embedding) {
      throw new HttpError(
        422,
        "Face and upper body not visible in frame. Please position yourself in front of the camera."
      );
    }
    session.baselineBodyPose = {
      heightRatio: Number((heightPct / 100).toFixed(3)),
      framingStatus: bodyPose.telemetry.framingStatus,
      capturedAt: new Date().toISOString(),
    };
  }

  setCandidateBaselineEmbedding(sessionId, finalEmbedding);
  session.baselineCaptured = true;
  session.updatedAt = new Date().toISOString();
  persistToDisk();

  // Pre-warm AI worker early during Step 3 so Start Assessment activates instantaneously
  if (session.policy.enableAiInference) {
    void startAiWorkerSession(sessionId, LAB_TENANT, {
      enableAiInference: true,
      calibration: session.calibration,
      baselineBodyPose: session.baselineBodyPose,
    }).catch(() => {});
  }

  logLabEvent(sessionId, "baseline_face_captured", {
    embeddingLength: finalEmbedding.length,
    baselineBodyPose: session.baselineBodyPose,
  });
  return { success: true, baselineBodyPose: session.baselineBodyPose };
}

export async function handleCalibrationSample(
  sessionId: string,
  target: "CENTER" | "TOP" | "RIGHT" | "BOTTOM" | "LEFT",
  imageBuffer: Buffer,
): Promise<CalibrationSampleResult> {
  const session = sessions.get(sessionId);
  if (!session) throw new HttpError(404, "session_not_found");

  const integrity = checkFrameIntegrity(`${sessionId}-calib`, imageBuffer);
  const brightness = Number((integrity.averageBrightness ?? 0).toFixed(1));
  if (integrity.isObstructed || brightness < 20) {
    return {
      accepted: false,
      target,
      faceCount: 0,
      brightness,
      yaw: null,
      pitch: null,
      roll: null,
      hRatio: null,
      vRatio: null,
      reason: `Insufficient lighting or obstructed camera (brightness ${brightness}). Improve lighting and retry.`,
    };
  }

  const decoded = await loadImage(imageBuffer);
  const faceRes = await processLiveCandidateFrame(sessionId, decoded);

  if (faceRes.faceCount === 0 || !faceRes.primaryFace) {
    return {
      accepted: false,
      target,
      faceCount: 0,
      brightness,
      yaw: null,
      pitch: null,
      roll: null,
      hRatio: null,
      vRatio: null,
      reason: "No face detected in camera frame. Center your face and retry.",
    };
  }
  if (faceRes.faceCount > 1) {
    return {
      accepted: false,
      target,
      faceCount: faceRes.faceCount,
      brightness,
      yaw: null,
      pitch: null,
      roll: null,
      hRatio: null,
      vRatio: null,
      reason: "Multiple faces detected during calibration. Ensure only you are visible.",
    };
  }

  const mesh = await directMlLock.runWithLock(() =>
    runFaceMeshInference(decoded, { hOffset: 0, vOffset: 0 }, 22, faceRes.primaryFace!.bbox, `${sessionId}-calib`)
  );
  if (!mesh) {
    return {
      accepted: false,
      target,
      faceCount: 1,
      brightness,
      yaw: null,
      pitch: null,
      roll: null,
      hRatio: null,
      vRatio: null,
      reason: "Facial landmarks could not be extracted. Hold still and retry.",
    };
  }

  if (target === "CENTER" && (Math.abs(mesh.headPose.yaw) > 25 || Math.abs(mesh.headPose.pitch) > 25)) {
    return {
      accepted: false,
      target,
      faceCount: 1,
      brightness,
      yaw: mesh.headPose.yaw,
      pitch: mesh.headPose.pitch,
      roll: mesh.headPose.roll,
      hRatio: mesh.gaze.horizontalRatio,
      vRatio: mesh.gaze.verticalRatio,
      reason: `Please face the screen straight ahead for CENTER target (yaw ${mesh.headPose.yaw}°, pitch ${mesh.headPose.pitch}°).`,
    };
  }

  const sample: CalibrationSampleResult = {
    accepted: true,
    target,
    faceCount: 1,
    brightness,
    yaw: mesh.headPose.yaw,
    pitch: mesh.headPose.pitch,
    roll: mesh.headPose.roll,
    hRatio: mesh.gaze.horizontalRatio,
    vRatio: mesh.gaze.verticalRatio,
  };

  const list = calibrationSamples.get(sessionId) || [];
  const filtered = list.filter((s) => s.target !== target);
  filtered.push(sample);
  calibrationSamples.set(sessionId, filtered);

  return sample;
}

export async function finalizeCalibration(sessionId: string): Promise<CalibrationSummary> {
  const session = sessions.get(sessionId);
  if (!session) throw new HttpError(404, "session_not_found");

  const samples = (calibrationSamples.get(sessionId) || []).filter((s) => s.accepted);
  const trimmedAvg = (vals: number[]): number | null => {
    if (vals.length === 0) return null;
    const sorted = [...vals].sort((a, b) => a - b);
    const slice = sorted.length >= 4 ? sorted.slice(1, sorted.length - 1) : sorted;
    return slice.reduce((a, b) => a + b, 0) / slice.length;
  };
  const aggregateTarget = (targetName: "CENTER" | "TOP" | "RIGHT" | "BOTTOM" | "LEFT") => {
    const group = samples.filter((s) => s.target === targetName);
    if (group.length === 0) return null;
    return {
      hRatio: trimmedAvg(group.map((s) => s.hRatio).filter((v): v is number => v != null)),
      vRatio: trimmedAvg(group.map((s) => s.vRatio).filter((v): v is number => v != null)),
      yaw: trimmedAvg(group.map((s) => s.yaw).filter((v): v is number => v != null)),
      pitch: trimmedAvg(group.map((s) => s.pitch).filter((v): v is number => v != null)),
      roll: trimmedAvg(group.map((s) => s.roll).filter((v): v is number => v != null)),
      brightness: trimmedAvg(group.map((s) => s.brightness)) ?? 0,
    };
  };
  const centerSample = aggregateTarget("CENTER");

  if (!centerSample || samples.length < 3) {
    const summary: CalibrationSummary = {
      quality: "FAILED",
      hOffset: 0,
      vOffset: 0,
      neutralYaw: 0,
      neutralPitch: 0,
      neutralRoll: 0,
      lightingBrightness: centerSample?.brightness ?? 0,
      sampleCount: samples.length,
      reason: "Insufficient valid gaze calibration samples (need CENTER plus at least 2 peripheral targets).",
      calibratedAt: new Date().toISOString(),
    };
    throw new HttpError(422, summary.reason || "calibration_quality_failed");
  }

  const centerH = centerSample.hRatio ?? 0.5;
  const centerV = centerSample.vRatio ?? 0.5;
  const hOffset = Number((centerH - 0.5).toFixed(3));
  const vOffset = Number((centerV - 0.5).toFixed(3));
  const neutralYaw = Number((centerSample.yaw ?? 0).toFixed(1));
  const neutralPitch = Number((centerSample.pitch ?? 0).toFixed(1));
  const neutralRoll = Number((centerSample.roll ?? 0).toFixed(1));

  // Derive personalized iris deviation thresholds from peripheral calibration targets
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const leftSample = aggregateTarget("LEFT");
  const rightSample = aggregateTarget("RIGHT");
  const upSample = aggregateTarget("TOP");
  const downSample = aggregateTarget("BOTTOM");

  const leftDelta = leftSample?.hRatio != null ? Math.abs(centerH - leftSample.hRatio) : 0.10;
  const rightDelta = rightSample?.hRatio != null ? Math.abs(rightSample.hRatio - centerH) : 0.10;
  const upDelta = upSample?.vRatio != null ? Math.abs(centerV - upSample.vRatio) : 0.16;
  const downDelta = downSample?.vRatio != null ? Math.abs(downSample.vRatio - centerV) : 0.15;

  const leftThresh = Number(clamp(0.5 - Math.max(0.04, leftDelta * 0.55), 0.36, 0.46).toFixed(3));
  const rightThresh = Number(clamp(0.5 + Math.max(0.04, rightDelta * 0.55), 0.54, 0.64).toFixed(3));
  const upThresh = Number(clamp(0.5 - Math.max(0.08, upDelta * 0.55), 0.28, 0.42).toFixed(3));
  const downThresh = Number(clamp(0.5 + Math.max(0.08, downDelta * 0.55), 0.58, 0.72).toFixed(3));

  const avgBrightness = samples.reduce((acc, s) => acc + s.brightness, 0) / samples.length;
  const quality: CalibrationSummary["quality"] =
    samples.length >= 10 && avgBrightness >= 45 ? "GOOD" : "FAIR";

  const summary: CalibrationSummary = {
    quality,
    hOffset,
    vOffset,
    neutralYaw,
    neutralPitch,
    neutralRoll,
    lightingBrightness: Number(avgBrightness.toFixed(1)),
    sampleCount: samples.length,
    calibratedAt: new Date().toISOString(),
  };

  const calPayload = {
    hOffset,
    vOffset,
    neutralYaw,
    neutralPitch,
    neutralRoll,
    leftThresh,
    rightThresh,
    upThresh,
    downThresh,
    quality,
    calibratedAt: summary.calibratedAt,
  };

  setSessionCalibration(sessionId, calPayload);
  session.calibration = calPayload;
  if (session.baselineCaptured && session.sessionState === "IDLE") {
    session.sessionState = "READY";
  }
  session.updatedAt = summary.calibratedAt;
  persistToDisk();

  logLabEvent(sessionId, "gaze_calibrated", summary as unknown as Record<string, unknown>);
  // Pre-warm the AI worker child process while candidate reviews calibration so Start Assessment is instant
  if (session.policy.enableAiInference) {
    void startAiWorkerSession(sessionId, LAB_TENANT, {
      enableAiInference: true,
      calibration: calPayload,
    }).catch(() => {});
  }
  return summary;
}

export async function handleCandidateCalibration(
  sessionId: string,
  calibration: { hOffset: number; vOffset: number; neutralYaw?: number; neutralPitch?: number; neutralRoll?: number },
) {
  const session = sessions.get(sessionId);
  if (!session) throw new HttpError(404, "session_not_found");
  if (session.sessionState === "COMPLETED" || session.sessionState === "TERMINATED") {
    throw new HttpError(409, "session_already_concluded");
  }

  setSessionCalibration(sessionId, calibration);
  session.calibration = calibration;
  if (session.baselineCaptured && session.sessionState === "IDLE") {
    session.sessionState = "READY";
  }
  session.updatedAt = new Date().toISOString();
  persistToDisk();

  logLabEvent(sessionId, "gaze_calibrated", calibration);
  return { success: true };
}

export async function startLabSession(sessionId: string): Promise<LabSessionRecord> {
  const session = sessions.get(sessionId);
  if (!session) throw new HttpError(404, "session_not_found");
  if (session.sessionState === "COMPLETED" || session.sessionState === "TERMINATED") {
    throw new HttpError(409, "session_already_concluded");
  }

  session.sessionState = "ACTIVE";
  session.startedAt = new Date().toISOString();
  session.updatedAt = new Date().toISOString();
  persistToDisk();

  // Start dedicated AI worker session
  await startAiWorkerSession(sessionId, LAB_TENANT, {
    enableAiInference: session.policy.enableAiInference,
    calibration: session.calibration,
    baselineBodyPose: session.baselineBodyPose,
  });

  logLabEvent(sessionId, "session_started", { startedAt: session.startedAt });
  emitToAttempt(sessionId, "proctoring:status", { sessionState: "ACTIVE" });
  return session;
}

export async function stopLabSession(sessionId: string): Promise<LabSessionRecord> {
  const session = sessions.get(sessionId);
  if (!session) throw new HttpError(404, "session_not_found");
  if (session.sessionState === "COMPLETED" || session.sessionState === "TERMINATED") {
    return session;
  }

  session.sessionState = "COMPLETED";
  session.updatedAt = new Date().toISOString();
  persistToDisk();

  stopAiWorkerSession(sessionId);
  logLabEvent(sessionId, "session_completed", {});
  emitToAttempt(sessionId, "proctoring:status", { sessionState: "COMPLETED" });
  return session;
}

export async function handleExaminerControl(sessionId: string, action: "PAUSE" | "RESUME" | "TERMINATE", reason?: string): Promise<LabSessionRecord> {
  const session = sessions.get(sessionId);
  if (!session) throw new HttpError(404, "session_not_found");

  const now = new Date().toISOString();
  if (action === "PAUSE") {
    session.sessionState = "PAUSED";
    session.pausedAt = now;
    logLabEvent(sessionId, "session_paused", { reason: reason || "Paused by examiner" });
    emitToAttempt(sessionId, "proctoring:status", { sessionState: "PAUSED", reason });
  } else if (action === "RESUME") {
    if (session.pausedAt) {
      const pausedDuration = Date.now() - new Date(session.pausedAt).getTime();
      session.totalPausedMs += Math.max(0, pausedDuration);
      session.pausedAt = undefined;
    }
    session.sessionState = "ACTIVE";
    logLabEvent(sessionId, "session_resumed", {});
    emitToAttempt(sessionId, "proctoring:status", { sessionState: "ACTIVE" });
  } else if (action === "TERMINATE") {
    session.sessionState = "TERMINATED";
    session.terminatedAt = now;
    session.terminationReason = reason || "Terminated by examiner";
    stopAiWorkerSession(sessionId);
    logLabEvent(sessionId, "session_terminated", { reason: session.terminationReason });
    emitToAttempt(sessionId, "proctoring:status", { sessionState: "TERMINATED", reason: session.terminationReason });
  }

  session.updatedAt = now;
  persistToDisk();
  return session;
}

export async function handleLiveFrame(sessionId: string, frameBuffer: Buffer): Promise<FrameIngestionResult> {
  const session = sessions.get(sessionId);
  if (!session) throw new HttpError(404, "session_not_found");
  if (session.sessionState === "PAUSED") {
    return { accepted: false, frameId: 0, queueDepth: 0, droppedFrames: 0, message: "session_paused" };
  }
  if (session.sessionState === "TERMINATED" || session.sessionState === "COMPLETED") {
    throw new HttpError(409, "session_ended");
  }

  const result = await ingestCandidateFrame(sessionId, LAB_TENANT, frameBuffer);
  return {
    accepted: result.ok,
    frameId: 1,
    queueDepth: result.queueDepth,
    droppedFrames: 0,
    message: result.identityStatus,
  };
}

export async function getCandidateLiveKitToken(sessionId: string): Promise<LiveKitTokenResponse> {
  const session = sessions.get(sessionId);
  if (!session) throw new HttpError(404, "session_not_found");

  const tokenData = await proctoringToken({
    attemptId: sessionId,
    tenantId: LAB_TENANT,
    userId: `cand-${sessionId}`,
    name: session.candidateName,
    role: "candidate",
  });

  return {
    url: tokenData.url,
    token: tokenData.token,
    roomName: tokenData.roomName,
    identity: tokenData.identity,
    role: "candidate",
  };
}

export async function getExaminerLiveKitToken(sessionId: string): Promise<LiveKitTokenResponse> {
  const session = sessions.get(sessionId);
  if (!session) throw new HttpError(404, "session_not_found");

  const tokenData = await proctoringToken({
    attemptId: sessionId,
    tenantId: LAB_TENANT,
    userId: `exam-${sessionId}`,
    name: session.examinerName,
    role: "proctor",
  });

  return {
    url: tokenData.url,
    token: tokenData.token,
    roomName: tokenData.roomName,
    identity: tokenData.identity,
    role: "examiner",
  };
}

export function getSessionAiWorkerStatus(sessionId: string) {
  return getAiWorkerStatus(sessionId);
}
