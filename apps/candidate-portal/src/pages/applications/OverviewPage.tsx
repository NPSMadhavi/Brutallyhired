import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { useMe, useOverview, useProfile, useWithdraw } from "@/api/hooks";
import { JourneyTrack } from "@/components/journey/JourneyTrack";
import { Updates } from "@/components/journey/Updates";
import { useTenantCtx } from "@/components/layout/TenantContext";
import { Button, ButtonAnchor } from "@/components/ui/Button";
import { CheckRow, Pill } from "@/components/ui/Card";
import { ErrorState, InlineError, PageLoader } from "@/components/ui/feedback";
import { Arrow, Calendar, Check, Clock, File, Lock, Mail } from "@/components/ui/icons";
import { Avatar } from "@/components/ui/misc";
import { useFormat } from "@/lib/format";
import { stageTone } from "./stageTone";

function buildCandidateJourneyTrack(
  stage: string,
  submittedAt?: string | null,
  opts?: { screeningTestSent?: boolean; screeningTestSubmitted?: boolean }
) {
  const normStage = (stage || "SUBMITTED").toUpperCase();
  const hasScreeningActivity = Boolean(opts?.screeningTestSent || opts?.screeningTestSubmitted);

  const isInReviewDone =
    [
      "SCREENING_TEST",
      "ASSESSMENT",
      "TEST_SUBMITTED",
      "ASSESSMENT_SUBMITTED",
      "ROUND_1_PASSED",
      "SHORTLISTED",
      "INTERVIEW",
      "INTERVIEW_SCHEDULE",
      "INTERVIEW_SCHEDULED",
      "OFFER",
      "SELECTED",
      "ONBOARDING",
      "HIRED",
    ].includes(normStage) ||
    ((normStage === "IN_REVIEW" || normStage === "UNDER_REVIEW") && hasScreeningActivity);

  const isInReviewCurrent =
    (normStage === "IN_REVIEW" || normStage === "UNDER_REVIEW") && !hasScreeningActivity;

  const isScreeningDone =
    [
      "SHORTLISTED",
      "ROUND_1_PASSED",
      "INTERVIEW",
      "INTERVIEW_SCHEDULE",
      "INTERVIEW_SCHEDULED",
      "OFFER",
      "SELECTED",
      "ONBOARDING",
      "HIRED",
    ].includes(normStage) ||
    ((normStage === "IN_REVIEW" || normStage === "UNDER_REVIEW") && Boolean(opts?.screeningTestSubmitted));

  const isScreeningCurrent =
    normStage === "SCREENING_TEST" ||
    normStage === "ASSESSMENT" ||
    normStage === "TEST_SUBMITTED" ||
    normStage === "ASSESSMENT_SUBMITTED" ||
    ((normStage === "IN_REVIEW" || normStage === "UNDER_REVIEW") &&
      Boolean(opts?.screeningTestSent) &&
      !opts?.screeningTestSubmitted);

  const isShortlistedDone = [
    "INTERVIEW",
    "INTERVIEW_SCHEDULE",
    "INTERVIEW_SCHEDULED",
    "OFFER",
    "SELECTED",
    "ONBOARDING",
    "HIRED",
  ].includes(normStage);
  const isShortlistedCurrent = normStage === "SHORTLISTED";

  const isInterviewDone = ["OFFER", "SELECTED", "ONBOARDING", "HIRED"].includes(normStage);
  const isInterviewCurrent =
    normStage === "INTERVIEW" ||
    normStage === "INTERVIEW_SCHEDULE" ||
    normStage === "INTERVIEW_SCHEDULED" ||
    normStage.includes("INTERVIEW");

  const isOfferDone = ["ONBOARDING", "HIRED"].includes(normStage);
  const isOfferCurrent = normStage === "OFFER" || normStage === "SELECTED";

  const isOnboardingDone = normStage === "HIRED";
  const isOnboardingCurrent = normStage === "ONBOARDING";

  return [
    {
      key: "APPLIED",
      label: "Applied",
      state: (normStage === "DRAFT" ? "current" : "done") as "done" | "current" | "upcoming",
      at: submittedAt || null,
    },
    {
      key: "IN_REVIEW",
      label: "In review",
      state: (isInReviewDone ? "done" : isInReviewCurrent ? "current" : "upcoming") as "done" | "current" | "upcoming",
      at: null,
    },
    {
      key: "SCREENING_TEST",
      label: "Screening test",
      state: (isScreeningDone ? "done" : isScreeningCurrent ? "current" : "upcoming") as "done" | "current" | "upcoming",
      at: null,
    },
    {
      key: "SHORTLISTED",
      label: "Shortlisted",
      state: (isShortlistedDone ? "done" : isShortlistedCurrent ? "current" : "upcoming") as "done" | "current" | "upcoming",
      at: null,
    },
    {
      key: "INTERVIEW_SCHEDULE",
      label: "Interview schedule",
      state: (isInterviewDone ? "done" : isInterviewCurrent ? "current" : "upcoming") as "done" | "current" | "upcoming",
      at: null,
      showRounds: isInterviewCurrent,
      rounds: [
        { name: "Round 1", state: isInterviewCurrent ? "current" : isInterviewDone ? "done" : "upcoming" },
        { name: "Round 2", state: isInterviewDone ? "done" : "upcoming" },
        { name: "Round 3", state: isInterviewDone ? "done" : "upcoming" },
      ],
    },
    {
      key: "OFFER",
      label: "Offer",
      state: (isOfferDone ? "done" : isOfferCurrent ? "current" : "upcoming") as "done" | "current" | "upcoming",
      at: null,
    },
    {
      key: "ONBOARDING",
      label: "Onboarding",
      state: (isOnboardingDone ? "done" : isOnboardingCurrent ? "current" : "upcoming") as "done" | "current" | "upcoming",
      at: null,
    },
  ];
}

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
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const onUpdate = () => setVersion((v) => v + 1);
    window.addEventListener("storage", onUpdate);
    window.addEventListener("bh_application_updated", onUpdate);
    return () => {
      window.removeEventListener("storage", onUpdate);
      window.removeEventListener("bh_application_updated", onUpdate);
    };
  }, []);

  const localDraft = localStorage.getItem(`bh_draft_${appId}`);
  const localApps = localStorage.getItem("bh_admin_applications");
  let matchingApp: any = null;
  let adminListPresent = false;
  const userEmail = me.data?.email?.toLowerCase();
  if (localApps !== null) {
    try {
      const parsed = JSON.parse(localApps);
      if (Array.isArray(parsed)) {
        adminListPresent = true;
        matchingApp = parsed.find(
          (a: any) =>
            a.id === appId ||
            a.reference === appId ||
            a.externalRef === appId ||
            (userEmail && a.email?.toLowerCase() === userEmail && q.data?.job?.title && a.jobTitle === q.data.job.title)
        );
      }
    } catch {}
  }

  let rejectedMatch: any = null;
  const rejectedRaw = localStorage.getItem("bh_rejected_applications");
  if (rejectedRaw) {
    try {
      const parsed = JSON.parse(rejectedRaw);
      if (Array.isArray(parsed)) {
        rejectedMatch = parsed.find(
          (r: any) =>
            r.id === appId ||
            (!matchingApp &&
              userEmail &&
              r.email?.toLowerCase() === userEmail &&
              (!q.data?.job?.title || !r.jobTitle || r.jobTitle === q.data.job.title))
        );
      }
    } catch {}
  }

  // Admin stage in bh_admin_applications overrides stale local rejection if Admin moved candidate forward
  if (matchingApp && !["REJECTED", "NOT_SELECTED", "WITHDRAWN"].includes(matchingApp.stage || "")) {
    rejectedMatch = null;
  }

  let draftParsed: any = {};
  if (localDraft) {
    try {
      draftParsed = JSON.parse(localDraft);
    } catch {}
  }

  let o = q.data ? { ...q.data } : undefined;

  // Determine stage by taking the most advanced stage between API data and local admin storage
  const stagePriority: Record<string, number> = {
    DRAFT: 0,
    SUBMITTED: 1,
    IN_REVIEW: 2,
    UNDER_REVIEW: 2,
    SCREENING_TEST: 3,
    ASSESSMENT: 3,
    SHORTLISTED: 4,
    INTERVIEW: 5,
    INTERVIEW_SCHEDULE: 5,
    INTERVIEW_SCHEDULED: 5,
    OFFER: 6,
    SELECTED: 6,
    ONBOARDING: 7,
    HIRED: 8,
    REJECTED: 99,
    NOT_SELECTED: 99,
    WITHDRAWN: 99,
  };

  const localStage =
    rejectedMatch
      ? "REJECTED"
      : (matchingApp?.stage || draftParsed.stage || null);
  let effectiveStage: string = o?.stage || "SUBMITTED";
  if (rejectedMatch) {
    effectiveStage = "REJECTED";
  } else if (matchingApp?.stage) {
    // Admin stage in bh_admin_applications is authoritative (supports forward and backward changes)
    effectiveStage = matchingApp.stage;
  } else if (localStage && stagePriority[localStage] !== undefined) {
    const apiPriority = stagePriority[o?.stage || "SUBMITTED"] || 1;
    const locPriority = stagePriority[localStage] || 1;
    if (locPriority > apiPriority) {
      effectiveStage = localStage;
    }
  }

  if (!o) {
    if (localDraft || matchingApp || rejectedMatch) {
      o = {
        id: appId,
        reference: matchingApp?.reference || draftParsed.reference || `APP-${appId.slice(-6)}`,
        stage: effectiveStage,
        closed: effectiveStage === "REJECTED" || effectiveStage === "NOT_SELECTED" || effectiveStage === "WITHDRAWN",
        job: draftParsed.job || { title: matchingApp?.jobTitle || rejectedMatch?.jobTitle || "Software Developer", location: "Hybrid / Flexible" },
        submittedAt: matchingApp?.submittedAt || draftParsed.submittedAt || rejectedMatch?.rejectedAt || new Date().toISOString(),
        events: [
          {
            id: `ev-${appId}-sub`,
            type: "application_submitted",
            createdAt: draftParsed.submittedAt || new Date().toISOString(),
            data: {
              reference: matchingApp?.reference || draftParsed.reference || `APP-${appId.slice(-6)}`,
              jobTitle: matchingApp?.jobTitle || rejectedMatch?.jobTitle || "Software Developer",
            },
          },
        ],
        track: buildCandidateJourneyTrack(effectiveStage, draftParsed.submittedAt || matchingApp?.submittedAt),
        nextAction: null as any,
      } as any;
    }
  }

  // If application exists, synchronize its stage, events, and computed nextAction
  if (o) {
    o.stage = effectiveStage as any;
    o.closed = effectiveStage === "REJECTED" || effectiveStage === "NOT_SELECTED" || effectiveStage === "WITHDRAWN" ? true : o.closed;
    o.track = buildCandidateJourneyTrack(effectiveStage, o.submittedAt, {
      screeningTestSent: matchingApp?.screeningTestSent,
      screeningTestSubmitted: matchingApp?.screeningTestSubmitted,
    }) as any;

    const stageEventMap: Record<string, { type: string; data: Record<string, string> }> = {
      IN_REVIEW: { type: "review_started", data: {} },
      UNDER_REVIEW: { type: "review_started", data: {} },
      ASSESSMENT: {
        type: "assessment_invited",
        data: {
          title: "Round 1 Technical Assessment",
          dueAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
        },
      },
      SCREENING_TEST: {
        type: "screening_invited",
        data: {},
      },
      SHORTLISTED: { type: "shortlisted", data: {} },
      INTERVIEW: { type: "interview_invited", data: { title: o.job?.title || "Technical Interview" } },
      INTERVIEW_SCHEDULE: { type: "interview_invited", data: { title: o.job?.title || "Technical Interview" } },
      INTERVIEW_SCHEDULED: { type: "interview_invited", data: { title: o.job?.title || "Technical Interview" } },
      OFFER: { type: "offer_sent", data: { respondBy: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString() } },
      ONBOARDING: { type: "onboarding_started", data: {} },
      HIRED: { type: "hired", data: {} },
      ON_HOLD: { type: "on_hold", data: {} },
      REJECTED: { type: "application_rejected", data: {} },
      NOT_SELECTED: { type: "application_closed", data: {} },
    };

    const existingEvents = Array.isArray(o.events) ? [...o.events] : [];
    const recordedEvents: any[] = [];
    try {
      const rawEv = localStorage.getItem("bh_application_events");
      if (rawEv) {
        const parsedEv = JSON.parse(rawEv);
        if (Array.isArray(parsedEv)) {
          for (const item of parsedEv) {
            const matchesApp =
              item.appId === appId ||
              item.appId === o.id ||
              (userEmail && item.email?.toLowerCase() === userEmail && (!item.jobTitle || item.jobTitle === o.job?.title));
            if (matchesApp && item.event && !existingEvents.some((e) => e.id === item.event.id)) {
              recordedEvents.push(item.event);
            }
          }
        }
      }
    } catch {}

    let mergedEvents = [...recordedEvents, ...existingEvents];
    const mapped = stageEventMap[(effectiveStage || "").toUpperCase()];
    if (mapped && !mergedEvents.some((e) => e.type === mapped.type)) {
      mergedEvents = [
        {
          id: `ev-stage-${effectiveStage}-${o.id}`,
          type: mapped.type as any,
          createdAt: new Date().toISOString(),
          data: mapped.data,
        },
        ...mergedEvents,
      ];
    }
    o.events = mergedEvents;
    o.nextAction = (
      effectiveStage === "WITHDRAWN"
        ? { type: "CLOSED", reason: "WITHDRAWN" }
        : effectiveStage === "REJECTED"
        ? { type: "CLOSED", reason: "REJECTED" }
        : effectiveStage === "NOT_SELECTED"
        ? { type: "CLOSED", reason: "NOT_SELECTED" }
        : effectiveStage === "IN_REVIEW" && matchingApp?.screeningTestSent && !matchingApp?.screeningTestSubmitted
        ? {
            type: "SCREENING_TEST",
            path: `/${tenant.slug}/applications/${appId}/screening`,
          }
        : effectiveStage === "IN_REVIEW" && matchingApp?.screeningTestSubmitted
        ? {
            type: "AWAIT_DECISION",
            title: "Screening Test Submitted",
          }
        : effectiveStage === "SCREENING_TEST" || effectiveStage === "ASSESSMENT"
        ? {
            type: "TAKE_ASSESSMENT",
            title: "Round 1 Proctored Technical Assessment Ready",
            dueAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
            durationMinutes: 45,
            inviteId: appId,
            path: `/${tenant.slug}/applications/${appId}/assessments/assess-1`,
            label: "Start Proctored Assessment Now →",
          }
        : effectiveStage === "SHORTLISTED"
        ? {
            type: "TAKE_ASSESSMENT",
            title: "Round 1 Technical Assessment Ready",
            durationMinutes: 45,
            inviteId: appId,
            path: `/${tenant.slug}/applications/${appId}/assessments/invite-${appId}`,
            label: "Start Round 1 Assessment →",
          }
        : effectiveStage === "INTERVIEW" || effectiveStage === "INTERVIEW_SCHEDULE" || effectiveStage === "INTERVIEW_SCHEDULED"
        ? (() => {
            const booked = matchingApp?.round1BookedSlot as { isoStart?: string; date?: string; startTime?: string; endTime?: string } | undefined;
            const bookedStart = booked?.isoStart
              ? new Date(booked.isoStart)
              : booked?.date && booked?.startTime
              ? new Date(`${booked.date}T${booked.startTime}:00`)
              : null;
            const bookedEnd = booked?.date && booked?.endTime
              ? new Date(`${booked.date}T${booked.endTime}:00`)
              : bookedStart && !Number.isNaN(bookedStart.getTime())
              ? new Date(bookedStart.getTime() + 3600 * 1000)
              : null;
            const validBooked = bookedStart && !Number.isNaN(bookedStart.getTime());
            return {
              type: "ATTEND_INTERVIEW",
              title: "3-Round Practical Evaluation & Interview Schedule",
              startsAt: validBooked ? bookedStart.toISOString() : (o.nextAction as any)?.startsAt || new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
              endsAt: validBooked && bookedEnd && !Number.isNaN(bookedEnd.getTime()) ? bookedEnd.toISOString() : (o.nextAction as any)?.endsAt || new Date(Date.now() + 3 * 3600 * 1000).toISOString(),
              path: `/${tenant.slug}/applications/${appId}/interviews`,
              label: "Proceed to 3-Round Interview Process →",
            };
          })()
        : effectiveStage === "OFFER" || effectiveStage === "SELECTED"
        ? {
            type: "RESPOND_TO_OFFER",
            respondBy: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
            path: `/${tenant.slug}/applications/${appId}/offer`,
            label: "Review Formal Job Offer & Sign →",
          }
        : effectiveStage === "ONBOARDING" || effectiveStage === "HIRED"
        ? {
            type: "COMPLETE_ONBOARDING",
            pending: 2,
            startDate: new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString(),
          }
        : { type: "AWAIT_REVIEW" }
    ) as any;
  }

  if (q.isPending && !o) return <PageLoader />;
  if (q.isError && !o) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!o) {
    return (
      <div className="space-y-6 py-10">
        <div className="card mx-auto flex max-w-lg flex-col items-center justify-center p-8 text-center">
          <div className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-full bg-line-soft text-ink-muted">
            <File size={24} />
          </div>
          <h2 className="text-xl font-bold text-ink">Application Not Found</h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">
            This application record does not exist or has been removed. You can browse active job openings and submit a fresh application.
          </p>
          <div className="mt-6">
            <Link
              to={`/${tenant.slug}/applications`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white no-underline hover:bg-ink-2 shadow-sm"
            >
              Browse Open Positions <Arrow size={14} className="text-white" />
            </Link>
          </div>
        </div>
      </div>
    );
  }
  const base = `/${tenant.slug}/applications/${o.id}`;
  let candidateNameFallback = "";
  if (!me.data?.displayName && !profile.data?.profile?.firstName) {
    try {
      const localApps = localStorage.getItem("bh_admin_applications");
      if (localApps) {
        const parsed = JSON.parse(localApps);
        if (Array.isArray(parsed)) {
          const m = parsed.find((a: any) => a.id === appId);
          if (m?.candidateName) candidateNameFallback = m.candidateName.trim().split(/\s+/)[0];
        }
      }
    } catch {}
  }
  const firstName =
    me.data?.displayName?.trim()?.split(/\s+/)[0] ||
    profile.data?.profile?.firstName ||
    profile.data?.displayName?.trim()?.split(/\s+/)[0] ||
    candidateNameFallback ||
    "";
  const canWithdraw = !o.closed && !["DRAFT", "HIRED"].includes(o.stage);
  const now = new Date();
  const weekday = new Intl.DateTimeFormat(i18n.language || "en", { weekday: "long" }).format(now);

  return (
    <>
      <section className="flex flex-wrap items-end justify-between gap-6 rounded-3xl bg-ink p-8 md:p-10">
        <div className="flex max-w-[720px] flex-col gap-3">
          <h1
            className="text-[34px] leading-tight text-white md:text-[40px] font-serif"
            style={{ fontFamily: '"DM Serif Display", Georgia, serif' }}
          >
            {firstName ? (
              <>
                Hi {firstName},
                <br />
                Your journey starts here.
              </>
            ) : (
              <>
                Hi,
                <br />
                Your journey starts here.
              </>
            )}
          </h1>
          <p className="text-base leading-relaxed text-[#C9D3E0]">
            Track your application, stay updated on your progress, and discover what comes next in your hiring journey.
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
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
            <p className="text-xs text-ink-muted flex flex-wrap items-center gap-2">
              {o.job.location && <span>📍 {o.job.location}</span>}
              {o.submittedAt && <span>Applied {f.date(o.submittedAt)}</span>}
            </p>
          </div>
          <Pill tone={stageTone(o.stage)} dot className="px-3 py-1.5 text-xs">
            {(o.stage as string) === "ON_HOLD" || (o.stage as string) === "REJECTED"
              ? "In Review"
              : t(`stage.${o.stage}`)}
          </Pill>
        </div>

        {/* 7-Step Horizontal Progress Stepper Card */}
        {!o.closed && (() => {
          const st = (effectiveStage || o.stage || "SUBMITTED").toUpperCase();
          const currentIdx =
            st === "HIRED"
              ? 6
              : st === "ONBOARDING"
                ? 5
                : st === "OFFER" || st === "SELECTED"
                  ? 4
                  : st.includes("INTERVIEW")
                    ? 3
                    : st === "ASSESSMENT" || st === "SCREENING_TEST" || st === "SHORTLISTED" || st === "TEST_SUBMITTED" || st === "ASSESSMENT_SUBMITTED" || st === "ROUND_1_PASSED"
                      ? 2
                      : st === "IN_REVIEW" || st === "UNDER_REVIEW"
                        ? 1
                        : 0;
          const steps7 = [
            "Applied",
            "In review",
            "Assessment",
            "Interviews",
            "Offer",
            "Onboarding",
            "First day",
          ];
          return (
            <div className="rounded-2xl border border-line bg-white px-5 py-6 shadow-card overflow-x-auto">
              <div className="min-w-[560px] flex items-center justify-between">
                {steps7.map((label, idx) => {
                  const isDone = idx < currentIdx;
                  const isCurrent = idx === currentIdx;
                  return (
                    <div key={label} className="flex-1 flex flex-col items-center relative">
                      {idx > 0 && (
                        <div
                          className={`absolute top-4 right-1/2 w-full h-[2px] -z-0 ${
                            idx <= currentIdx ? "bg-[#0F9D7A]" : "bg-line"
                          }`}
                        />
                      )}
                      <div
                        className={`relative z-10 flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold transition-all ${
                          isDone
                            ? "bg-[#0F9D7A] text-white"
                            : isCurrent
                              ? "bg-[#0B4F3C] text-white ring-4 ring-[#0F9D7A]/20"
                              : "bg-white border border-line text-ink-muted"
                        }`}
                      >
                        {isDone ? <Check size={14} /> : idx + 1}
                      </div>
                      <span
                        className={`mt-2 text-[11px] font-semibold whitespace-nowrap ${
                          isCurrent ? "text-[#0B4F3C] font-bold" : isDone ? "text-ink" : "text-ink-muted"
                        }`}
                      >
                        {label}
                      </span>
                    </div>
                  );
                })}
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

          if (o.closed || (effectiveStage as string) === "ON_HOLD" || (effectiveStage as string) === "REJECTED") {
            nextTitle = o.stage === "WITHDRAWN" ? "Application withdrawn" : "Application Under Review";
            nextSub = o.stage === "WITHDRAWN"
              ? "You withdrew this application."
              : "Thank you for applying. Our team will review your profile and contact you.";
          } else if (o.stage === "IN_REVIEW" && matchingApp?.resumeAiSuitable !== false && !matchingApp?.screeningTestSubmitted) {
            nextTitle = "Complete your screening questions";
            nextSub = "Quick screening check before moving to technical rounds.";
            nextHref = `/${tenant.slug}/applications/${appId}/screening`;
            nextCta = "Start Screening Test →";
          } else if ((o.stage as string) === "SHORTLISTED" && !matchingApp?.round1Submitted) {
            nextTitle = "Round 1 Technical Assessment Ready";
            nextSub = "Your proctored Round 1 assessment is unlocked and ready to start.";
            nextHref = `/${tenant.slug}/applications/${appId}/assessments/invite-${appId}`;
            nextCta = "Start Round 1 Assessment →";
          } else if (matchingApp?.round1Passed && !matchingApp?.round2SlotBooked) {
            nextTitle = "Book your slot for Round 2";
            nextSub = "You passed Round 1! Pick a convenient interview time slot.";
            nextHref = `/${tenant.slug}/applications/${appId}/interviews`;
            nextCta = "Book Round 2 Slot →";
          } else if (o.stage === "INTERVIEW" || (o.stage as string).includes("INTERVIEW")) {
            nextTitle = "Prepare for your upcoming interview";
            nextSub = "Check your scheduled time and join the live video room when ready.";
            nextHref = `/${tenant.slug}/applications/${appId}/interviews`;
            nextCta = "View Interviews →";
          } else if (o.stage === "OFFER" || (o.stage as string) === "SELECTED") {
            nextTitle = "Review & sign your formal job offer";
            nextSub = "Your official SGD compensation & offer letter is ready.";
            nextHref = `/${tenant.slug}/applications/${appId}/offer`;
            nextCta = "Review Offer Letter →";
          } else if (o.stage === "ONBOARDING" || o.stage === "HIRED") {
            nextTitle = "Complete your onboarding checklist";
            nextSub = "Upload joining documents and confirm your start date.";
            nextHref = `/${tenant.slug}/applications/${appId}/onboarding`;
            nextCta = "Open Onboarding →";
          }

          return (
            <div className="rounded-2xl border border-[#CFE0D7] bg-[#EBF2EE] p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B4F3C] text-white shadow-xs">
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
          const st = (effectiveStage || o.stage || "").toUpperCase();
          const r1Done = Boolean(matchingApp?.round1Submitted || matchingApp?.round1Passed || st.includes("INTERVIEW") || ["OFFER", "SELECTED", "ONBOARDING", "HIRED"].includes(st));
          const r2Done = Boolean(matchingApp?.round2Submitted || ["OFFER", "SELECTED", "ONBOARDING", "HIRED"].includes(st));
          const r3Done = Boolean(matchingApp?.round3Status === "COMPLETED" || ["OFFER", "SELECTED", "ONBOARDING", "HIRED"].includes(st));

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
              status: r2Done ? "Done" : matchingApp?.round2SlotBooked ? "Scheduled" : "Upcoming",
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
