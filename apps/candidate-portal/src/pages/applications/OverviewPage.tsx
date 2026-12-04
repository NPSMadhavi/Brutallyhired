import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { useMe, useOverview, useProfile, useWithdraw } from "@/api/hooks";
import { Updates } from "@/components/journey/Updates";
import { useTenantCtx } from "@/components/layout/TenantContext";
import { Button, ButtonAnchor } from "@/components/ui/Button";
import { ErrorState, InlineError, PageLoader } from "@/components/ui/feedback";
import { Arrow, Check, Clock, File, Pin } from "@/components/ui/icons";
import { useFormat } from "@/lib/format";

export function OverviewPage() {
  const tenant = useTenantCtx();
  const { t, i18n } = useTranslation();
  const f = useFormat();
  const { appId = "" } = useParams();
  const me = useMe();
  const profile = useProfile(tenant.slug);
  const q = useOverview(tenant.slug, appId);
  const withdraw = useWithdraw(tenant.slug, appId);
  const [confirming, setConfirming] = useState(false);
  const o = q.data;

  if (q.isPending && !o) return <PageLoader />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!o) {
    return (
      <div className="space-y-6 py-10">
        <div className="card mx-auto flex max-w-lg flex-col items-center justify-center p-8 text-center">
          <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-full bg-line-soft text-ink-muted">
            <File size={24} />
          </div>
          <h2 className="text-xl font-bold text-ink">Application Not Found</h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">
            This application record does not exist or has been removed. Open the application using the link provided for the specific job.
          </p>
        </div>
      </div>
    );
  }
  const base = `/${tenant.slug}/applications/${o.id}`;
  const firstName =
    me.data?.displayName?.trim()?.split(/\s+/)[0] ||
    profile.data?.profile?.firstName ||
    profile.data?.displayName?.trim()?.split(/\s+/)[0] ||
    "";
  const canWithdraw = !o.closed && !["DRAFT", "HIRED"].includes(o.stage);
  const now = new Date();
  const weekday = new Intl.DateTimeFormat(i18n.language || "en", { weekday: "long" }).format(now);

  return (
    <>
      <section className="candidate-hero relative isolate flex flex-wrap items-end justify-between gap-6 overflow-hidden rounded-3xl p-8 md:p-10">
        <div className="relative z-10 flex max-w-[720px] flex-col gap-3">
          <h1 className="text-[34px] font-bold leading-tight text-white md:text-[40px]">
            {firstName ? (
              <>
                <span className="candidate-hero-greeting">Hi {firstName},</span>
                <br />
              </>
            ) : (
              <>
                <span className="candidate-hero-greeting">Hi,</span>
                <br />
              </>
            )}
            <span className="block" aria-label="Your application is with the team.">
              {["Your", "application", "is", "with", "the", "team."].map((word, idx) => (
                <span key={word} className="candidate-hero-word" style={{ animationDelay: `${idx * 90}ms` }}>
                  {word}
                </span>
              ))}
            </span>
          </h1>
          <p className="text-base leading-relaxed text-white/75">
            Track your application, stay updated on your progress, and discover what comes next in your hiring journey.
          </p>
        </div>
        <div className="relative z-10 flex flex-col items-end gap-1">
          <span className="text-[13px] text-[#C9D3E0]">{weekday}</span>
          <span className="font-display text-2xl font-bold text-white">{f.date(now)}</span>
          <span className="rounded-full bg-[#7FD1C4]/15 px-2.5 py-1 text-xs font-semibold text-[#7FD1C4]">Today</span>
        </div>
      </section>

      {/* Application Header */}
      <section className="space-y-4" aria-labelledby="app-h">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
              APPLICATION {o.reference}
            </span>
            <h2 id="app-h" className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink leading-tight">
              {o.job.title}
            </h2>
            <p className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
              {o.job.location && (
                <span className="inline-flex items-center gap-1.5">
                  <Pin size={14} className="shrink-0" />
                  {o.job.location}
                </span>
              )}
              {o.submittedAt && <span>Applied {f.date(o.submittedAt)}</span>}
            </p>
          </div>
        </div>

        {/* 8-Step Horizontal Progress Stepper Card */}
        {!o.closed && (() => {
          const st = o.stage.toUpperCase().replace(/[\s-]+/g, "_");
          const currentIdx =
            st === "HIRED"
              ? 7
              : st === "ONBOARDING"
                ? 6
                : st === "OFFER" || st === "SELECTED"
                  ? 5
                  : st.includes("INTERVIEW")
                    ? 4
                    : st === "ASSESSMENT" || st === "SCREENING_TEST" || st === "SHORTLISTED" || st === "TEST_SUBMITTED" || st === "ASSESSMENT_SUBMITTED" || st === "ROUND_1_PASSED"
                      ? 2
                      : st === "IN_REVIEW" || st === "UNDER_REVIEW" || st === "ON_HOLD" || st === "REJECTED"
                        ? 1
                        : 0;
          const steps = [
            { label: "Applied" },
            { label: "In review" },
            { label: "ROUND 1", detail: "Assessment" },
            { label: "ROUND 2", detail: "Live Task" },
            { label: "ROUND 3", detail: "Interview" },
            { label: "Offer" },
            { label: "Onboarding" },
            { label: "First day" },
          ];
          return (
            <div className="overflow-x-auto rounded-2xl border border-line bg-white px-7 py-7 shadow-card">
              <div className="relative min-w-[1160px]">
                <div className="absolute left-[6.25%] right-[6.25%] top-[21px] z-0 h-[3px] bg-line">
                  <div
                    className="progress-track-fill h-full bg-[#0F9D7A]"
                    style={{ width: `${(currentIdx / (steps.length - 1)) * 100}%` }}
                  />
                </div>
                <div className="relative z-10 flex items-start justify-between">
                  {steps.map((step, idx) => {
                    const isDone = idx < currentIdx;
                    const isCurrent = idx === currentIdx;
                    return (
                      <div
                        key={step.label}
                        className="progress-step-enter relative z-10 flex flex-1 flex-col items-center"
                        style={{ animationDelay: `${idx * 90}ms` }}
                      >
                        <div
                          className={`relative z-10 flex h-[42px] w-[42px] items-center justify-center rounded-full text-xs font-bold transition-all ${
                            isDone
                              ? "progress-node-done bg-[#0F9D7A] text-white"
                              : isCurrent
                                ? "progress-node-current bg-[#0B4F3C] text-white"
                                : "border border-line bg-white text-ink-muted"
                          }`}
                        >
                          {isDone ? <Check size={16} /> : idx >= 2 && idx <= 4 ? idx - 1 : idx === 0 ? <Check size={16} /> : <span className="h-2 w-2 rounded-full bg-current opacity-30" />}
                        </div>
                        <span
                          className={`mt-2 flex min-h-8 flex-col items-center text-center text-xs font-semibold ${
                            isCurrent ? "text-[#0B4F3C] font-bold" : isDone ? "text-ink" : "text-ink-muted"
                          }`}
                        >
                          <span className={step.detail ? "text-[11px] uppercase tracking-wide" : ""}>{step.label}</span>
                          {step.detail && <span>{step.detail}</span>}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}

        {/* YOUR NEXT STEP Banner Card */}
        {(() => {
          let nextTitle = "The hiring team is deciding next steps";
          let nextSub = "We'll be in touch soon.";
          let nextHref: string | null = null;
          let nextCta = "";

          const action = o.nextAction;
          if (o.closed || action.type === "CLOSED") {
            nextTitle = action.type === "CLOSED" && action.reason === "WITHDRAWN"
              ? "Application withdrawn"
              : "Application closed";
            nextSub = action.type === "CLOSED" && action.reason === "WITHDRAWN"
              ? "You withdrew this application."
              : "This application is closed. Thank you for your interest.";
          } else if (action.type === "TAKE_ASSESSMENT") {
            nextTitle = action.title;
            nextSub = `Complete the assessment within ${f.dateTime(action.dueAt)}.`;
            nextHref = `${base}/assessments/${action.inviteId}`;
            nextCta = "Start assessment";
          } else if (o.stage === "ASSESSMENT") {
            nextTitle = "Complete Round 1 Assessment";
            nextSub = "Your Round 1 technical assessment is ready to start.";
            nextHref = `${base}/assessments/invite-${o.id}`;
            nextCta = "Start assessment";
          } else if (o.stage === "IN_REVIEW" || o.stage === "SHORTLISTED") {
            nextTitle = "Complete your Screening Test";
            nextSub = "Answer the screening questions to qualify for Round 1 Assessment.";
            nextHref = `${base}/screening`;
            nextCta = "Start screening test";
          } else if (action.type === "BOOK_INTERVIEW" || action.type === "ATTEND_INTERVIEW") {
            nextTitle = action.type === "BOOK_INTERVIEW" ? "Book your interview" : "Prepare for your upcoming interview";
            nextSub = action.type === "ATTEND_INTERVIEW"
              ? `Your interview is scheduled for ${f.dateTime(action.startsAt)}.`
              : "Choose an available interview time with the hiring team.";
            nextHref = `${base}/interviews`;
            nextCta = action.type === "BOOK_INTERVIEW" ? "Book Interview →" : "View Interview →";
          } else if (action.type === "RESPOND_TO_OFFER") {
            nextTitle = "Review & sign your formal job offer";
            nextSub = `Please respond by ${f.date(action.respondBy)}.`;
            nextHref = `${base}/offer`;
            nextCta = "Review Offer Letter →";
          } else if (action.type === "COMPLETE_ONBOARDING" || action.type === "READY_TO_START") {
            nextTitle = action.type === "READY_TO_START" ? "Your next step is onboarding" : "Complete your onboarding checklist";
            nextSub = action.type === "COMPLETE_ONBOARDING"
              ? `${action.pending} onboarding item${action.pending === 1 ? "" : "s"} need your attention.`
              : "Review your onboarding details and start date.";
            nextHref = `${base}/onboarding`;
            nextCta = "Open Onboarding →";
          } else if (action.type === "AWAIT_ASSESSMENT_REVIEW") {
            nextTitle = "Assessment submitted";
            nextSub = "The hiring team is reviewing your assessment.";
          }

          return (
            <div className="relative overflow-hidden rounded-2xl border border-line bg-white p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EAF3EF] text-[#0B6B57]">
                  <Clock size={20} />
                </div>
                <div className="min-w-0">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-[#0B4F3C]">
                    YOUR NEXT STEP
                  </span>
                  <h3 className="text-base sm:text-lg font-bold text-ink leading-snug">
                    {nextTitle}
                  </h3>
                  <p className="text-xs text-ink-muted mt-0.5">{nextSub}</p>
                </div>
              </div>
              {nextHref && (
                <ButtonAnchor href={nextHref} variant="primary">
                  {nextCta}
                </ButtonAnchor>
              )}
            </div>
          );
        })()}

        {/* YOUR ROUNDS (3-Column Horizontal Cards) */}
        {!o.closed && (() => {
          const st = o.stage.toUpperCase();
          const advancedStages = ["OFFER", "SELECTED", "ONBOARDING", "HIRED"];
          const r1Done = st.includes("INTERVIEW") || advancedStages.includes(st);
          const r2Done = advancedStages.includes(st);
          const r3Done = advancedStages.includes(st);

          const roundCards = [
            {
              num: "Round 1",
              title: "Assessment",
              status: r1Done ? "Submitted" : st === "SHORTLISTED" || st === "ASSESSMENT" ? "Ready" : "Pending",
              done: r1Done,
            },
            {
              num: "Round 2",
              title: "Live Task",
              status: r2Done ? "Done" : o.nextAction.type === "BOOK_INTERVIEW" || o.nextAction.type === "ATTEND_INTERVIEW" ? "Scheduled" : "Upcoming",
              done: r2Done,
            },
            {
              num: "Round 3",
              title: "Interview",
              status: r3Done ? "Done" : st.includes("INTERVIEW") ? "Scheduled" : "Upcoming",
              done: r3Done,
            },
          ];

          return (
            <div className="space-y-2.5 pt-1">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                YOUR ROUNDS
              </span>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {roundCards.map((rc) => (
                  <div
                    key={rc.num}
                    className="rounded-2xl border border-line bg-white p-4 shadow-card flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                          rc.done ? "bg-[#0B4F3C] text-white" : "bg-canvas text-ink-muted border border-line"
                        }`}
                      >
                        <Check size={16} />
                      </div>
                      <div className="min-w-0">
                        <span className="block text-[11px] font-medium text-ink-muted">{rc.num}</span>
                        <strong className="block text-sm font-bold text-ink truncate">{rc.title}</strong>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        rc.done
                          ? "bg-[#E2F5EF] text-[#0B6B57]"
                          : rc.status === "Ready" || rc.status === "Scheduled"
                            ? "bg-[#EEF3FF] text-[#2F4FB8]"
                            : "bg-canvas text-ink-muted"
                      }`}
                    >
                      {rc.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}
      </section>

      {/* Bottom 2-Column Grid: Updates + Your Sections */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 card flex flex-col gap-5 md:p-7" aria-labelledby="up-h">
          <div className="flex items-center justify-between">
            <h2 id="up-h" className="text-lg font-bold text-ink">{t("overview.updates")}</h2>
            <span className="text-xs text-ink-muted">{t("overview.newestFirst")}</span>
          </div>
          <Updates events={o.events || []} />
        </section>

        <aside className="lg:col-span-5 flex flex-col gap-5">
          <section className="card flex flex-col gap-2 md:p-6" aria-labelledby="sec-h">
            <h2 id="sec-h" className="text-lg font-bold text-ink mb-2">Your sections</h2>
            {[
              { label: "Screening questions", to: `${base}/screening` },
              { label: "Assessments", to: `${base}/assessments` },
              { label: "Interviews", to: `${base}/interviews` },
              { label: "Offer letter", to: `${base}/offer` },
              { label: "Onboarding", to: `${base}/onboarding` },
            ].map((item) => (
              <Link
                key={item.label}
                to={item.to}
                className="flex items-center justify-between rounded-xl px-3 py-2.5 text-xs font-semibold text-ink hover:bg-canvas transition-colors no-underline"
              >
                <span>{item.label}</span>
                <Arrow size={14} className="text-ink-muted" />
              </Link>
            ))}
          </section>

          {canWithdraw && (
            <section className="flex flex-col gap-3 px-1">
              {!confirming ? (
                <Button variant="danger" className="self-start" onClick={() => setConfirming(true)}>{t("overview.withdraw")}</Button>
              ) : (
                <div className="flex flex-col gap-3 rounded-2xl border border-danger-line bg-danger-soft p-4">
                  <p className="text-sm text-danger">{t("overview.withdrawConfirm")}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button className="bg-danger text-white hover:brightness-95" loading={withdraw.isPending} onClick={() => withdraw.mutate()}>{t("overview.withdrawYes")}</Button>
                    <Button variant="ghost" onClick={() => setConfirming(false)}>{t("common.cancel")}</Button>
                  </div>
                  <InlineError error={withdraw.error} />
                </div>
              )}
            </section>
          )}
        </aside>
      </div>
    </>
  );
}
