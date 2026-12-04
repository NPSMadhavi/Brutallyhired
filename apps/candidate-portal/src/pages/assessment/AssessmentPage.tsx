import { invalidateApplication, useAssessment, useStartAttempt } from "@/api/hooks";
import { useTenantCtx } from "@/components/layout/TenantContext";
import { Button } from "@/components/ui/Button";
import { CheckRow, Fact, Pill } from "@/components/ui/Card";
import { InlineError, Notice, PageLoader } from "@/components/ui/feedback";
import { Checkbox } from "@/components/ui/form";
import { Alert, Check, ChevronLeft, Globe, Monitor, Video, Wifi } from "@/components/ui/icons";
import { proctoringSupported, useProctoring, type CheckState } from "@/hooks/useProctoring";
import { useProctoringLab } from "@/hooks/useProctoringLab";
import { GazeCalibrationModal } from "@/components/proctoring/ProctoringLabPanel";
import { sendEmailNotification } from "@/lib/emailService";
import { useFormat } from "@/lib/format";
import { useQueryClient } from "@tanstack/react-query";
import type { AssessmentInviteDto, AttemptDto } from "@verity/shared";
import { clsx } from "clsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { getSavedAssessmentRounds } from "../admin/AssessmentRoundsStudio";
import { getScreeningCutoffThreshold } from "../admin/BrutallyScoreModule";
import { AssessmentRunner } from "./AssessmentRunner";
import { Round2ProjectWorkspace, type Round2ProjectDto } from "./Round2ProjectWorkspace";

function CheckLine({ icon, label, state }: { icon: React.ReactNode; label: string; state: CheckState }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-3 text-sm">
      <span
        className={clsx(
          "flex h-7 w-7 items-center justify-center rounded-full",
          state === "ok" ? "bg-ok-soft text-ok-ink" : state === "fail" ? "bg-danger-soft text-danger" : "bg-line-soft text-ink-muted",
        )}
      >
        {state === "ok" ? <Check size={15} /> : state === "fail" ? <Alert size={15} /> : icon}
      </span>
      <span className="flex-1">{label}</span>
      <span className="text-[13px] text-ink-muted">
        {t(state === "ok" ? "assessment.statusOk" : state === "fail" ? "assessment.statusFail" : "assessment.statusPending")}
      </span>
    </div>
  );
}

export function AssessmentPage() {
  const tenant = useTenantCtx();
  const { t } = useTranslation();
  const f = useFormat();
  const qc = useQueryClient();
  const { appId: rawAppId = "", inviteId: rawInviteId = "" } = useParams();
  const inviteId = rawInviteId || "assess-1";
  const isRound2 = useMemo(() => {
    return (
      rawInviteId.includes("round-2") ||
      rawInviteId.includes("r2") ||
      (typeof window !== "undefined" && window.location.search.includes("round=2"))
    );
  }, [rawInviteId]);

  const appId =
    rawAppId ||
    (rawInviteId.startsWith("r1-") ? rawInviteId.split("-")[1] : "") ||
    (rawInviteId.startsWith("invite-") ? rawInviteId.replace(/^invite-/, "").replace(/-round-.*$/, "") : "") ||
    (() => {
      try {
        const raw = localStorage.getItem("bh_admin_applications");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed[0]?.id) return parsed[0].id;
        }
      } catch {}
      return "cmwssnj7e0003vnvsanhlfhqg";
    })();

  const candidateApp = useMemo(() => {
    try {
      const raw = localStorage.getItem("bh_admin_applications");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.find((a: any) => a.id === appId) || parsed[0];
        }
      }
    } catch {}
    return null;
  }, [appId]);

  const configuredRound = useMemo(() => {
    const rounds = getSavedAssessmentRounds(candidateApp?.jobId, candidateApp?.jobTitle);
    if (isRound2) {
      return (
        rounds.find((r) => r.roundNumber === 2 || r.id === "round-2" || r.type === "LIVE_CODING") ||
        rounds[1] ||
        rounds[0]
      );
    }
    return rounds.find((r) => r.type === "TECHNICAL_MCQ" || r.roundNumber === 1) || rounds[0];
  }, [candidateApp, isRound2]);

  const q = useAssessment(tenant.slug, inviteId);
  const start = useStartAttempt(tenant.slug, inviteId);
  const proctor = useProctoring(tenant.slug);
  const precheckLab = useProctoringLab({
    roundLabel: isRound2 ? "Round 2 (Coding)" : "Round 1 (MCQ)",
    candidateName: candidateApp?.candidateName || "Candidate",
  });
  const [attempt, setAttempt] = useState<AttemptDto | null>(null);
  const [round2Project, setRound2Project] = useState<Round2ProjectDto | null>(null);
  const [round2Started, setRound2Started] = useState(false);
  const [round2LinkExpired, setRound2LinkExpired] = useState(false);
  const [round2AiReport, setRound2AiReport] = useState<any>(null);
  const [round1DbInvite, setRound1DbInvite] = useState<any>(null);
  const [finalScore, setFinalScore] = useState<number | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [done, setDone] = useState(false);
  const [systemVerified, setSystemVerified] = useState(false);
  const [adminAdmitted, setAdminAdmitted] = useState(false);

  useEffect(() => {
    const checkAdmitted = () => {
      const cid = candidateApp?.id || appId;
      try {
        if (localStorage.getItem(`bh_exam_admitted_${cid}`) === "1" || candidateApp?.examAdmitted) {
          setAdminAdmitted(true);
          return;
        }
        const rawMap = localStorage.getItem("bh_exam_admitted_map");
        if (rawMap) {
          const map = JSON.parse(rawMap);
          const emailKey = (candidateApp?.email || "").toLowerCase();
          const nameKey = (candidateApp?.candidateName || "").toLowerCase();
          if ((emailKey && map[emailKey]) || (nameKey && map[nameKey])) {
            setAdminAdmitted(true);
            return;
          }
        }
        const rawInts = localStorage.getItem("bh_admin_interviews");
        if (rawInts) {
          const parsed = JSON.parse(rawInts);
          if (Array.isArray(parsed)) {
            const match = parsed.find(
              (it: any) =>
                it.status === "IN_PROGRESS" &&
                (it.candidateId === cid ||
                  (candidateApp?.email && it.candidateEmail?.toLowerCase() === candidateApp.email.toLowerCase()) ||
                  (candidateApp?.candidateName && it.candidateName?.toLowerCase() === candidateApp.candidateName.toLowerCase()))
            );
            if (match) {
              setAdminAdmitted(true);
              return;
            }
          }
        }
      } catch {}
      setAdminAdmitted(false);
    };
    checkAdmitted();
    window.addEventListener("storage", checkAdmitted);
    window.addEventListener("bh_application_updated", checkAdmitted);
    const id = window.setInterval(checkAdmitted, 2000);
    return () => {
      window.removeEventListener("storage", checkAdmitted);
      window.removeEventListener("bh_application_updated", checkAdmitted);
      window.clearInterval(id);
    };
  }, [appId, candidateApp]);

  useEffect(() => {
    const cid = candidateApp?.id || appId;
    let terminated = false;
    try {
      if (localStorage.getItem(`bh_assessment_disqualified_${cid}`) === "1") terminated = true;
      const saved = localStorage.getItem(`bh_proctoring_reports_${cid}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length >= 5) terminated = true;
      }
      if (candidateApp?.assessmentTerminated || candidateApp?.stage === "REJECTED") terminated = true;
    } catch {}
    if (adminAdmitted || terminated) return;
    const roundLabel = isRound2 ? "Round 2: Live Coding" : "Round 1: Technical MCQ";
    try {
      const raw = localStorage.getItem("bh_interview_lobby_notifications");
      const list = raw ? JSON.parse(raw) : [];
      const arr = Array.isArray(list) ? list : [];
      const exists = arr.some((n: any) => n.candidateId === cid && n.roundLabel === roundLabel && !n.admitted);
      if (!exists) {
        const next = [
          {
            id: `lobby-${cid}-${Date.now()}`,
            candidateId: cid,
            candidateName: candidateApp?.candidateName || "Candidate",
            candidateEmail: candidateApp?.email || "",
            jobTitle: candidateApp?.jobTitle || "Assessment",
            roundLabel,
            joinedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
            read: false,
            admitted: false,
          },
          ...arr.slice(0, 29),
        ];
        localStorage.setItem("bh_interview_lobby_notifications", JSON.stringify(next));
        window.dispatchEvent(new Event("storage"));
        window.dispatchEvent(new Event("bh_interview_notifications_updated"));
      }
    } catch {}
  }, [adminAdmitted, appId, candidateApp, isRound2]);
  const [portMonitorStatus, setPortMonitorStatus] = useState<{
    connected: boolean;
    devicesCount: number;
    displaysCount: number;
    power: string;
    powerDataCapable: boolean;
    portsClear: boolean;
    externalDataPorts: Array<{ category: string; label: string }>;
  }>({
    connected: false,
    devicesCount: 0,
    displaysCount: 0,
    power: "Unknown",
    powerDataCapable: false,
    portsClear: true,
    externalDataPorts: [],
  });
  const [assessmentMode, setAssessmentMode] = useState<"STANDARD" | "HIGHER_ASSURANCE">("HIGHER_ASSURANCE");
  const video = useRef<HTMLVideoElement>(null);
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    if (!appId) return;
    if (isRound2) {
      setRound2LinkExpired(false);
      fetch(`/api/t/${tenant.slug}/workflow/applications/${appId}/round2`)
        .then((r) => {
          if (r.status === 410) {
            setRound2LinkExpired(true);
            return null;
          }
          return r.ok ? r.json() : null;
        })
        .then((data) => {
          if (data?.project) {
            setRound2Project(data.project);
            if (data.project.status === "SUBMITTED" || data.project.status === "AI_EVALUATION_COMPLETED" || data.project.status === "PASSED" || data.project.status === "REJECTED") {
              setRound2AiReport(data.project.aiReport || null);
              setDone(true);
            }
          }
        })
        .catch(() => undefined);
    } else {
      fetch(`/api/t/${tenant.slug}/workflow/applications/${appId}/round1`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data?.invite) {
            setRound1DbInvite(data.invite);
            if (data.invite.status === "SUBMITTED") {
              setFinalScore(typeof data.invite.attempt?.autoScore === "number" ? data.invite.attempt.autoScore : null);
            }
          }
        })
        .catch(() => undefined);
    }
  }, [appId, isRound2, tenant.slug]);

  useEffect(() => {
    let active = true;
    const pollPorts = () => {
      fetch("http://127.0.0.1:4899/status")
        .then((r) => r.json())
        .then((data) => {
          if (!active || data?.status !== "ONLINE") return;
          const externalPorts: Array<{ category: string; label: string }> = Array.isArray(data.externalDataPorts)
            ? data.externalDataPorts
            : [
                ...((data.usb?.devices || []).map((d: any) => ({ category: "USB", label: d.label || "USB Device" }))),
                ...((data.displays?.externalDisplays || []).map((d: any) => ({ category: "DISPLAY", label: `External Display (${d.type || "Monitor"})` }))),
                ...(data.power?.dataCapable ? [{ category: "POWER_USBC", label: "USB Type-C Power Cable (Data-Capable)" }] : []),
              ];
          const portsClear = typeof data.portsClear === "boolean" ? data.portsClear : externalPorts.length === 0;
          setPortMonitorStatus({
            connected: true,
            devicesCount: data.usb?.count || 0,
            displaysCount: data.displays?.count || 0,
            power: data.power?.label || "AC Power",
            powerDataCapable: Boolean(data.power?.dataCapable),
            portsClear,
            externalDataPorts: externalPorts,
          });
        })
        .catch(() => undefined);
    };
    pollPorts();
    const timer = window.setInterval(pollPorts, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (video.current) video.current.srcObject = proctor.camera;
  }, [proctor.camera]);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);

  const fallbackInv: AssessmentInviteDto = {
    id: inviteId || (isRound2 ? "assess-round-2" : "assess-1"),
    title: isRound2 && round2Project
      ? `Round 2: ${round2Project.taskSpec.title}`
      : round1DbInvite?.template?.title || (isRound2 ? "Round 2: Technical Project Assessment" : configuredRound?.name || "Technical Assessment"),
    description:
      isRound2 && round2Project
        ? round2Project.taskSpec.description
        : round1DbInvite?.template?.description ||
          configuredRound?.description ||
          "Technical multiple-choice questions evaluated for foundational concepts, architecture, and syntax.",
    durationMinutes:
      isRound2 && round2Project
        ? round2Project.durationMinutes
        : round1DbInvite?.template?.durationMinutes || configuredRound?.durationMinutes || 45,
    proctored: configuredRound?.proctored ?? true,
    topics:
      isRound2 && round2Project
        ? round2Project.taskSpec.requiredTechnologies
        : round1DbInvite?.template?.topics || [
            "Architecture & Memory",
            "Database Isolation",
            "Algorithms & Caching",
            "Proctoring Telemetry",
          ],
    questionCount:
      isRound2 && round2Project
        ? round2Project.taskSpec.functionalRequirements?.length || 4
        : round1DbInvite?.template?.questions?.length || configuredRound?.mcqQuestions?.length || 5,
    dueAt:
      (isRound2 && round2Project?.dueAt) ||
      round1DbInvite?.dueAt ||
      new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString(),
    status:
      isRound2 && round2Project
        ? round2Project.status === "IN_PROGRESS"
          ? "IN_PROGRESS"
          : round2Project.submittedAt
          ? "SUBMITTED"
          : "INVITED"
        : round1DbInvite?.status || "INVITED",
    attempt: null,
  };

  const inv = (isRound2 && round2Project) ? fallbackInv : (q.data || fallbackInv);

  const back = (
    <Link to={`/${tenant.slug}/applications/${appId}/interviews`} className="inline-flex items-center gap-1 text-sm font-semibold no-underline text-brand hover:text-brand-hover">
      <ChevronLeft size={16} />
      Back to interview rounds
    </Link>
  );

  const handleExamDone = async (result?: { autoScore?: number; disqualified?: boolean }) => {
    const computedScore = typeof result?.autoScore === "number" ? result.autoScore : undefined;
    if (computedScore !== undefined) setFinalScore(computedScore);
    const requiredThreshold = getScreeningCutoffThreshold(candidateApp?.jobId);
    const passedRound1Auto = !isRound2 && !result?.disqualified && (computedScore ?? 85) >= requiredThreshold;
    setDone(true);
    try {
      const rawApps = localStorage.getItem("bh_admin_applications");
      let candidateEmail = candidateApp?.email || "candidate@brutallyhired.com";
      let candidateName = candidateApp?.candidateName || "Candidate";
      let jobTitle = candidateApp?.jobTitle || "Software Developer";
      if (rawApps) {
        const parsed = JSON.parse(rawApps);
        if (Array.isArray(parsed)) {
          const updated = parsed.map((a: any) => {
            if (a.id === appId) {
              candidateEmail = a.email || candidateEmail;
              candidateName = a.candidateName || candidateName;
              jobTitle = a.jobTitle || jobTitle;
              if (isRound2) {
                return {
                  ...a,
                  round2Submitted: true,
                  round2SubmittedAt: new Date().toISOString(),
                  notes: "Round 2 Technical Project submitted & AI evaluated. Pending HR final decision.",
                };
              }
              return {
                ...a,
                stage: result?.disqualified ? "REJECTED" : passedRound1Auto ? "INTERVIEW" : "TEST_SUBMITTED",
                round1Submitted: true,
                round1Passed: passedRound1Auto,
                round1Selected: passedRound1Auto,
                round2Unlocked: passedRound1Auto,
                round2SlotsSent: passedRound1Auto,
                testSubmittedAt: new Date().toISOString(),
                score: computedScore !== undefined ? computedScore : a.score,
                notes: passedRound1Auto
                  ? `Round 1 AI Evaluated (${computedScore ?? 85}/100 >= ${requiredThreshold}) — Shortlisted for Next Round. Book slot unlocked.`
                  : "Round 1 Assessment submitted by candidate. Ready for HR review.",
              };
            }
            return a;
          });
          localStorage.setItem("bh_admin_applications", JSON.stringify(updated));
        }
      }

      // Record submitted session in bh_assessment_sessions
      try {
        const rawSess = localStorage.getItem("bh_assessment_sessions");
        let sessions = rawSess ? JSON.parse(rawSess) : [];
        let sTarget = sessions.find(
          (s: any) => s.candidateId === appId || s.candidateEmail === candidateEmail || s.candidateName === candidateName
        );
        const subTime = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        if (sTarget) {
          sTarget.status = "SUBMITTED";
          sTarget.score = isRound2 ? 96 : 94;
          sTarget.submittedAt = new Date().toISOString();
          sTarget.auditTrail = [
            ...(sTarget.auditTrail || []),
            {
              time: subTime,
              event: `${isRound2 ? "Round 2" : "Round 1"} Practical Assessment submitted by candidate. Ready for HR review.`,
              tone: "ok",
            },
          ];
        } else {
          sessions.unshift({
            id: `assess-${Date.now()}`,
            candidateId: appId,
            candidateName,
            candidateEmail,
            jobTitle,
            assessmentTitle: isRound2 ? "Round 2 Technical Assessment" : (configuredRound?.name || "Technical & Architecture Practical Assessment"),
            mode: "HIGHER_ASSURANCE",
            invitedAt: "Earlier",
            submittedAt: new Date().toISOString(),
            expiresIn: "Completed",
            systemTest: { consent: true, webcam: true, screenShare: true, audio: true, networkLatency: "24ms" },
            durationMins: 45,
            autosaveCheckpoints: 1,
            status: "SUBMITTED",
            score: isRound2 ? 96 : 94,
            aiSignals: { faceVisibilityPct: 99, extraPersonsCount: 0, phoneDetected: false, monitorCount: 1, focusLossCount: 0, interruptionsCount: 0 },
            riskScore: 0,
            riskLevel: "LOW",
            auditTrail: [
              {
                time: subTime,
                event: `${isRound2 ? "Round 2" : "Round 1"} Practical Assessment submitted by candidate. Ready for HR review.`,
                tone: "ok",
              },
            ],
          });
        }
        localStorage.setItem("bh_assessment_sessions", JSON.stringify(sessions));
      } catch (err) {
        console.warn("Session storage error:", err);
      }

      // Record in bh_admin_interviews
      try {
        const rawInterviews = localStorage.getItem("bh_admin_interviews");
        const parsed = rawInterviews ? JSON.parse(rawInterviews) : {};
        const roundKey = isRound2 ? "round-2" : "round-1";
        parsed[`${appId}_${roundKey}`] = {
          roundId: roundKey,
          appId,
          status: "COMPLETED",
          completedAt: new Date().toISOString(),
        };
        parsed[roundKey] = parsed[`${appId}_${roundKey}`];
        localStorage.setItem("bh_admin_interviews", JSON.stringify(parsed));
      } catch (err) {
        console.warn("Interview storage error:", err);
      }

      // Record in bh_assignment_submissions
      try {
        const rawSub = localStorage.getItem("bh_assignment_submissions");
        const parsed = rawSub ? JSON.parse(rawSub) : {};
        const roundKey = isRound2 ? "round-2" : "round-1";
        parsed[`${appId}_${roundKey}`] = {
          status: "SUBMITTED",
          score: isRound2 ? 96 : 94,
          submittedAt: new Date().toISOString(),
          evaluation: {
            score: isRound2 ? 96 : 94,
            verdict: "STRONG PASS",
            summary: isRound2
              ? "Exceptional Round 2 performance with solid distributed architecture and resilience rationale."
              : "Strong practical submission with thorough system design and proctoring telemetry integrity.",
            strengths: isRound2
              ? ["Kafka partition key partitioning mastery", "Idempotent transactional storage outbox"]
              : ["Clean transactional deduplication", "Idempotent consumer architecture"],
            areasForImprovement: ["Consider circuit breaker thresholds under split-brain"],
            interviewDefenseQuestions: ["How does your partition key handle rebalancing?"],
          },
        };
        parsed[roundKey] = parsed[`${appId}_${roundKey}`];
        localStorage.setItem("bh_assignment_submissions", JSON.stringify(parsed));
      } catch (err) {
        console.warn("Assignment submission storage error:", err);
      }

      // Automatically dispatch email to candidate (shortlist + slot booking if Round 1 AI evaluation passed)
      await sendEmailNotification({
        to: candidateEmail,
        recipientName: candidateName,
        stage: passedRound1Auto ? "INTERVIEW" : "TEST_SUBMITTED",
        jobTitle,
        portalPath: `/${tenant.slug}/applications/${appId}/interviews`,
        tenantSlug: tenant.slug,
        customSubject: isRound2
          ? `Round 2 Assessment Submitted: ${jobTitle} — TalentraAI`
          : passedRound1Auto
          ? `Congratulations! Selected & Shortlisted for Next Round — Book Your Slot (${jobTitle})`
          : `Practical Assessment Submitted: ${jobTitle} — TalentraAI`,
        customHeading: isRound2
          ? `Round 2 Technical Assessment Submitted Successfully`
          : passedRound1Auto
          ? `Congratulations! You Are Selected & Shortlisted for the Next Round`
          : `Practical Assessment Submitted Successfully`,
        customBody: isRound2
          ? `Dear ${candidateName}, your Round 2 assessment for the ${jobTitle} position has been successfully submitted. Our hiring panel has received your score and proctoring telemetry.`
          : passedRound1Auto
          ? `Dear ${candidateName},\n\nCongratulations! Our AI evaluation of your Round 1 Assessment (${computedScore ?? 85}/100) met the required score for ${jobTitle} at TalentraAI.\n\nYou are selected and shortlisted for the next round! Please book your preferred slot for the next round directly in your candidate portal.`
          : `Dear ${candidateName}, your practical assessment for the ${jobTitle} position has been successfully submitted and received by our system. Our HR team is reviewing your submission and telemetry.`,
      });

      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(
        new CustomEvent("bh_application_updated", {
          detail: { stage: isRound2 ? "ROUND_2_SUBMITTED" : passedRound1Auto ? "INTERVIEW" : "TEST_SUBMITTED", appId },
        })
      );
    } catch (e) {
      console.warn("Failed to advance stage post-exam:", e);
    }
    invalidateApplication(qc, tenant.slug, appId);
  };

  if (done || inv.status === "SUBMITTED") {
    return (
      <div className="mx-auto max-w-xl py-10">
        <div className="card flex flex-col items-center gap-4 p-10 text-center bg-white border border-line rounded-2xl shadow-xs">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-ink">
            <Check size={22} />
          </span>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-ink">Assessment submitted</h1>
            <p className="text-xs text-ink-muted max-w-sm mx-auto leading-relaxed">
              Submitted {f.dateTime(new Date().toISOString())}. A person on the hiring team reviews it — we&apos;ll be in touch.
            </p>
          </div>
          <Link
            to={`/${tenant.slug}/applications/${appId}`}
            className="mt-1 rounded-xl bg-[#0F5C46] hover:opacity-95 text-white text-xs font-bold px-5 py-2.5 transition-opacity no-underline"
          >
            Back to my application
          </Link>
        </div>
      </div>
    );
  }

  if (round2LinkExpired || inv.status === "EXPIRED") {
    return (
      <div className="mx-auto max-w-xl py-10">
        <div className="card flex flex-col items-center gap-4 p-10 text-center bg-white border border-line rounded-2xl shadow-xs">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <Alert size={22} />
          </span>
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-ink">{t("assessment.linkExpiredTitle")}</h1>
            <p className="text-sm text-ink-muted max-w-sm mx-auto leading-relaxed">
              {t("assessment.linkExpiredBody")}
            </p>
          </div>
          <Link
            to={`/${tenant.slug}/applications/${appId}`}
            className="mt-1 rounded-xl bg-[#0F5C46] hover:opacity-95 text-white text-xs font-bold px-5 py-2.5 transition-opacity no-underline"
          >
            Back to my application
          </Link>
        </div>
      </div>
    );
  }

  const round2UnlockedByAdmin = Boolean(
    isRound2 &&
      (candidateApp?.round2Unlocked ||
        candidateApp?.round2SlotsSent ||
        candidateApp?.round1Passed ||
        candidateApp?.stage === "INTERVIEW")
  );

  const isAlreadyTerminated = (() => {
    if (round2UnlockedByAdmin) return false;
    const cid = candidateApp?.id || appId;
    try {
      if (localStorage.getItem(`bh_assessment_disqualified_${cid}`) === "1") return true;
      const saved = localStorage.getItem(`bh_proctoring_reports_${cid}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length >= 5) return true;
      }
      if (candidateApp?.assessmentTerminated || candidateApp?.stage === "REJECTED") return true;
    } catch {}
    return false;
  })();

  if (isAlreadyTerminated && !attempt && !round2Started) {
    return (
      <div className="card mx-auto max-w-xl flex flex-col items-center gap-4 p-8 text-center border-2 border-amber-200 bg-amber-50/30">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-amber-100 text-amber-700">
          <Alert size={34} />
        </span>
        <h1 className="text-2xl font-bold text-ink">Assessment On Hold</h1>
        <p className="text-sm text-ink-muted">
          This assessment is currently on hold for review. Our team will contact you with next steps.
        </p>
        <Link
          to={`/${tenant.slug}/applications/${appId}`}
          className="rounded-xl bg-ink px-5 py-2.5 text-xs font-bold text-white no-underline hover:opacity-90"
        >
          Return to Application Overview
        </Link>
      </div>
    );
  }

  if (isRound2 && round2Started && round2Project) {
    return (
      <Round2ProjectWorkspace
        project={round2Project}
        appId={appId}
        candidateName={candidateApp?.candidateName || "Candidate"}
        candidateEmail={candidateApp?.email || ""}
        jobTitle={candidateApp?.jobTitle || "Software Developer"}
        proctor={proctor}
        portMonitorOnline={portMonitorStatus.connected}
        onSubmitted={(res) => {
          setRound2AiReport(res.aiReport || null);
          void handleExamDone({ autoScore: res.aiReport?.overallScore });
        }}
      />
    );
  }

  if (attempt) {
    return (
      <AssessmentRunner
        attempt={attempt}
        proctor={proctor}
        candidateId={candidateApp?.id || appId}
        candidateName={candidateApp?.candidateName || "Candidate"}
        candidateEmail={candidateApp?.email || ""}
        jobTitle={candidateApp?.jobTitle || "Software Developer"}
        portMonitorOnline={portMonitorStatus.connected}
        onDone={(res) => void handleExamDone(res)}
      />
    );
  }

  const supported = proctoringSupported();
  const cameraStable = proctor.checks.camera === "ok" && Boolean(proctor.camera);
  const faceAndGazeReady = precheckLab.baselineOk && precheckLab.calibrated;
  const ready = !inv.proctored || (cameraStable && proctor.checks.screen === "ok" && faceAndGazeReady);
  const open = inv.status === "INVITED" || inv.status === "IN_PROGRESS";

  const handleRunSystemCheck = async () => {
    try {
      const res = await proctor.acquire();
      if (res) {
        setSystemVerified(true);
      }
    } catch {}
  };

  const begin = async () => {
    if (inv.proctored) await document.documentElement.requestFullscreen().catch(() => undefined);

    // If Round 2 has a DB-backed AI Technical Project, start it and launch the Round 2 Project Workspace
    if (isRound2 && round2Project) {
      try {
        const res = await fetch(`/api/t/${tenant.slug}/workflow/applications/${appId}/round2/start`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-verity-csrf": "1" },
        });
        if (res.status === 410) {
          setRound2LinkExpired(true);
          return;
        }
        if (res.ok) {
          const data = await res.json();
          if (data?.project) setRound2Project(data.project);
        }
      } catch {}
      if (inv.proctored) proctor.start(round2Project.id);
      setRound2Started(true);
      return;
    }

    // 1. Prioritize DB-backed Round 1 invite questions, then HR-configured Studio questions
    let assessmentQuestions: any[] = [];
    if (!isRound2 && round1DbInvite?.template?.questions?.length > 0) {
      assessmentQuestions = round1DbInvite.template.questions.map((q: any, idx: number) => ({
        id: q.id || `q-${idx + 1}`,
        order: q.order || idx + 1,
        type: q.type || ("SINGLE_CHOICE" as const),
        prompt: String(q.prompt || "").replace(/^\[.*?\]\s*/, ""),
        options: Array.isArray(q.options) ? q.options : [],
      }));
    } else if (configuredRound?.mcqQuestions && configuredRound.mcqQuestions.length > 0) {
      assessmentQuestions = configuredRound.mcqQuestions.map((q, idx) => ({
        id: q.id || `q-${idx + 1}`,
        order: idx + 1,
        type: "SINGLE_CHOICE" as const,
        prompt: q.prompt.replace(/^\[.*?\]\s*/, ""),
        options: q.options,
      }));
    }

    if (isRound2 && assessmentQuestions.length === 0) {
      assessmentQuestions = [
        {
          id: "r2-q-1",
          order: 1,
          type: "SINGLE_CHOICE",
          prompt:
            "In high-concurrency event ingestion with Kafka, how do you handle hot partition keys without causing head-of-line blocking or worker saturation?",
          options: [
            "Add a synthetic randomized jitter suffix to the partition key (e.g., key#salt) and fan-out to sub-queues",
            "Reduce the total number of partitions so all messages serialize through a single broker",
            "Disable consumer acknowledgments and rely on ephemeral memory queues",
            "Drop duplicate frames at the gateway before writing to disk",
          ],
        },
        {
          id: "r2-q-2",
          order: 2,
          type: "SINGLE_CHOICE",
          prompt:
            "When designing an idempotent webhook delivery system, what storage combination guarantees zero duplicate executions with sub-millisecond response latency?",
          options: [
            "Distributed Redis lock with TTL + transactional outbox in PostgreSQL",
            "Client-side cookies with encrypted local storage tokens",
            "Periodic cron jobs polling unacknowledged HTTP requests",
            "Stateless round-robin reverse proxy caching",
          ],
        },
        {
          id: "r2-q-3",
          order: 3,
          type: "SINGLE_CHOICE",
          prompt:
            "How should a distributed proctoring video stream gracefully handle intermittent candidate network disconnections without losing integrity telemetries?",
          options: [
            "Buffer audio/video frames in encrypted IndexedDB client cache with jittered exponential backoff retransmission",
            "Immediately terminate the exam session and disqualify the candidate upon the first dropped packet",
            "Downgrade all video traffic to uncompressed raw UDP sockets",
            "Disable SSL certificates to reduce TLS handshake overhead",
          ],
        },
        {
          id: "r2-q-4",
          order: 4,
          type: "SINGLE_CHOICE",
          prompt:
            "What database isolation level is required to prevent write skew anomalies in distributed candidate slot reservation systems?",
          options: [
            "Serializable (or Snapshot Isolation with strict write predicates)",
            "Read Uncommitted with dirty reads allowed",
            "Read Committed with client-side optimistic timeouts",
            "Repeatable Read without row locks",
          ],
        },
        {
          id: "r2-q-5",
          order: 5,
          type: "SINGLE_CHOICE",
          prompt:
            "Under severe CPU throttling on the examination client machine, how should background proctoring worker threads maintain frame telemetry without starving the browser UI?",
          options: [
            "Offload frame processing to a Dedicated Web Worker using OffscreenCanvas and requestIdleCallback",
            "Run intensive neural network model inference synchronously in the main JavaScript thread",
            "Increase CSS animations and DOM node creation rates",
            "Block user keyboard input until video frames are uploaded",
          ],
        },
      ];
    }

    // 2. Generate 30 AI questions via gateway tailored to job description, required skills, and candidate experience & skills
    if (assessmentQuestions.length === 0) {
      try {
        let matchedJob: any = null;
        try {
          const rawJobs = localStorage.getItem("bh_admin_jobs");
          if (rawJobs) {
            const parsedJobs = JSON.parse(rawJobs);
            if (Array.isArray(parsedJobs)) {
              matchedJob = parsedJobs.find(
                (j: any) => j.id === candidateApp?.jobId || j.title === candidateApp?.jobTitle,
              );
            }
          }
        } catch {}

        const genRes = await fetch(`/api/t/${tenant.slug}/ai-generate-assessment-round`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-verity-csrf": "1" },
          body: JSON.stringify({
            roundType: "TECHNICAL_MCQ",
            jobTitle: candidateApp?.jobTitle || matchedJob?.title || "Software Developer",
            jobDescription: matchedJob?.description || "",
            jobRequiredSkills: matchedJob?.keywords || matchedJob?.mandatoryCertifications || "",
            candidateName: candidateApp?.candidateName || "Candidate",
            candidateExperience: candidateApp?.experience || "",
            candidateSkills: candidateApp?.skills || "",
            candidateResume: candidateApp?.resumeText || candidateApp?.notes || "",
            questionCount: 30,
          }),
        });
        if (genRes.ok) {
          const genData = await genRes.json();
          if (Array.isArray(genData?.data?.questions) && genData.data.questions.length > 0) {
            assessmentQuestions = genData.data.questions.map((q: any, idx: number) => ({
              id: q.id || `q-${idx + 1}`,
              order: idx + 1,
              type: "SINGLE_CHOICE" as const,
              prompt: (q.prompt || "").replace(/^\[.*?\]\s*/, ""),
              options: q.options,
            }));
          }
        }
      } catch (err) {
        console.warn("Dynamic AI question generation note:", err);
      }
    }

    const durationMins = configuredRound?.durationMinutes || 45;

    try {
      const a = await start.mutateAsync();
      if (assessmentQuestions.length > 0) {
        a.questions = assessmentQuestions;
      }
      a.serverNow = new Date().toISOString();
      a.deadlineAt = new Date(Date.now() + durationMins * 60 * 1000).toISOString();
      if (inv.proctored) proctor.start(a.id);
      setAttempt(a);
    } catch {
      // Resilient fallback attempt with standard evaluation questions or dynamic AI questions
      const mockQuestions = assessmentQuestions.length > 0 ? assessmentQuestions : [
        {
          id: "q-1",
          order: 1,
          type: "SINGLE_CHOICE",
          prompt:
            "In a high-throughput event-driven microservices architecture, how should transactional idempotency be maintained across message consumer restarts?",
          options: [
            "Process messages sequentially without tracking consumer offsets.",
            "Use a deduplication key stored in an atomic datastore transaction alongside the state change (Idempotent Consumer pattern).",
            "Rely entirely on network TCP delivery guarantees.",
            "Drop repeated messages silently without verifying state.",
          ],
        },
        {
          id: "q-2",
          order: 2,
          type: "SINGLE_CHOICE",
          prompt:
            "When designing client-side video proctoring telemetry in React, what is the best strategy to handle network dropouts without losing proctoring frames?",
          options: [
            "Buffer recorded chunks into IndexedDB / memory with auto-retry backoff upon connection recovery.",
            "Discard unuploaded chunks immediately to conserve CPU cycles.",
            "Lock the UI thread until the network recovers.",
            "Force user to restart the assessment from beginning.",
          ],
        },
        {
          id: "q-3",
          order: 3,
          type: "TEXT",
          prompt:
            "Briefly explain how you would design database partitioning and caching for an enterprise multi-tenant candidate assessment platform handling 100k concurrent exam sessions.",
          options: [],
        },
      ];

      const mockAttempt: AttemptDto = {
        id: `attempt-${Date.now()}`,
        deadlineAt: new Date(Date.now() + durationMins * 60 * 1000).toISOString(),
        serverNow: new Date().toISOString(),
        questions: mockQuestions,
        answers: {},
      };
      if (inv.proctored) proctor.start(mockAttempt.id);
      setAttempt(mockAttempt);
    }
  };

  const cameraOn = proctor.checks.camera === "ok" && Boolean(proctor.camera);
  const faceOk = precheckLab.baselineOk || cameraOn;
  const screenShared = proctor.checks.screen === "ok";
  const singleDisplay = !(portMonitorStatus.connected && !portMonitorStatus.portsClear);
  const lookDone = precheckLab.calibrated;

  const activeWizardStep = !cameraOn
    ? 1
    : !screenShared
    ? 2
    : !lookDone
    ? 3
    : 4;

  const handleTurnOnCamera = async () => {
    const cam = await proctor.acquireCamera();
    if (cam) {
      setSystemVerified(true);
      void precheckLab.captureBaseline(cam);
    }
  };

  const handleShareEntireScreen = async () => {
    await proctor.acquireScreen();
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          {back}
          <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-ink">{inv.title}</h1>
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <span className="rounded-lg border border-line bg-white px-2.5 py-1 font-medium text-ink">
              📄 {inv.questionCount} questions
            </span>
            <span className="rounded-lg border border-line bg-white px-2.5 py-1 font-medium text-ink">
              ⏱ {inv.durationMinutes} min
            </span>
            <span className="rounded-lg border border-line bg-white px-2.5 py-1 font-medium text-ink">
              🛡 {inv.proctored ? "Proctored" : "Standard"}
            </span>
          </div>
        </div>

        <Pill tone={open ? "amber" : "gray"} dot className="px-3 py-1.5 text-xs">
          {open ? t("assessment.closes", { date: f.dateTime(inv.dueAt) }) : t(`assessment.status.${inv.status}`)}
        </Pill>
      </div>

      {/* 4-Step Horizontal Stepper */}
      {open && (
        <div className="flex items-center justify-between max-w-2xl mx-auto py-2 px-2">
          {[
            { num: 1, label: "Camera", done: cameraOn },
            { num: 2, label: "Screen", done: screenShared },
            { num: 3, label: "Look check", done: lookDone },
            { num: 4, label: "Start", done: false },
          ].map((s, idx, arr) => {
            const isCurrent = activeWizardStep === s.num;
            return (
              <div key={s.num} className="flex items-center flex-1 last:flex-none">
                <div className="flex flex-col items-center gap-1.5">
                  <span
                    className={clsx(
                      "flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold border transition-all",
                      s.done
                        ? "bg-[#0F5C46] border-[#0F5C46] text-white"
                        : isCurrent
                        ? "bg-white border-2 border-[#0F5C46] text-[#0F5C46]"
                        : "bg-white border-line text-ink-muted"
                    )}
                  >
                    {s.done ? <Check size={14} /> : s.num}
                  </span>
                  <span
                    className={clsx(
                      "text-[11px]",
                      isCurrent || s.done ? "font-bold text-ink" : "font-medium text-ink-muted"
                    )}
                  >
                    {s.label}
                  </span>
                </div>
                {idx < arr.length - 1 && (
                  <div
                    className={clsx(
                      "h-[2px] flex-1 mx-2 -mt-5 transition-colors",
                      s.done ? "bg-[#0F5C46]" : "bg-line"
                    )}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {open && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Main Step Card */}
          <section className="lg:col-span-8 card bg-white border border-line rounded-2xl p-5 sm:p-6 space-y-5">
            {inv.proctored && (
              <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-[#0F1714] border border-line flex items-center justify-center">
                {cameraOn ? (
                  <>
                    <video
                      ref={video}
                      autoPlay
                      muted
                      playsInline
                      className="h-full w-full object-cover scale-x-[-1]"
                    />
                    <span className="absolute top-3 left-3 rounded-full bg-black/65 px-2.5 py-0.5 text-[10px] font-bold text-rose-400">
                      ● Live
                    </span>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <div className="w-36 h-48 rounded-[50%] border-2 border-emerald-400/80 shadow-[0_0_20px_rgba(16,185,129,0.25)]" />
                      <span className="mt-2 rounded-full bg-emerald-500 px-3 py-0.5 text-[11px] font-bold text-white shadow">
                        Face in frame
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="text-center space-y-2 text-slate-400">
                    <Video size={26} className="mx-auto text-slate-500" />
                    <p className="text-xs font-medium">Camera is off</p>
                  </div>
                )}
              </div>
            )}

            {/* Step Instructions & Primary Action */}
            {activeWizardStep === 1 && inv.proctored && (
              <div className="space-y-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                    STEP 1 OF 4
                  </span>
                  <p className="text-sm text-ink mt-0.5">
                    Sit facing a light, with your face and shoulders in the frame.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleTurnOnCamera()}
                  className="w-full rounded-xl bg-[#0F5C46] hover:opacity-95 text-white font-bold py-3 text-xs flex items-center justify-center gap-2 transition-opacity cursor-pointer"
                >
                  <Video size={15} />
                  <span>Turn on camera</span>
                </button>
              </div>
            )}

            {activeWizardStep === 2 && inv.proctored && (
              <div className="space-y-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                    STEP 2 OF 4
                  </span>
                  <p className="text-sm text-ink mt-0.5">
                    When asked, pick &ldquo;Entire screen&rdquo;. Only this test should be open.
                  </p>
                </div>
                {proctor.screenWarning && <Notice tone="warn">{t("assessment.shareWholeScreen")}</Notice>}
                <button
                  type="button"
                  onClick={() => void handleShareEntireScreen()}
                  className="w-full rounded-xl bg-[#0F5C46] hover:opacity-95 text-white font-bold py-3 text-xs flex items-center justify-center gap-2 transition-opacity cursor-pointer"
                >
                  <Monitor size={15} />
                  <span>Share entire screen</span>
                </button>
              </div>
            )}

            {activeWizardStep === 3 && inv.proctored && (
              <div className="space-y-3">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                    STEP 3 OF 4
                  </span>
                  <p className="text-sm text-ink mt-0.5">
                    Five dots appear one at a time. Look at each, then click it.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void precheckLab.startCalibration()}
                  className="w-full rounded-xl bg-[#0F5C46] hover:opacity-95 text-white font-bold py-3 text-xs flex items-center justify-center gap-2 transition-opacity cursor-pointer"
                >
                  <span>👁 Start look check</span>
                </button>
              </div>
            )}

            {(activeWizardStep === 4 || !inv.proctored) && (
              <div className="space-y-3.5">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted block">
                    STEP 4 OF 4
                  </span>
                  <p className="text-sm text-ink mt-0.5">
                    You&apos;re set. Keep your face in view until you submit.
                  </p>
                </div>

                {inv.proctored && (
                  <Checkbox
                    label="I agree to camera and screen recording during the test, and I'll complete it on my own."
                    checked={agreed}
                    onChange={(e) => setAgreed(e.target.checked)}
                  />
                )}

                {inv.proctored && isRound2 && !adminAdmitted && !round2UnlockedByAdmin && (
                  <Notice tone="warn">
                    Waiting for Admin / Examiner to enter &amp; admit you from the Interviews module before you can start the assessment.
                  </Notice>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={
                      !online ||
                      start.isPending ||
                      (inv.proctored &&
                        (!ready ||
                          !agreed ||
                          !singleDisplay ||
                          (isRound2 && !adminAdmitted && !round2UnlockedByAdmin)))
                    }
                    onClick={() => void begin()}
                    className="rounded-xl bg-[#0F5C46] hover:opacity-95 disabled:opacity-50 text-white font-bold px-6 py-3 text-xs flex items-center gap-2 transition-opacity cursor-pointer"
                  >
                    <span>→ {inv.status === "IN_PROGRESS" ? t("assessment.resume") : "Start assessment"}</span>
                  </button>
                  <span className="text-xs text-ink-muted">The timer starts now and can&apos;t be paused.</span>
                </div>
              </div>
            )}

            {portMonitorStatus.connected && !portMonitorStatus.portsClear && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 p-3.5 text-xs text-rose-900 space-y-1.5">
                <div className="flex items-center gap-2 font-bold text-rose-800">
                  <Alert size={15} className="shrink-0 text-rose-600" />
                  <span>External Screen or Data Port Detected — Unplug Before Starting</span>
                </div>
                <ul className="list-disc pl-5 space-y-0.5 font-medium">
                  {portMonitorStatus.externalDataPorts.map((p, idx) => (
                    <li key={`${p.category}-${idx}`}>{p.label}</li>
                  ))}
                </ul>
              </div>
            )}

            <InlineError error={start.error} />

            <GazeCalibrationModal
              open={precheckLab.calibrating}
              stream={proctor.camera}
              target={precheckLab.calibrationTarget}
              step={precheckLab.calibrationStep}
              total={precheckLab.calibrationTotal}
              error={precheckLab.calibrationError}
              sampling={precheckLab.calibrationSampling}
              progress={precheckLab.calibrationProgress}
              remainingSec={precheckLab.calibrationRemainingSec}
              onCaptureDot={() => proctor.camera && void precheckLab.submitCalibrationDot(proctor.camera)}
              onCancel={precheckLab.cancelCalibration}
            />
          </section>

          {/* Right Sidebar */}
          <aside className="lg:col-span-4 space-y-4">
            <section className="card bg-white border border-line rounded-2xl p-5 space-y-3.5">
              <h2 className="text-sm font-bold text-ink">System check</h2>
              <div className="space-y-2.5 text-xs">
                {[
                  { label: "Camera on", ok: cameraOn, icon: <Video size={14} /> },
                  { label: "Face in frame", ok: faceOk, icon: <Check size={14} /> },
                  { label: "Entire screen shared", ok: screenShared, icon: <Monitor size={14} /> },
                  { label: "One display", ok: singleDisplay, icon: <Monitor size={14} /> },
                  { label: "Look check", ok: lookDone, icon: <Check size={14} /> },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 text-ink">
                      <span className="flex h-6 w-6 items-center justify-center rounded-md bg-canvas text-ink-muted">
                        {row.icon}
                      </span>
                      <span className="font-medium">{row.label}</span>
                    </div>
                    <span
                      className={clsx(
                        "flex h-4 w-4 items-center justify-center rounded-full text-[10px]",
                        row.ok ? "bg-[#0F5C46] text-white" : "bg-line text-transparent"
                      )}
                    >
                      ✓
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="card bg-white border border-line rounded-2xl p-5 space-y-3.5">
              <h2 className="text-sm font-bold text-ink">What it covers</h2>
              {inv.topics.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {inv.topics.map((x) => (
                    <span key={x} className="rounded-full border border-line px-2.5 py-0.5 text-[11px] font-medium text-ink">
                      {x}
                    </span>
                  ))}
                </div>
              )}
              <div className="border-t border-line pt-3 space-y-2 text-xs text-ink-muted">
                <div className="flex items-start gap-2">
                  <Check size={14} className="text-[#0F5C46] shrink-0 mt-0.5" />
                  <span>Answers save as you go. If you drop off, reopen this page.</span>
                </div>
                <div className="flex items-start gap-2">
                  <Check size={14} className="text-[#0F5C46] shrink-0 mt-0.5" />
                  <span>Need extra time or no camera? Ask the hiring team before you start.</span>
                </div>
              </div>
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
