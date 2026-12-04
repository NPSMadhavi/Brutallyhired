import rateLimit from "express-rate-limit";
import { minutes } from "../utils/time.js";

export const apiLimiter = rateLimit({ windowMs: minutes(15), limit: 1500, standardHeaders: true, legacyHeaders: false });
/** Sign-in code requests and verifications, per IP. */
export const emailCodeLimiter = rateLimit({ windowMs: minutes(15), limit: 10, standardHeaders: true, legacyHeaders: false });
export const passwordLoginLimiter = rateLimit({
  windowMs: minutes(15),
  limit: 200,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({ error: { code: "rate_limit_exceeded" } });
  },
});
export const passwordResetLimiter = rateLimit({ windowMs: minutes(15), limit: 5, standardHeaders: true, legacyHeaders: false });

/** Dedicated per-candidate live-frame rate limiter (5s window, max 50 frames). */
export const liveFrameLimiter = rateLimit({
  windowMs: 5000,
  limit: 50,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const attemptId = req.params?.id || "unknown-attempt";
    const userId = (req as any).user?.id || "";
    const ip = req.ip || req.socket?.remoteAddress || "unknown-ip";
    return `liveframe:${attemptId}:${userId || ip}`;
  },
  handler: (_req, res) => {
    res.status(429).json({
      error: {
        code: "rate_limit_exceeded",
        message: "Live proctoring frame upload rate limit exceeded.",
      },
    });
  },
});
