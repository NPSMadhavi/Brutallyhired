import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { clsx } from "clsx";
import { useTenantCtx } from "@/components/layout/TenantContext";
import { Button } from "@/components/ui/Button";
import { Alert, File, Shield, Sparkle } from "@/components/ui/icons";
import type { useProctoring } from "@/hooks/useProctoring";
import { useProctoringLab } from "@/hooks/useProctoringLab";
import { GazeCalibrationModal } from "@/components/proctoring/ProctoringLabPanel";
import type { ProctoringViolationReport } from "./AssessmentRunner";

export interface Round2TaskSpecDto {
  title: string;
  description: string;
  problemStatement: string;
  objectives: string[];
  functionalRequirements: string[];
  technicalRequirements: string[];
  requiredTechnologies: string[];
  expectedDeliverables: string[];
  implementationInstructions: string[];
  evaluationCriteria: Array<{ id: string; name: string; description: string; maxMarks: number }>;
  testCases: Array<{ id: string; title: string; input: string; expectedBehavior: string }>;
  starterFiles: Array<{ filename: string; language: string; content: string }>;
  durationMinutes: number;
  totalMarks: number;
  difficulty: string;
}

export interface Round2ProjectDto {
  id: string;
  applicationId: string;
  status: string;
  taskSpec: Round2TaskSpecDto;
  durationMinutes: number;
  totalMarks: number;
  scheduledSlotStart?: string | null;
  scheduledSlotEnd?: string | null;
  dueAt?: string | null;
  startedAt?: string | null;
  submittedAt?: string | null;
}

export function Round2ProjectWorkspace({
  project,
  appId,
  candidateName,
  candidateEmail,
  jobTitle,
  proctor,
  portMonitorOnline,
  onSubmitted,
}: {
  project: Round2ProjectDto;
  appId: string;
  candidateName: string;
  candidateEmail: string;
  jobTitle: string;
  proctor: ReturnType<typeof useProctoring>;
  portMonitorOnline: boolean;
  onSubmitted: (result: { aiReport?: any }) => void;
}) {
  const tenant = useTenantCtx();
  const spec = project.taskSpec;

  const [files] = useState<Array<{ filename: string; language: string; content: string }>>(() => {
    try {
      const draft = localStorage.getItem(`bh_r2_draft_${appId}`);
      if (draft) {
        const parsed = JSON.parse(draft);
        if (Array.isArray(parsed.files) && parsed.files.length > 0) return parsed.files;
      }
    } catch {}
    return spec.starterFiles?.length
      ? spec.starterFiles
      : [{ filename: "src/index.ts", language: "typescript", content: "// External IDE implementation\n" }];
  });

  const [architectureNotes, setArchitectureNotes] = useState<string>(() => {
    try {
      const draft = localStorage.getItem(`bh_r2_draft_${appId}`);
      if (draft) {
        const parsed = JSON.parse(draft);
        if (typeof parsed.architectureNotes === "string") return parsed.architectureNotes;
      }
    } catch {}
    return "";
  });
  const [repoUrl, setRepoUrl] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [hrOutputConfirmed, setHrOutputConfirmed] = useState(false);
  const hrEmail = "chandra2001ks@gmail.com";

  // Timer based on startedAt + durationMinutes
  const [leftSeconds, setLeftSeconds] = useState(() => {
    const durSec = (project.durationMinutes || spec.durationMinutes || 90) * 60;
    if (project.startedAt) {
      const elapsed = Math.floor((Date.now() - new Date(project.startedAt).getTime()) / 1000);
      return Math.max(0, durSec - elapsed);
    }
    return durSec;
  });

  const finishedRef = useRef(false);
  const lastViolationTime = useRef(0);
  const [violationReports, setViolationReports] = useState<ProctoringViolationReport[]>([]);
  const [isDisqualified, setIsDisqualified] = useState(false);
  const [hardwareState, setHardwareState] = useState({
    power: "AC Power Connected",
    usbCount: 0,
    displaysCount: 1,
    isOnline: portMonitorOnline,
  });

  // Autosave draft locally
  useEffect(() => {
    try {
      localStorage.setItem(`bh_r2_draft_${appId}`, JSON.stringify({ files, architectureNotes, repoUrl }));
    } catch {}
  }, [appId, files, architectureNotes, repoUrl]);

  // Countdown timer
  useEffect(() => {
    const id = window.setInterval(() => {
      setLeftSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const recordViolation = useCallback(
    (
      eventType: string,
      description: string,
      severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" = "HIGH",
      source: ProctoringViolationReport["source"] = "BROWSER_FOCUS",
    ) => {
      if (finishedRef.current) return;
      const now = Date.now();
      if (now - lastViolationTime.current < 1500) return;
      lastViolationTime.current = now;

      const normType = eventType.toUpperCase();
      if (normType.includes("GAZE")) {
        const key = `bh_r2_gaze_warns_${appId}`;
        const cnt = Number(sessionStorage.getItem(key) || "0") + 1;
        sessionStorage.setItem(key, String(cnt));
        if (cnt <= 5) return;
        description = `Repeated Eye Gaze Deviation (exceeded 5 warnings): ${description}`;
        severity = "CRITICAL";
      }
      if (normType.includes("HEAD")) {
        const key = `bh_r2_head_warns_${appId}`;
        const cnt = Number(sessionStorage.getItem(key) || "0") + 1;
        sessionStorage.setItem(key, String(cnt));
        if (cnt <= 5) return;
        description = `Repeated Head Movement (exceeded 5 warnings): ${description}`;
        severity = "CRITICAL";
      }

      setViolationReports((prev) => {
        if (prev.length >= 5) return prev;
        const num = prev.length + 1;
        const nextReport: ProctoringViolationReport = {
          id: `r2-rep-${num}-${Date.now()}`,
          incidentNumber: num,
          eventType,
          description,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
          severity: num >= 5 ? "CRITICAL" : severity,
          source,
        };
        const updated = [...prev, nextReport];

        try {
          localStorage.setItem(`bh_proctoring_reports_${appId}`, JSON.stringify(updated));
          const rawSess = localStorage.getItem("bh_assessment_sessions");
          const sessions = rawSess ? JSON.parse(rawSess) : [];
          const arr = Array.isArray(sessions) ? sessions : [];
          const existingIdx = arr.findIndex((s: any) => s.candidateId === appId && s.roundNumber === 2);
          const auditEvent = {
            id: nextReport.id,
            type: nextReport.eventType,
            description: nextReport.description,
            severity: nextReport.severity,
            source: nextReport.source,
            timestamp: nextReport.timestamp,
          };
          if (existingIdx >= 0) {
            arr[existingIdx] = {
              ...arr[existingIdx],
              riskScore: Math.min(100, updated.length * 20),
              riskLevel: updated.length >= 3 ? "HIGH" : "LOW",
              status: updated.length >= 5 ? "FLAGGED_REVIEW" : arr[existingIdx].status,
              auditTrail: [...(arr[existingIdx].auditTrail || []), auditEvent],
            };
          } else {
            arr.unshift({
              id: `sess-r2-${appId}`,
              candidateId: appId,
              candidateName,
              candidateEmail,
              assessmentTitle: `Round 2: ${spec.title}`,
              roundNumber: 2,
              mode: "STANDARD_WEB",
              status: updated.length >= 3 ? "FLAGGED_REVIEW" : "IN_PROGRESS",
              aiSignals: {
                faceVisibilityPct: Math.max(50, 95 - updated.length * 9),
                extraPersonsCount: 0,
                phoneDetected: eventType.includes("phone"),
                monitorCount: hardwareState.displaysCount,
                focusLossCount: 0,
                interruptionsCount: updated.length,
              },
              riskScore: Math.min(100, updated.length * 20),
              riskLevel: updated.length >= 3 ? "HIGH" : "LOW",
              auditTrail: [auditEvent],
            });
          }
          localStorage.setItem("bh_assessment_sessions", JSON.stringify(arr));
        } catch {}

        fetch(`/api/t/${tenant.slug}/proctoring/telemetry`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-verity-csrf": "1" },
          body: JSON.stringify({
            candidateId: appId,
            candidateName,
            candidateEmail,
            jobTitle,
            eventType,
            description,
            severity: nextReport.severity,
            violationCount: updated.length,
            hardwareSnapshot: hardwareState,
            evidenceData: { incidentNumber: num, source, round: 2, timestamp: nextReport.timestamp },
          }),
        }).catch(() => {});

        if (updated.length >= 5) {
          setIsDisqualified(true);
        }
        return updated;
      });
    },
    [appId, candidateEmail, candidateName, jobTitle, tenant.slug],
  );

  // Browser focus & visibility proctoring
  const proctoringLab = useProctoringLab({
    roundLabel: "Round 2 (Coding)",
    candidateName,
    onViolation: recordViolation,
  });

  const camPreviewRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (camPreviewRef.current && proctor.camera) {
      camPreviewRef.current.srcObject = proctor.camera;
    }
  }, [proctor.camera]);

  useEffect(() => {
    if (proctor.camera && !finishedRef.current && !isDisqualified) {
      void proctoringLab.start(proctor.camera);
    }
    return () => {
      void proctoringLab.stop();
    };
  }, [proctor.camera, isDisqualified]);

  useEffect(() => {
    if (isDisqualified || violationReports.length >= 5) {
      finishedRef.current = true;
      try {
        localStorage.setItem(`bh_assessment_disqualified_${appId}`, "1");
        const rawApps = localStorage.getItem("bh_admin_applications");
        if (rawApps) {
          const apps = JSON.parse(rawApps);
          if (Array.isArray(apps)) {
            const updated = apps.map((a: any) =>
              a.id === appId
                ? {
                    ...a,
                    stage: "ON_HOLD",
                    holdReason: "Round 2 assessment paused & placed on hold after 5 proctoring integrity alerts (pending HR review).",
                    assessmentTerminated: true,
                  }
                : a
            );
            localStorage.setItem("bh_admin_applications", JSON.stringify(updated));
          }
        }
      } catch {}
      void proctoringLab.stop();
      void proctor.stop();
    }
  }, [isDisqualified, violationReports.length, appId]);
  // Tab-switch & window-blur are intentionally disabled in Round 2 so candidates can use external IDEs.
  // Full-screen share ("monitor"), Proctoring-Lab Vision AI, and Port Monitor 4899 remain active.

  // Port Monitor 4899 polling
  useEffect(() => {
    const id = window.setInterval(async () => {
      try {
        const res = await fetch("http://127.0.0.1:4899/status");
        const data = await res.json();
        if (data?.status === "ONLINE") {
          setHardwareState({
            power: data.power?.label || "AC Power Connected",
            usbCount: data.usb?.count || 0,
            displaysCount: data.displays?.count || 1,
            isOnline: true,
          });
          if (data.displays?.count > 1) {
            recordViolation("MULTI_DISPLAY", `External display detected (${data.displays.count} monitors).`, "HIGH", "DISPLAY_GUARD");
          }
          if (data.usb?.hasDataPort || (Array.isArray(data.usb?.devices) && data.usb.devices.some((d: any) => d.dataCapable !== false))) {
            recordViolation("EXTERNAL_DATA_PORT", "External data-transfer port/device detected by Port Monitor.", "CRITICAL", "PORT_MONITOR");
          }
        }
      } catch {}
    }, 3000);
    return () => window.clearInterval(id);
  }, [recordViolation]);

  const handleSubmitProject = async (forcedDisqualified = false) => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch(`/api/t/${tenant.slug}/workflow/applications/${appId}/round2/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-verity-csrf": "1" },
        body: JSON.stringify({
          submissionFiles: files,
          architectureNotes,
          repoUrl,
          proctoringReports: violationReports,
          disqualified: forcedDisqualified || isDisqualified,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Failed to submit Round 2 project.");
      }
      await proctoringLab.stop();
      proctor.stop();
      localStorage.removeItem(`bh_r2_draft_${appId}`);
      onSubmitted({ aiReport: data.aiReport });
    } catch (err: any) {
      finishedRef.current = false;
      setSubmitError(err?.message || "Submission failed. Please retry.");
    } finally {
      setSubmitting(false);
    }
  };

  if (isDisqualified) {
    return (
      <div className="mx-auto max-w-2xl py-10">
        <div className="card border-amber-200 bg-amber-50/70 p-8 text-center space-y-4">
          <Alert size={36} className="mx-auto text-amber-600" />
          <h2 className="text-xl font-bold text-amber-950">Assessment Placed On Hold — Under Review</h2>
          <p className="text-sm text-amber-900">
            Your session has been paused and placed on hold for review. Your current deliverables will be logged with the session report, and our team will contact you shortly.
          </p>
          <div className="flex justify-center gap-3">
            <Button loading={submitting} onClick={() => void handleSubmitProject(true)}>
              Record & Exit Session
            </Button>
            <Link to={`/${tenant.slug}/applications/${appId}`} className="inline-flex items-center px-4 py-2 text-sm font-semibold text-ink">
              Return to Overview
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const mm = String(Math.floor(leftSeconds / 60)).padStart(2, "0");
  const ss = String(Math.floor(leftSeconds % 60)).padStart(2, "0");

  return (
    <div className="flex flex-col gap-5 pb-12">
      {/* Top Bar */}
      <header className="card flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-bold text-brand">
              ROUND 2 TECHNICAL PROJECT
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-ink-2">
              {spec.difficulty || "MEDIUM"} · {spec.totalMarks || 100} Marks
            </span>
          </div>
          <h1 className="mt-1 text-lg font-bold text-ink">{spec.title}</h1>
        </div>
        <div className="flex items-center gap-3">
          <div
            className={clsx(
              "rounded-xl border px-3.5 py-1.5 font-mono text-base font-bold",
              leftSeconds < 300 ? "border-rose-300 bg-rose-50 text-rose-700" : "border-line bg-canvas text-ink",
            )}
          >
            {mm}:{ss}
          </div>
          <Button disabled={!hrOutputConfirmed} onClick={() => setConfirmSubmit(true)}>
            Submit Deliverables
          </Button>
        </div>
      </header>

      {/* Left-aligned HR Gmail Output Submission Confirmation Bar */}
      <div className="card border-brand/25 bg-blue-50/40 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-start gap-2.5 text-xs text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={hrOutputConfirmed}
            onChange={(e) => setHrOutputConfirmed(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-line text-brand focus:ring-brand"
          />
          <span>
            Send your output pages, screenshots, and project files to{" "}
            <strong className="font-mono text-brand">{hrEmail}</strong>. Tick this box to confirm you have sent the outputs to{" "}
            <strong>{hrEmail}</strong> before submitting.
          </span>
        </label>
        <span className="text-[11px] font-semibold text-ink-muted">
          {hrOutputConfirmed ? "Ready to submit ✓" : "Tick checkbox to enable Submit"}
        </span>
      </div>

      {confirmSubmit && (
        <div className="card border-brand/30 bg-brand-soft/40 p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-bold text-ink text-sm">Ready to submit your Round 2 technical project for AI & HR evaluation?</p>
            <p className="text-xs text-ink-muted mt-0.5">
              Submitting will run automated code validation + Qwen AI rubric scoring and notify HR. You cannot edit after submission.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => setConfirmSubmit(false)} disabled={submitting}>
              Keep Editing
            </Button>
            <Button loading={submitting} onClick={() => void handleSubmitProject(false)}>
              Confirm & Submit Project
            </Button>
          </div>
          {submitError && <p className="w-full text-xs text-rose-700 font-semibold">{submitError}</p>}
        </div>
      )}

      <div className="flex flex-wrap items-start gap-5">
        {/* Main Column: Project Spec + Code Workspace */}
        <div className="flex min-w-0 flex-[999_1_640px] flex-col gap-5">
          {/* Specification Card */}
          <section className="card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-ink flex items-center gap-2">
                <Sparkle size={16} className="text-brand" /> Project Specification & Requirements
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {spec.requiredTechnologies?.map((tech) => (
                  <span key={tech} className="rounded-full border border-line bg-canvas px-2.5 py-0.5 text-[11px] font-semibold text-ink-2">
                    {tech}
                  </span>
                ))}
              </div>
            </div>
            <p className="text-sm text-ink-2 leading-relaxed">{spec.problemStatement || spec.description}</p>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-line-soft bg-canvas p-4 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">Functional Requirements</h3>
                <ul className="space-y-1.5 text-xs text-ink-2 list-disc pl-4">
                  {spec.functionalRequirements?.map((fr, idx) => (
                    <li key={idx}>{fr}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-xl border border-line-soft bg-canvas p-4 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">Evaluation Rubric ({spec.totalMarks} Marks)</h3>
                <ul className="space-y-1.5 text-xs text-ink-2">
                  {spec.evaluationCriteria?.map((c) => (
                    <li key={c.id} className="flex items-start justify-between gap-2">
                      <span>{c.name}</span>
                      <strong className="shrink-0 text-ink">{c.maxMarks} pts</strong>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {spec.testCases?.length > 0 && (
              <div className="rounded-xl border border-line-soft bg-canvas p-4 space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">Test Cases & Validation Requirements</h3>
                <div className="grid gap-2 md:grid-cols-3">
                  {spec.testCases.map((tc) => (
                    <div key={tc.id} className="rounded-lg bg-white border border-line p-2.5 text-xs">
                      <p className="font-semibold text-ink">{tc.title}</p>
                      <p className="text-ink-muted mt-0.5">Input: {tc.input}</p>
                      <p className="text-emerald-700 mt-0.5">Expected: {tc.expectedBehavior}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Architecture Notes & External IDE Instructions (No Built-in IDE) */}
          <section className="card p-6 space-y-4">
            <h2 className="text-base font-bold text-ink flex items-center gap-2">
              <File size={16} className="text-brand" /> External IDE &amp; Deliverable Notes
            </h2>
            <p className="text-xs text-ink-muted">
              Work in your preferred local IDE (VS Code, PyCharm, IntelliJ, etc.) while keeping full-screen sharing active. Tab switching is permitted for external IDE work.
            </p>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-ink">Architecture & Implementation Rationale</label>
                <textarea
                  rows={5}
                  value={architectureNotes}
                  onChange={(e) => setArchitectureNotes(e.target.value)}
                  placeholder="Explain your architecture, trade-offs, error handling, and how requirements are satisfied..."
                  className="w-full rounded-xl border border-line-2 p-3 text-xs leading-relaxed focus:border-brand focus:outline-none"
                />
              </div>
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-ink">Repository / Demo URL (Optional)</label>
                  <input
                    type="url"
                    value={repoUrl}
                    onChange={(e) => setRepoUrl(e.target.value)}
                    placeholder="https://github.com/username/project"
                    className="h-10 w-full rounded-xl border border-line-2 px-3 text-xs focus:border-brand focus:outline-none"
                  />
                </div>
                <div className="rounded-xl border border-line-soft bg-canvas p-3 text-xs text-ink-muted">
                  <strong className="text-ink block mb-1">Expected Deliverables:</strong>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {spec.expectedDeliverables?.map((d, idx) => (
                      <li key={idx}>{d}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Essential Camera & Screen View Sidebar */}
        <aside className="flex flex-[1_1_280px] flex-col gap-4">
          <section className="card flex flex-col gap-3 p-4">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-bold text-xs text-ink">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>Camera & Screen View</span>
              </span>
              <span className="rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5">
                {proctor.checks.screen === "ok" ? "Screen Shared" : "Screen Active"}
              </span>
            </div>

            <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-slate-950 border border-line">
              <video ref={camPreviewRef} autoPlay muted playsInline className="h-full w-full object-cover" />
              {!proctor.camera && (
                <div className="absolute inset-0 flex items-center justify-center text-[11px] text-slate-300">
                  Camera feed initializing...
                </div>
              )}
            </div>

            <div className="flex items-center justify-between text-[11px] text-ink-muted">
              <span>Camera: {proctor.camera ? "Active" : "Pending"}</span>
              <span>Screen Share: {proctor.checks.screen === "ok" ? "Active" : "Checking"}</span>
            </div>
          </section>
        </aside>
      </div>
      <GazeCalibrationModal
        open={proctoringLab.calibrating}
        stream={proctor.camera}
        target={proctoringLab.calibrationTarget}
        step={proctoringLab.calibrationStep}
        total={proctoringLab.calibrationTotal}
        error={proctoringLab.calibrationError}
        onCaptureDot={() => proctor.camera && void proctoringLab.submitCalibrationDot(proctor.camera)}
        onCancel={proctoringLab.cancelCalibration}
      />
    </div>
  );
}
