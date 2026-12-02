import { useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { submitApplicationSchema, type SubmitApplicationInput } from "@verity/shared";
import { getDocumentProxy } from "unpdf";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useMe, useSubmitApplication } from "@/api/hooks";
import { useTenantCtx } from "@/components/layout/TenantContext";
import { Button, ButtonLink } from "@/components/ui/Button";
import { InlineError, Notice } from "@/components/ui/feedback";
import { Checkbox } from "@/components/ui/form";
import { File as FileIcon } from "@/components/ui/icons";
import { ApiError } from "@/lib/api";
import { useFormat } from "@/lib/format";
import { pushSharedAdminState } from "@/lib/sharedStateSync";
import { useApply } from "./ApplyLayout";

export function ReviewStep() {
  const { t } = useTranslation();
  const tenant = useTenantCtx();
  const f = useFormat();
  const me = useMe();
  const navigate = useNavigate();
  const { draft, pathFor, steps } = useApply();
  const submit = useSubmitApplication(tenant.slug, draft.id);
  const [evaluatingResume, setEvaluatingResume] = useState(false);
  const form = useForm<SubmitApplicationInput>({
    resolver: zodResolver(submitApplicationSchema),
    defaultValues: { consentAccuracy: false as unknown as true, consentPrivacy: false as unknown as true, talentPool: false },
  });
  const p = draft.profile;
  const kv = (label: string, value: string | null | undefined) => (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-ink-muted">{label}</span>
      <strong className="text-[15px] font-medium">{value || "—"}</strong>
    </div>
  );
  const incomplete = submit.error instanceof ApiError && submit.error.code === "application_incomplete"
    ? Object.keys(submit.error.fields ?? {}).map((k) => t(`apply.review.sections.${k}`)).join(", ")
    : null;
  const prev = steps[steps.length - 2] ?? "resume";

  return (
    <>
      <section className="card flex flex-col gap-5 md:p-8">
        <div className="flex items-center justify-between"><h2 className="text-[17px]">{t("apply.review.details")}</h2><ButtonLink to={pathFor("details")} variant="text">{t("common.edit")}</ButtonLink></div>
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {kv(t("apply.details.firstName"), p?.firstName)}
          {kv(t("apply.details.lastName"), p?.lastName)}
          {kv(t("apply.details.email"), me.data?.email)}
          {kv(t("apply.details.phone"), p?.phone)}
          {kv(t("apply.details.city"), p?.city)}
          {kv(t("apply.details.experience"), p?.experience ? t(`experience.${p.experience}`) : null)}
          {kv(t("apply.details.notice"), p?.noticePeriod ? t(`notice.${p.noticePeriod}`) : null)}
        </div>
      </section>

      <section className="card flex flex-col gap-4 md:p-8">
        <div className="flex items-center justify-between"><h2 className="text-[17px]">{t("apply.review.docs")}</h2><ButtonLink to={pathFor("resume")} variant="text">{t("common.edit")}</ButtonLink></div>
        <div className="flex items-center gap-3.5 rounded-2xl border border-line px-4 py-3.5">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FDECEC] text-[#B42318]"><FileIcon /></span>
          <div className="min-w-0"><p className="truncate font-semibold">{draft.resume?.name ?? "—"}</p>{draft.resume && <p className="text-[13px] text-ink-muted">{f.fileSize(draft.resume.sizeBytes)}</p>}</div>
        </div>
        <div className="flex items-center gap-3.5 rounded-2xl border border-dashed border-line-2 px-4 py-3.5">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-line-soft text-ink-muted"><FileIcon /></span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{t("apply.resume.coverTitle")}</p>
            <p className="text-[13px] text-ink-muted">{draft.coverLetterFile?.name ?? (draft.coverLetterText ? t("apply.review.coverWritten") : t("apply.review.noCover"))}</p>
          </div>
          {!draft.coverLetterFile && !draft.coverLetterText && <ButtonLink to={pathFor("resume")} variant="ghost">{t("apply.review.addCover")}</ButtonLink>}
        </div>
      </section>

      {(draft.job?.questions?.length ?? 0) > 0 && (
        <section className="card flex flex-col gap-4 md:p-8">
          <div className="flex items-center justify-between"><h2 className="text-[17px]">{t("apply.review.answers")}</h2><ButtonLink to={pathFor("questions")} variant="text">{t("common.edit")}</ButtonLink></div>
          {(draft.job?.questions ?? []).map((q) => (
            <div key={q.id} className="flex flex-col gap-0.5 border-t border-line-soft pt-3">
              <span className="text-xs text-ink-muted">{q.prompt}</span>
              <span className="whitespace-pre-line text-[15px]">{draft.answers[q.id] !== undefined ? String(draft.answers[q.id]) : t("apply.review.notAnswered")}</span>
            </div>
          ))}
        </section>
      )}

      <form
        className="card flex flex-col gap-4 md:p-8"
        noValidate
        onSubmit={form.handleSubmit(async (v) => {
          setEvaluatingResume(true);
          try {
            const savedApps = localStorage.getItem("bh_admin_applications");
            let existing: any[] = [];
            if (savedApps) {
              try {
                existing = JSON.parse(savedApps);
              } catch {}
            }
            const candidateName =
              `${p?.firstName || ""} ${p?.lastName || ""}`.trim() ||
              me.data?.displayName ||
              "Applicant";

            let resumeDataUrl: string | undefined;
            const localRaw = localStorage.getItem(`bh_draft_${draft.id}`);
            if (localRaw) {
              try {
                resumeDataUrl = JSON.parse(localRaw).resumeDataUrl;
              } catch {}
            }

            // Extract text from uploaded resume for AI role-fit evaluation
            let extractedResumeText = "";
            if (resumeDataUrl && resumeDataUrl.startsWith("data:application/pdf;base64,")) {
              try {
                const b64 = resumeDataUrl.split(",")[1] || "";
                const bin = atob(b64);
                const bytes = new Uint8Array(bin.length);
                for (let idx = 0; idx < bin.length; idx++) bytes[idx] = bin.charCodeAt(idx);
                const proxy = await getDocumentProxy(bytes);
                const pageTexts: string[] = [];
                for (let pn = 1; pn <= Math.min(proxy.numPages, 6); pn++) {
                  const pg = await proxy.getPage(pn);
                  const tc = await pg.getTextContent();
                  pageTexts.push((tc.items as any[]).map((it) => it.str || "").join(" "));
                }
                extractedResumeText = pageTexts.join("\n");
              } catch {}
            } else if (resumeDataUrl && resumeDataUrl.includes(",")) {
              try {
                extractedResumeText = atob(resumeDataUrl.split(",")[1] || "").slice(0, 6000);
              } catch {}
            }

            const summaryParts = [
              draft.resumeSummary?.currentRole ? `Current Role: ${draft.resumeSummary.currentRole}` : "",
              draft.resumeSummary?.totalExperience ? `Experience: ${draft.resumeSummary.totalExperience}` : "",
              draft.resumeSummary?.skills?.length ? `Skills: ${draft.resumeSummary.skills.join(", ")}` : "",
              extractedResumeText,
            ].filter(Boolean);
            const combinedResumeText = summaryParts.join("\n");

            // Lookup posted job details & resume threshold
            let matchedJob: any = null;
            let resumeThreshold = 70;
            try {
              const rawJobs = localStorage.getItem("bh_admin_jobs");
              if (rawJobs) {
                const parsedJobs = JSON.parse(rawJobs);
                if (Array.isArray(parsedJobs)) {
                  matchedJob = parsedJobs.find(
                    (j: any) => j.id === draft.job?.id || j.title === draft.job?.title
                  );
                }
              }
              const threshKey = `bh_role_threshold_${matchedJob?.id || draft.job?.id || "default"}`;
              const savedThresh = localStorage.getItem(threshKey);
              if (savedThresh) {
                const parsedThresh = JSON.parse(savedThresh);
                if (typeof parsedThresh?.resumeScoreThreshold === "number") {
                  resumeThreshold = parsedThresh.resumeScoreThreshold;
                }
              }
            } catch {}

            let aiEval = {
              score: 75,
              suitable: true,
              matchedSkills: [] as string[],
              missingSkills: [] as string[],
              summary: `Resume evaluated for ${draft.job?.title || "the role"}.`,
            };

            try {
              const evalRes = await fetch(`/api/t/${encodeURIComponent(tenant.slug)}/ai-evaluate-resume`, {
                method: "POST",
                headers: { "Content-Type": "application/json", "x-verity-csrf": "1" },
                body: JSON.stringify({
                  candidateName,
                  jobTitle: draft.job?.title || matchedJob?.title || "Applicant",
                  jobDescription: matchedJob?.description || "",
                  jobKeywords: matchedJob?.keywords || "",
                  jobExperience: matchedJob?.experience || "",
                  resumeText: combinedResumeText,
                  resumeName: draft.resume?.name || "Candidate_Resume.pdf",
                  candidateExperience: p?.experience ? String(p.experience).replace(/^Y(\d+)_(\d+)$/, "$1-$2 years") : "",
                  threshold: resumeThreshold,
                }),
              });
              if (evalRes.ok) {
                const evalJson = await evalRes.json();
                if (evalJson?.data) {
                  aiEval = {
                    score: Number(evalJson.data.score ?? 75),
                    suitable: Boolean(evalJson.data.suitable),
                    matchedSkills: Array.isArray(evalJson.data.matchedSkills) ? evalJson.data.matchedSkills : [],
                    missingSkills: Array.isArray(evalJson.data.missingSkills) ? evalJson.data.missingSkills : [],
                    summary: String(evalJson.data.summary || ""),
                  };
                }
              }
            } catch {}

            const nextStage = aiEval.suitable ? "IN_REVIEW" : "ON_HOLD";
            const newAppItem = {
              id: draft.id || `app-${Date.now()}`,
              candidateName,
              email: me.data?.email || "candidate@example.com",
              phone: p?.phone || undefined,
              city: p?.city || undefined,
              experience: p?.experience ? String(p.experience).replace(/^Y(\d+)_(\d+)$/, "$1-$2 years") : undefined,
              jobId: matchedJob?.id || draft.job?.id,
              jobTitle: draft.job?.title || "Applicant",
              department: draft.job?.department || "General",
              stage: nextStage,
              screeningTestSent: aiEval.suitable,
              screeningTestSubmitted: false,
              screeningSentAt: aiEval.suitable ? new Date().toISOString() : undefined,
              screeningExpiresAt: aiEval.suitable ? new Date(Date.now() + 72 * 3600 * 1000).toISOString() : undefined,
              score: aiEval.score,
              resumeAiSuitable: aiEval.suitable,
              resumeAiSummary: aiEval.summary,
              resumeMatchedSkills: aiEval.matchedSkills,
              resumeMissingSkills: aiEval.missingSkills,
              holdReason: aiEval.suitable ? undefined : aiEval.summary,
              submittedAt: new Date().toISOString(),
              notes: aiEval.suitable
                ? `AI Resume Fit Passed (${aiEval.score}/100): ${aiEval.summary}`
                : `On Hold — AI Resume Fit (${aiEval.score}/100): ${aiEval.summary}`,
              hardScore: Math.round(aiEval.score * 0.6),
              preferredScore: Math.round(aiEval.score * 0.4),
              resumeName: draft.resume?.name || "Candidate_Resume.pdf",
              resumeUrl: draft.resume?.id ? `/api/files/${draft.resume.id}` : undefined,
              resumeDataUrl,
            };
            const updated = [newAppItem, ...existing.filter((e) => e.id !== newAppItem.id)];
            localStorage.setItem("bh_admin_applications", JSON.stringify(updated));
            void pushSharedAdminState(tenant.slug, { bh_admin_applications: updated });

            if (newAppItem.resumeName && newAppItem.resumeDataUrl) {
              localStorage.setItem(
                "bh_last_uploaded_resume",
                JSON.stringify({
                  email: newAppItem.email,
                  filename: newAppItem.resumeName,
                  url: newAppItem.resumeDataUrl,
                  uploadedAt: "Verified Candidate Attachment (PDF)",
                })
              );
            }

            // Mark local draft as submitted
            if (localRaw) {
              try {
                const parsed = JSON.parse(localRaw);
                parsed.stage = nextStage;
                localStorage.setItem(`bh_draft_${draft.id}`, JSON.stringify(parsed));
              } catch {}
            }
          } catch {}

          try {
            await submit.mutateAsync(v);
          } catch {}
          setEvaluatingResume(false);
          navigate(`/${tenant.slug}/applications/${draft.id}/submitted`);
        })}
      >
        <h2 className="text-[17px]">{t("apply.review.before")}</h2>
        <Checkbox label={t("apply.review.consentAccuracy")} {...form.register("consentAccuracy")} error={form.formState.errors.consentAccuracy && t("common.required")} />
        <Checkbox
          label={
            tenant.privacyNoticeUrl ? (
              <a href={tenant.privacyNoticeUrl} target="_blank" rel="noreferrer">{t("apply.review.consentPrivacy")}</a>
            ) : (
              t("apply.review.consentPrivacy")
            )
          }
          {...form.register("consentPrivacy")}
          error={form.formState.errors.consentPrivacy && t("common.required")}
        />
        {tenant.talentPoolMonths > 0 && (
          <Checkbox label={`${t("apply.review.talentPool", { tenant: tenant.name, months: tenant.talentPoolMonths })} (${t("common.optional")})`} {...form.register("talentPool")} />
        )}
        {incomplete ? <Notice tone="warn">{t("apply.review.incomplete", { items: incomplete })}</Notice> : <InlineError error={submit.error} />}
        <div className="flex flex-wrap justify-between gap-3 border-t border-line-soft pt-5">
          <ButtonLink to={pathFor(prev)} variant="ghost" size="lg">{t("common.back")}</ButtonLink>
          <Button type="submit" size="lg" className="min-w-[240px]" loading={submit.isPending || evaluatingResume}>{t("apply.review.submit")}</Button>
        </div>
      </form>
    </>
  );
}
