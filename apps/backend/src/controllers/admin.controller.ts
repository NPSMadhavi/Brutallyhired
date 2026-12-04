import { prisma, type Prisma } from "@verity/db";
import {
  APPLICATION_STAGES,
  assessmentInviteSchema,
  assessmentTemplateSchema,
  eligibilityOverrideSchema,
  interviewRoundSchema,
  jobUpsertSchema,
  joiningDetailsSchema,
  offerCreateSchema,
  onboardingReviewSchema,
  onboardingTemplateSchema,
  resumeSummarySchema,
  staffInviteSchema,
  stageChangeSchema,
  tenantSettingsSchema,
} from "@verity/shared";
import type { RequestHandler } from "express";
import { type Request } from "express";
import { z } from "zod";
import { env } from "../config/env.js";
import { generateCandidateAssessmentQuestions } from "../services/ai.service.js";
import { sendTemplate } from "../services/email.service.js";
import { storeUpload } from "../services/file.service.js";
import { interviewToken } from "../services/livekit.service.js";
import { internalEvent, publishMilestone } from "../services/notification.service.js";
import { hashPassword } from "../services/password.service.js";
import { scoreApplication } from "../services/scoring.service.js";
import { advanceTo, changeStage } from "../services/stage.service.js";
import { invalidateTenant } from "../services/tenant.service.js";
import { randomToken } from "../utils/crypto.js";
import { formatInTimeZone } from "../utils/time.js";
import { ah, conflict, notFound, parse } from "../utils/errors.js";
import { tenantOf, userOf } from "../utils/request.js";
import { addMs, minutes } from "../utils/time.js";

/**
 * Hiring-team API. Exposes internal data (scores, proctoring) — staff only, tenant-scoped.
 */

async function tenantApp(req: Request, id: string) {
  const app = await prisma.application.findFirst({ where: { id, tenantId: tenantOf(req).id }, include: { job: true } });
  if (!app) throw notFound("application");
  return app;
}

// ── Tenant settings & staff ─────────────────────────────

// ── Jobs ─────────────────────────────

async function writeJob(tenantId: string, input: z.output<typeof jobUpsertSchema>, existingId?: string) {
  if (input.assessmentTemplateId) {
    const t = await prisma.assessmentTemplate.findFirst({ where: { id: input.assessmentTemplateId, tenantId } });
    if (!t) throw notFound("assessment_template");
  }
  const { requirements, questions, ...fields } = input;
  return prisma.$transaction(async (tx) => {
    let job;
    if (existingId) {
      const prev = await tx.job.findFirstOrThrow({ where: { id: existingId, tenantId }, include: { requirements: true } });
      const reqChanged =
        JSON.stringify(prev.requirements.map((r) => [r.label, r.kind, r.keywords, r.weight])) !==
        JSON.stringify(requirements.map((r) => [r.label, r.kind, r.keywords, r.weight]));
      job = await tx.job.update({ where: { id: existingId }, data: { ...fields, version: reqChanged ? prev.version + 1 : prev.version } });
      await tx.jobRequirement.deleteMany({ where: { jobId: job.id } });
      // Questions are replaced only when no application has answered them yet.
      const answered = await tx.applicationAnswer.count({ where: { question: { jobId: job.id } } });
      if (answered === 0) {
        await tx.jobQuestion.deleteMany({ where: { jobId: job.id } });
        await tx.jobQuestion.createMany({ data: questions.map((q, i) => ({ ...q, jobId: job!.id, order: i })) });
      }
    } else {
      job = await tx.job.create({ data: { ...fields, tenantId } });
      await tx.jobQuestion.createMany({ data: questions.map((q, i) => ({ ...q, jobId: job!.id, order: i })) });
    }
    await tx.jobRequirement.createMany({ data: requirements.map((r, i) => ({ ...r, jobId: job.id, order: i })) });
    return tx.job.findUniqueOrThrow({
      where: { id: job.id },
      include: {
        _count: { select: { applications: true } },
        requirements: { orderBy: { order: "asc" } },
        questions: { orderBy: { order: "asc" } },
      },
    });
  });
}

// ── Applications (internal view) ─────────────────────────────

/** HR override of the eligibility review — always with a documented reason. */

// ── Assessments ─────────────────────────────

// ── Interviews ─────────────────────────────

async function tenantRound(req: Request, id: string) {
  const round = await prisma.interviewRound.findFirst({ where: { id, application: { tenantId: tenantOf(req).id } } });
  if (!round) throw notFound("interview");
  return round;
}

// ── Offer ─────────────────────────────

// ── Onboarding ─────────────────────────────

export const getSettings: RequestHandler = (req, res) => {
  res.json(tenantOf(req));
};

export const updateSettings = ah(async (req, res) => {
  const input = parse(tenantSettingsSchema, req.body);
  const t = await prisma.tenant.update({ where: { id: tenantOf(req).id }, data: input });
  invalidateTenant(t.slug);
  res.json(t);
});

export const listStaff = ah(async (req, res) => {
  const admins = await prisma.admin.findMany({
    where: { tenantId: tenantOf(req).id, isActive: true },
    include: { user: { select: { email: true, displayName: true } } },
    orderBy: { createdAt: "asc" },
  });
  res.json({
    items: admins.map((a) => ({
      ...a,
      user: {
        email: a.email || a.user.email,
        displayName: a.displayName ?? a.user.displayName,
      },
    })),
  });
});

export const inviteStaff = ah(async (req, res) => {
  const { email, role, title, displayName, password } = parse(staffInviteSchema, req.body);
  const tenant = tenantOf(req);
  const user = await prisma.user.upsert({
    where: { email },
    create: { email, displayName: displayName || null },
    update: displayName ? { displayName } : {},
  });
  const admin = await prisma.admin.upsert({
    where: { userId_tenantId: { userId: user.id, tenantId: tenant.id } },
    create: {
      userId: user.id,
      tenantId: tenant.id,
      email: user.email,
      displayName: user.displayName,
      role,
      title,
      isActive: true,
    },
    update: {
      email: user.email,
      displayName: user.displayName,
      role,
      title,
      isActive: true,
    },
  });
  if (password) {
    const passwordHash = await hashPassword(password);
    await prisma.passwordCredential.upsert({
      where: { userId: user.id },
      create: { userId: user.id, passwordHash },
      update: { passwordHash },
    });
  }
  await sendTemplate({ to: email, template: "staff_invited", tenant, vars: {}, path: `/${tenant.slug}/admin` });
  res.status(201).json(admin);
});

export const updateStaff = ah(async (req, res) => {
  const { role, title, displayName, password } = parse(
    staffInviteSchema.pick({ role: true, title: true, displayName: true, password: true }),
    req.body,
  );
  const tenantId = tenantOf(req).id;
  const admin = await prisma.admin.findFirst({
    where: { id: req.params.id, tenantId },
    include: { user: { select: { email: true, displayName: true } } },
  });
  if (!admin) throw notFound("staff");
  const nextName = displayName !== undefined ? displayName || null : admin.user.displayName;
  const passwordHash = password ? await hashPassword(password) : null;
  const [updated] = await prisma.$transaction([
    prisma.admin.update({
      where: { id: admin.id },
      data: { displayName: nextName, role, title },
    }),
    ...(displayName !== undefined
      ? [prisma.user.update({ where: { id: admin.userId }, data: { displayName: nextName } })]
      : []),
    ...(passwordHash
      ? [
          prisma.passwordCredential.upsert({
            where: { userId: admin.userId },
            create: { userId: admin.userId, passwordHash },
            update: { passwordHash },
          }),
        ]
      : []),
  ]);
  res.json(updated);
});

export const updateMyProfile = ah(async (req, res) => {
  const tenantId = tenantOf(req).id;
  const user = userOf(req);
  const input = parse(
    z.object({
      displayName: z.string().trim().max(120).optional(),
      title: z.string().trim().max(120).optional(),
      password: z.string().min(1).max(128).optional(),
    }),
    req.body,
  );

  const admin = await prisma.admin.findUnique({
    where: { userId_tenantId: { userId: user.id, tenantId } },
  });
  if (!admin) throw notFound("staff");

  const nextName = input.displayName !== undefined ? input.displayName || null : user.displayName;
  const nextTitle = input.title !== undefined ? input.title || null : admin.title;
  const passwordHash = input.password ? await hashPassword(input.password) : null;

  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { displayName: nextName } }),
    prisma.admin.update({
      where: { id: admin.id },
      data: { displayName: nextName, title: nextTitle },
    }),
    ...(passwordHash
      ? [
          prisma.passwordCredential.upsert({
            where: { userId: user.id },
            create: { userId: user.id, passwordHash },
            update: { passwordHash },
          }),
        ]
      : []),
  ]);

  res.json({ ok: true, displayName: nextName, title: nextTitle });
});

export const removeStaff = ah(async (req, res) => {
  const tenantId = tenantOf(req).id;
  const admin = await prisma.admin.findFirst({
    where: { id: req.params.id, tenantId },
    select: { id: true, userId: true },
  });
  if (!admin) throw notFound("staff");
  if (admin.userId === userOf(req).id) throw conflict("cannot_remove_self");
  await prisma.$transaction(async (tx) => {
    await tx.admin.delete({ where: { id: admin.id } });
    const [otherAdmins, appCount, candCount] = await Promise.all([
      tx.admin.count({ where: { userId: admin.userId } }),
      tx.application.count({ where: { userId: admin.userId } }),
      tx.candidate.count({ where: { userId: admin.userId } }),
    ]);
    if (otherAdmins === 0 && appCount === 0 && candCount === 0) {
      await tx.user.delete({ where: { id: admin.userId } });
    }
  });
  res.status(204).end();
});

export const listJobs = ah(async (req, res) => {
  res.json({
    items: await prisma.job.findMany({
      where: { tenantId: tenantOf(req).id },
      include: {
        _count: { select: { applications: true } },
        requirements: { orderBy: { order: "asc" } },
        questions: { orderBy: { order: "asc" } },
      },
      orderBy: { updatedAt: "desc" },
    }),
  });
});

export const getJob = ah(async (req, res) => {
  const job = await prisma.job.findFirst({
    where: { id: req.params.id, tenantId: tenantOf(req).id },
    include: { requirements: { orderBy: { order: "asc" } }, questions: { orderBy: { order: "asc" } } },
  });
  if (!job) throw notFound("job");
  res.json(job);
});

export const createJob = ah(async (req, res) => {
  res.status(201).json(await writeJob(tenantOf(req).id, parse(jobUpsertSchema, req.body)));
});

export const updateJob = ah(async (req, res) => {
  res.json(await writeJob(tenantOf(req).id, parse(jobUpsertSchema, req.body), req.params.id));
});

export const deleteJob = ah(async (req, res) => {
  const tenantId = tenantOf(req).id;
  const job = await prisma.job.findFirst({ where: { id: req.params.id, tenantId }, select: { id: true } });
  if (!job) throw notFound("job");

  await prisma.$transaction(async (tx) => {
    const apps = await tx.application.findMany({
      where: { jobId: job.id },
      select: { id: true, userId: true },
    });
    if (apps.length > 0) {
      await tx.application.deleteMany({ where: { jobId: job.id } });
    }
    await tx.job.delete({ where: { id: job.id } });
    for (const app of apps) {
      const remainingTenantApps = await tx.application.count({ where: { userId: app.userId, tenantId } });
      if (remainingTenantApps === 0) {
        await tx.candidate.deleteMany({ where: { userId: app.userId, tenantId } });
      }
      const [otherApps, adminCount] = await Promise.all([
        tx.application.count({ where: { userId: app.userId } }),
        tx.admin.count({ where: { userId: app.userId } }),
      ]);
      if (otherApps === 0 && adminCount === 0) {
        await tx.user.deleteMany({ where: { id: app.userId } });
      }
    }
  });
  res.status(204).end();
});

export const listApplications = ah(async (req, res) => {
  const stage = parse(z.enum(APPLICATION_STAGES).optional(), req.query.stage);
  const jobId = parse(z.string().optional(), req.query.jobId);
  const items = await prisma.application.findMany({
    where: { tenantId: tenantOf(req).id, ...(stage ? { stage } : {}), jobId },
    include: {
      job: { select: { title: true, department: true } },
      user: {
        select: {
          email: true,
          displayName: true,
          candidates: {
            where: { tenantId: tenantOf(req).id },
            select: { firstName: true, lastName: true, phone: true, city: true, experience: true },
            take: 1,
          },
        },
      },
      scores: { orderBy: { createdAt: "desc" }, take: 1 },
    },
    orderBy: { submittedAt: "desc" },
  });
  res.json({ items });
});

export const createApplication = ah(async (req, res) => {
  const tenantId = tenantOf(req).id;
  const input = parse(z.object({
    name: z.string().trim().min(1).max(160),
    email: z.string().trim().email().transform((s) => s.toLowerCase()),
    phone: z.string().trim().max(40).optional(),
    city: z.string().trim().max(120).optional(),
    jobId: z.string().min(1),
    stage: z.enum(APPLICATION_STAGES).default("SUBMITTED"),
    experience: z.string().trim().max(80).optional(),
    matchScore: z.number().int().min(0).max(100).optional(),
  }), req.body);

  const job = await prisma.job.findFirst({ where: { id: input.jobId, tenantId } });
  if (!job) throw notFound("job");

  const [firstNamePart, ...lastParts] = input.name.split(/\s+/);
  const firstName = firstNamePart || input.name;
  const lastName = lastParts.join(" ") || firstName;

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.upsert({
      where: { email: input.email },
      create: { email: input.email, displayName: input.name, emailVerifiedAt: new Date() },
      update: { displayName: input.name },
    });
    const candidate = await tx.candidate.upsert({
      where: { userId_tenantId: { userId: user.id, tenantId } },
      create: {
        userId: user.id,
        tenantId,
        email: user.email,
        firstName,
        lastName,
        displayName: input.name,
        phone: input.phone || null,
        city: input.city || null,
      },
      update: {
        firstName,
        lastName,
        displayName: input.name,
        phone: input.phone || null,
        city: input.city || null,
      },
    });
    const app = await tx.application.upsert({
      where: { jobId_userId: { jobId: job.id, userId: user.id } },
      create: {
        tenantId,
        jobId: job.id,
        userId: user.id,
        candidateId: candidate.id,
        reference: `BH-${randomToken(4).toUpperCase()}`,
        jobVersion: job.version,
        stage: input.stage,
        submittedAt: input.stage === "DRAFT" ? null : new Date(),
      },
      update: {
        candidateId: candidate.id,
        stage: input.stage,
        submittedAt: input.stage === "DRAFT" ? null : new Date(),
      },
    });
    if (typeof input.matchScore === "number") {
      await tx.applicationScore.create({
        data: {
          applicationId: app.id,
          total: input.matchScore,
          breakdown: {},
          confidence: 1,
          missingInformation: [],
          jobVersion: job.version,
          rubricVersion: "admin-manual",
          belowThreshold: input.matchScore < 60,
        },
      });
    }
    return app;
  });

  res.status(201).json(created);
});

export const listCandidates = ah(async (req, res) => {
  const tenantId = tenantOf(req).id;
  const items = await prisma.candidate.findMany({
    where: { tenantId },
    orderBy: { createdAt: "desc" },
  });
  res.json({ items });
});

export const deleteCandidate = ah(async (req, res) => {
  const tenantId = tenantOf(req).id;
  const candidate = await prisma.candidate.findFirst({
    where: { id: req.params.id, tenantId },
    select: { id: true, userId: true },
  });
  if (!candidate) throw notFound("candidate");

  await prisma.$transaction(async (tx) => {
    await tx.application.deleteMany({ where: { userId: candidate.userId, tenantId } });
    await tx.candidate.delete({ where: { id: candidate.id } });
    const [otherApps, adminCount] = await Promise.all([
      tx.application.count({ where: { userId: candidate.userId } }),
      tx.admin.count({ where: { userId: candidate.userId } }),
    ]);
    if (otherApps === 0 && adminCount === 0) {
      await tx.user.deleteMany({ where: { id: candidate.userId } });
    }
  });
  res.status(204).end();
});

export const listInterviews = ah(async (req, res) => {
  const rounds = await prisma.interviewRound.findMany({
    where: { application: { tenantId: tenantOf(req).id } },
    include: {
      application: {
        select: {
          job: { select: { title: true } },
          user: { select: { email: true, displayName: true } },
        },
      },
      panelists: { select: { name: true } },
    },
    orderBy: [{ scheduledStart: "asc" }, { createdAt: "desc" }],
  });
  res.json({
    items: rounds.map((round) => ({
      id: round.id,
      roundName: round.title,
      candidateName: round.application.user.displayName || round.application.user.email,
      candidateEmail: round.application.user.email,
      jobTitle: round.application.job.title,
      scheduledAt: round.scheduledStart?.toISOString() || "",
      durationMinutes: round.durationMinutes,
      interviewerName: round.panelists.map((panelist) => panelist.name).join(", ") || "Unassigned",
      status: round.status,
    })),
  });
});

export const deleteApplication = ah(async (req, res) => {
  const application = await tenantApp(req, req.params.id!);
  await prisma.$transaction(async (tx) => {
    await tx.application.delete({ where: { id: application.id } });
    const remainingTenantApps = await tx.application.count({
      where: { userId: application.userId, tenantId: application.tenantId },
    });
    if (remainingTenantApps === 0) {
      await tx.candidate.deleteMany({
        where: { userId: application.userId, tenantId: application.tenantId },
      });
    }
    const [otherApps, adminCount] = await Promise.all([
      tx.application.count({ where: { userId: application.userId } }),
      tx.admin.count({ where: { userId: application.userId } }),
    ]);
    if (otherApps === 0 && adminCount === 0) {
      await tx.user.deleteMany({ where: { id: application.userId } });
    }
  });
  res.status(204).end();
});

export const updateApplicationCandidate = ah(async (req, res) => {
  const application = await tenantApp(req, req.params.id!);
  const input = parse(z.object({
    name: z.string().trim().min(1).max(160),
    phone: z.string().trim().max(40).optional(),
    city: z.string().trim().max(120).optional(),
  }), req.body);
  const [profile, user] = await Promise.all([
    prisma.candidate.findUnique({
      where: { userId_tenantId: { userId: application.userId, tenantId: application.tenantId } },
    }),
    prisma.user.findUniqueOrThrow({
      where: { id: application.userId },
      select: { email: true },
    }),
  ]);
  const [firstNamePart, ...lastParts] = input.name.split(/\s+/);
  const firstName = firstNamePart || input.name;
  const lastName = lastParts.join(" ") || profile?.lastName || firstName;
  await prisma.$transaction([
    prisma.user.update({ where: { id: application.userId }, data: { displayName: input.name } }),
    prisma.candidate.upsert({
      where: { userId_tenantId: { userId: application.userId, tenantId: application.tenantId } },
      create: {
        userId: application.userId,
        tenantId: application.tenantId,
        email: user.email,
        firstName,
        lastName,
        displayName: input.name,
        phone: input.phone || null,
        city: input.city || null,
      },
      update: {
        firstName,
        lastName,
        displayName: input.name,
        phone: input.phone || null,
        city: input.city || null,
      },
    }),
  ]);
  res.json({ ok: true });
});

export const getApplication = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  const full = await prisma.application.findUniqueOrThrow({
    where: { id: app.id },
    include: {
      job: { include: { requirements: true, questions: true } },
      user: { select: { email: true } },
      answers: true,
      events: { orderBy: { createdAt: "desc" } },
      scores: { orderBy: { createdAt: "desc" } },
      overrides: { orderBy: { createdAt: "desc" } },
      assessmentInvites: { include: { attempt: { select: { id: true, startedAt: true, submittedAt: true, autoScore: true } } } },
      interviewRounds: { include: { panelists: true, rescheduleAsks: true } },
      offer: true,
      onboardingTasks: true,
      joiningDetails: true,
    },
  });
  const profile = await prisma.candidate.findUnique({ where: { userId_tenantId: { userId: app.userId, tenantId: app.tenantId } } });
  res.json({ ...full, profile });
});

export const changeApplicationStage = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  const { stage, note } = parse(stageChangeSchema, req.body);
  const updated = await changeStage(app.id, stage, userOf(req).id, note);
  if (stage === "ON_HOLD" || app.stage === "ON_HOLD") {
    res.json(await prisma.application.update({
      where: { id: app.id },
      data: { holdReason: stage === "ON_HOLD" ? note ?? null : null },
    }));
    return;
  }
  res.json(updated);
});

export const assignRecruiter = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  const { userId } = parse(z.object({ userId: z.string().min(1) }), req.body);
  const staff = await prisma.admin.findFirst({ where: { userId, tenantId: app.tenantId, isActive: true } });
  if (!staff) throw notFound("staff");
  res.json(await prisma.application.update({ where: { id: app.id }, data: { recruiterUserId: userId } }));
});

export const overrideEligibility = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  const { decision, reason } = parse(eligibilityOverrideSchema, req.body);
  const override = await prisma.eligibilityOverride.create({
    data: { applicationId: app.id, staffUserId: userOf(req).id, decision, reason },
  });
  await internalEvent(app.id, "eligibility_override", { decision, overrideId: override.id }, userOf(req).id);
  if (decision === "ADVANCE") await advanceTo(app.id, "IN_REVIEW", userOf(req).id);
  if (decision === "NOT_SELECTED") await changeStage(app.id, "NOT_SELECTED", userOf(req).id, reason);
  res.status(201).json(override);
});

export const rescoreApplication = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  res.json(await scoreApplication(app.id));
});

export const listAssessmentTemplates = ah(async (req, res) => {
  res.json({
    items: await prisma.assessmentTemplate.findMany({
      where: { tenantId: tenantOf(req).id },
      include: { _count: { select: { questions: true } } },
    }),
  });
});

export const createAssessmentTemplate = ah(async (req, res) => {
  const { questions, ...t } = parse(assessmentTemplateSchema, req.body);
  const created = await prisma.assessmentTemplate.create({
    data: { ...t, tenantId: tenantOf(req).id, questions: { create: questions.map((q, i) => ({ ...q, order: i })) } },
  });
  res.status(201).json(created);
});

export const inviteToAssessment = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  const { templateId, dueAt } = parse(assessmentInviteSchema, req.body);
  const template = await prisma.assessmentTemplate.findFirst({ where: { id: templateId, tenantId: app.tenantId } });
  if (!template) throw notFound("assessment_template");
  const invite = await prisma.assessmentInvite.create({ data: { applicationId: app.id, templateId, dueAt: new Date(dueAt) } });
  await advanceTo(app.id, "ASSESSMENT", userOf(req).id);
  await publishMilestone({
    applicationId: app.id,
    type: "assessment_invited",
    data: { inviteId: invite.id, title: template.title, dueAt },
    email: { vars: { assessmentTitle: template.title, dueAt: formatInTimeZone(new Date(dueAt), tenantOf(req).timezone), durationMinutes: template.durationMinutes } },
    path: `/${tenantOf(req).slug}/applications/${app.id}/assessments/${invite.id}`,
  });
  res.status(201).json(invite);
});

export const getCandidateAiAssessment = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  const fullApp = await prisma.application.findUniqueOrThrow({
    where: { id: app.id },
    include: {
      job: true,
      user: { select: { email: true, displayName: true } },
      assessmentInvites: { include: { template: { include: { questions: true } } }, orderBy: { createdAt: "desc" } },
    },
  });

  const existingInvite = fullApp.assessmentInvites[0];
  if (existingInvite?.template) {
    const examUrl = `${env.WEB_ORIGIN}/${tenantOf(req).slug}/applications/${app.id}/assessments/${existingInvite.id}`;
    return res.json({
      ok: true,
      status: existingInvite.status,
      inviteId: existingInvite.id,
      examUrl,
      dueAt: existingInvite.dueAt,
      template: {
        id: existingInvite.template.id,
        title: existingInvite.template.title,
        durationMinutes: existingInvite.template.durationMinutes,
        topics: existingInvite.template.topics,
        questions: existingInvite.template.questions.map((q) => ({
          id: q.id,
          prompt: q.prompt,
          options: q.options,
          correctOptionIndex: q.correct[0] ?? 0,
          points: q.points,
        })),
      },
    });
  }

  const profile = await prisma.candidate.findUnique({
    where: { userId_tenantId: { userId: fullApp.userId, tenantId: fullApp.tenantId } },
  });
  const summaryParsed = resumeSummarySchema.safeParse(fullApp.resumeSummary ?? {});
  const summary = summaryParsed.success ? summaryParsed.data : null;
  const candidateName = profile ? `${profile.firstName} ${profile.lastName}`.trim() : fullApp.user.displayName || "Candidate";

  const generated = await generateCandidateAssessmentQuestions({
    jobTitle: fullApp.job.title,
    jobDescription: (fullApp.job as any).description || (fullApp.job as any).summary,
    candidateName,
    candidateSkills: summary?.skills ?? [],
    candidateExperience: summary?.totalExperience || (profile?.experience ? String(profile.experience) : undefined),
    candidateRole: summary?.currentRole,
    count: 5,
  });

  res.json({ ok: true, status: "READY_FOR_APPROVAL", assessment: generated });
});

export const approveAndSendAssessment = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  const tenant = tenantOf(req);
  const user = userOf(req);

  const fullApp = await prisma.application.findUniqueOrThrow({
    where: { id: app.id },
    include: {
      job: true,
      user: true,
      assessmentInvites: { include: { template: true }, orderBy: { createdAt: "desc" } },
    },
  });

  const profile = await prisma.candidate.findUnique({
    where: { userId_tenantId: { userId: fullApp.userId, tenantId: fullApp.tenantId } },
  });
  const summaryParsed = resumeSummarySchema.safeParse(fullApp.resumeSummary ?? {});
  const summary = summaryParsed.success ? summaryParsed.data : null;
  const candidateName = profile ? `${profile.firstName} ${profile.lastName}`.trim() : fullApp.user.displayName || "Candidate";

  let templateId: string;
  let templateTitle: string;
  let durationMinutes = 45;

  if (fullApp.assessmentInvites.length > 0 && fullApp.assessmentInvites[0]?.template) {
    const existing = fullApp.assessmentInvites[0]!;
    templateId = existing.template.id;
    templateTitle = existing.template.title;
    durationMinutes = existing.template.durationMinutes;
  } else {
    // Generate tailored assessment MCQs using Qwen
    const generated = await generateCandidateAssessmentQuestions({
      jobTitle: fullApp.job.title,
      jobDescription: (fullApp.job as any).description || (fullApp.job as any).summary,
      candidateName,
      candidateSkills: summary?.skills ?? [],
      candidateExperience: summary?.totalExperience || (profile?.experience ? String(profile.experience) : undefined),
      candidateRole: summary?.currentRole,
      count: 5,
    });

    const newTemplate = await prisma.assessmentTemplate.create({
      data: {
        tenantId: tenant.id,
        title: generated?.title || `${fullApp.job.title} AI Technical Assessment - ${candidateName}`,
        description: `Customized assessment generated for ${candidateName} for the role of ${fullApp.job.title}.`,
        durationMinutes: generated?.durationMinutes || 45,
        proctored: true,
        topics: generated?.topics || (summary?.skills ?? []).slice(0, 5),
        questions: {
          create: (generated?.questions || []).map((q, i) => ({
            order: i,
            type: "SINGLE_CHOICE",
            prompt: q.prompt,
            options: q.options,
            correct: [q.correctOptionIndex],
            points: q.points,
          })),
        },
      },
    });

    templateId = newTemplate.id;
    templateTitle = newTemplate.title;
    durationMinutes = newTemplate.durationMinutes;
  }

  // Set 72 hours (3 days) deadline
  const dueAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
  const invite = await prisma.assessmentInvite.create({
    data: {
      applicationId: app.id,
      templateId,
      dueAt,
      status: "INVITED",
    },
  });

  // Advance application stage to ASSESSMENT
  await advanceTo(app.id, "ASSESSMENT", user.id);

  const examUrl = `${env.WEB_ORIGIN}/${tenant.slug}/applications/${app.id}/assessments/${invite.id}`;

  // Publish milestone and dispatch email to candidate
  await publishMilestone({
    applicationId: app.id,
    type: "assessment_invited",
    data: { inviteId: invite.id, title: templateTitle, dueAt: dueAt.toISOString(), examUrl },
    email: {
      vars: {
        assessmentTitle: templateTitle,
        dueAt: formatInTimeZone(dueAt, tenant.timezone),
        durationMinutes,
        examUrl,
      },
    },
    path: `/${tenant.slug}/applications/${app.id}/assessments/${invite.id}`,
  });

  res.status(201).json({
    ok: true,
    inviteId: invite.id,
    examUrl,
    dueAt: dueAt.toISOString(),
    candidateEmail: fullApp.user.email,
    candidateName,
    templateTitle,
    durationMinutes,
  });
});

export const getProctoringReview = ah(async (req, res) => {
  const attempt = await prisma.assessmentAttempt.findFirst({
    where: { id: req.params.id, invite: { application: { tenantId: tenantOf(req).id } } },
    include: { events: { orderBy: { at: "asc" } }, chunks: { orderBy: [{ kind: "asc" }, { seq: "asc" }] } },
  });
  if (!attempt) throw notFound("attempt");
  res.json(attempt);
});

export const createInterviewRound = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  const input = parse(interviewRoundSchema, req.body);
  const sequence = (await prisma.interviewRound.count({ where: { applicationId: app.id } })) + 1;
  const round = await prisma.interviewRound.create({
    data: {
      applicationId: app.id,
      sequence,
      title: input.title,
      description: input.description,
      preparation: input.preparation,
      durationMinutes: input.durationMinutes,
      bookByAt: input.bookByAt ? new Date(input.bookByAt) : null,
      roomName: `iv_${randomToken(12)}`,
      panelists: { create: input.panelists },
      slots: {
        create: input.slots.map((s) => ({
          startsAt: new Date(s.startsAt),
          endsAt: addMs(new Date(s.startsAt), minutes(input.durationMinutes)),
        })),
      },
    },
  });
  await advanceTo(app.id, "INTERVIEW", userOf(req).id);
  await publishMilestone({
    applicationId: app.id,
    type: "interview_invited",
    data: { roundId: round.id, title: round.title },
    email: { vars: { roundTitle: round.title } },
    path: `/${tenantOf(req).slug}/applications/${app.id}/interviews/${round.id}`,
  });
  res.status(201).json(round);
});

export const completeInterview = ah(async (req, res) => {
  const round = await tenantRound(req, req.params.id!);
  if (round.status !== "SCHEDULED") throw conflict("interview_not_scheduled");
  const updated = await prisma.interviewRound.update({ where: { id: round.id }, data: { status: "COMPLETED" } });
  await publishMilestone({
    applicationId: round.applicationId,
    type: "interview_completed",
    data: { roundId: round.id, title: round.title },
    email: { vars: { roundTitle: round.title } },
  });
  res.json(updated);
});

export const cancelInterview = ah(async (req, res) => {
  const round = await tenantRound(req, req.params.id!);
  const updated = await prisma.interviewRound.update({ where: { id: round.id }, data: { status: "CANCELLED" } });
  await internalEvent(round.applicationId, "interview_cancelled", { roundId: round.id }, userOf(req).id);
  res.json(updated);
});

export const createStaffJoinToken = ah(async (req, res) => {
  const round = await tenantRound(req, req.params.id!);
  if (round.status !== "SCHEDULED" || !round.scheduledEnd) throw conflict("interview_not_scheduled");
  const user = userOf(req);
  res.json(
    await interviewToken({
      roomName: round.roomName,
      identity: `staff:${user.id}`,
      name: user.displayName ?? user.email,
      ttlSeconds: (round.scheduledEnd.getTime() + minutes(env.INTERVIEW_JOIN_LATE_MINUTES) - Date.now()) / 1000,
      canModerate: true,
    }),
  );
});

export const upsertOffer = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  const { terms, message, respondBy, send } = parse(offerCreateSchema, req.body);
  const existing = await prisma.offer.findUnique({ where: { applicationId: app.id } });
  if (existing && existing.status !== "DRAFT") throw conflict("offer_already_sent");
  const data = { terms: terms as Prisma.InputJsonValue, message, respondBy: new Date(respondBy) };
  let offer = existing
    ? await prisma.offer.update({ where: { id: existing.id }, data })
    : await prisma.offer.create({ data: { ...data, applicationId: app.id } });
  if (send) {
    offer = await prisma.offer.update({ where: { id: offer.id }, data: { status: "SENT", sentAt: new Date() } });
    await advanceTo(app.id, "OFFER", userOf(req).id);
    await publishMilestone({
      applicationId: app.id,
      type: "offer_sent",
      data: { respondBy },
      email: { vars: { respondBy: formatInTimeZone(new Date(respondBy), tenantOf(req).timezone) } },
      path: `/${tenantOf(req).slug}/applications/${app.id}/offer`,
    });
  }
  res.json(offer);
});

export const uploadOfferLetter = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  const offer = await prisma.offer.findUnique({ where: { applicationId: app.id } });
  if (!offer) throw notFound("offer");
  if (offer.status !== "DRAFT") throw conflict("offer_already_sent");
  const file = await storeUpload({
    file: req.file,
    tenantId: app.tenantId,
    ownerUserId: userOf(req).id,
    purpose: "OFFER_LETTER",
    accept: ["application/pdf"],
  });
  res.json(await prisma.offer.update({ where: { id: offer.id }, data: { letterFileId: file.id } }));
});

export const withdrawOffer = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  const offer = await prisma.offer.findUnique({ where: { applicationId: app.id } });
  if (!offer || offer.status !== "SENT") throw conflict("offer_not_withdrawable");
  await prisma.offer.update({ where: { id: offer.id }, data: { status: "WITHDRAWN" } });
  await internalEvent(app.id, "offer_withdrawn", {}, userOf(req).id);
  res.json({ ok: true });
});

export const saveOnboardingTemplate = ah(async (req, res) => {
  const { items } = parse(onboardingTemplateSchema, req.body);
  const tenantId = tenantOf(req).id;
  await prisma.$transaction([
    prisma.onboardingTemplateItem.deleteMany({ where: { tenantId } }),
    prisma.onboardingTemplateItem.createMany({ data: items.map((it, i) => ({ ...it, tenantId, order: i })) }),
  ]);
  res.json({ items: await prisma.onboardingTemplateItem.findMany({ where: { tenantId }, orderBy: { order: "asc" } }) });
});

export const reviewOnboardingDocument = ah(async (req, res) => {
  const task = await prisma.onboardingTask.findFirst({ where: { id: req.params.id, application: { tenantId: tenantOf(req).id } } });
  if (!task) throw notFound("task");
  if (task.status !== "SUBMITTED") throw conflict("task_not_submitted");
  const { status, note } = parse(onboardingReviewSchema, req.body);
  const updated = await prisma.onboardingTask.update({
    where: { id: task.id },
    data: { status, reviewerNote: note ?? null, reviewedAt: new Date() },
  });
  await publishMilestone({
    applicationId: task.applicationId,
    type: status === "VERIFIED" ? "onboarding_document_verified" : "onboarding_document_rejected",
    data: { taskId: task.id, title: task.title },
    email: { vars: { taskTitle: task.title, note: note ?? "" } },
    path: `/${tenantOf(req).slug}/applications/${task.applicationId}/onboarding`,
  });
  res.json(updated);
});

export const saveJoiningDetails = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  const input = parse(joiningDetailsSchema, req.body);
  const data = { ...input, startDate: new Date(input.startDate) };
  const details = await prisma.joiningDetails.upsert({
    where: { applicationId: app.id },
    create: { ...data, applicationId: app.id },
    update: data,
  });
  await publishMilestone({
    applicationId: app.id,
    type: "joining_details_shared",
    data: { startDate: input.startDate },
    email: { vars: { startDate: new Date(input.startDate).toDateString(), location: input.location } },
    path: `/${tenantOf(req).slug}/applications/${app.id}/onboarding`,
  });
  res.json(details);
});

export const markHired = ah(async (req, res) => {
  const app = await tenantApp(req, req.params.id!);
  if (app.stage !== "ONBOARDING") throw conflict("not_in_onboarding");
  res.json(await changeStage(app.id, "HIRED", userOf(req).id));
});
