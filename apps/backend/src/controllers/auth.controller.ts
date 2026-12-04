import { prisma } from "@verity/db";
import {
  adminPasswordLoginSchema,
  adminPasswordResetRequestSchema,
  adminPasswordResetSchema,
  emailCodeRequestSchema,
  emailCodeVerifySchema,
  returnToSchema,
  type AuthProviderKey,
  type LinkIntentDto,
  type SessionUser,
} from "@verity/shared";
import type { RequestHandler } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { resolveEmailLogin, resolveOidcLogin } from "../services/account.service.js";
import { sendTemplate } from "../services/email.service.js";
import { hashPassword, verifyPassword } from "../services/password.service.js";
import { authorizationUrl, enabledOidcProviders, exchangeCode, providerDef } from "../services/oidc.service.js";
import { endSession, startSession } from "../services/session.service.js";
import { hmacHex, randomToken, safeEqualHex, sha256Hex, sixDigitCode } from "../utils/crypto.js";
import { ah, HttpError, notFound, parse } from "../utils/errors.js";
import { logger } from "../utils/logger.js";
import { userOf } from "../utils/request.js";
import { addMs, hours, minutes } from "../utils/time.js";

const MAX_CODE_ATTEMPTS = 5;
const MAX_CODES_PER_HOUR = 5;

const webUrl = (path: string) => new URL(path, env.WEB_ORIGIN).toString();

/** Tenant slug is the first path segment of in-app return paths: /:tenant/... */
const tenantFromPath = (p: string) => p.split("/").filter(Boolean)[0] ?? null;

// ── OIDC ──────────────────────────────────────────────

// ── Link intents (explicit identity linking) ──────────────────────────────

// ── Email codes ──────────────────────────────

export const getProviders: RequestHandler = (_req, res) => {
  res.json({ providers: [...enabledOidcProviders(), "EMAIL"] satisfies AuthProviderKey[] });
};

export const getCurrentUser = ah(async (req, res) => {
  if (!req.user) return res.json({ user: null });
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: req.user.id },
    include: { identities: true, admins: { include: { tenant: true } } },
  });
  const dto: SessionUser = {
    id: user.id,
    email: user.admins.find((a) => a.isActive)?.email ?? user.email,
    emailVerified: Boolean(user.emailVerifiedAt),
    displayName: user.admins.find((a) => a.isActive)?.displayName ?? user.displayName,
    identities: user.identities.map((i) => ({ provider: i.provider, email: i.email, createdAt: i.createdAt.toISOString() })),
    staffOf: user.admins.filter((a) => a.isActive).map((s) => ({ tenantSlug: s.tenant.slug, role: s.role })),
  };
  res.json({ user: dto });
});

export const logout = ah(async (req, res) => {
  await endSession(req, res);
  res.status(204).end();
});

export const startOidc = ah(async (req, res) => {
  const def = providerDef(String(req.params.provider));
  const returnTo = parse(returnToSchema, req.query.returnTo ?? "/");
  const link = req.query.link === "1";
  if (link && !req.user) throw new HttpError(401, "unauthenticated");
  const state = randomToken(24);
  const nonce = randomToken(24);
  const verifier = def.pkce ? randomToken(48) : null;
  await prisma.authFlow.create({
    data: {
      id: state,
      provider: def.key,
      nonce,
      codeVerifier: verifier,
      returnTo,
      linkUserId: link ? req.user!.id : null,
      expiresAt: addMs(new Date(), minutes(10)),
    },
  });
  res.redirect(await authorizationUrl(def, state, nonce, verifier));
});

export const oidcCallback = ah(async (req, res) => {
  const state = typeof req.query.state === "string" ? req.query.state : "";
  const flow = state ? await prisma.authFlow.findUnique({ where: { id: state } }) : null;
  if (flow) await prisma.authFlow.delete({ where: { id: flow.id } });
  const fail = (code: string) => {
    const q = new URLSearchParams({ code, returnTo: flow?.returnTo ?? "/" });
    res.redirect(webUrl(`/auth/error?${q}`));
  };
  if (!flow || flow.expiresAt < new Date()) return fail("login_expired");
  if (typeof req.query.error === "string") return fail("provider_denied");
  try {
    const def = providerDef(String(req.params.provider));
    if (def.key !== flow.provider) return fail("provider_mismatch");
    const code = typeof req.query.code === "string" ? req.query.code : "";
    if (!code) return fail("code_missing");
    const identity = await exchangeCode(def, code, flow.nonce, flow.codeVerifier);
    const outcome = await resolveOidcLogin(def.key, identity, { linkUserId: flow.linkUserId, returnTo: flow.returnTo });

    logger.info(
      {
        provider: def.key,
        outcomeKind: outcome.kind,
        userId: outcome.kind === "login" ? outcome.userId : null,
        intentId: outcome.kind === "intent" ? outcome.intentId : null,
        intentKind: outcome.kind === "intent" ? outcome.intentKind : null,
        returnTo: flow.returnTo,
      },
      "[AUTH DIAGNOSTIC] oidcCallback outcome",
    );

    if (outcome.kind === "intent") {
      const path = outcome.intentKind === "LINK_EXISTING" ? "link" : "verify-email";
      logger.info({ path, intentId: outcome.intentId }, "[AUTH DIAGNOSTIC] Redirecting to linking/verification intent screen");
      return res.redirect(webUrl(`/auth/${path}/${outcome.intentId}`));
    }
    if (!flow.linkUserId) await startSession(req, res, outcome.userId);
    logger.info(
      {
        userId: outcome.userId,
        finalRedirectUrl: webUrl(flow.returnTo),
      },
      "[AUTH DIAGNOSTIC] Session created -> redirecting directly to candidate destination",
    );
    res.redirect(webUrl(flow.returnTo));
  } catch (e) {
    logger.warn({ err: e }, "oidc callback failed");
    fail(e instanceof HttpError ? e.code : "login_failed");
  }
});

export const getIntent = ah(async (req, res) => {
  const intent = await prisma.linkIntent.findUnique({ where: { id: req.params.id } });
  if (!intent || intent.consumedAt || intent.expiresAt < new Date()) throw notFound("intent");
  const owner = await prisma.user.findUnique({ where: { email: intent.email }, include: { identities: true } });
  const dto: LinkIntentDto & { kind: string; returnTo: string; tenantSlug: string | null } = {
    id: intent.id,
    kind: intent.kind,
    provider: intent.provider,
    email: intent.email,
    existingProviders: intent.kind === "LINK_EXISTING" ? [...new Set(owner?.identities.map((i) => i.provider) ?? [])] : [],
    returnTo: intent.returnTo,
    tenantSlug: tenantFromPath(intent.returnTo),
  };
  res.json(dto);
});

export const confirmIntent = ah(async (req, res) => {
  const user = userOf(req);
  const intent = await prisma.linkIntent.findUnique({ where: { id: req.params.id } });
  if (!intent || intent.consumedAt || intent.expiresAt < new Date() || intent.kind !== "LINK_EXISTING") throw notFound("intent");
  if (intent.email !== user.email) throw new HttpError(403, "intent_belongs_to_other_account");
  await prisma.$transaction(async (tx) => {
    const taken = await tx.identity.findUnique({
      where: { provider_subject: { provider: intent.provider, subject: intent.subject } },
    });
    if (taken && taken.userId !== user.id) throw new HttpError(409, "identity_in_use");
    if (!taken)
      await tx.identity.create({ data: { userId: user.id, provider: intent.provider, subject: intent.subject, email: intent.email } });
    await tx.linkIntent.update({ where: { id: intent.id }, data: { consumedAt: new Date() } });
  });
  res.json({ ok: true, returnTo: intent.returnTo });
});

export const unlinkIdentity = ah(async (req, res) => {
  const user = userOf(req);
  const provider = String(req.params.provider).toUpperCase() as AuthProviderKey;
  const identities = await prisma.identity.findMany({ where: { userId: user.id } });
  const toRemove = identities.filter((i) => i.provider === provider);
  if (toRemove.length === 0) throw notFound("identity");
  if (identities.length - toRemove.length < 1) throw new HttpError(409, "last_sign_in_method");
  await prisma.identity.deleteMany({ where: { userId: user.id, provider } });
  res.status(204).end();
});

export const requestEmailCode = ah(async (req, res) => {
  const { email } = parse(emailCodeRequestSchema, req.body);
  const tenantSlug = parse(z.string().max(64).optional(), req.body?.tenant);
  const recent = await prisma.emailCode.count({ where: { email, createdAt: { gt: addMs(new Date(), -hours(1)) } } });
  // Same response either way: never reveal whether an account exists.
  if (recent < MAX_CODES_PER_HOUR) {
    const code = sixDigitCode();
    await prisma.emailCode.create({
      data: { email, codeHash: hmacHex(`${email}:${code}`), expiresAt: addMs(new Date(), minutes(env.EMAIL_CODE_TTL_MINUTES)) },
    });
    const tenant = tenantSlug ? await prisma.tenant.findUnique({ where: { slug: tenantSlug } }) : null;
    await sendTemplate({ to: email, template: "login_code", tenant, vars: { code, minutes: env.EMAIL_CODE_TTL_MINUTES } });
  }
  res.status(202).json({ ok: true });
});

export const verifyEmailCode = ah(async (req, res) => {
  const { email, code } = parse(emailCodeVerifySchema, req.body);
  const intentId = parse(z.string().max(64).optional(), req.body?.intentId);
  const record = await prisma.emailCode.findFirst({
    where: { email, consumedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: "desc" },
  });
  if (!record || record.attempts >= MAX_CODE_ATTEMPTS) throw new HttpError(401, "code_invalid_or_expired");
  if (!safeEqualHex(record.codeHash, hmacHex(`${email}:${code}`))) {
    await prisma.emailCode.update({ where: { id: record.id }, data: { attempts: { increment: 1 } } });
    throw new HttpError(401, "code_incorrect");
  }
  await prisma.emailCode.update({ where: { id: record.id }, data: { consumedAt: new Date() } });
  const { user, returnTo } = await resolveEmailLogin(email, intentId);
  await startSession(req, res, user.id);
  res.json({ ok: true, returnTo });
});

export const loginWithPassword = ah(async (req, res) => {
  const { email, password, tenantSlug } = parse(adminPasswordLoginSchema, req.body);
  const admin = await prisma.admin.findFirst({
    where: {
      isActive: true,
      tenant: { slug: tenantSlug },
      OR: [{ email }, { user: { email } }],
    },
    include: { user: { include: { passwordCredential: true } } },
  });
  const user = admin?.user;
  if (!admin || !user) throw new HttpError(401, "invalid_credentials");

  if (admin.email !== user.email) {
    const emailTaken = await prisma.user.findUnique({ where: { email: admin.email }, select: { id: true } });
    if (!emailTaken) {
      await prisma.user.update({ where: { id: user.id }, data: { email: admin.email } });
    }
  }

  if (user.passwordCredential?.passwordHash) {
    const valid = await verifyPassword(password, user.passwordCredential.passwordHash);
    if (!valid) throw new HttpError(401, "invalid_credentials");
  } else {
    // First password login for a team member without a stored password: save it on first sign-in.
    const passwordHash = await hashPassword(password);
    await prisma.$transaction([
      prisma.passwordCredential.upsert({
        where: { userId: user.id },
        create: { userId: user.id, passwordHash },
        update: { passwordHash },
      }),
      ...(user.emailVerifiedAt
        ? []
        : [prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } })]),
    ]);
  }

  await startSession(req, res, user.id);
  res.json({ ok: true });
});

export const requestPasswordReset = ah(async (req, res) => {
  const { email, tenantSlug } = parse(adminPasswordResetRequestSchema, req.body);
  const tenant = await prisma.tenant.findUnique({ where: { slug: tenantSlug } });
  if (tenant) {
    const admin = await prisma.admin.findFirst({
      where: {
        tenantId: tenant.id,
        isActive: true,
        OR: [{ email }, { user: { email } }],
      },
      include: { user: { include: { passwordCredential: true } } },
    });
    const user = admin?.user;
    const now = new Date();
    const cooldown = user?.passwordCredential?.resetRequestedAt;
    if (user && (!cooldown || cooldown.getTime() < now.getTime() - minutes(1))) {
      const token = randomToken(32);
      const tokenHash = sha256Hex(token);
      await prisma.passwordCredential.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          resetTokenHash: tokenHash,
          resetExpiresAt: addMs(now, minutes(30)),
          resetRequestedAt: now,
        },
        update: {
          resetTokenHash: tokenHash,
          resetExpiresAt: addMs(now, minutes(30)),
          resetRequestedAt: now,
        },
      });
      const result = await sendTemplate({
        to: user.email,
        template: "password_reset",
        tenant,
        vars: { minutes: 30 },
        path: `/${tenant.slug}/admin/reset-password?token=${token}`,
        buttonLabel: "Reset password",
      });
      if (!result.sent) {
        logger.error({ error: result.error, tenantSlug }, "admin password reset email could not be sent");
        await prisma.passwordCredential.updateMany({
          where: { userId: user.id, resetTokenHash: tokenHash },
          data: { resetTokenHash: null, resetExpiresAt: null, resetRequestedAt: null },
        });
      }
    }
  }
  res.status(202).json({ ok: true });
});

export const resetPassword = ah(async (req, res) => {
  const { token, password } = parse(adminPasswordResetSchema, req.body);
  const tokenHash = sha256Hex(token);
  const credential = await prisma.passwordCredential.findUnique({ where: { resetTokenHash: tokenHash } });
  const now = new Date();
  if (!credential?.resetExpiresAt || credential.resetExpiresAt <= now) {
    throw new HttpError(400, "reset_invalid_or_expired");
  }

  const passwordHash = await hashPassword(password);
  await prisma.$transaction(async (tx) => {
    const updated = await tx.passwordCredential.updateMany({
      where: { userId: credential.userId, resetTokenHash: tokenHash, resetExpiresAt: { gt: now } },
      data: { passwordHash, resetTokenHash: null, resetExpiresAt: null, resetRequestedAt: null },
    });
    if (updated.count !== 1) throw new HttpError(400, "reset_invalid_or_expired");
    await tx.user.update({ where: { id: credential.userId }, data: { emailVerifiedAt: now } });
    await tx.session.deleteMany({ where: { userId: credential.userId } });
  });
  res.json({ ok: true });
});
