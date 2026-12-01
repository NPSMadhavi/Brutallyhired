import { resolveProctoringRoomName } from "@verity/shared";
import { AccessToken } from "livekit-server-sdk";
import { env } from "../config/env.js";

export async function interviewToken(opts: {
  roomName: string;
  identity: string;
  name: string;
  ttlSeconds: number;
  canModerate?: boolean;
}) {
  const at = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: opts.identity,
    name: opts.name,
    ttl: Math.max(60, Math.round(opts.ttlSeconds)),
  });
  at.addGrant({
    roomJoin: true,
    room: opts.roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    roomAdmin: Boolean(opts.canModerate),
  });
  return { url: env.LIVEKIT_URL, token: await at.toJwt(), roomName: opts.roomName };
}

export async function proctoringToken(opts: {
  roomName?: string;
  identity?: string;
  name: string;
  ttlSeconds?: number;
  role: "candidate" | "examiner" | "proctor" | "ai_worker";
  attemptId?: string;
  tenantId?: string;
  userId?: string;
}) {
  const roomName = opts.roomName || resolveProctoringRoomName(opts.tenantId || "default", opts.attemptId || "session");
  const identity = opts.identity || `${opts.role}:${opts.userId || opts.attemptId || "anon"}`;
  const at = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity,
    name: opts.name,
    ttl: Math.max(60, Math.round(opts.ttlSeconds ?? 3600)),
  });
  const isMod = opts.role === "examiner" || opts.role === "proctor";
  at.addGrant({
    roomJoin: true,
    room: roomName,
    canPublish: opts.role === "candidate",
    canSubscribe: isMod || opts.role === "ai_worker",
    canPublishData: true,
    roomAdmin: isMod,
  });
  return { url: env.LIVEKIT_URL, token: await at.toJwt(), roomName, identity };
}
