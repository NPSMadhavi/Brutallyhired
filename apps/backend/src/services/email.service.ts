import { prisma, type Tenant } from "@verity/db";
import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import en from "../locales/email/en.json" with { type: "json" };
import { logger } from "../utils/logger.js";

type Catalog = typeof en;
export type TemplateKey = Exclude<keyof Catalog, "layout">;

const catalogs: Record<string, Catalog> = { en };

const transport = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_SECURE,
  pool: true,
  maxConnections: 5,
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 15_000,
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
});

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const fill = (tpl: string, vars: Record<string, unknown>) =>
  tpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) => (vars[k] === undefined || vars[k] === null ? "" : String(vars[k])));

export interface SendOptions {
  to: string;
  template: TemplateKey;
  tenant: Pick<Tenant, "name" | "brandColor" | "slug" | "logoUrl"> | null;
  vars: Record<string, unknown>;
  locale?: string | null;
  /** In-app path for the call-to-action button. */
  path?: string;
  buttonLabel?: string;
  subject?: string;
  heading?: string;
  body?: string;
  attachments?: { filename: string; content: string | Buffer; contentType: string }[];
  throwOnError?: boolean;
}

async function markCandidateLinkSent(
  opts: SendOptions & { applicationId?: string },
  sentAt: Date,
) {
  if (!opts.applicationId) return;

  if (opts.template === "assessment_invited" || opts.template === "shortlisted") {
    const inviteId = /\/assessments\/([^/?#]+)/.exec(opts.path ?? "")?.[1];
    if (inviteId) {
      await prisma.assessmentInvite.updateMany({
        where: { id: decodeURIComponent(inviteId), applicationId: opts.applicationId },
        data: { emailSentAt: sentAt },
      });
    }
    return;
  }

  if (opts.template === "round2_invited") {
    await prisma.technicalProjectAssessment.updateMany({
      where: { applicationId: opts.applicationId },
      data: { inviteSentAt: sentAt },
    });
    return;
  }

  const sequence =
    opts.template === "interview_invited"
      ? 2
      : opts.template === "round2_passed" || opts.template === "round3_invited"
        ? 3
        : null;
  if (sequence !== null) {
    await prisma.interviewRound.updateMany({
      where: { applicationId: opts.applicationId, sequence },
      data: { emailSentAt: sentAt },
    });
  }
}

export async function sendTemplate(opts: SendOptions): Promise<{ sent: boolean; messageId?: string; error?: string }> {
  const cat = catalogs[opts.locale ?? "en"] ?? en;
  const t = cat[opts.template] as { subject: string; heading: string; body: string; highlight?: string } | undefined;
  const tenantName =
    !opts.tenant?.name || /brutally/i.test(opts.tenant.name)
      ? "Talentra AI"
      : opts.tenant.name;
  const vars = { ...opts.vars, tenant: tenantName };
  const brand = opts.tenant?.brandColor ?? "#0F5C46";
  const subject = opts.subject || (t ? fill(t.subject, vars) : `Notification from ${tenantName}`);
  const heading = opts.heading || (t ? fill(t.heading, vars) : `Notification from ${tenantName}`);
  const body = opts.body || (t ? fill(t.body, vars) : "");
  const highlight = t?.highlight ? fill(t.highlight, vars) : null;
  const url = opts.path ? new URL(opts.path, env.WEB_ORIGIN).toString() : null;

  const html = `<!doctype html><html><body style="margin:0;background:#F3F6F9;font-family:Inter,Segoe UI,Arial,sans-serif;color:#0F172A">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:36px 16px">
<table role="presentation" width="580" cellpadding="0" cellspacing="0" style="max-width:580px;background:#FFFFFF;border-radius:16px;border:1px solid #E2E8F0;overflow:hidden;box-shadow:0 4px 20px rgba(15,23,42,0.05)">
<tr><td style="background:${escapeHtml(brand)};height:5px;font-size:0;line-height:0">&nbsp;</td></tr>
<tr><td style="padding:26px 32px 0;font-weight:800;font-size:17px;color:#0F172A;letter-spacing:-0.01em">
<span style="display:inline-block;width:28px;height:28px;line-height:28px;text-align:center;border-radius:8px;background:${escapeHtml(brand)};color:#FFFFFF;font-size:13px;font-weight:800;margin-right:10px;vertical-align:middle">T</span>
<span style="vertical-align:middle">${escapeHtml(tenantName)}</span>
</td></tr>
<tr><td style="padding:20px 32px 0;font-size:21px;font-weight:700;color:#0F172A;line-height:1.3">${escapeHtml(heading)}</td></tr>
<tr><td style="padding:12px 32px 0;font-size:14.5px;line-height:1.65;color:#334155">${escapeHtml(body).replace(/\n/g, "<br>")}</td></tr>
${highlight ? `<tr><td style="padding:20px 32px 0"><div style="font-size:30px;font-weight:800;letter-spacing:8px;background:#F1F5F9;border:1px solid #E2E8F0;border-radius:12px;padding:16px;text-align:center;color:#0F172A">${escapeHtml(highlight)}</div></td></tr>` : ""}
${url ? `<tr><td style="padding:24px 32px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:${escapeHtml(brand)};color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px">${escapeHtml(opts.buttonLabel || cat.layout.button)}</a></td></tr>` : ""}
<tr><td style="padding:28px 32px 26px;margin-top:20px;border-top:1px solid #F1F5F9;font-size:12px;color:#64748B;line-height:1.5">${escapeHtml(fill(cat.layout.footer, vars).replace(/Brutallyhired/gi, "Talentra AI"))}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [heading, "", body, highlight ?? "", url ?? ""].filter(Boolean).join("\n");

  try {
    const info = await transport.sendMail({ from: env.EMAIL_FROM, to: opts.to, subject, html, text, attachments: opts.attachments });
    return { sent: true, messageId: info?.messageId };
  } catch (err: any) {
    // Email failures must not break the user's action unless throwOnError is requested.
    logger.error({ err, template: opts.template, to: opts.to }, "email send failed");
    if (opts.throwOnError) throw err;
    return { sent: false, error: String(err?.message || err) };
  }
}

/**
 * Sends a templated email with persistent EmailLog tracking and optional deduplication key.
 * Prevents duplicate notifications for the same milestone/decision.
 */
export async function sendTrackedTemplate(
  opts: SendOptions & { tenantId: string; applicationId?: string; dedupKey?: string },
): Promise<{ sent: boolean; skipped?: boolean; error?: string }> {
  if (opts.dedupKey) {
    const existing = await prisma.emailLog.findUnique({ where: { dedupKey: opts.dedupKey } });
    if (existing && existing.status === "SENT") {
      await markCandidateLinkSent(opts, existing.sentAt ?? new Date());
      return { sent: false, skipped: true };
    }
  }

  const cat = catalogs[opts.locale ?? "en"] ?? en;
  const t = cat[opts.template] as { subject: string; heading: string; body: string; highlight?: string } | undefined;
  const tenantName = opts.tenant?.name ?? cat.layout.platform;
  const vars = { ...opts.vars, tenant: tenantName };
  const subject = opts.subject || (t ? fill(t.subject, vars) : "Notification from Brutallyhired");

  try {
    await sendTemplate({ ...opts, throwOnError: true });
    await prisma.emailLog.upsert({
      where: opts.dedupKey ? { dedupKey: opts.dedupKey } : { id: `log-${Date.now()}-${Math.random()}` },
      update: { status: "SENT", subject, sentAt: new Date(), error: null },
      create: {
        tenantId: opts.tenantId,
        applicationId: opts.applicationId,
        recipient: opts.to,
        template: opts.template,
        subject,
        status: "SENT",
        dedupKey: opts.dedupKey,
      },
    });
    await markCandidateLinkSent(opts, new Date());
    return { sent: true };
  } catch (err: any) {
    const msg = String(err?.message || err);
    await prisma.emailLog.create({
      data: {
        tenantId: opts.tenantId,
        applicationId: opts.applicationId,
        recipient: opts.to,
        template: opts.template,
        subject,
        status: "FAILED",
        error: msg,
      },
    }).catch(() => {});
    return { sent: false, error: msg };
  }
}
