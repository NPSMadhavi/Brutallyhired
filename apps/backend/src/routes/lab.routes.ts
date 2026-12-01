import { Router, type Request, type Response, type NextFunction } from "express";
import { z } from "zod";
import { isProd } from "../config/env.js";
import { HttpError, ah, parse } from "../utils/errors.js";
import { liveFrameLimiter } from "../middlewares/rateLimit.middleware.js";
import { liveFrameUpload } from "../middlewares/upload.middleware.js";
import {
  createLabSession,
  getLabSession,
  listLabSessions,
  getLabEvents,
  authenticateCandidate,
  authenticateExaminer,
  handleCandidateBaseline,
  handleCalibrationSample,
  finalizeCalibration,
  handleCandidateCalibration,
  issueSessionHardwareToken,
  validateSessionHardwareToken,
  startLabSession,
  stopLabSession,
  handleLiveFrame,
  handleExaminerControl,
  getCandidateLiveKitToken,
  getExaminerLiveKitToken,
  getSessionAiWorkerStatus,
} from "../services/proctoring/lab-session.service.js";
import {
  SESSION_COOKIE_ADMIN,
  SESSION_COOKIE_CANDIDATE,
  userFromToken,
} from "../services/session.service.js";
import {
  getHardwareSnapshot,
  ingestHardwareSnapshot,
  ingestHardwareEvents,
  ingestBrowserCapabilityEvent,
} from "../services/proctoring/hardware-monitor.service.js";
import {
  issueClientSessionToken,
  validateClientSessionToken,
  getClientTrustStatus,
  registerNativeClient,
  processNativeClientHeartbeat,
  unregisterNativeClient,
} from "../services/proctoring/client-trust.service.js";
import { callAiJson } from "../services/ai.service.js";

export const labRoutes = Router();

// Loopback-only enforcement for local proctoring lab endpoints
labRoutes.use((req: Request, _res: Response, next: NextFunction) => {
  const ip = req.ip || req.socket.remoteAddress || "";
  const isLoopback =
    !isProd ||
    ip === "127.0.0.1" ||
    ip === "::1" ||
    ip === "::ffff:127.0.0.1" ||
    ip === "localhost";
  if (!isLoopback) return next(new HttpError(403, "loopback_only"));
  next();
});

// Middleware: Strict Candidate Session Isolation
async function requireCandidateAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[SESSION_COOKIE_CANDIDATE];
  if (!token) return next(new HttpError(401, "candidate_unauthenticated"));
  const found = await userFromToken(token);
  if (!found) return next(new HttpError(401, "invalid_candidate_session"));
  req.user = found.user;
  req.sessionId = found.sessionId;
  next();
}

// Middleware: Strict Examiner Session Isolation
async function requireExaminerAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[SESSION_COOKIE_ADMIN];
  if (!token) return next(new HttpError(401, "examiner_unauthenticated"));
  const found = await userFromToken(token);
  if (!found) return next(new HttpError(401, "invalid_examiner_session"));
  req.user = found.user;
  req.sessionId = found.sessionId;
  next();
}

const createSessionSchema = z.object({
  title: z.string().optional(),
  candidateName: z.string().optional(),
  examinerName: z.string().optional(),
  policy: z
    .object({
      requireWebcam: z.boolean().optional(),
      requireMic: z.boolean().optional(),
      requireScreen: z.boolean().optional(),
      enableAiInference: z.boolean().optional(),
      targetFrameRateFps: z.number().optional(),
      sameBrowserTestMode: z.boolean().optional(),
    })
    .optional(),
});

const calibrationSchema = z.object({
  hOffset: z.number(),
  vOffset: z.number(),
  neutralYaw: z.number().optional(),
  neutralPitch: z.number().optional(),
  neutralRoll: z.number().optional(),
});

const controlSchema = z.object({
  action: z.enum(["PAUSE", "RESUME", "TERMINATE"]),
  reason: z.string().optional(),
});

// Public Lab session discovery & creation
labRoutes.get("/sessions", ah(async (_req, res) => {
  res.json(listLabSessions());
}));

labRoutes.post("/sessions", ah(async (req, res) => {
  const body = parse(createSessionSchema, req.body ?? {});
  const session = createLabSession(body);
  res.status(201).json(session);
}));

labRoutes.get("/sessions/:id", ah(async (req, res) => {
  const session = getLabSession(req.params.id!);
  if (!session) throw new HttpError(404, "session_not_found");
  res.json(session);
}));

// Candidate & Examiner Authentication Handshakes
labRoutes.post("/sessions/:id/candidate-auth", ah(async (req, res) => {
  const result = await authenticateCandidate(req, res, req.params.id!);
  res.json(result);
}));

labRoutes.post("/sessions/:id/examiner-auth", ah(async (req, res) => {
  const result = await authenticateExaminer(req, res, req.params.id!);
  res.json(result);
}));

// Candidate Workflow Endpoints
labRoutes.post(
  "/sessions/:id/baseline",
  requireCandidateAuth,
  liveFrameUpload,
  ah(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw new HttpError(422, "empty_baseline_image");
    }
    const result = await handleCandidateBaseline(req.params.id!, req.body);
    res.json(result);
  })
);

labRoutes.post(
  "/sessions/:id/calibrate-sample",
  requireCandidateAuth,
  liveFrameUpload,
  ah(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw new HttpError(422, "empty_calibration_image");
    }
    const targetRaw = String(req.query.target || "CENTER").toUpperCase();
    const target = (["CENTER", "TOP", "RIGHT", "BOTTOM", "LEFT"].includes(targetRaw) ? targetRaw : "CENTER") as
      | "CENTER"
      | "TOP"
      | "RIGHT"
      | "BOTTOM"
      | "LEFT";
    const result = await handleCalibrationSample(req.params.id!, target, req.body);
    res.json(result);
  })
);

labRoutes.post("/sessions/:id/calibration/complete", requireCandidateAuth, ah(async (req, res) => {
  const summary = await finalizeCalibration(req.params.id!);
  res.json(summary);
}));

labRoutes.post("/sessions/:id/calibration", requireCandidateAuth, ah(async (req, res) => {
  const body = parse(calibrationSchema, req.body);
  const result = await handleCandidateCalibration(req.params.id!, body);
  res.json(result);
}));

labRoutes.post("/sessions/:id/start", requireCandidateAuth, ah(async (req, res) => {
  const session = await startLabSession(req.params.id!);
  res.json(session);
}));

labRoutes.post("/sessions/:id/stop", requireCandidateAuth, ah(async (req, res) => {
  const session = await stopLabSession(req.params.id!);
  res.json(session);
}));

// LLM Gateway Proctoring Integrity Summary
labRoutes.post("/sessions/:id/ai-summary", ah(async (req, res) => {
  const session = getLabSession(req.params.id!);
  if (!session) throw new HttpError(404, "session_not_found");
  const evs = getLabEvents(req.params.id!);
  const summary = await callAiJson<{ integrityVerdict: string; riskLevel: string; summary: string }>({
    systemPrompt: "You are an AI Exam Integrity Analyst. Output ONLY valid JSON.",
    message: `Analyze proctoring session events for ${session.candidateName || "Candidate"} (${session.title}).\nEvents (${evs.length}): ${JSON.stringify(evs.slice(0, 30))}\nReturn JSON: { "integrityVerdict": "CLEAN" | "REVIEW_REQUIRED" | "HIGH_RISK", "riskLevel": "LOW" | "MEDIUM" | "HIGH", "summary": "2 sentence summary" }`,
    temperature: 0.1,
    timeoutMs: 25_000,
  });
  res.json({ ok: true, summary: summary || { integrityVerdict: evs.length >= 5 ? "REVIEW_REQUIRED" : "CLEAN", riskLevel: evs.length >= 5 ? "MEDIUM" : "LOW", summary: `${evs.length} proctoring event(s) recorded.` } });
}));

labRoutes.post(
  "/sessions/:id/frame",
  requireCandidateAuth,
  liveFrameLimiter,
  liveFrameUpload,
  ah(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw new HttpError(422, "empty_frame");
    }
    const result = await handleLiveFrame(req.params.id!, req.body);
    res.json(result);
  })
);

// Role-Scoped LiveKit Token Endpoints with Strict Session Validation
labRoutes.post("/sessions/:id/livekit-token", ah(async (req, res) => {
  const session = getLabSession(req.params.id!);
  if (!session) throw new HttpError(404, "session_not_found");

  const candidateToken = req.cookies?.[SESSION_COOKIE_CANDIDATE];
  const adminToken = req.cookies?.[SESSION_COOKIE_ADMIN];
  const preferredRole = (req.query.role as string | undefined)?.toLowerCase();

  // Cryptographically validate session tokens from database
  const validCandidate = candidateToken ? await userFromToken(candidateToken) : null;
  const validExaminer = adminToken ? await userFromToken(adminToken) : null;

  if (preferredRole === "examiner") {
    // Explicit request for examiner token MUST have a validated examiner session
    if (!validExaminer) {
      throw new HttpError(403, "examiner_authorization_required");
    }
    const token = await getExaminerLiveKitToken(req.params.id!);
    return res.json(token);
  }

  if (preferredRole === "candidate") {
    // Explicit request for candidate token MUST have a validated candidate session
    if (!validCandidate) {
      throw new HttpError(401, "candidate_authorization_required");
    }
    const token = await getCandidateLiveKitToken(req.params.id!);
    return res.json(token);
  }

  // If role parameter is omitted, disambiguate safely based on validated sessions
  if (validExaminer && !validCandidate) {
    const token = await getExaminerLiveKitToken(req.params.id!);
    return res.json(token);
  }

  if (validCandidate) {
    const token = await getCandidateLiveKitToken(req.params.id!);
    return res.json(token);
  }

  // Reject unauthenticated requests
  throw new HttpError(401, "unauthenticated_for_livekit_token");
}));

// Examiner Observability & Control Endpoints
labRoutes.get("/sessions/:id/ai-status", requireExaminerAuth, ah(async (req, res) => {
  const status = getSessionAiWorkerStatus(req.params.id!);
  res.json(status);
}));

labRoutes.get("/sessions/:id/events", requireExaminerAuth, ah(async (req, res) => {
  const events = getLabEvents(req.params.id!);
  res.json(events);
}));

labRoutes.get("/sessions/:id/candidate-events", requireCandidateAuth, ah(async (req, res) => {
  const session = getLabSession(req.params.id!);
  if (!session) throw new HttpError(404, "session_not_found");
  const events = getLabEvents(req.params.id!);
  const aiStatus = getSessionAiWorkerStatus(req.params.id!);
  res.json({ session, aiStatus, events });
}));

labRoutes.post("/sessions/:id/control", requireExaminerAuth, ah(async (req, res) => {
  const body = parse(controlSchema, req.body);
  const session = await handleExaminerControl(req.params.id!, body.action, body.reason);
  res.json(session);
}));

// Hardware Companion & Browser Capability Endpoints
labRoutes.post("/sessions/:id/hardware/consent", requireCandidateAuth, ah(async (req, res) => {
  const session = getLabSession(req.params.id!);
  if (!session) throw new HttpError(404, "session_not_found");
  session.hardwareConsentGranted = Boolean(req.body?.consentGranted ?? true);
  const hardwareToken = session.hardwareConsentGranted ? issueSessionHardwareToken(req.params.id!) : null;
  res.json({ ok: true, consentGranted: session.hardwareConsentGranted, hardwareToken });
}));

async function requireCandidateOrHardwareToken(req: Request, _res: Response, next: NextFunction) {
  const hwHeader = req.get("x-verity-hardware-token");
  if (hwHeader && req.params.id && validateSessionHardwareToken(req.params.id, hwHeader)) {
    return next();
  }
  const candToken = req.cookies?.[SESSION_COOKIE_CANDIDATE];
  if (candToken) {
    const found = await userFromToken(candToken);
    if (found) {
      req.user = found.user;
      return next();
    }
  }
  return next(new HttpError(401, "hardware_companion_unauthorized"));
}

labRoutes.post("/sessions/:id/hardware/snapshot", requireCandidateOrHardwareToken, ah(async (req, res) => {
  const session = getLabSession(req.params.id!);
  if (!session) throw new HttpError(404, "session_not_found");
  const snap = ingestHardwareSnapshot(req.params.id!, req.body);
  res.json(snap);
}));

labRoutes.post("/sessions/:id/hardware/events", requireCandidateOrHardwareToken, ah(async (req, res) => {
  const session = getLabSession(req.params.id!);
  if (!session) throw new HttpError(404, "session_not_found");
  const events = Array.isArray(req.body?.events) ? req.body.events : [];
  ingestHardwareEvents(req.params.id!, events, req.body?.snapshot);
  res.json({ ok: true, count: events.length });
}));

labRoutes.get("/sessions/:id/hardware/snapshot", requireExaminerAuth, ah(async (req, res) => {
  const snap = getHardwareSnapshot(req.params.id!);
  res.json(snap);
}));

labRoutes.post("/sessions/:id/browser-event", requireCandidateAuth, ah(async (req, res) => {
  const session = getLabSession(req.params.id!);
  if (!session) throw new HttpError(404, "session_not_found");
  ingestBrowserCapabilityEvent(req.params.id!, req.body, Boolean(session.policy.sameBrowserTestMode));
  res.json({ ok: true });
}));

// Native Windows Secure Client Trust & Policy Endpoints
async function requireCandidateOrExaminerAuth(req: Request, _res: Response, next: NextFunction) {
  const cand = req.cookies?.[SESSION_COOKIE_CANDIDATE];
  const admin = req.cookies?.[SESSION_COOKIE_ADMIN];
  if (cand && (await userFromToken(cand))) return next();
  if (admin && (await userFromToken(admin))) return next();
  return next(new HttpError(401, "client_token_issuance_unauthorized"));
}

function requireNativeClientToken(req: Request, _res: Response, next: NextFunction) {
  const tok = req.get("x-verity-client-token");
  if (!req.params.id || !validateClientSessionToken(req.params.id, tok)) {
    return next(new HttpError(401, "invalid_native_client_token"));
  }
  next();
}

labRoutes.post("/sessions/:id/client/issue-token", requireCandidateOrExaminerAuth, ah(async (req, res) => {
  const session = getLabSession(req.params.id!);
  if (!session) throw new HttpError(404, "session_not_found");
  res.json(issueClientSessionToken(req.params.id!));
}));

labRoutes.post("/sessions/:id/client/register", requireNativeClientToken, ah(async (req, res) => {
  const session = getLabSession(req.params.id!);
  if (!session) throw new HttpError(404, "session_not_found");
  const status = registerNativeClient(req.params.id!, req.body);
  res.json(status);
}));

labRoutes.post("/sessions/:id/client/heartbeat", requireNativeClientToken, ah(async (req, res) => {
  const session = getLabSession(req.params.id!);
  if (!session) throw new HttpError(404, "session_not_found");
  const status = processNativeClientHeartbeat(req.params.id!, req.body);
  res.json(status);
}));

labRoutes.post("/sessions/:id/client/unregister", requireNativeClientToken, ah(async (req, res) => {
  const status = unregisterNativeClient(req.params.id!, String(req.body?.clientId || "unknown"));
  res.json(status);
}));

labRoutes.get("/sessions/:id/client/status", requireExaminerAuth, ah(async (req, res) => {
  res.json(getClientTrustStatus(req.params.id!));
}));
