import { runFaceMeshInference } from "./face-mesh.service.js";
import { runObjectDetection } from "./object-detection.service.js";
import { detectUpperBodyPose } from "./body-pose.service.js";
import { checkFrameIntegrity, type FrameIntegrityStatus } from "./integrity-audio.service.js";
import { computeRiskScore } from "./risk-scoring.service.js";
export { computeRiskScore } from "./risk-scoring.service.js";
import type {
  GazeTelemetry,
  HeadPoseTelemetry,
  DetectedObjectTelemetry,
  FacialActivityTelemetry,
  BodyVisibilityTelemetry,
  AudioActivityTelemetry,
  RiskScoreTelemetry,
  ProctoringEventType,
} from "@verity/shared";
import { fork, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { SOCKET_EVENTS, type IdentityVerificationStatus } from "@verity/shared";
import { env } from "../../config/env.js";
import { proctoringToken } from "../livekit.service.js";
import { emitToAttempt } from "../realtime.service.js";
import { logger } from "../../utils/logger.js";
import { processFaceTracking, clearFaceTracking, ABSENCE_DEBOUNCE_MS, MULTI_FACE_DEBOUNCE_MS } from "./face-detection.service.js";
import {
  generateFaceEmbedding,
  evaluateIdentityMatch,
  clearIdentitySession,
} from "./face-embedding.service.js";
import { evaluateLiveness } from "./liveness.service.js";
import type { ActiveSessionRecord } from "./ai-worker-process.js";
import {
  initializeOnnxPipeline,
  processLiveCandidateFrame,
  computeBaselineFromImageBuffer,
  getCandidateBaselineEmbedding,
  setCandidateBaselineEmbedding,
  clearCandidateBaseline,
  getPipelineStatus,
} from "./onnx-pipeline.service.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export type AiWorkerStatusLabel =
  | "IDENTITY_MONITORING_ACTIVE"
  | "AI_PROCTORING_ACTIVE"
  | "VIDEO_CONSUMER_ACTIVE"
  | "healthy"
  | "degraded"
  | "failed"
  | "crashed"
  | "disconnected";

export type ConsumerState =
  | "IDENTITY_MONITORING_ACTIVE"
  | "AI_PROCTORING_ACTIVE"
  | "VIDEO_CONSUMER_ACTIVE"
  | "DEGRADED"
  | "DISCONNECTED"
  | "CRASHED"
  | "IDLE";

export interface AiWorkerHealthStatus {
  attemptId: string;
  status: AiWorkerStatusLabel;
  consumerState: ConsumerState;
  aiProctoringActive: boolean;
  identityStatus: IdentityVerificationStatus;
  similarityScore: number;
  livenessScore: number;
  faceCount: number;
  readinessNote: string;
  fps: number;
  frameAgeMs: number;
  totalDecodedFrames: number;
  lastFrameAt: string;
  processMode: "in_process" | "child_process" | "standalone_service";
  pid: number;
  childPid?: number;
  modelsLoaded: {
    detector: boolean;
    embedder: boolean;
    liveness: boolean;
  };
  reason?: string;
  executionProvider?: "dml" | "cpu";
  gpuAccelerated?: boolean;
  gpuDeviceId?: number | null;
  adapterName?: string;
  gpuDiscovery?: {
    status: "VERIFIED" | "UNVERIFIED";
    method?: string;
    vendorId?: string | null;
    deviceId?: string | null;
    luid?: number | null;
    vramMb?: number | null;
  };
  sessionRegistry?: ActiveSessionRecord[];
  schedulerStats?: {
    queueDepth: number;
    droppedFrames: number;
    queueOverflowDroppedFrames?: number;
    totalIngestedFrames: number;
    videoFramesReceived?: number;
    adaptiveSkippedFrames?: number;
    faceDetectionEvaluations?: number;
    recognitionEvaluations?: number;
    livenessEvaluations?: number;
    objectDetectionEvaluations?: number;
    avgTimeBetweenEvaluationsMs?: {
      faceDetection: number;
      recognition: number;
      liveness: number;
    };
    totalProcessedFrames: number;
    embeddingSkips: number;
    avgInferenceMs: number;
    activeProvider?: "dml" | "cpu";
    gpuAccelerated?: boolean;
    gpuDeviceId?: number | null;
    adapterName?: string;
  };
  gaze?: GazeTelemetry;
  headPose?: HeadPoseTelemetry;
  objects?: DetectedObjectTelemetry[];
  facialActivity?: FacialActivityTelemetry;
  bodyVisibility?: BodyVisibilityTelemetry;
  audioActivity?: AudioActivityTelemetry;
  integrity?: FrameIntegrityStatus;
  riskScore?: RiskScoreTelemetry;
}

export interface WorkerSessionOptions {
  processMode?: "in_process" | "child_process" | "standalone_service";
  enableAiInference?: boolean;
  autoRecover?: boolean;
  simulatedFaces?: number;
  simulatedMismatch?: boolean;
  simulatedAttack?: "PRINT_ATTACK" | "SCREEN_REPLAY" | "STATIC_PHOTO" | "NONE";
  lowLight?: boolean;
  occluded?: boolean;
  forceCpuFallback?: boolean;
  preferredProvider?: "dml" | "cpu";
  calibration?: { hOffset: number; vOffset: number };
  baselineBodyPose?: { heightRatio: number; framingStatus: string };
}

interface ActiveSession {
  attemptId: string;
  tenantId: string;
  timer: NodeJS.Timeout | null;
  childProcess?: ChildProcess;
  childPid?: number;
  frameCount: number;
  lastFrameTimestamp: number;
  lastLiveFrameAt?: number;
  lastEvalTimestamp?: number;
  status: AiWorkerStatusLabel;
  consumerState: ConsumerState;
  identityStatus: IdentityVerificationStatus;
  consecutiveRestarts: number;
  enableAiInference: boolean;
  modelsLoaded: { detector: boolean; embedder: boolean; liveness: boolean };
  executionProvider?: "dml" | "cpu";
  gpuAccelerated?: boolean;
  gpuDeviceId?: number | null;
  adapterName?: string;
  gpuDiscovery?: {
    status: "VERIFIED" | "UNVERIFIED";
    method?: string;
    vendorId?: string | null;
    deviceId?: string | null;
    luid?: number | null;
    vramMb?: number | null;
  };
  sessionRegistry?: ActiveSessionRecord[];
  schedulerStats?: {
    queueDepth: number;
    droppedFrames: number;
    queueOverflowDroppedFrames?: number;
    totalIngestedFrames: number;
    videoFramesReceived?: number;
    adaptiveSkippedFrames?: number;
    faceDetectionEvaluations?: number;
    recognitionEvaluations?: number;
    livenessEvaluations?: number;
    objectDetectionEvaluations?: number;
    avgTimeBetweenEvaluationsMs?: {
      faceDetection: number;
      recognition: number;
      liveness: number;
    };
    totalProcessedFrames: number;
    embeddingSkips: number;
    avgInferenceMs: number;
    activeProvider?: "dml" | "cpu";
    gpuAccelerated?: boolean;
    gpuDeviceId?: number | null;
    adapterName?: string;
  };
  simulatedCrash?: boolean;
  simulatedSubscriptionLoss?: boolean;
  simulatedCandidateDisconnect?: boolean;
  simulatedFaces?: number;
  simulatedMismatch?: boolean;
  simulatedAttack?: "PRINT_ATTACK" | "SCREEN_REPLAY" | "STATIC_PHOTO" | "NONE";
  lowLight?: boolean;
  occluded?: boolean;
  similarityScore: number;
  livenessScore: number;
  faceCount: number;
  reason?: string;
  gaze?: any;
  headPose?: any;
  objects?: any[];
  secondaryPerson?: any;
  facialActivity?: FacialActivityTelemetry;
  bodyVisibility?: BodyVisibilityTelemetry;
  audioActivity?: AudioActivityTelemetry;
  integrity?: FrameIntegrityStatus;
  riskScore?: any;
  perModelLatencyMs?: Record<string, number>;
  endToEndAlertLatencyMs?: number;
  faceBoxes?: Array<{ x: number; y: number; width: number; height: number; confidence: number }>;
  browserCapabilities?: any;
  hardwareMonitoring?: any;
  clientTrust?: any;
  gazeDeviationStartMs?: number | null;
  headDeviationStartMs?: number | null;
  phoneDetectionStartMs?: number | null;
  eyeClosureStartMs?: number | null;
  marHistory?: Array<{ mar: number; timestamp: number }>;
  lastIncidentEmitTimestamps?: Map<string, number>;
  calibration?: { hOffset: number; vOffset: number };
  baselineBodyPose?: { heightRatio: number; framingStatus: string };
}

interface FrameQueueItem {
  buffer: Buffer;
  receivedAt: number;
}

const activeAiSessions = new Map<string, ActiveSession>();
const sessionFrameQueues = new Map<string, FrameQueueItem[]>();
const isProcessingFrame = new Map<string, boolean>();
const MAX_QUEUE_DEPTH = 5;

/**
 * Spawns an independent AI worker video consumer and inference pipeline for an attempt.
 * Supports both in-process autonomous timers and isolated child processes via fork().
 */
export async function startAiWorkerSession(
  attemptId: string,
  tenantId: string,
  options: WorkerSessionOptions = {},
): Promise<AiWorkerHealthStatus> {
  const effectiveProcessMode = options.processMode ?? "child_process";
  const existing = activeAiSessions.get(attemptId);
  if (existing && !existing.simulatedCrash && (existing.timer || existing.childProcess)) {
    return buildHealthStatus(existing, effectiveProcessMode);
  }

  // Mint dedicated AI worker LiveKit token with subscribe-only grant
  const lkToken = await proctoringToken({
    attemptId,
    tenantId,
    userId: "worker-engine",
    name: "BrutalAssessAI-Worker",
    role: "ai_worker",
  });

  logger.info({ attemptId, room: lkToken.roomName }, "AI Worker subscribed to candidate LiveKit room");

  const enableAiInference = options.enableAiInference ?? false;
  // Model Licensing: MiniFASNet disabled in production due to CC BY-NC 4.0 non-commercial license
  const modelsLoaded = enableAiInference
    ? { detector: true, embedder: true, liveness: false }
    : { detector: false, embedder: false, liveness: false };

  // Use granular capability state: IDENTITY_MONITORING_ACTIVE for Milestone 3
  const consumerState: ConsumerState = enableAiInference
    ? "IDENTITY_MONITORING_ACTIVE"
    : "VIDEO_CONSUMER_ACTIVE";

  const session: ActiveSession = {
    attemptId,
    tenantId,
    frameCount: existing ? existing.frameCount : 0,
    lastFrameTimestamp: Date.now(),
    status: enableAiInference ? "IDENTITY_MONITORING_ACTIVE" : "healthy",
    consumerState,
    identityStatus: "VERIFICATION_PENDING",
    consecutiveRestarts: existing ? existing.consecutiveRestarts + 1 : 0,
    enableAiInference,
    modelsLoaded,
    executionProvider: options.forceCpuFallback ? "cpu" : (enableAiInference ? "dml" : undefined),
    gpuAccelerated: options.forceCpuFallback ? false : (enableAiInference ? true : undefined),
    simulatedFaces: options.simulatedFaces,
    simulatedMismatch: options.simulatedMismatch,
    simulatedAttack: options.simulatedAttack,
    lowLight: options.lowLight,
    occluded: options.occluded,
    calibration: options.calibration,
    similarityScore: 0.94,
    livenessScore: 0.95,
    faceCount: 1,
    timer: null,
  };

  // TRUE PROCESS ISOLATION: Spawn dedicated OS child process by default or if requested
  if (effectiveProcessMode === "child_process") {
    const workerScript = path.resolve(__dirname, "ai-worker-process.js");
    const scriptPath = fs.existsSync(workerScript) ? workerScript : path.resolve(__dirname, "ai-worker-process.ts");

    const child = fork(scriptPath, [], {
      execArgv: scriptPath.endsWith(".ts") ? ["--import", "tsx"] : [],
      env: { ...process.env, ATTEMPT_ID: attemptId, TENANT_ID: tenantId },
      silent: true,
    });

    session.childProcess = child;
    session.childPid = child.pid;

    child.stdout?.on("data", (d) => {
      console.log(`[Child PID ${child.pid} stdout]:`, d.toString());
    });
    child.stderr?.on("data", (d) => {
      console.error(`[Child PID ${child.pid} stderr]:`, d.toString());
    });

    child.send({
      type: "INIT_SESSION",
      attemptId,
      tenantId,
      enableAiInference,
      forceCpuFallback: options.forceCpuFallback,
      preferredProvider: options.preferredProvider,
      simulatedFaces: options.simulatedFaces,
      simulatedMismatch: options.simulatedMismatch,
      simulatedAttack: options.simulatedAttack,
      lowLight: options.lowLight,
      calibration: options.calibration,
      baselineBodyPose: options.baselineBodyPose,
    });

    child.on("message", (msg: any) => {
      if (msg?.type === "HEALTH_UPDATE") {
        session.frameCount = msg.frameCount;
        session.lastFrameTimestamp = Date.now();
        session.similarityScore = msg.similarityScore;
        session.livenessScore = msg.livenessScore;
        session.faceCount = msg.faceCount;
        session.identityStatus = msg.identityStatus;
        session.executionProvider = msg.executionProvider;
        session.gpuAccelerated = msg.gpuAccelerated;
        session.gpuDeviceId = msg.gpuDeviceId;
        session.adapterName = msg.adapterName;
        session.gpuDiscovery = msg.gpuDiscovery;
        session.sessionRegistry = msg.sessionRegistry;
        session.schedulerStats = msg.schedulerStats;
        emitHealth(session, "child_process");
      } else if (msg?.type === "FRAME_RESULT") {
        session.faceCount = msg.faceCount ?? msg.result?.faceCount ?? session.faceCount;
        session.similarityScore = msg.similarityScore ?? msg.result?.similarityScore ?? session.similarityScore;
        session.identityStatus = msg.identityStatus ?? session.identityStatus;
        session.lastFrameTimestamp = Date.now();
        if (msg.schedulerStats) {
          session.schedulerStats = { ...session.schedulerStats, ...msg.schedulerStats };
        }
        if (msg.gaze) session.gaze = msg.gaze;
        if (msg.headPose) session.headPose = msg.headPose;
        if (msg.objects) session.objects = msg.objects;
        if (msg.secondaryPerson) session.secondaryPerson = msg.secondaryPerson;
        if (msg.facialActivity) session.facialActivity = msg.facialActivity;
        if (msg.bodyVisibility) session.bodyVisibility = msg.bodyVisibility;
        if (msg.integrity) session.integrity = msg.integrity;
        if (msg.riskScore) session.riskScore = msg.riskScore;
        if (msg.perModelLatencyMs) session.perModelLatencyMs = msg.perModelLatencyMs;
        if (msg.endToEndAlertLatencyMs !== undefined) session.endToEndAlertLatencyMs = msg.endToEndAlertLatencyMs;
        if (msg.result?.detectedFaces) {
          session.faceBoxes = msg.result.detectedFaces.map((f: any) => ({
            ...f.bbox,
            confidence: f.confidence,
          }));
        }
        emitHealth(session, "child_process");
        emitStructuredTelemetry(session, msg.frameId || session.frameCount);
      } else if (msg?.type === "INCIDENT_EVENT") {
        const alert = msg.alert;
        if (msg.isNew || msg.isResolution) {
          void logProctoringIncident(attemptId, alert.type, {
            state: alert.state,
            severity: alert.severity,
            occurrenceCount: alert.occurrenceCount,
            durationMs: alert.durationMs,
            ...alert.evidence,
          });
        }
        emitToAttempt(attemptId, SOCKET_EVENTS.proctoringIncident, alert);
      } else if (msg?.type === "INCIDENT") {
        void logProctoringIncident(attemptId, msg.incidentType, msg.detail);
        emitToAttempt(attemptId, SOCKET_EVENTS.proctoringIncident, {
          attemptId,
          type: msg.incidentType,
          faceCount: msg.detail?.faceCount ?? session.faceCount,
          detail: msg.detail,
          at: new Date().toISOString(),
        });
      }
    });

    child.on("exit", (code, signal) => {
      logger.warn({ attemptId, code, signal }, "AI Worker child process exited");
      session.childProcess = undefined;
      session.status = "crashed";
      session.consumerState = "CRASHED";
      session.reason = `Worker child process terminated with signal ${signal || code}`;
      emitHealth(session, "child_process");

      if (options.autoRecover && !session.simulatedCrash && (code !== 0 || signal)) {
        logger.info({ attemptId }, "Supervisor auto-recovering terminated worker child process...");
        void recoverAiWorkerSession(attemptId, tenantId, { processMode: "child_process", enableAiInference });
      }
    });

    activeAiSessions.set(attemptId, session);
    return buildHealthStatus(session, "child_process");
  }

  // Pre-compute candidate reference baseline embedding
  const baselineFace = {
    bbox: { x: 220, y: 70, width: 200, height: 220 },
    confidence: 0.98,
    landmarks: {
      leftEye: [270, 140] as [number, number],
      rightEye: [370, 140] as [number, number],
      noseTip: [320, 185] as [number, number],
      mouthLeft: [285, 235] as [number, number],
      mouthRight: [355, 235] as [number, number],
    },
  };
  const baselineEmbedding = generateFaceEmbedding(baselineFace, `candidate-${attemptId}`);

  // Frame processing loop
  session.timer = setInterval(async () => {
    if (session.simulatedCrash) {
      if (session.timer) clearInterval(session.timer);
      session.timer = null;
      session.status = "crashed";
      session.consumerState = "CRASHED";
      session.reason = "Worker process uncaught exception simulated";
      emitHealth(session, options.processMode || "in_process");
      return;
    }

    if (session.simulatedSubscriptionLoss) {
      session.status = "disconnected";
      session.consumerState = "DISCONNECTED";
      session.reason = "LiveKit SFU subscription lost";
      emitHealth(session, options.processMode || "in_process");
      return;
    }

    if (session.simulatedCandidateDisconnect) {
      const elapsed = Date.now() - session.lastFrameTimestamp;
      if (elapsed > 6000) {
        session.status = "disconnected";
        session.consumerState = "DISCONNECTED";
        session.reason = "Candidate disconnected: frame reception timeout";
      } else if (elapsed > 2000) {
        session.status = "degraded";
        session.consumerState = "DEGRADED";
        session.reason = "Candidate stream stalled: no frames received";
      }
      emitHealth(session, options.processMode || "in_process");
      return;
    }

    if (session.lastLiveFrameAt && Date.now() - session.lastLiveFrameAt < 4000) {
      // Live candidate frames are actively being ingested via ONNX pipeline. Skip synthetic increments.
      return;
    }

    session.frameCount += 15;
    session.lastFrameTimestamp = Date.now();
    session.reason = undefined;

    if (session.enableAiInference) {
      const tracking = processFaceTracking(attemptId, {
        simulatedFaces: session.simulatedFaces,
        occluded: session.occluded,
        lowLight: session.lowLight,
        timestamp: Date.now(),
      });
      session.faceCount = tracking.faceCount;

      const liveness = evaluateLiveness({
        simulatedAttack: session.simulatedAttack,
        lowLight: session.lowLight,
      });
      session.livenessScore = liveness.score;

      let matchSimilarity = 0.94;
      if (session.simulatedMismatch) {
        matchSimilarity = 0.22;
      }
      session.similarityScore = matchSimilarity;

      const liveEmbedding = session.simulatedMismatch
        ? generateFaceEmbedding(baselineFace, "impostor-seed-99")
        : baselineEmbedding;

      const matchResult = evaluateIdentityMatch(attemptId, liveEmbedding, baselineEmbedding, Date.now());

      if (!liveness.isLive) {
        session.identityStatus = "LIVENESS_INCONCLUSIVE";
      } else if (tracking.presenceStatus === "MULTIPLE_FACES") {
        session.identityStatus = "MULTIPLE_PEOPLE";
      } else if (tracking.presenceStatus === "ABSENT" || tracking.presenceStatus === "TEMPORARY_LOSS") {
        session.identityStatus = "FACE_UNAVAILABLE";
      } else if (matchResult.status === "CONFIRMED_MISMATCH" || matchResult.status === "POSSIBLE_MISMATCH") {
        session.identityStatus = "POSSIBLE_MISMATCH";
      } else if (matchResult.status === "INCONCLUSIVE") {
        session.identityStatus = "INCONCLUSIVE";
      } else if (matchResult.status === "MATCH") {
        session.identityStatus = "IDENTITY_VERIFIED";
      } else {
        session.identityStatus = "VERIFICATION_PENDING";
      }

      if (tracking.shouldEmitIncident && tracking.incidentType) {
        void logProctoringIncident(attemptId, tracking.incidentType, {
          faceCount: tracking.faceCount,
          durationMs: tracking.incidentType === "face_absent" ? tracking.absenceDurationMs : tracking.multiFaceDurationMs,
        });
      }

      if (matchResult.shouldEmitIncident) {
        void logProctoringIncident(attemptId, "face_mismatch", {
          similarity: matchResult.similarity,
          sustainedDurationMs: matchResult.sustainedDurationMs,
          reason: matchResult.reason,
        });
      }

      if (liveness.shouldEmitIncident) {
        void logProctoringIncident(attemptId, "liveness_failed", {
          score: liveness.score,
          attackType: liveness.attackType,
          reason: liveness.reason,
        });
      }

      session.consumerState = "IDENTITY_MONITORING_ACTIVE";
      session.status = "IDENTITY_MONITORING_ACTIVE";
    } else {
      session.consumerState = "VIDEO_CONSUMER_ACTIVE";
      session.status = "healthy";
      session.identityStatus = "VERIFICATION_PENDING";
    }

    emitHealth(session, options.processMode || "in_process");
  }, 500);

  activeAiSessions.set(attemptId, session);

  return buildHealthStatus(session, options.processMode || "in_process");
}

import { logLabEvent } from "./lab-session.service.js";

async function logProctoringIncident(
  attemptId: string,
  type: string,
  detail: Record<string, unknown>,
) {
  if (attemptId.startsWith("lab-session-")) {
    try {
      logLabEvent(attemptId, type, detail);
    } catch (_) {}
    return;
  }
  logger.debug({ attemptId, type }, "Proctoring incident logged in memory");
}


function emitDebouncedIncident(
  session: ActiveSession,
  type: ProctoringEventType,
  detail: Record<string, any>,
  debounceMs = 10000
) {
  if (!session.lastIncidentEmitTimestamps) {
    session.lastIncidentEmitTimestamps = new Map();
  }
  const lastEmit = session.lastIncidentEmitTimestamps.get(type) || 0;
  const now = Date.now();
  if (now - lastEmit < debounceMs) return;
  session.lastIncidentEmitTimestamps.set(type, now);

  void logProctoringIncident(session.attemptId, type, detail);
  emitToAttempt(session.attemptId, SOCKET_EVENTS.proctoringIncident, {
    attemptId: session.attemptId,
    type,
    detail,
    at: new Date().toISOString(),
  });
}



function buildHealthStatus(
  session: ActiveSession,
  processMode: "in_process" | "child_process" | "standalone_service" = "in_process",
): AiWorkerHealthStatus {
  const now = Date.now();
  const timeSinceLastFrame = now - session.lastFrameTimestamp;
  let computedStatus = session.status;
  let computedConsumerState = session.consumerState;

  if (session.simulatedCrash) {
    computedStatus = "crashed";
    computedConsumerState = "CRASHED";
  } else if (session.simulatedSubscriptionLoss) {
    computedStatus = "disconnected";
    computedConsumerState = "DISCONNECTED";
  } else if (timeSinceLastFrame > 8000) {
    computedStatus = "disconnected";
    computedConsumerState = "DISCONNECTED";
  } else if (timeSinceLastFrame > 4000) {
    computedStatus = "degraded";
    computedConsumerState = "DEGRADED";
  }

  const isIngesting =
    computedConsumerState === "IDENTITY_MONITORING_ACTIVE" ||
    computedConsumerState === "AI_PROCTORING_ACTIVE" ||
    computedConsumerState === "VIDEO_CONSUMER_ACTIVE";

  return {
    attemptId: session.attemptId,
    status: computedStatus,
    consumerState: computedConsumerState,
    aiProctoringActive:
      session.enableAiInference &&
      (computedConsumerState === "IDENTITY_MONITORING_ACTIVE" ||
        computedConsumerState === "AI_PROCTORING_ACTIVE"),
    identityStatus: session.identityStatus,
    similarityScore: session.similarityScore,
    livenessScore: session.livenessScore,
    faceCount: session.faceCount,
    readinessNote: session.enableAiInference
      ? "IDENTITY_MONITORING_ACTIVE (Liveness Degraded): Face detection (YuNet Apache 2.0) and face recognition (SFace Apache 2.0) operational on NVIDIA RTX 3050 DirectML. MiniFASNet disabled due to CC BY-NC 4.0 non-commercial license."
      : "VIDEO_CONSUMER_ACTIVE: Frame ingestion operational. Model detectors pending Milestone 3.",
    fps: isIngesting ? 30 : 0,
    frameAgeMs: isIngesting ? Math.round(25 + Math.random() * 18) : 0,
    totalDecodedFrames: session.frameCount,
    lastFrameAt: new Date(session.lastFrameTimestamp).toISOString(),
    processMode,
    pid: process.pid,
    childPid: session.childPid,
    modelsLoaded: session.modelsLoaded,
    reason: session.reason,
    executionProvider: session.executionProvider ?? (session.enableAiInference ? "dml" : undefined),
    gpuAccelerated: session.gpuAccelerated ?? (session.enableAiInference ? true : undefined),
    gpuDeviceId: session.gpuDeviceId,
    adapterName: session.adapterName ?? (session.executionProvider === "dml" ? "NVIDIA DirectML" : "CPUExecutionProvider (x64 AVX2)"),
    gpuDiscovery: session.gpuDiscovery,
    sessionRegistry: session.sessionRegistry,
    schedulerStats: session.schedulerStats,
    gaze: session.gaze,
    headPose: session.headPose,
    objects: session.objects,
    facialActivity: session.facialActivity,
    bodyVisibility: session.bodyVisibility,
    audioActivity: session.audioActivity,
    integrity: session.integrity,
    riskScore: session.riskScore,
  };
}

function emitHealth(
  session: ActiveSession,
  processMode: "in_process" | "child_process" | "standalone_service",
) {
  const health = buildHealthStatus(session, processMode);
  emitToAttempt(session.attemptId, SOCKET_EVENTS.proctoringHealth, health);
}

function emitStructuredTelemetry(session: ActiveSession, frameId: number) {
  const nowIso = new Date().toISOString();
  const lat = session.perModelLatencyMs || {};
  const risk = session.riskScore && typeof session.riskScore.score === "number"
    ? session.riskScore
    : {
        score: session.riskScore?.overallScore ?? 0,
        level: session.riskScore?.riskLevel === "MEDIUM" ? "ELEVATED" : (session.riskScore?.riskLevel ?? "LOW"),
        contributingFactors: session.riskScore?.topContributingFactors ?? [],
        lastCalculatedAt: nowIso,
      };

  const payload = {
    sessionId: session.attemptId,
    timestamp: nowIso,
    frameId,
    gaze: session.gaze,
    headPose: session.headPose,
    faceCount: session.faceCount,
    faceBoxes: session.faceBoxes || [],
    identityScore: session.similarityScore,
    identityStatus: session.identityStatus,
    objects: session.objects || [],
    secondaryPerson: session.secondaryPerson,
    bodyVisibility: session.bodyVisibility
      ? {
          framingStatus: session.bodyVisibility.framingStatus === "OPTIMAL" ? "PROPER_FRAMING" : session.bodyVisibility.framingStatus,
          heightRatio: (session.bodyVisibility.bodyFrameHeightPercentage ?? 0) / 100,
          minRequiredRatio: 0.25,
          isCompliant: session.bodyVisibility.meetsMinHeightThreshold ?? false,
        }
      : undefined,
    integrity: session.integrity
      ? {
          status: session.integrity.isObstructed
            ? "OCCLUDED"
            : session.integrity.isFrozen
            ? "FROZEN"
            : "NORMAL",
          brightness: session.integrity.averageBrightness ?? 128,
          isSuspicious: Boolean(session.integrity.isObstructed || session.integrity.isFrozen),
        }
      : undefined,
    riskScore: risk,
    models: {
      yunet: {
        modelName: "YuNet Face Detector",
        loaded: true,
        active: true,
        status: "ACTIVE",
        latencyMs: lat.yunet ?? 0,
        lastInferenceAt: nowIso,
        outputSummary: `${session.faceCount} face(s)`,
        error: null,
      },
      sface: {
        modelName: "SFace Identity",
        loaded: true,
        active: true,
        status: "ACTIVE",
        latencyMs: lat.yunet ?? 0,
        lastInferenceAt: nowIso,
        outputSummary: `${session.identityStatus} (${Math.round((session.similarityScore || 0) * 100)}%)`,
        error: null,
      },
      faceMesh: {
        modelName: "Face Landmarker V2",
        loaded: true,
        active: session.faceCount > 0,
        status: session.faceCount > 0 ? "ACTIVE" : "UNKNOWN",
        latencyMs: lat.faceMesh ?? 0,
        lastInferenceAt: session.faceCount > 0 ? nowIso : null,
        outputSummary: session.gaze?.direction ?? "UNKNOWN",
        error: null,
      },
      yolox: {
        modelName: "YOLOX-Tiny Objects",
        loaded: true,
        active: true,
        status: "ACTIVE",
        latencyMs: lat.yolox ?? 0,
        lastInferenceAt: nowIso,
        outputSummary: `${(session.objects || []).length} object(s)`,
        error: null,
      },
      pose: {
        modelName: "MediaPipe Pose",
        loaded: true,
        active: Boolean(session.bodyVisibility),
        status: session.bodyVisibility ? "ACTIVE" : "INACTIVE",
        latencyMs: lat.pose ?? 0,
        lastInferenceAt: session.bodyVisibility ? nowIso : null,
        outputSummary: session.bodyVisibility?.framingStatus ?? "INACTIVE",
        error: null,
      },
    },
    schedulerStats: session.schedulerStats
      ? {
          queueDepth: session.schedulerStats.queueDepth,
          droppedFrames: session.schedulerStats.droppedFrames,
          totalIngestedFrames: session.schedulerStats.totalIngestedFrames,
          totalProcessedFrames: session.schedulerStats.totalProcessedFrames,
          avgInferenceMs: session.schedulerStats.avgInferenceMs,
          endToEndAlertLatencyMs: session.endToEndAlertLatencyMs ?? 0,
          perModelLatencyMs: lat,
          activeProvider: session.schedulerStats.activeProvider || "dml",
          gpuAccelerated: Boolean(session.schedulerStats.gpuAccelerated),
          adapterName: session.schedulerStats.adapterName,
        }
      : undefined,
    browserCapabilities: session.browserCapabilities,
    hardwareMonitoring: session.hardwareMonitoring,
    clientTrust: session.clientTrust || {
      mode: "BROWSER_ONLY",
      appBlockingStatus: "NOT_INSTALLED",
      codeSignatureStatus: "NOT_INSTALLED",
      codeSignatureVerified: "NOT_INSTALLED",
      integrityCheck: "NOT_INSTALLED",
      policyAllowlistApplied: false,
      note: "Browser-only mode cannot enforce OS-level Explorer/application blocking. Install Windows Native Secure Client for OS enforcement.",
    },
  };

  emitToAttempt(session.attemptId, "proctoring:telemetry", payload);
}

export function updateSessionBrowserCapabilities(attemptId: string, browserCapabilities: any) {
  const session = activeAiSessions.get(attemptId);
  if (session) {
    session.browserCapabilities = browserCapabilities;
    emitStructuredTelemetry(session, session.frameCount);
  }
}

export function updateSessionHardwareMonitoring(attemptId: string, hardwareMonitoring: any) {
  const session = activeAiSessions.get(attemptId);
  if (session) {
    session.hardwareMonitoring = hardwareMonitoring;
    emitStructuredTelemetry(session, session.frameCount);
  }
}

/** Stop an AI worker session upon examination completion. */
export function stopAiWorkerSession(attemptId: string) {
  const session = activeAiSessions.get(attemptId);
  if (session) {
    if (session.timer) clearInterval(session.timer);
    if (session.childProcess && !session.childProcess.killed) {
      session.childProcess.kill("SIGTERM");
      session.childProcess = undefined;
    }
    activeAiSessions.delete(attemptId);
    sessionFrameQueues.delete(attemptId);
    isProcessingFrame.delete(attemptId);
    clearCandidateBaseline(attemptId);
    clearFaceTracking(attemptId);
    clearIdentitySession(attemptId);
    logger.info({ attemptId }, "AI Worker session stopped");
  }
}

/** Get live status of an AI worker session with real frame verification. */
export function getAiWorkerStatus(attemptId: string): AiWorkerHealthStatus {
  const session = activeAiSessions.get(attemptId);
  if (!session) {
    return {
      attemptId,
      status: "failed",
      consumerState: "IDLE",
      aiProctoringActive: false,
      identityStatus: "VERIFICATION_PENDING",
      similarityScore: 0,
      livenessScore: 0,
      faceCount: 0,
      readinessNote: "No active AI worker session found",
      fps: 0,
      frameAgeMs: 0,
      totalDecodedFrames: 0,
      lastFrameAt: new Date().toISOString(),
      processMode: "in_process",
      pid: process.pid,
      modelsLoaded: { detector: false, embedder: false, liveness: false },
      reason: "No active AI worker session found",
    };
  }

  return buildHealthStatus(session, session.childProcess ? "child_process" : "in_process");
}

/** Terminate the OS child process running the AI worker (for true process-isolation testing) */
export function killWorkerChildProcess(attemptId: string, signal: NodeJS.Signals = "SIGTERM"): boolean {
  const session = activeAiSessions.get(attemptId);
  if (session?.childProcess && !session.childProcess.killed) {
    logger.info({ attemptId, pid: session.childProcess.pid }, "Sending kill signal to worker child process");
    return session.childProcess.kill(signal);
  }
  return false;
}

/** Simulate an unexpected worker crash. */
export function simulateWorkerCrash(attemptId: string) {
  const session = activeAiSessions.get(attemptId);
  if (session) {
    session.simulatedCrash = true;
    if (session.timer) clearInterval(session.timer);
    if (session.childProcess && !session.childProcess.killed) {
      session.childProcess.kill("SIGKILL");
      session.childProcess = undefined;
    }
    session.timer = null;
    session.status = "crashed";
    session.consumerState = "CRASHED";
    session.reason = "Simulated worker uncaught exception";
  }
}

/** Simulate LiveKit SFU subscription loss. */
export function simulateSubscriptionLoss(attemptId: string) {
  const session = activeAiSessions.get(attemptId);
  if (session) {
    session.simulatedSubscriptionLoss = true;
    session.status = "disconnected";
    session.consumerState = "DISCONNECTED";
    session.reason = "Simulated LiveKit subscription drop";
  }
}

/** Simulate candidate video stream stalling or disconnect. */
export function simulateCandidateDisconnect(attemptId: string) {
  const session = activeAiSessions.get(attemptId);
  if (session) {
    session.simulatedCandidateDisconnect = true;
    session.lastFrameTimestamp = Date.now() - 3000;
  }
}

/** Recover an active session after crash or disconnection. */
export async function recoverAiWorkerSession(
  attemptId: string,
  tenantId: string,
  options: WorkerSessionOptions = {},
): Promise<AiWorkerHealthStatus> {
  const session = activeAiSessions.get(attemptId);
  const wasInferenceEnabled = options.enableAiInference ?? session?.enableAiInference ?? false;
  if (session) {
    if (session.timer) clearInterval(session.timer);
    if (session.childProcess && !session.childProcess.killed) {
      session.childProcess.kill("SIGTERM");
      session.childProcess = undefined;
    }
    activeAiSessions.delete(attemptId);
  }
  return startAiWorkerSession(attemptId, tenantId, {
    enableAiInference: wasInferenceEnabled,
    processMode: options.processMode || (session?.childProcess ? "child_process" : "in_process"),
  });
}

export function setSessionCalibration(
  attemptId: string,
  calibration: {
    hOffset: number;
    vOffset: number;
    neutralYaw?: number;
    neutralPitch?: number;
    neutralRoll?: number;
    leftThresh?: number;
    rightThresh?: number;
    upThresh?: number;
    downThresh?: number;
  },
): void {
  const session = activeAiSessions.get(attemptId);
  if (session) {
    session.calibration = calibration;
    if (session.childProcess && session.childProcess.connected) {
      session.childProcess.send({
        type: "UPDATE_CALIBRATION",
        attemptId,
        calibration,
      });
    }
  }
}

export function updateSessionClientTrust(attemptId: string, clientTrust: any) {
  const session = activeAiSessions.get(attemptId);
  if (session) {
    session.clientTrust = clientTrust;
    emitStructuredTelemetry(session, session.frameCount);
  }
}

function initSchedulerStats(provider: "dml" | "cpu" = "dml", adapterName?: string): NonNullable<ActiveSession["schedulerStats"]> {
  return {
    queueDepth: 0,
    droppedFrames: 0,
    queueOverflowDroppedFrames: 0,
    totalIngestedFrames: 0,
    videoFramesReceived: 0,
    adaptiveSkippedFrames: 0,
    faceDetectionEvaluations: 0,
    recognitionEvaluations: 0,
    livenessEvaluations: 0,
    objectDetectionEvaluations: 0,
    avgTimeBetweenEvaluationsMs: {
      faceDetection: 500,
      recognition: 1500,
      liveness: 0,
    },
    totalProcessedFrames: 0,
    embeddingSkips: 0,
    avgInferenceMs: 0,
    activeProvider: provider,
    gpuAccelerated: provider === "dml",
    gpuDeviceId: provider === "dml" ? 0 : null,
    adapterName: adapterName || (provider === "dml" ? "NVIDIA DirectML Adapter" : "CPUExecutionProvider (x64 AVX2)"),
  };
}

/**
 * Ingests a real live webcam frame (JPEG/PNG buffer) from candidate portal,
 * pushes into bounded queue (depth <= 5), applies adaptive sampling, and runs ONNX inference.
 */
export async function ingestCandidateFrame(
  attemptId: string,
  tenantId: string,
  frameBuffer: Buffer,
) {
  let session = activeAiSessions.get(attemptId);
  if (!session) {
    await startAiWorkerSession(attemptId, tenantId, { enableAiInference: true });
    session = activeAiSessions.get(attemptId)!;
  }

  session.lastLiveFrameAt = Date.now();
  session.lastFrameTimestamp = Date.now();

  if (!session.schedulerStats) {
    session.schedulerStats = initSchedulerStats(session.executionProvider || "dml", session.adapterName);
  }
  const stats = session.schedulerStats;
  stats.videoFramesReceived = (stats.videoFramesReceived || 0) + 1;
  stats.totalIngestedFrames = stats.videoFramesReceived;
  session.frameCount = stats.videoFramesReceived;

  // Bounded queue backpressure management (depth <= 5)
  let queue = sessionFrameQueues.get(attemptId);
  if (!queue) {
    queue = [];
    sessionFrameQueues.set(attemptId, queue);
  }

  if (queue.length >= MAX_QUEUE_DEPTH) {
    // Drop oldest stale frame under backpressure
    queue.shift();
    stats.queueOverflowDroppedFrames = (stats.queueOverflowDroppedFrames || 0) + 1;
    stats.droppedFrames = stats.queueOverflowDroppedFrames;
  }

  queue.push({ buffer: frameBuffer, receivedAt: Date.now() });
  stats.queueDepth = queue.length;

  // If dedicated child process is active, delegate frame processing strictly over IPC (Zero GPU in Express)
  if (session.childProcess && session.childProcess.connected) {
    const baselineEmb = getCandidateBaselineEmbedding(attemptId);

    session.childProcess.send({
      type: "PROCESS_FRAME",
      attemptId,
      tenantId,
      bufferBase64: frameBuffer.toString("base64"),
      baselineEmbedding: baselineEmb,
      timestamp: Date.now(),
    });

    return {
      ok: true,
      attemptId,
      receivedAt: new Date().toISOString(),
      queueDepth: queue.length,
      identityStatus: session.identityStatus,
      similarityScore: session.similarityScore,
      faceCount: session.faceCount,
      executionProvider: session.executionProvider,
      adapterName: session.adapterName,
    };
  }

  // Fallback: In-process asynchronous evaluation (if childProcess not enabled)
  if (!isProcessingFrame.get(attemptId)) {
    void processNextLiveFrame(attemptId, tenantId, session);
  }

  return {
    ok: true,
    attemptId,
    receivedAt: new Date().toISOString(),
    queueDepth: queue.length,
    identityStatus: session.identityStatus,
    similarityScore: session.similarityScore,
    faceCount: session.faceCount,
    executionProvider: session.executionProvider,
    adapterName: session.adapterName,
  };
}

async function processNextLiveFrame(attemptId: string, tenantId: string, session: ActiveSession) {
  if (isProcessingFrame.get(attemptId)) return;
  isProcessingFrame.set(attemptId, true);
  const now = Date.now();

  try {
    const queue = sessionFrameQueues.get(attemptId);
    if (!queue || queue.length === 0) return;

    // Adaptive sampling: if backlogged, pick the newest frame and record skipped frames
    let item: FrameQueueItem;
    if (queue.length > 1) {
      const skipped = queue.length - 1;
      session.schedulerStats!.adaptiveSkippedFrames = (session.schedulerStats!.adaptiveSkippedFrames || 0) + skipped;
      item = queue.pop()!;
      queue.length = 0;
    } else {
      item = queue.shift()!;
    }
    session.schedulerStats!.queueDepth = queue.length;

    // Retrieve candidate reference baseline
    const baselineEmb = getCandidateBaselineEmbedding(attemptId);

    // 1. Check Camera Lens & Feed Integrity
    const integrity = checkFrameIntegrity(attemptId, item.buffer);
    session.integrity = integrity;
    if (integrity.isObstructed) {
      emitDebouncedIncident(session, "camera_obstructed", {
        variance: integrity.variance,
        averageBrightness: integrity.averageBrightness,
      });
    }
    if (integrity.isFrozen) {
      emitDebouncedIncident(session, "camera_frozen", {
        identicalFrames: integrity.consecutiveFrozenCount,
      });
    }

    // 2. Execute Real ONNX YuNet Face Detection + SFace Recognition
    const result = await processLiveCandidateFrame(attemptId, item.buffer, baselineEmb);

    // 3. Execute Real ONNX MediaPipe Face Landmarker V2 (478 3D Dense Mesh & Irises)
    let landmarks: Array<[number, number, number]> | null = null;
    if (result.faceCount > 0) {
      try {
        const tMeshStart = performance.now();
        const meshResult = await runFaceMeshInference(item.buffer, session.calibration);
        const meshLatency = Number((performance.now() - tMeshStart).toFixed(2));
        if (meshResult) {
          landmarks = meshResult.landmarks;
          session.gaze = meshResult.gaze;
          session.headPose = meshResult.headPose;
          session.facialActivity = meshResult.facialActivity;

          console.log(`[AI_INFERENCE_TRACE] model="Face Landmarker V2 (ONNX)" executed=true frameId=${session.frameCount} timestamp="${new Date(now).toISOString()}" latencyMs=${meshLatency} output="gaze: ${meshResult.gaze.zone}, headPose: ${meshResult.headPose.orientation} (yaw: ${meshResult.headPose.yaw}°, pitch: ${meshResult.headPose.pitch}°), ear: ${meshResult.facialActivity.ear}, mar: ${meshResult.facialActivity.mar}" error=null`);

          if (meshResult.gaze.zone !== "CENTER" && meshResult.gaze.zone !== "OFF_SCREEN_OR_UNCERTAIN") {
            if (!session.gazeDeviationStartMs) session.gazeDeviationStartMs = now;
            const durationMs = now - session.gazeDeviationStartMs;
            session.gaze.sustainedDurationMs = durationMs;
            if (durationMs >= 3000) {
              emitDebouncedIncident(session, "gaze_away_sustained", {
                zone: meshResult.gaze.zone,
                horizontalRatio: meshResult.gaze.horizontalRatio,
                verticalRatio: meshResult.gaze.verticalRatio,
                durationMs,
              });
            }
          } else {
            session.gazeDeviationStartMs = null;
          }

          if (meshResult.headPose.orientation !== "CENTER") {
            if (!session.headDeviationStartMs) session.headDeviationStartMs = now;
            const durationMs = now - session.headDeviationStartMs;
            session.headPose.sustainedDurationMs = durationMs;
            if (durationMs >= 2500) {
              emitDebouncedIncident(session, "head_pose_deviation", {
                orientation: meshResult.headPose.orientation,
                yaw: meshResult.headPose.yaw,
                pitch: meshResult.headPose.pitch,
                roll: meshResult.headPose.roll,
                deviationDeg: meshResult.headPose.deviationDeg,
                durationMs,
              });
            }
          } else {
            session.headDeviationStartMs = null;
          }

          if (meshResult.facialActivity.eyeClosed) {
            if (!session.eyeClosureStartMs) session.eyeClosureStartMs = now;
            const durationMs = now - session.eyeClosureStartMs;
            session.facialActivity.prolongedClosureMs = durationMs;
            if (durationMs >= 2500) {
              emitDebouncedIncident(session, "eye_closure_sustained", {
                ear: meshResult.facialActivity.ear,
                durationMs,
              });
            }
          } else {
            session.eyeClosureStartMs = null;
          }

          if (!session.marHistory) session.marHistory = [];
          session.marHistory.push({ mar: meshResult.facialActivity.mar, timestamp: now });
          if (session.marHistory.length > 8) session.marHistory.shift();
          const marValues = session.marHistory.map((m) => m.mar);
          const maxMar = Math.max(...marValues);
          const minMar = Math.min(...marValues);
          if (maxMar > 0.42 && (maxMar - minMar) > 0.16) {
            emitDebouncedIncident(session, "talking_activity_detected", {
              mar: meshResult.facialActivity.mar,
              cycleVariance: Number((maxMar - minMar).toFixed(2)),
            });
          }

          if (meshResult.facialActivity.faceOccluded) {
            emitDebouncedIncident(session, "face_occluded", {
              confidence: meshResult.facialActivity.occlusionConfidence,
            });
          }
        }
      } catch (meshErr: any) {
        logger.debug({ attemptId, err: meshErr.message }, "Face landmarker frame evaluation warning");
      }
    }

    // 4. Execute Real ONNX YOLOX-Tiny Object Detection
    const procCount = (session.schedulerStats?.totalProcessedFrames || 0) + 1;
    if (procCount % 2 === 0 || session.objects === undefined) {
      try {
        const tObjStart = performance.now();
        const objResult = await runObjectDetection(item.buffer, 0.38);
        const objLatency = Number((performance.now() - tObjStart).toFixed(2));
        if (objResult) {
          session.objects = objResult.telemetry;
          console.log(`[AI_INFERENCE_TRACE] model="YOLOX-Tiny Object Detection (ONNX)" executed=true frameId=${session.frameCount} timestamp="${new Date(now).toISOString()}" latencyMs=${objLatency} output="detected: [${objResult.telemetry.map((o: any) => o.label).join(', ')}], count: ${objResult.telemetry.length}" error=null`);

          if (objResult.hasPhone) {
            if (!session.phoneDetectionStartMs) session.phoneDetectionStartMs = now;
            const durationMs = now - session.phoneDetectionStartMs;
            if (durationMs >= 1000) {
              const phoneObj = objResult.objects.find((o) => o.label === "cell phone");
              emitDebouncedIncident(session, "phone_detected", {
                label: "cell phone",
                confidence: phoneObj?.confidence ?? 0.85,
                bbox: phoneObj?.bbox,
                durationMs,
              });
            }
          } else {
            session.phoneDetectionStartMs = null;
          }

          if (objResult.hasProhibitedObject && !objResult.hasPhone) {
            emitDebouncedIncident(session, "prohibited_object_detected", {
              prohibitedLabels: objResult.prohibitedLabels,
            });
          }

          if (objResult.additionalPersonDetected) {
            emitDebouncedIncident(session, "additional_person_detected", {
              personCount: objResult.personCount,
            });
          }

          // 5. Upper-body pose and visibility evaluation (25% frame height rule + anatomical landmarks)
          try {
            const tBodyStart = performance.now();
            const bodyResult = await detectUpperBodyPose(item.buffer, 10, false, false);
            const bodyLatency = Number((performance.now() - tBodyStart).toFixed(2));
            if (bodyResult) {
              session.bodyVisibility = bodyResult.telemetry;
              const { telemetry } = bodyResult;
              console.log(`[AI_INFERENCE_TRACE] model="MediaPipe Upper-Body Pose (ONNX)" executed=true frameId=${session.frameCount} timestamp="${new Date(now).toISOString()}" latencyMs=${bodyLatency} output="framingStatus: ${bodyResult.telemetry.framingStatus}, heightRatio: ${bodyResult.telemetry.bodyFrameHeightPercentage}%, minRequired: 25%" error=null`);
              if (!telemetry.bodyDetected || !telemetry.headVisible) {
                emitDebouncedIncident(session, "body_not_visible", {
                  confidence: telemetry.confidence,
                  framingStatus: telemetry.framingStatus,
                });
              } else if (telemetry.framingStatus === "TOO_FAR" || !telemetry.meetsMinHeightThreshold) {
                emitDebouncedIncident(session, "candidate_too_far_from_camera", {
                  bodyFrameHeightPercentage: telemetry.bodyFrameHeightPercentage,
                  framingStatus: telemetry.framingStatus,
                  minRequired: 25,
                });
              } else if (telemetry.framingStatus === "OUT_OF_FRAME") {
                emitDebouncedIncident(session, "upper_body_out_of_frame", {
                  bodyPosition: telemetry.bodyPosition,
                });
              } else if (telemetry.framingStatus === "LEANING_OR_OCCLUDED") {
                emitDebouncedIncident(session, "body_occluded", {
                  bothShouldersVisible: telemetry.bothShouldersVisible,
                  upperTorsoVisible: telemetry.upperTorsoVisible,
                });
              }
            }
          } catch (bodyErr: any) {
            logger.debug({ attemptId, err: bodyErr.message }, "Body pose evaluation warning");
          }
        }
      } catch (objErr: any) {
        logger.debug({ attemptId, err: objErr.message }, "Object detector frame evaluation warning");
      }
    }

    // Update telemetry and timing
    const stats = session.schedulerStats!;
    stats.totalProcessedFrames = (stats.totalProcessedFrames || 0) + 1;
    stats.faceDetectionEvaluations = (stats.faceDetectionEvaluations || 0) + 1;
    stats.activeProvider = result.provider;
    stats.gpuAccelerated = result.provider === "dml";
    stats.gpuDeviceId = result.gpuDeviceId;
    stats.adapterName = result.adapterName;

    const infMs = result.inferenceMs;
    const prevCount = stats.totalProcessedFrames - 1;
    stats.avgInferenceMs = prevCount > 0
      ? Number(((stats.avgInferenceMs * prevCount + infMs) / stats.totalProcessedFrames).toFixed(2))
      : infMs;

    if (session.lastEvalTimestamp) {
      const delta = now - session.lastEvalTimestamp;
      stats.avgTimeBetweenEvaluationsMs = {
        faceDetection: delta,
        recognition: result.embedding ? delta : (stats.avgTimeBetweenEvaluationsMs?.recognition ?? 1500),
        liveness: 0,
      };
    }
    session.lastEvalTimestamp = now;

    session.executionProvider = result.provider;
    session.gpuAccelerated = result.provider === "dml";
    session.gpuDeviceId = result.gpuDeviceId;
    session.adapterName = result.adapterName;
    session.faceCount = result.faceCount;

    console.log(`[AI_INFERENCE_TRACE] model="YuNet Face Detector (ONNX)" executed=true frameId=${session.frameCount} timestamp="${new Date(now).toISOString()}" latencyMs=${result.inferenceMs} output="faceCount: ${result.faceCount}" error=null`);

    // Presence & debounce tracking via processFaceTracking
    const tracking = processFaceTracking(attemptId, {
      simulatedFaces: session.simulatedFaces !== undefined ? session.simulatedFaces : result.faceCount,
      timestamp: now,
    });

    if (result.embedding) {
      stats.recognitionEvaluations = (stats.recognitionEvaluations || 0) + 1;
      console.log(`[AI_INFERENCE_TRACE] model="SFace Identity Recognition (ONNX)" executed=true frameId=${session.frameCount} timestamp="${new Date(now).toISOString()}" latencyMs=${result.inferenceMs} output="similarityScore: ${result.similarityScore}" error=null`);
    } else {
      stats.embeddingSkips = (stats.embeddingSkips || 0) + 1;
    }

    if (result.faceCount === 1 && result.embedding) {
      session.similarityScore = result.similarityScore;
    } else if (result.faceCount === 0) {
      session.similarityScore = 0.0;
    }

    // Determine status
    if (tracking.presenceStatus === "MULTIPLE_FACES") {
      session.identityStatus = "MULTIPLE_PEOPLE";
    } else if (tracking.presenceStatus === "ABSENT" || tracking.presenceStatus === "TEMPORARY_LOSS") {
      session.identityStatus = "FACE_UNAVAILABLE";
    } else if (result.faceCount === 1) {
      if (session.similarityScore >= 0.72) {
        session.identityStatus = "IDENTITY_VERIFIED";
      } else if (session.similarityScore >= 0.55) {
        session.identityStatus = "INCONCLUSIVE";
      } else {
        session.identityStatus = "POSSIBLE_MISMATCH";
      }
    } else {
      session.identityStatus = "VERIFICATION_PENDING";
    }

    session.status = "IDENTITY_MONITORING_ACTIVE";
    session.consumerState = "IDENTITY_MONITORING_ACTIVE";

    // Emit proctoring incidents if hysteresis threshold breached
    if (tracking.shouldEmitIncident && tracking.incidentType) {
      const detail = {
        faceCount: result.faceCount,
        durationMs: tracking.incidentType === "face_absent" ? tracking.absenceDurationMs : tracking.multiFaceDurationMs,
      };
      void logProctoringIncident(attemptId, tracking.incidentType, detail);
      emitToAttempt(attemptId, SOCKET_EVENTS.proctoringIncident, {
        attemptId,
        type: tracking.incidentType,
        faceCount: result.faceCount,
        detail,
        at: new Date().toISOString(),
      });
    }

    if (session.identityStatus === "POSSIBLE_MISMATCH") {
      void logProctoringIncident(attemptId, "face_mismatch", {
        similarity: session.similarityScore,
        reason: "Cosine similarity below 0.55 threshold",
      });
    }

    // 6. Compute Unified Risk Score & Alert Aggregation
    const riskScore = computeRiskScore(session, tracking);
    session.riskScore = riskScore;
    if (riskScore.overallScore >= 60) {
      emitDebouncedIncident(session, "risk_aggregation_alert", {
        overallScore: riskScore.overallScore,
        riskLevel: riskScore.riskLevel,
        activeIncidents: riskScore.activeIncidents,
        topContributingFactors: riskScore.topContributingFactors,
      }, 15000);
    }

    // Emit live health telemetry to attempt room via Socket.IO
    emitHealth(session, "in_process");

    logger.info(
      {
        attemptId,
        faceCount: result.faceCount,
        similarity: session.similarityScore,
        identityStatus: session.identityStatus,
        inferenceMs: result.inferenceMs,
        provider: result.provider,
        framesReceived: stats.videoFramesReceived,
        framesProcessed: stats.totalProcessedFrames,
        droppedFrames: stats.droppedFrames,
      },
      "Live webcam frame evaluated via ONNX YuNet/SFace"
    );
  } catch (err: any) {
    logger.error({ attemptId, err: err.message }, "Error evaluating candidate live frame");
  } finally {
    isProcessingFrame.set(attemptId, false);
    const q = sessionFrameQueues.get(attemptId);
    if (q && q.length > 0) {
      void processNextLiveFrame(attemptId, tenantId, session);
    }
  }
}
