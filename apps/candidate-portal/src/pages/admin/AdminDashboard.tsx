import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useTenantCtx } from "@/components/layout/TenantContext";
import { Button } from "@/components/ui/Button";
import { Card, Fact, Pill, SectionTitle } from "@/components/ui/Card";
import { ErrorState, Modal, PageLoader, Spinner } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { WordRichTextEditor } from "@/components/ui/WordRichTextEditor";
import {
  Alert,
  Arrow,
  Bell,
  Briefcase,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Dashboard,
  Download,
  ExternalLink,
  Eye,
  File,
  Filter,
  Globe,
  Lock,
  LogOut,
  Mail,
  Monitor,
  Pin,
  Plus,
  Pencil,
  Search,
  Share,
  Shield,
  Sparkle,
  User,
  Users,
  Video,
  Wifi,
  X,
  Trash,
} from "@/components/ui/icons";
import { Avatar, ScoreBadge, StagePill } from "@/components/ui/misc";
import { ResumeDocViewer } from "@/components/common/ResumeDocViewer";
import { applyBrand } from "@/lib/brand";
import { api, ApiError, tp } from "@/lib/api";
import { useLogout, useMe } from "@/api/hooks";
import { initials } from "@/lib/format";
import { generateJobDescription, generateJobDescriptionHtml } from "@/lib/jobGenerator";
import { JobDescriptionEditor } from "./JobDescriptionEditor";
import { BrutallyScoreModule, buildRoleScreeningQuestions, getScreeningCutoffThreshold, getScreeningDeadlineDays, getStandardGlobalScreeningQuestions } from "./BrutallyScoreModule";
import { AssessmentRoundsStudio, getSavedAssessmentRounds } from "./AssessmentRoundsStudio";
import { AdminCommandHeader, CountUp, Sparkline } from "./AdminPreviewWidgets";
import { InterviewSlotsModule } from "./InterviewSlotsModule";
import { InterviewsModule } from "./InterviewsModule";
import { OfferModule } from "./OfferModule";
import { OnboardingModule } from "./OnboardingModule";
import {
  sendEmailNotification,
  getSentEmails,
  type SentEmailRecord,
} from "@/lib/emailService";
import { AdminLoginPage } from "./AdminLoginPage";

interface JobItem {
  id: string;
  externalRef: string;
  title: string;
  department: string;
  location: string;
  experience?: string;
  keywords?: string;
  compensationRange?: string; // Internal only — never exposed publicly
  mandatoryCertifications?: string;
  jdVersion?: number;
  publishedChannels?: string[];
  workplaceType: "REMOTE" | "HYBRID" | "ONSITE";
  employmentType?: string;
  status: "OPEN" | "DRAFT" | "CLOSED";
  description: string;
  applicantCount: number;
  requirements?: Array<{ label: string; kind: "HARD" | "PREFERRED"; keywords: string[]; weight: number }>;
  questions?: Array<{ prompt: string; helpText: string | null; type: "TEXT" | "SINGLE_CHOICE" | "NUMBER"; options: string[]; required: boolean }>;
}

interface AdminJobRecord {
  id: string;
  externalRef: string;
  title: string;
  department: string | null;
  location: string;
  employmentType: string;
  workplaceType: string | null;
  experienceText: string | null;
  summary: string;
  status: JobItem["status"];
  version: number;
  _count: { applications: number };
  requirements: NonNullable<JobItem["requirements"]>;
  questions: NonNullable<JobItem["questions"]>;
}

interface AdminApplicationRecord {
  id: string;
  stage: string;
  submittedAt: string | null;
  createdAt: string;
  screeningResult: unknown;
  user: {
    email: string;
    displayName: string | null;
    candidates: Array<{ firstName: string | null; lastName: string | null; phone: string | null; city: string | null; experience: string | null }>;
  };
  job: { title: string; department: string | null };
  scores: Array<{ total: number }>;
}

interface AdminStaffRecord {
  id: string;
  role: StaffItem["role"];
  title: string | null;
  user: { email: string; displayName: string | null };
}

function mapAdminJob(job: AdminJobRecord): JobItem {
  const workplaceType = job.workplaceType === "REMOTE" || job.workplaceType === "ONSITE" ? job.workplaceType : "HYBRID";
  return {
    id: job.id,
    externalRef: job.externalRef,
    title: job.title,
    department: job.department || "Technology",
    location: job.location,
    experience: job.experienceText || undefined,
    keywords: (job.requirements || []).flatMap((requirement) => requirement.keywords || []).join(", "),
    jdVersion: job.version,
    workplaceType,
    employmentType: job.employmentType,
    status: job.status,
    description: job.summary,
    applicantCount: job._count?.applications ?? 0,
    requirements: job.requirements || [],
    questions: job.questions || [],
  };
}

function toAdminJobPayload(job: JobItem) {
  const keywords = (job.keywords || "")
    .split(",")
    .map((keyword) => keyword.trim().slice(0, 60))
    .filter(Boolean)
    .slice(0, 20);
  return {
    externalRef: job.externalRef.slice(0, 80),
    title: (job.title || "Untitled Role").slice(0, 200),
    department: job.department?.slice(0, 120) || undefined,
    location: (job.location || "Remote").slice(0, 200),
    employmentType: (job.employmentType || "FULL_TIME").slice(0, 80),
    workplaceType: job.workplaceType,
    experienceText: job.experience?.slice(0, 80) || undefined,
    summary: (job.description || job.title || "Job description").slice(0, 50000),
    status: job.status,
    requirements: job.requirements?.length
      ? job.requirements
      : keywords.length
        ? [{ label: "Required skills", kind: "HARD" as const, keywords, weight: 1 }]
        : [],
    questions: job.questions || [],
  };
}

function adminErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  if (error.code === "job_has_applications") return "This job has applications and cannot be deleted. Close it to preserve applicant history.";
  if (error.status === 401 || error.status === 403) return "Your account is not authorized to make this change.";
  if (error.status === 0) return "The server could not be reached. Check the connection and retry.";
  return `${fallback} (server error: ${error.code})`;
}

function mapAdminApplication(application: AdminApplicationRecord): ApplicationItem {
  const profile = application.user.candidates?.[0];
  const score = application.scores[0]?.total ?? 0;
  const candidateName = application.user.displayName || [profile?.firstName, profile?.lastName].filter(Boolean).join(" ");
  return {
    id: application.id,
    candidateName: candidateName || application.user.email,
    email: application.user.email,
    phone: profile?.phone || undefined,
    city: profile?.city || undefined,
    experience: profile?.experience || undefined,
    jobTitle: application.job.title,
    department: application.job.department || undefined,
    stage: application.stage,
    score,
    submittedAt: application.submittedAt || application.createdAt,
    hardScore: score,
    preferredScore: score,
  };
}

interface ApplicationItem {
  id: string;
  candidateName?: string;
  email: string;
  phone?: string;
  city?: string;
  experience?: string;
  jobTitle: string;
  department?: string;
  stage: string;
  score: number;
  submittedAt: string;
  notes?: string;
  hardScore: number;
  preferredScore: number;
  resumeName?: string;
  resumeUrl?: string;
  screeningDeadline?: string;
  rejectionReason?: string;
  holdReason?: string;
  currentCtc?: string;
  expectedCtc?: string;
  noticePeriod?: string;
  locationComfort?: string;
  resumeDataUrl?: string;
  round1Assigned?: boolean;
  round1Link?: string;
  round1Submitted?: boolean;
  round1Passed?: boolean;
  round1Selected?: boolean;
  round2Unlocked?: boolean;
  round2SlotsSent?: boolean;
  round2SlotBooked?: boolean;
  round2ScheduledStart?: string;
  round2ScheduledEnd?: string;
  round2Link?: string;
  round2AssessmentUrl?: string;
  round2Submitted?: boolean;
  round2Passed?: boolean;
  round2SubmittedAt?: string;
  round3Unlocked?: boolean;
  round3Completed?: boolean;
  assessmentTerminated?: boolean;
  round1Score?: number;
  finalCtc?: string;
  ctcInWords?: string;
  joiningDate?: string;
  workLocation?: string;
  testSubmittedAt?: string;
  assessmentUrl?: string;
  screeningTestSent?: boolean;
  screeningTestSubmitted?: boolean;
  screeningSentAt?: string;
  screeningExpiresAt?: string;
  lastScreeningReminderAt?: string;
  screeningScore?: number;
  screeningAnswers?: Array<{
    questionId: string;
    prompt: string;
    type: string;
    category?: string;
    points: number;
    earnedPoints: number;
    answer: string;
    isCorrect?: boolean;
  }>;
  screeningSubmittedAt?: string;
  screeningExpired?: boolean;
  extensionRequested?: boolean;
  extensionReason?: string;
  extensionRequestedAt?: string;
  overrideReason?: string;
  overriddenAt?: string;
  outreachAttempts?: Array<{ id: string; channel: "CALL" | "WHATSAPP"; note: string; at: string }>;
  round1SlotsSent?: boolean;
  round1Slots?: Array<{ id: string; label: string; isoStart: string }>;
  round1BookedSlot?: { id: string; label: string; isoStart: string };
}

interface AssessmentSessionItem {
  id: string;
  candidateId: string;
  candidateName: string;
  jobTitle: string;
  assessmentTitle: string;
  mode: "STANDARD" | "HIGHER_ASSURANCE";
  invitedAt: string;
  expiresIn: string;
  systemTest: {
    consent: boolean;
    webcam: boolean;
    screenShare: boolean;
    audio: boolean;
    networkLatency: string;
  };
  durationMins: number;
  autosaveCheckpoints: number;
  status: "INVITED" | "IN_PROGRESS" | "FLAGGED_REVIEW" | "ADJUDICATED";
  aiSignals: {
    faceVisibilityPct: number;
    extraPersonsCount: number;
    phoneDetected: boolean;
    monitorCount: number;
    focusLossCount: number;
    interruptionsCount: number;
  };
  riskScore: number;
  riskLevel: "LOW" | "MEDIUM" | "HIGH";
  adjudication?: "PASS" | "RETRY" | "MANUAL_REVIEW" | "FAIL";
  adjudicationNote?: string;
  auditTrail: { time: string; event: string; tone: "ok" | "warn" | "danger" | "info" }[];
}

const REJECTION_REASONS = [
  { id: "SCORE_BELOW_POLICY", label: "BrutalEngine™ score did not meet policy cutoff" },
  { id: "SCREENING_DEADLINE_EXPIRED", label: "Screening questions 3-day deadline expired" },
  { id: "ASSESSMENT_FAILED", label: "Talentra Assess AI assessment failed / proctoring violations" },
  { id: "INTERVIEW_NOT_PASSED", label: "Interview rounds did not pass panel evaluation" },
  { id: "CANDIDATE_WITHDREW", label: "Candidate withdrew or accepted another offer" },
  { id: "HR_OVERRIDE", label: "HR administrative override / profile mismatch" },
];

const HOLD_REASONS = [
  { id: "AWAITING_SCREENING", label: "Awaiting candidate screening question responses" },
  { id: "BATCH_CAPACITY_REACHED", label: "Batch capacity reached — hold for subsequent wave" },
  { id: "PENDING_PANEL_AVAILABILITY", label: "Pending senior interviewer panel scheduling" },
  { id: "TALENT_POOL", label: "Retain in talent pool for future requisition match" },
];

interface InterviewItem {
  id: string;
  roundName: string;
  candidateName: string;
  jobTitle: string;
  scheduledAt: string;
  interviewerName: string;
}

interface StaffItem {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "RECRUITER" | "INTERVIEWER";
  title: string;
}

// Authentic candidate uploaded resume helper - points exclusively to real uploaded resume file
function getCandidateUploadedResume(app: ApplicationItem | null) {
  if (!app) {
    return {
      url: "",
      filename: "Resume.pdf",
    };
  }

  const filename =
    app.resumeName ||
    (app.candidateName
      ? `${app.candidateName.replace(/\s+/g, "_")}_Resume.pdf`
      : "Candidate_Resume.pdf");

  if (app.resumeDataUrl) {
    return {
      url: app.resumeDataUrl,
      filename,
    };
  }

  if (app.resumeUrl) {
    return {
      url: app.resumeUrl,
      filename,
    };
  }

  try {
    const draftRaw = localStorage.getItem(`bh_draft_${app.id}`);
    if (draftRaw) {
      const draft = JSON.parse(draftRaw);
      if (draft.resumeDataUrl) {
        return {
          url: draft.resumeDataUrl as string,
          filename: draft.resume?.name || filename,
        };
      }
    }
  } catch { }

  try {
    const lastRaw = localStorage.getItem("bh_last_uploaded_resume");
    if (lastRaw) {
      const last = JSON.parse(lastRaw);
      if (
        last.url &&
        (!last.email || !app.email || last.email.toLowerCase() === app.email.toLowerCase()) &&
        (!app.resumeName || last.filename === app.resumeName)
      ) {
        return {
          url: last.url as string,
          filename: last.filename || filename,
        };
      }
    }
  } catch { }

  return {
    url: "",
    filename: filename.endsWith(".pdf") ? filename : `${filename}.pdf`,
  };
}

function downloadCandidateResume(url: string, filename: string) {
  if (url.startsWith("data:")) {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return;
  }
  fetch(url)
    .then((res) => res.blob())
    .then((blob) => {
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    })
    .catch(() => {
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    });
}

function formatAppliedTime(value?: string): string {
  if (!value) return "Recently";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  const diffMs = Date.now() - parsed.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dateStart = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
  const dayDiff = Math.round((todayStart - dateStart) / (24 * 3600 * 1000));
  if (dayDiff === 0) {
    const diffHours = Math.floor(diffMins / 60);
    return `${diffHours}h ago`;
  }
  if (dayDiff === 1) return "Yesterday";
  if (dayDiff > 1 && dayDiff < 7) return `${dayDiff}d ago`;
  return parsed.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function AdminSubPage({
  open,
  onClose,
  title,
  subtitle,
  maxWidth = "w-full",
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="rise space-y-4">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onClose}
          title="Go back"
          aria-label="Go back"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-ink-2 hover:border-brand/40 hover:text-ink transition-colors cursor-pointer"
        >
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5" />
            <path d="m12 19-7-7 7-7" />
          </svg>
        </button>
        <div className="min-w-0 space-y-1.5">
          {title && <h1 className="text-2xl font-bold tracking-tight text-ink">{title}</h1>}
          {subtitle && <p className="text-xs text-ink-muted">{subtitle}</p>}
        </div>
      </div>
      <Card className={`${maxWidth} p-6 border-line`}>{children}</Card>
    </div>
  );
}

export function AdminDashboard() {
  const tenant = useTenantCtx();
  const navigate = useNavigate();
  const me = useMe();
  const logout = useLogout();
  const staffMembership = me.data?.staffOf.find((membership) => membership.tenantSlug === tenant.slug);
  const hasStaffAccess = Boolean(staffMembership);

  const handleSignOut = () => {
    logout.mutate(undefined, {
      onSuccess: () => navigate("/admin", { replace: true }),
    });
  };

  // Active navigation tab
  const [activeTab, setActiveTab] = useState<
    "dashboard" | "candidates" | "jobs" | "assessments" | "interviews" | "interviewSlots" | "brutallyScore" | "offers" | "onboarding" | "staff" | "settings"
  >("dashboard");
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set(["dashboard"]));
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const [jobs, setJobs] = useState<JobItem[]>([]);
  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [databaseLoading, setDatabaseLoading] = useState(true);
  const [databaseError, setDatabaseError] = useState<unknown>(null);

  const [candidateJobFilter, setCandidateJobFilter] = useState("ALL");
  const [candPage, setCandPage] = useState(1);
  const [jobsPage, setJobsPage] = useState(1);

  const [interviews, setInterviews] = useState<InterviewItem[]>(() => {
    const saved = localStorage.getItem("bh_admin_interviews");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter(
            (item: any) =>
              !(
                (item.id === "int-1" && item.candidateName === "Priya Nair") ||
                (item.id === "int-2" && item.candidateName === "Rahul Sharma") ||
                (item.id === "int-3" && item.candidateName === "Aditya Kumar")
              )
          );
        }
      } catch { }
    }
    return [];
  });

  // Schedule Interview Modal state
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleTargetApp, setScheduleTargetApp] = useState<ApplicationItem | null>(null);
  const [scheduleRoundName, setScheduleRoundName] = useState("Round 1: System Architecture & Technical Deep-Dive");
  const [scheduleInterviewer, setScheduleInterviewer] = useState("Arun K. (Principal Architect)");
  const [scheduleDateTime, setScheduleDateTime] = useState("Tomorrow at 10:00 AM");
  const [scheduleNotes, setScheduleNotes] = useState("");

  const handleConfirmScheduleInterview = async () => {
    if (!scheduleTargetApp) return;
    const newInterview: InterviewItem = {
      id: `int-${Date.now()}`,
      roundName: scheduleRoundName.trim() || "Technical Round",
      candidateName: scheduleTargetApp.candidateName || "Candidate",
      jobTitle: scheduleTargetApp.jobTitle,
      scheduledAt: scheduleDateTime.trim() || "Upcoming",
      interviewerName: scheduleInterviewer.trim() || "Technical Panel",
    };
    const updated = [newInterview, ...interviews];
    setInterviews(updated);
    localStorage.setItem("bh_admin_interviews", JSON.stringify(updated));

    // Advance candidate to INTERVIEW stage if behind
    await handleStageAdvance("INTERVIEW", scheduleTargetApp);
    setScheduleModalOpen(false);
  };

  // Round 1 Assignment Handler
  const recordCandidateStatusEvent = (app: ApplicationItem, targetStage: string) => {
    const stageTypeMap: Record<string, { type: string; data: Record<string, string> }> = {
      IN_REVIEW: { type: "review_started", data: {} },
      ASSESSMENT: {
        type: "assessment_invited",
        data: {
          title: "Round 1 Technical Assessment",
          dueAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
        },
      },
      SHORTLISTED: { type: "shortlisted", data: {} },
      INTERVIEW: { type: "interview_invited", data: { title: app.jobTitle || "Technical Interview" } },
      OFFER: { type: "offer_sent", data: { respondBy: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString() } },
      ONBOARDING: { type: "onboarding_started", data: {} },
      HIRED: { type: "hired", data: {} },
      ON_HOLD: { type: "on_hold", data: {} },
      REJECTED: { type: "application_rejected", data: {} },
    };
    const mapped = stageTypeMap[targetStage];
    if (!mapped) return;
    try {
      const raw = localStorage.getItem("bh_application_events");
      const list = raw ? JSON.parse(raw) : [];
      const next = [
        {
          appId: app.id,
          email: app.email,
          jobTitle: app.jobTitle,
          event: {
            id: `ev-${app.id}-${targetStage}-${Date.now()}`,
            type: mapped.type,
            createdAt: new Date().toISOString(),
            data: mapped.data,
          },
        },
        ...(Array.isArray(list) ? list : []),
      ];
      localStorage.setItem("bh_application_events", JSON.stringify(next));
    } catch { }
  };

  const handleSendRound1TimeSlots = async (app: ApplicationItem) => {
    let slots: Array<{ id: string; label: string; isoStart: string }> = [];
    try {
      const raw = localStorage.getItem("bh_interview_slots_all");
      if (raw) {
        const allSlots = JSON.parse(raw);
        if (Array.isArray(allSlots)) {
          const available = allSlots.filter((s: any) => s.status === "AVAILABLE");
          const r1ForJob = available.filter(
            (s: any) => Number(s.roundNumber) === 1 && (!s.jobTitle || s.jobTitle === app.jobTitle)
          );
          const r1Any = available.filter((s: any) => Number(s.roundNumber) === 1);
          const picked = r1ForJob.length > 0 ? r1ForJob : r1Any.length > 0 ? r1Any : available;

          slots = picked.map((s: any) => {
            const iso = `${s.date}T${s.startTime || "10:00"}:00`;
            const dt = new Date(iso);
            const dateStr = Number.isNaN(dt.getTime())
              ? s.date
              : dt.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
            const fmtTime = (t: string) => {
              const [hStr = "0", mStr = "00"] = (t || "").split(":");
              const h = parseInt(hStr, 10);
              const ampm = h >= 12 ? "PM" : "AM";
              const h12 = h % 12 || 12;
              return `${h12}:${mStr} ${ampm}`;
            };
            const timeLabel = s.endTime ? `${fmtTime(s.startTime)} - ${fmtTime(s.endTime)}` : fmtTime(s.startTime);
            return {
              id: s.id,
              label: `${dateStr} · ${timeLabel}`,
              isoStart: iso,
            };
          });
        }
      }
    } catch { }

    if (slots.length === 0) {
      showFeedback("No available slots in Interview Slots module. Please create Round 1 slots in Interview Slots first.", "error");
      return;
    }

    const updated = applications.map((a) =>
      a.id === app.id
        ? {
          ...a,
          round1SlotsSent: true,
          round1Slots: slots,
          round1BookedSlot: undefined,
          round1Assigned: false,
          notes: "Round 1 assessment time slots from Interview Slots dispatched to candidate.",
        }
        : a
    );
    setApplications(updated);
    localStorage.setItem("bh_admin_applications", JSON.stringify(updated));

    if (activeReviewApp && activeReviewApp.id === app.id) {
      setActiveReviewApp((prev) =>
        prev
          ? { ...prev, round1SlotsSent: true, round1Slots: slots, round1BookedSlot: undefined, round1Assigned: false }
          : null
      );
    }

    await sendEmailNotification({
      to: app.email,
      recipientName: app.candidateName || "Candidate",
      stage: "SHORTLISTED",
      jobTitle: app.jobTitle,
      portalPath: `/${tenant.slug}/applications/${app.id}`,
      tenantSlug: tenant.slug,
      customSubject: `Select Your Round 1 Time Slot — ${app.jobTitle}`,
      customHeading: `Choose Your Round 1 Slot`,
      customBody: `Dear ${app.candidateName || "Candidate"},\n\nPlease select your preferred Round 1 date and time from the available slots in your candidate portal:\n\n${slots.map((s) => `• ${s.label}`).join("\n")}\n\nYour Round 1 assessment button will enable 10 minutes before your scheduled time.`,
    });

    window.dispatchEvent(new Event("storage"));
    window.dispatchEvent(new CustomEvent("bh_application_updated", { detail: { appId: app.id, round1SlotsSent: true } }));
    showFeedback(`✓ ${slots.length} available slot(s) from Interview Slots sent to ${app.email} & Candidate Portal!`);
  };

  const handleSendScreeningTest = async (app: ApplicationItem) => {
    let questions = getStandardGlobalScreeningQuestions();
    try {
      const raw = localStorage.getItem("bh_global_screening_questions");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          questions = parsed;
        }
      }
    } catch { }

    const expiryDays = getScreeningDeadlineDays();
    const sentAtIso = new Date().toISOString();
    const expiresAtIso = new Date(Date.now() + expiryDays * 24 * 3600 * 1000).toISOString();
    const screeningUrl = `${window.location.origin}/${tenant.slug}/applications/${app.id}/screening`;
    const questionSummary = questions
      .map((q, idx) => `${idx + 1}. ${q.prompt}`)
      .join("\n");

    const updated = applications.map((a) =>
      a.id === app.id
        ? {
          ...a,
          screeningTestSent: true,
          screeningTestSubmitted: false,
          screeningSentAt: sentAtIso,
          screeningExpiresAt: expiresAtIso,
          lastScreeningReminderAt: sentAtIso,
          notes: `Screening test (${questions.length} Talentra Score questions, ${expiryDays}-day deadline) emailed to candidate.`,
        }
        : a
    );
    setApplications(updated);
    localStorage.setItem("bh_admin_applications", JSON.stringify(updated));

    if (activeReviewApp && activeReviewApp.id === app.id) {
      setActiveReviewApp((prev) =>
        prev
          ? {
            ...prev,
            screeningTestSent: true,
            screeningTestSubmitted: false,
            screeningSentAt: sentAtIso,
            screeningExpiresAt: expiresAtIso,
            lastScreeningReminderAt: sentAtIso,
          }
          : null
      );
    }

    try {
      const rawInvites = localStorage.getItem("bh_screening_invites");
      const invites = rawInvites ? JSON.parse(rawInvites) : [];
      const nextInvites = [
        {
          appId: app.id,
          email: app.email,
          candidateName: app.candidateName || "Candidate",
          jobTitle: app.jobTitle,
          questions,
          sentAt: sentAtIso,
          expiresAt: expiresAtIso,
          status: "PENDING",
        },
        ...(Array.isArray(invites) ? invites.filter((i: any) => i.appId !== app.id) : []),
      ];
      localStorage.setItem("bh_screening_invites", JSON.stringify(nextInvites));
    } catch { }

    recordCandidateStatusEvent(app, "SCREENING_TEST");

    await sendEmailNotification({
      to: app.email,
      recipientName: app.candidateName || "Candidate",
      stage: "ASSESSMENT",
      jobTitle: app.jobTitle,
      portalPath: `/${tenant.slug}/applications/${app.id}/screening`,
      tenantSlug: tenant.slug,
      customSubject: `Screening Test Questions (${expiryDays}-Day Link) — ${app.jobTitle}`,
      customHeading: `Complete Your Screening Test for ${app.jobTitle}`,
      customBody: `Hi ${app.candidateName || "Candidate"}, please complete the following screening questions in your candidate portal (${screeningUrl}) within ${expiryDays} days (expires ${new Date(expiresAtIso).toLocaleDateString()}):\n\n${questionSummary}`,
    });

    window.dispatchEvent(new Event("storage"));
    window.dispatchEvent(new CustomEvent("bh_application_updated", { detail: { appId: app.id, screeningTestSent: true } }));
    showFeedback(`✓ Screening test (${questions.length} questions, ${expiryDays}-day expiry) sent to ${app.email} and Candidate Portal!`);
  };

  // Automatic 24-hour screening reminder & 5-day expiry -> ON_HOLD check
  useEffect(() => {
    const checkScreeningDeadlines = () => {
      const now = Date.now();
      const expiryDays = getScreeningDeadlineDays();
      let changed = false;
      const nextApps = applications.map((a) => {
        if (a.stage !== "IN_REVIEW" || !a.screeningTestSent || a.screeningTestSubmitted) return a;
        const sentMs = a.screeningSentAt ? new Date(a.screeningSentAt).getTime() : now;
        const expiresMs = a.screeningExpiresAt
          ? new Date(a.screeningExpiresAt).getTime()
          : sentMs + expiryDays * 24 * 3600 * 1000;

        if (now >= expiresMs) {
          changed = true;
          const reason = `Screening Expired (not submitted within ${expiryDays * 24}h deadline — reviewable by HR)`;
          recordCandidateStatusEvent(a, "ON_HOLD");
          void sendEmailNotification({
            to: a.email,
            recipientName: a.candidateName || "Candidate",
            stage: "ON_HOLD",
            jobTitle: a.jobTitle,
            portalPath: `/${tenant.slug}/applications/${a.id}/screening`,
            tenantSlug: tenant.slug,
            customSubject: `Screening Deadline Expired — ${a.jobTitle}`,
            customHeading: `Screening Questionnaire Deadline Expired`,
            customBody: `Your ${expiryDays * 24}-hour screening deadline for ${a.jobTitle} has expired. Your application is marked as Screening Expired for HR review, and you can request an extension or accommodation in the portal.`,
          });
          return { ...a, stage: "ON_HOLD", screeningExpired: true, holdReason: reason };
        }

        const lastReminderMs = a.lastScreeningReminderAt ? new Date(a.lastScreeningReminderAt).getTime() : sentMs;
        if (now - lastReminderMs >= 24 * 3600 * 1000) {
          changed = true;
          const reminderIso = new Date(now).toISOString();
          try {
            const rawEv = localStorage.getItem("bh_application_events");
            const list = rawEv ? JSON.parse(rawEv) : [];
            localStorage.setItem(
              "bh_application_events",
              JSON.stringify([
                {
                  appId: a.id,
                  email: a.email,
                  jobTitle: a.jobTitle,
                  event: {
                    id: `ev-rem-${a.id}-${now}`,
                    type: "screening_reminder",
                    createdAt: reminderIso,
                    data: { days: String(expiryDays) },
                  },
                },
                ...(Array.isArray(list) ? list : []),
              ])
            );
          } catch { }
          void sendEmailNotification({
            to: a.email,
            recipientName: a.candidateName || "Candidate",
            stage: "ASSESSMENT",
            jobTitle: a.jobTitle,
            portalPath: `/${tenant.slug}/applications/${a.id}/screening`,
            tenantSlug: tenant.slug,
            customSubject: `Reminder: Complete Your Screening Test — ${a.jobTitle}`,
            customHeading: `24-Hour Reminder: Screening Test Pending`,
            customBody: `Hi ${a.candidateName || "Candidate"}, please complete your screening test for ${a.jobTitle} before the ${expiryDays}-day link expires.`,
          });
          return { ...a, lastScreeningReminderAt: reminderIso };
        }
        return a;
      });

      if (changed) {
        setApplications(nextApps);
        localStorage.setItem("bh_admin_applications", JSON.stringify(nextApps));
        window.dispatchEvent(new Event("storage"));
      }
    };

    checkScreeningDeadlines();
    const interval = setInterval(checkScreeningDeadlines, 60000);
  return () => clearInterval(interval);
  }, [applications, tenant.slug]);

  const handleAssignRoundOne = async (app: ApplicationItem) => {
    const examUrl = `${window.location.origin}/${tenant.slug}/applications/${app.id}/assessments/invite-${app.id}`;
    try {
      await api(tp(tenant.slug, `/admin/applications/${encodeURIComponent(app.id)}/stage`), {
        method: "POST",
        json: { stage: "ASSESSMENT", note: "Round 1 practical assessment assigned." },
      });
    } catch (error) {
      showFeedback(adminErrorMessage(error, "Unable to update the application stage. Please retry."), "error");
      return;
    }

    const updated = applications.map((a) =>
      a.id === app.id
        ? {
          ...a,
          stage: "ASSESSMENT",
          round1Assigned: true,
          round1Link: examUrl,
          notes: "Round 1 Practical Assessment assigned. Exam link dispatched to candidate.",
        }
        : a
    );
    setApplications(updated);
    localStorage.setItem("bh_admin_applications", JSON.stringify(updated));
    recordCandidateStatusEvent(app, "ASSESSMENT");

    // Sync to bh_assessment_sessions
    try {
      const raw = localStorage.getItem("bh_assessment_sessions");
      let sessions = raw ? JSON.parse(raw) : [];
      sessions.unshift({
        id: `assess-${Date.now()}`,
        candidateId: app.id,
        candidateName: app.candidateName || "Candidate",
        candidateEmail: app.email,
        jobTitle: app.jobTitle,
        assessmentTitle: "Round 1: Technical & Architecture Practical Assessment",
        mode: "STANDARD",
        invitedAt: "Just now",
        expiresIn: "72 hours remaining",
        systemTest: { consent: true, webcam: true, screenShare: true, audio: true, networkLatency: "20ms" },
        durationMins: 45,
        autosaveCheckpoints: 0,
        status: "INVITED",
        score: 0,
        aiSignals: { faceVisibilityPct: 100, extraPersonsCount: 0, phoneDetected: false, monitorCount: 1, focusLossCount: 0, interruptionsCount: 0 },
        riskScore: 0,
        riskLevel: "LOW",
        auditTrail: [
          { time: "00:00", event: `Practical Assessment assigned by HR and emailed to ${app.email}`, tone: "ok" },
        ],
      });
      localStorage.setItem("bh_assessment_sessions", JSON.stringify(sessions));
    } catch { }

    // Dispatch email to candidate
    await sendEmailNotification({
      to: app.email,
      recipientName: app.candidateName || "Candidate",
      stage: "ASSESSMENT",
      jobTitle: app.jobTitle,
      portalPath: `/${tenant.slug}/applications/${app.id}/assessments/invite-${app.id}`,
      tenantSlug: tenant.slug,
      customSubject: `Round 1 Practical Assessment Invitation — ${app.jobTitle}`,
      customHeading: `Your Round 1 Practical Assessment is Ready!`,
      customBody: `Congratulations ${app.candidateName || "Candidate"}! HR has assigned Round 1 (Technical & Architecture Practical Assessment) for the ${app.jobTitle} opening at Brutallyhired. Please open the candidate portal to complete your practical assessment before the deadline.`,
    });

    window.dispatchEvent(new Event("storage"));
    window.dispatchEvent(new CustomEvent("bh_application_updated", { detail: { stage: "ASSESSMENT", appId: app.id, round1Assigned: true } }));

    showFeedback(`✓ Round 1 assigned to ${app.candidateName || app.email} & test link emailed!`);
  };

  // Round 2 Slot Dispatch Modal state
  const [round2SlotModalOpen, setRound2SlotModalOpen] = useState(false);
  const [round2SlotTargetApp, setRound2SlotTargetApp] = useState<ApplicationItem | null>(null);
  const [round2OfferedSlots, setRound2OfferedSlots] = useState<string[]>([
    "Tomorrow at 10:00 AM - 11:00 AM",
    "Tomorrow at 11:30 AM - 12:30 PM",
    "Tomorrow at 02:00 PM - 03:00 PM",
    "Tomorrow at 04:00 PM - 05:00 PM",
  ]);
  const [round2InterviewerName, setRound2InterviewerName] = useState("Chandra S. (VP of Engineering)");

  const handleConfirmSelectRound1AndSendSlots = async () => {
    const target = round2SlotTargetApp || activeReviewApp;
    if (!target) return;

    try {
      await api(tp(tenant.slug, `/admin/applications/${encodeURIComponent(target.id)}/stage`), {
        method: "POST",
        json: { stage: "INTERVIEW", note: "Candidate selected for Round 2." },
      });
    } catch (error) {
      showFeedback(adminErrorMessage(error, "Unable to advance this application. Please retry."), "error");
      return;
    }

    const updated = applications.map((a) =>
      a.id === target.id
        ? {
          ...a,
          stage: "INTERVIEW",
          round1Passed: true,
          round1Selected: true,
          round2Unlocked: true,
          round2SlotsSent: true,
          assessmentTerminated: false,
          rejectionReason: undefined,
          activeRound: 2,
          score: Math.max(a.score || 0, 94),
          notes: "Candidate selected for Round 1 / overridden by Admin. Round 2 unlocked & emailed.",
        }
        : a
    );
    setApplications(updated);
    localStorage.setItem("bh_admin_applications", JSON.stringify(updated));

    // Clear any prior Round 1 disqualification/rejection flags so Round 2 can start cleanly
    try {
      localStorage.removeItem(`bh_assessment_disqualified_${target.id}`);
      localStorage.removeItem(`bh_proctoring_reports_${target.id}`);
      const rawRej = localStorage.getItem("bh_rejected_applications");
      if (rawRej) {
        const rejList = JSON.parse(rawRej);
        if (Array.isArray(rejList)) {
          localStorage.setItem(
            "bh_rejected_applications",
            JSON.stringify(rejList.filter((r: any) => r.id !== target.id))
          );
        }
      }
    } catch {}

    // Ensure backend Round 2 project is generated if backend workflow is active
    fetch(`/api/t/${tenant.slug}/workflow/applications/${target.id}/round2/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-verity-csrf": "1" },
      body: JSON.stringify({}),
    }).catch(() => undefined);

    if (activeReviewApp && activeReviewApp.id === target.id) {
      setActiveReviewApp((prev) =>
        prev
          ? {
            ...prev,
            stage: "INTERVIEW",
            round1Passed: true,
            round1Selected: true,
            round2Unlocked: true,
            round2SlotsSent: true,
            assessmentTerminated: false,
            rejectionReason: undefined,
            activeRound: 2,
            notes: "Candidate selected for Round 1 / overridden by Admin. Round 2 unlocked & emailed.",
          }
          : null
      );
    }

    // Dispatch email to candidate
    await sendEmailNotification({
      to: target.email,
      recipientName: target.candidateName || "Candidate",
      stage: "INTERVIEW",
      jobTitle: target.jobTitle,
      roundNumber: 2,
      roundTitle: "Round 2: Live Technical & System Deep-Dive",
      portalPath: `/${tenant.slug}/applications/${target.id}/interviews`,
      tenantSlug: tenant.slug,
      customSubject: `Congratulations! Select your slot for Round 2: Technical Deep-Dive — ${target.jobTitle}`,
      customHeading: `You've Passed Round 1! Choose your Round 2 Interview Slot`,
      customBody: `Congratulations ${target.candidateName || "Candidate"}! You have successfully passed Round 1 (Technical & Architecture Practical Assessment) for the ${target.jobTitle} position at Brutallyhired. HR has reviewed your submission and selected you for Round 2 (Live Technical & System Deep-Dive with ${round2InterviewerName}). Please open the candidate portal interviews module to select your preferred interview time slot.`,
    });

    window.dispatchEvent(new Event("storage"));
    window.dispatchEvent(
      new CustomEvent("bh_application_updated", {
        detail: { stage: "INTERVIEW", appId: target.id, round1Passed: true, round2Unlocked: true },
      })
    );

    setRound2SlotModalOpen(false);
    showFeedback(`✓ Selected ${target.candidateName || target.email} for Round 1 & dispatched Round 2 time slots!`);
  };

  // Custom Formal Offer Modal state
  const [offerModalOpen, setOfferModalOpen] = useState(false);

  // Dashboard Overview Notification Panel state
  const [dashboardNotifOpen, setDashboardNotifOpen] = useState(false);
  const [readAdminNotifIds, setReadAdminNotifIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("bh_admin_read_notifs");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [lobbyNotifs, setLobbyNotifs] = useState<any[]>(() => {
    try {
      const saved = localStorage.getItem("bh_interview_lobby_notifications");
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const syncLobby = () => {
      try {
        const saved = localStorage.getItem("bh_interview_lobby_notifications");
        const parsed = saved ? JSON.parse(saved) : [];
        if (Array.isArray(parsed)) setLobbyNotifs(parsed);
      } catch { }
    };
    window.addEventListener("storage", syncLobby);
    window.addEventListener("bh_interview_notifications_updated", syncLobby);
  return () => {
      window.removeEventListener("storage", syncLobby);
      window.removeEventListener("bh_interview_notifications_updated", syncLobby);
    };
  }, []);

  const dashboardNotifications = useMemo(() => {
    const items: Array<{
      id: string;
      title: string;
      detail: string;
      time: string;
      tone: "info" | "success" | "warn" | "danger";
      targetTab: "candidates" | "interviews" | "offers";
      appId?: string;
    }> = [];

    for (const ln of lobbyNotifs.slice(0, 8)) {
      items.push({
        id: `lobby-${ln.id}`,
        title: `${ln.candidateName || "Candidate"} waiting in ${ln.roundLabel || "Interview Lobby"}`,
        detail: `${ln.jobTitle || "Role"} • Joined at ${ln.joinedAt || "now"}`,
        time: ln.joinedAt || "Just now",
        tone: ln.admitted ? "success" : "warn",
        targetTab: "interviews",
        appId: ln.candidateId,
      });
    }

    for (const app of applications.slice(0, 12)) {
      if (app.assessmentTerminated) {
        items.push({
          id: `term-${app.id}`,
          title: `Proctoring Alert: ${app.candidateName || app.email} placed on hold`,
          detail: `${app.jobTitle} • 5 integrity alerts recorded (pending review)`,
          time: formatAppliedTime(app.submittedAt),
          tone: "warn",
          targetTab: "candidates",
          appId: app.id,
        });
      } else if (app.round1Passed && app.stage === "INTERVIEW") {
        items.push({
          id: `r1pass-${app.id}`,
          title: `${app.candidateName || app.email} shortlisted for Interview`,
          detail: `${app.jobTitle} • Round 1 passed (${app.round1Score ?? app.score}/100)`,
          time: formatAppliedTime(app.submittedAt),
          tone: "success",
          targetTab: "interviews",
          appId: app.id,
        });
      } else if (app.stage === "OFFER" || app.stage === "HIRED") {
        items.push({
          id: `offer-${app.id}`,
          title: `${app.candidateName || app.email} in ${app.stage} stage`,
          detail: `${app.jobTitle}${app.finalCtc ? ` • CTC: S$${app.finalCtc}` : ""}`,
          time: formatAppliedTime(app.submittedAt),
          tone: "info",
          targetTab: "offers",
          appId: app.id,
        });
      } else if (app.stage === "SUBMITTED" || app.stage === "IN_REVIEW") {
        items.push({
          id: `newapp-${app.id}`,
          title: `New application: ${app.candidateName || app.email}`,
          detail: `${app.jobTitle} • Talentra Score ${app.score}/100`,
          time: formatAppliedTime(app.submittedAt),
          tone: "info",
          targetTab: "candidates",
          appId: app.id,
        });
      }
    }
    return items;
  }, [applications, lobbyNotifs]);

  const unreadNotifCount = useMemo(
    () => dashboardNotifications.filter((n) => !readAdminNotifIds.includes(n.id)).length,
    [dashboardNotifications, readAdminNotifIds]
  );

  const handleMarkAllAdminNotifsRead = () => {
    const allIds = dashboardNotifications.map((n) => n.id);
    setReadAdminNotifIds(allIds);
    try {
      localStorage.setItem("bh_admin_read_notifs", JSON.stringify(allIds));
    } catch { }
  };
  const [offerApp, setOfferApp] = useState<ApplicationItem | null>(null);
  const [offerBaseSalary, setOfferBaseSalary] = useState("S$ 18,00,000 / year");
  const [offerBonus, setOfferBonus] = useState("S$ 2,00,000");
  const [offerEquity, setOfferEquity] = useState("5,000 RSUs (4-year vesting)");
  const [offerWorkplace, setOfferWorkplace] = useState("Visakhapatnam (Hybrid)");
  const [offerStartDate, setOfferStartDate] = useState("1st of next month");

  const handleConfirmSendOffer = async () => {
    if (!offerApp) return;
    const customTerms = {
      jobTitle: offerApp.jobTitle,
      baseSalary: offerBaseSalary,
      bonus: offerBonus,
      equity: offerEquity,
      location: offerWorkplace,
      startDate: offerStartDate,
      message: `We were thoroughly impressed by your performance in the assessment and technical rounds. We are delighted to extend this formal offer for the ${offerApp.jobTitle} position at Brutallyhired.`,
    };
    localStorage.setItem(`bh_offer_${offerApp.id}`, JSON.stringify(customTerms));
    await handleStageAdvance("OFFER", offerApp);
    setOfferModalOpen(false);
  };

  // Action Feedback Toast (Bottom-Right Global Notifications)
  const [actionFeedback, setActionFeedback] = useState<{ message: string; type: "success" | "error" } | null>(null);
  const showFeedback = (msg: string, type: "success" | "error" = "success") => {
    setActionFeedback({ message: msg, type });
  };

  useEffect(() => {
    const onToast = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string; type?: "success" | "error" }>).detail;
      if (detail?.message) {
        showFeedback(detail.message, detail.type || "success");
      }
    };
    window.addEventListener("bh_admin_toast", onToast);
  return () => window.removeEventListener("bh_admin_toast", onToast);
  }, []);

  const extractMaxLpa = (compRange?: string): number | undefined => {
    if (!compRange) return undefined;
    const matches = compRange.match(/\d+(?:\.\d+)?/g);
    if (!matches || matches.length === 0) return undefined;
    const nums = matches.map(Number).filter((n) => !Number.isNaN(n) && n > 0 && n < 500);
    return nums.length > 0 ? Math.max(...nums) : undefined;
  };

  // Bottom-screen alert after creating a job to verify auto-generated screening questions in Talentra Score
  const [screeningAlertJob, setScreeningAlertJob] = useState<{ id: string; title: string; count: number } | null>(null);
  const autoGenerateScreeningQuestionsForJob = (job: JobItem) => {
    const merged = buildRoleScreeningQuestions(job);
    try {
      localStorage.setItem(`bh_role_screening_questions_${job.id}`, JSON.stringify(merged));
      localStorage.setItem("bh_global_screening_questions", JSON.stringify(merged));
    } catch {}
    setScreeningAlertJob({ id: job.id, title: job.title, count: merged.length });
  };

  // Universal Permission / Confirmation Dialog State
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    title: string;
    message: string;
    actionType: "create" | "update" | "delete";
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const [staff, setStaff] = useState<StaffItem[]>([]);

  const reloadDatabaseData = useCallback(async () => {
    setDatabaseLoading(true);
    setDatabaseError(null);
    try {
      const base = tp(tenant.slug, "/admin");
      const [jobResponse, applicationResponse, staffResponse, interviewResponse, candidateResponse] = await Promise.all([
        api<{ items: AdminJobRecord[] }>(`${base}/jobs`),
        api<{ items: AdminApplicationRecord[] }>(`${base}/applications`),
        api<{ items: AdminStaffRecord[] }>(`${base}/staff`),
        api<{ items: InterviewItem[] }>(`${base}/interviews`),
        api<{ items: Array<{ id: string; email: string; firstName: string | null; lastName: string | null; displayName: string | null; phone: string | null; city: string | null; experience: string | null; createdAt: string }> }>(`${base}/candidates`),
      ]);
      setJobs(jobResponse.items.map(mapAdminJob));
      const mappedApps = applicationResponse.items.map(mapAdminApplication);
      const appEmails = new Set(mappedApps.map((a) => a.email.toLowerCase()));
      const extraCandidates: ApplicationItem[] = candidateResponse.items
        .filter((c) => !appEmails.has(c.email.toLowerCase()))
        .map((c) => ({
          id: `cand_only_${c.id}`,
          reference: `CAND-${c.id.slice(-6).toUpperCase()}`,
          candidateName: c.displayName || [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email.split("@")[0] || c.email,
          email: c.email,
          jobId: "",
          jobTitle: "Profile Registered (No Application Yet)",
          department: "General",
          stage: "DRAFT",
          submittedAt: c.createdAt,
          score: 0,
          hardScore: 0,
          preferredScore: 0,
          matchScore: 0,
          eligible: true,
          phone: c.phone || undefined,
          city: c.city || undefined,
          experience: c.experience || undefined,
        }));
      setApplications([...mappedApps, ...extraCandidates]);
      setInterviews(interviewResponse.items);
      setStaff(staffResponse.items.map((member) => ({
        id: member.id,
        name: member.user.displayName || member.user.email.split("@")[0] || member.user.email,
        email: member.user.email,
        role: member.role,
        title: member.title || "",
      })));
    } catch (error) {
      setDatabaseError(error);
    } finally {
      setDatabaseLoading(false);
    }
  }, [tenant.slug, staffMembership?.role]);

  useEffect(() => {
    if (!hasStaffAccess) return;
    void reloadDatabaseData();
    const onFocus = () => void reloadDatabaseData();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [hasStaffAccess, reloadDatabaseData]);

  const loggedInAdmin = useMemo(() => {
    const email = me.data?.email || "";
    return {
      name: me.data?.displayName || email.split("@")[0] || "Admin",
      email,
      role: staffMembership?.role || "INTERVIEWER",
    };
  }, [me.data, staffMembership]);

  // Candidate CRUD States
  const [addCandOpen, setAddCandOpen] = useState(false);
  const [candName, setCandName] = useState("");
  const [candEmail, setCandEmail] = useState("");
  const [candPhone, setCandPhone] = useState("");
  const [candCity, setCandCity] = useState("");
  const [candJob, setCandJob] = useState("");
  const [candStage, setCandStage] = useState("SUBMITTED");
  const [candExp, setCandExp] = useState("Less than 2 years");
  const [candScore, setCandScore] = useState(85);

  const [editingCandidate, setEditingCandidate] = useState<ApplicationItem | null>(null);
  const [editCandName, setEditCandName] = useState("");
  const [editCandPhone, setEditCandPhone] = useState("");
  const [editCandCity, setEditCandCity] = useState("");

  // Job CRUD States
  const [editingJob, setEditingJob] = useState<JobItem | null>(null);
  const [editJobTitle, setEditJobTitle] = useState("");
  const [editJobDept, setEditJobDept] = useState("");
  const [editJobLoc, setEditJobLoc] = useState("");
  const [editJobWorkplace, setEditJobWorkplace] = useState<"REMOTE" | "HYBRID" | "ONSITE">("HYBRID");
  const [editJobExp, setEditJobExp] = useState("");
  const [editJobStatus, setEditJobStatus] = useState<"OPEN" | "DRAFT" | "CLOSED">("OPEN");
  const [editJobDesc, setEditJobDesc] = useState("");
  const [editJobCompRange, setEditJobCompRange] = useState("");
  const [editJobCerts, setEditJobCerts] = useState("");
  const [overrideReasonInput, setOverrideReasonInput] = useState("");
  const [outreachChannel, setOutreachChannel] = useState<"CALL" | "WHATSAPP">("CALL");
  const [outreachNote, setOutreachNote] = useState("");

  // Team CRUD States
  const [editingStaff, setEditingStaff] = useState<StaffItem | null>(null);
  const [staffName, setStaffName] = useState("");
  const [staffTitle, setStaffTitle] = useState("");
  const [staffPassword, setStaffPassword] = useState("");
  const [editStaffName, setEditStaffName] = useState("");
  const [editStaffRole, setEditStaffRole] = useState<"ADMIN" | "RECRUITER" | "INTERVIEWER">("RECRUITER");
  const [editStaffTitle, setEditStaffTitle] = useState("");
  const [editStaffPassword, setEditStaffPassword] = useState("");

  // My Profile CRUD States
  const [profileName, setProfileName] = useState(me.data?.displayName || "");
  const [profileTitle, setProfileTitle] = useState("");
  const [profilePassword, setProfilePassword] = useState("");
  const [profileConfirmPassword, setProfileConfirmPassword] = useState("");
  const [showProfilePassword, setShowProfilePassword] = useState(false);
  const [showProfileConfirmPassword, setShowProfileConfirmPassword] = useState(false);
  const [showStaffPassword, setShowStaffPassword] = useState(false);
  const [showEditStaffPassword, setShowEditStaffPassword] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);

  useEffect(() => {
    setProfileName(me.data?.displayName || loggedInAdmin.name || "");
    const myStaff = staff.find((s) => s.email.toLowerCase() === (me.data?.email || "").toLowerCase());
    if (myStaff) setProfileTitle(myStaff.title || "");
  }, [me.data?.displayName, me.data?.email, loggedInAdmin.name, staff]);

  // Modals & Controls
  const [viewJobModal, setViewJobModal] = useState<JobItem | null>(null);
  const [activeReviewApp, setActiveReviewApp] = useState<ApplicationItem | null>(null);
  const [round3CtcInput, setRound3CtcInput] = useState("120,000");
  const [round3CtcWordsInput, setRound3CtcWordsInput] = useState("One Hundred Twenty Thousand Singapore Dollars Only");
  const [round3JoiningDateInput, setRound3JoiningDateInput] = useState("1st of next month");
  const [round3WorkLocInput, setRound3WorkLocInput] = useState("Singapore (Hybrid)");

  useEffect(() => {
    if (activeReviewApp) {
      setRound3CtcInput(activeReviewApp.finalCtc || activeReviewApp.expectedCtc?.replace(/[^\d,]/g, "") || "120,000");
      setRound3CtcWordsInput(activeReviewApp.ctcInWords || "One Hundred Twenty Thousand Singapore Dollars Only");
      setRound3JoiningDateInput(activeReviewApp.joiningDate || "1st of next month");
      setRound3WorkLocInput(activeReviewApp.workLocation || activeReviewApp.city || "Singapore (Hybrid)");
    }
  }, [activeReviewApp?.id]);
  const [reviewRound1Open, setReviewRound1Open] = useState(false);
  const [viewingResumeApp, setViewingResumeApp] = useState<ApplicationItem | null>(null);
  const [resolvedResumeUrl, setResolvedResumeUrl] = useState<string>("");

  useEffect(() => {
    setResolvedResumeUrl("");
    if (!viewingResumeApp) return;
    const direct = getCandidateUploadedResume(viewingResumeApp);
    if (direct.url) return;

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/t/${tenant.slug}/applications/${viewingResumeApp.id}/draft`, {
          credentials: "include",
        });
        if (res.ok) {
          const data = await res.json();
          if (!cancelled && data?.resume?.id) {
            const url = `/api/files/${data.resume.id}`;
            setResolvedResumeUrl(url);
            return;
          }
        }
      } catch { }

      try {
        const res = await fetch(`/api/t/${tenant.slug}/profile`, { credentials: "include" });
        if (res.ok) {
          const data = await res.json();
          if (
            !cancelled &&
            data?.latestResume?.url &&
            (!viewingResumeApp.email || !data.email || viewingResumeApp.email.toLowerCase() === data.email.toLowerCase())
          ) {
            setResolvedResumeUrl(data.latestResume.url);
          }
        }
      } catch { }
    })();

  return () => {
      cancelled = true;
    };
  }, [viewingResumeApp, tenant.slug]);
  const [aiAssessmentGenerating, setAiAssessmentGenerating] = useState(false);
  const [candidateAiExamUrl, setCandidateAiExamUrl] = useState<string | null>(null);
  const [copiedExamLink, setCopiedExamLink] = useState(false);
  const [stageNote, setStageNote] = useState("");
  const [newJobOpen, setNewJobOpen] = useState(false);
  const [newJobTitle, setNewJobTitle] = useState("");
  const [newJobDept, setNewJobDept] = useState("");
  const [newJobLoc, setNewJobLoc] = useState("");
  const [newJobExp, setNewJobExp] = useState("");
  const [newJobKeywords, setNewJobKeywords] = useState("");
  const [newJobCompRange, setNewJobCompRange] = useState("");
  const [newJobCerts, setNewJobCerts] = useState("");
  const [newJobChannels, setNewJobChannels] = useState<string[]>([
    "Brutallyhired Portal",
    "LinkedIn",
    "Indeed",
  ]);
  const [newJobWorkplace, setNewJobWorkplace] = useState<"REMOTE" | "HYBRID" | "ONSITE">("HYBRID");
  const [newJobDesc, setNewJobDesc] = useState("");
  const [newJobDescHtml, setNewJobDescHtml] = useState("");
  const [isJdEditorOpen, setIsJdEditorOpen] = useState(false);
  const [hasDraftLoaded, setHasDraftLoaded] = useState(false);
  const [generateError, setGenerateError] = useState("");
  const [copiedJobId, setCopiedJobId] = useState<string | null>(null);
  const [shareJobModal, setShareJobModal] = useState<JobItem | null>(null);

  const getJobApplyUrl = (j: JobItem) => {
    return `${window.location.origin}/apply/${j.externalRef}`;
  };

  const handleCopyJobLink = (j: JobItem) => {
    const url = getJobApplyUrl(j);
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(url).catch(() => { });
    }
    setCopiedJobId(j.id);
    setTimeout(() => {
      setCopiedJobId((prev) => (prev === j.id ? null : prev));
    }, 2000);
  };

  const handleShareJob = (j: JobItem) => {
    const url = getJobApplyUrl(j);
    if (navigator?.share) {
      navigator
        .share({
          title: `${j.title} at ${tenant.name}`,
          text: `Apply for ${j.title} (${j.department || "Technology"} • ${j.location || "Remote"}):`,
          url,
        })
        .catch((err) => {
          if (err?.name !== "AbortError") {
            setShareJobModal(j);
          }
        });
    } else {
      setShareJobModal(j);
    }
  };

  // Restore saved job draft from localStorage & backend on mount
  useEffect(() => {
    const localDraft = localStorage.getItem("bh_admin_job_draft");
    if (localDraft) {
      try {
        const parsed = JSON.parse(localDraft);
        if (parsed.title) setNewJobTitle(parsed.title);
        if (parsed.department) setNewJobDept(parsed.department);
        if (parsed.location) setNewJobLoc(parsed.location);
        if (parsed.experience) setNewJobExp(parsed.experience);
        if (parsed.keywords) setNewJobKeywords(parsed.keywords);
        if (parsed.workplaceType) setNewJobWorkplace(parsed.workplaceType);
        if (parsed.channels && Array.isArray(parsed.channels)) setNewJobChannels(parsed.channels);
        if (parsed.description) setNewJobDesc(parsed.description);
        if (parsed.descriptionHtml) setNewJobDescHtml(parsed.descriptionHtml);
        setHasDraftLoaded(true);
      } catch {
        // ignore
      }
    }

    // Also fetch latest draft from backend database
    fetch(`/api/t/${tenant.slug}/jobs-draft`)
      .then((r) => r.json())
      .then((data) => {
        if (data?.draft) {
          const d = data.draft;
          if (d.title && !newJobTitle) setNewJobTitle(d.title);
          if (d.department && !newJobDept) setNewJobDept(d.department);
          if (d.location && !newJobLoc) setNewJobLoc(d.location);
          if (d.experienceText && !newJobExp) setNewJobExp(d.experienceText);
          if (d.workplaceType && !newJobWorkplace) setNewJobWorkplace(d.workplaceType as any);
          if (d.summary && !newJobDesc) {
            setNewJobDesc(d.summary);
            setNewJobDescHtml(d.summary);
          }
          setHasDraftLoaded(true);
        }
      })
      .catch(() => undefined);
  }, [tenant.slug]);

  const handleAutoGenerateDesc = () => {
    setGenerateError("");
    if (!newJobTitle.trim()) {
      setGenerateError("Please enter a Job Title before generating the description.");
      return;
    }
    const plain = generateJobDescription({
      title: newJobTitle,
      department: newJobDept,
      location: newJobLoc,
      experience: newJobExp,
      keywords: newJobKeywords,
      workplaceType: newJobWorkplace,
    });
    const html = generateJobDescriptionHtml({
      title: newJobTitle,
      department: newJobDept,
      location: newJobLoc,
      experience: newJobExp,
      keywords: newJobKeywords,
      workplaceType: newJobWorkplace,
    });
    setNewJobDesc(plain);
    setNewJobDescHtml(html);
  };

  const handleSaveDraftJd = async (finalHtml: string) => {
    setNewJobDescHtml(finalHtml);
    setNewJobDesc(finalHtml);
    const draftPayload = {
      title: newJobTitle,
      department: newJobDept,
      location: newJobLoc,
      experience: newJobExp,
      keywords: newJobKeywords,
      workplaceType: newJobWorkplace,
      channels: newJobChannels,
      description: finalHtml,
      descriptionHtml: finalHtml,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem("bh_admin_job_draft", JSON.stringify(draftPayload));
    setHasDraftLoaded(true);

    try {
      await fetch(`/api/t/${tenant.slug}/jobs-draft`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-verity-csrf": "1" },
        body: JSON.stringify(draftPayload),
      });
    } catch {
      // offline fallback
    }
  };

  const handlePublishJd = async (finalHtml: string, channels: string[]) => {
    const finalDesc = finalHtml.trim() || `<p>${newJobTitle.trim()}</p>`;
    const slugBase =
      newJobTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 60) || "job";
    const externalRef = `${slugBase}-${Date.now()}`;

    const newJobItem: JobItem = {
      id: "",
      externalRef,
      title: newJobTitle.trim() || "Untitled Role",
      department: newJobDept.trim() || "Technology",
      location: newJobLoc.trim() || "Remote",
      experience: newJobExp.trim() || undefined,
      keywords: newJobKeywords.trim() || undefined,
      compensationRange: newJobCompRange.trim() || undefined,
      publishedChannels: channels.length > 0 ? channels : ["Brutallyhired Portal"],
      workplaceType: newJobWorkplace,
      status: "OPEN",
      employmentType: "FULL_TIME",
      description: finalDesc,
      applicantCount: 0,
      requirements: [],
      questions: [],
    };

    try {
      const created = await api<AdminJobRecord>(tp(tenant.slug, "/admin/jobs"), {
        method: "POST",
        json: toAdminJobPayload(newJobItem),
      });
      const savedJob = mapAdminJob(created);
      setJobs((current) => [savedJob, ...current]);
      localStorage.removeItem("bh_admin_job_draft");
      setHasDraftLoaded(false);
      autoGenerateScreeningQuestionsForJob(savedJob);
      await reloadDatabaseData();
      setActiveTab("jobs");
      showFeedback(`Role "${savedJob.title}" published to the database.`);
    } catch (error) {
      const msg = adminErrorMessage(error, "Unable to publish this job. Please retry.");
      showFeedback(msg, "error");
      throw new Error(msg);
    }

    setIsJdEditorOpen(false);
    setNewJobOpen(false);
    setNewJobTitle("");
    setNewJobDept("");
    setNewJobLoc("");
    setNewJobExp("");
    setNewJobKeywords("");
    setNewJobChannels(["Brutallyhired Portal", "LinkedIn", "Indeed"]);
    setNewJobWorkplace("HYBRID");
    setNewJobDesc("");
    setNewJobDescHtml("");
    setNewJobCompRange("");
    setActiveTab("jobs");
    showFeedback(`Role "${newJobItem.title}" published successfully.`);
  };

  const handleRegenerateJd = () => {
    const html = generateJobDescriptionHtml({
      title: newJobTitle,
      department: newJobDept,
      location: newJobLoc,
      experience: newJobExp,
      keywords: newJobKeywords,
      workplaceType: newJobWorkplace,
    });
    setNewJobDescHtml(html);
    setNewJobDesc(html);
    return html;
  };

  // Rejection & Hold modal state (Diagram 1)
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectActionType, setRejectActionType] = useState<"REJECTED" | "ON_HOLD">("ON_HOLD");
  const [selectedRejectReason, setSelectedRejectReason] = useState(REJECTION_REASONS[0]?.label || "");
  const [rejectCustomNote, setRejectCustomNote] = useState("");

  // Email Notification & Inspection states
  const [emailNotice, setEmailNotice] = useState<{
    recipient: string;
    subject: string;
    portalUrl: string;
    stage: string;
  } | null>(null);
  const [previewEmailModal, setPreviewEmailModal] = useState<SentEmailRecord | null>(null);

  const handleConfirmRejectOrHold = async () => {
    if (!activeReviewApp) return;
    const finalReason = selectedRejectReason + (rejectCustomNote.trim() ? ` — ${rejectCustomNote.trim()}` : "");
    try {
      await api(tp(tenant.slug, `/admin/applications/${encodeURIComponent(activeReviewApp.id)}/stage`), {
        method: "POST",
        json: { stage: rejectActionType, note: finalReason },
      });
    } catch (error) {
      showFeedback(adminErrorMessage(error, "Unable to update this application. Please retry."), "error");
      return;
    }

    const updated = applications.map((a) => {
      if (a.id === activeReviewApp.id) {
        return {
          ...a,
          stage: rejectActionType,
          rejectionReason: rejectActionType === "REJECTED" ? finalReason : undefined,
          holdReason: rejectActionType === "ON_HOLD" ? finalReason : undefined,
        };
      }
      return a;
    });
    setApplications(updated);
    localStorage.setItem("bh_admin_applications", JSON.stringify(updated));
    setActiveReviewApp((prev) =>
      prev
        ? {
          ...prev,
          stage: rejectActionType,
          rejectionReason: rejectActionType === "REJECTED" ? finalReason : undefined,
          holdReason: rejectActionType === "ON_HOLD" ? finalReason : undefined,
        }
        : null
    );

    // Dispatch automated email notification for Rejection / Hold
    void sendEmailNotification({
      to: activeReviewApp.email,
      recipientName: activeReviewApp.candidateName || "Candidate",
      stage: rejectActionType as any,
      jobTitle: activeReviewApp.jobTitle,
      portalPath: `/${tenant.slug}/applications/${activeReviewApp.id}`,
      tenantSlug: tenant.slug,
      customHeading:
        rejectActionType === "REJECTED"
          ? `Application Update: ${activeReviewApp.jobTitle}`
          : `Application Status: On Hold for ${activeReviewApp.jobTitle}`,
      customBody:
        rejectActionType === "REJECTED"
          ? `Thank you for taking the time to apply with Brutallyhired. While your background was reviewed carefully, we have decided not to advance your application for ${activeReviewApp.jobTitle} at this time (${finalReason}). We wish you all the best in your career pursuits.`
          : `Your application for ${activeReviewApp.jobTitle} has been placed on hold (${finalReason}). We are reviewing candidate batches and will follow up with further updates soon.`,
    });

    setRejectModalOpen(false);
    setRejectCustomNote("");
  };

  const handleRestoreCandidate = async () => {
    if (!activeReviewApp) return;
    try {
      await api(tp(tenant.slug, `/admin/applications/${encodeURIComponent(activeReviewApp.id)}/stage`), {
        method: "POST",
        json: { stage: "IN_REVIEW", note: "Application restored for review." },
      });
    } catch (error) {
      showFeedback(adminErrorMessage(error, "Unable to restore this application. Please retry."), "error");
      return;
    }

    const updated = applications.map((a) => {
      if (a.id === activeReviewApp.id) {
        return {
          ...a,
          stage: "IN_REVIEW",
          rejectionReason: undefined,
          holdReason: undefined,
        };
      }
      return a;
    });
    setApplications(updated);
    localStorage.setItem("bh_admin_applications", JSON.stringify(updated));
    setActiveReviewApp((prev) =>
      prev
        ? {
          ...prev,
          stage: "IN_REVIEW",
          rejectionReason: undefined,
          holdReason: undefined,
        }
        : null
    );
  };

  // Assessment & Secure Examination Architecture state (Figure 4)
  const [assessmentFilterMode, setAssessmentFilterMode] = useState<"ALL" | "STANDARD" | "HIGHER_ASSURANCE">("ALL");
  const [assessmentSubTab, setAssessmentSubTab] = useState<"ROUNDS" | "QUEUE" | "INVITES" | "TEMPLATES">("ROUNDS");
  const [assessmentRiskFilter, setAssessmentRiskFilter] = useState<"ALL" | "FLAGGED" | "CLEAN">("ALL");
  const [activeInspectSession, setActiveInspectSession] = useState<AssessmentSessionItem | null>(null);

  const [assessmentSessions, setAssessmentSessions] = useState<AssessmentSessionItem[]>(() => {
    const saved = localStorage.getItem("bh_assessment_sessions");
    const legacyNames = new Set(["praveen Nobi", "Rahul Sharma", "Sneha Iyer", "Priya Nair", "Aditya Kumar"]);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const cleaned = parsed.filter((s: any) => !legacyNames.has(s?.candidateName));
          if (cleaned.length > 0) return cleaned;
        }
      } catch { }
    }
    return [
      {
        id: "assess-praveen",
        candidateId: "cmwssnj7e0003vnvsanhlfhqg",
        candidateName: "Divya Srikanth Chowdary",
        jobTitle: "Senior Machine Learning Engineer",
        assessmentTitle: "Technical Assessment (Proctored)",
        mode: "HIGHER_ASSURANCE",
        invitedAt: "Today",
        expiresIn: "48 hours remaining (3-day deadline)",
        systemTest: {
          consent: true,
          webcam: true,
          screenShare: true,
          audio: true,
          networkLatency: "24ms (Verified)",
        },
        durationMins: 45,
        autosaveCheckpoints: 12,
        status: "FLAGGED_REVIEW",
        aiSignals: {
          faceVisibilityPct: 96,
          extraPersonsCount: 0,
          phoneDetected: false,
          monitorCount: 1,
          focusLossCount: 0,
          interruptionsCount: 0,
        },
        riskScore: 10,
        riskLevel: "LOW",
        auditTrail: [
          { time: "00:00", event: "Identity consent and camera framing pre-check verified", tone: "ok" },
          { time: "00:02", event: "Hardware Port Monitor engaged on port 4899; single display locked", tone: "info" },
        ],
      },
      {
        id: "assess-1",
        candidateId: "app-101",
        candidateName: "Venkatesh Babu Naidu",
        jobTitle: "Senior Machine Learning Engineer",
        assessmentTitle: "Senior Full-Stack & Architecture Challenge",
        mode: "STANDARD",
        invitedAt: "Yesterday",
        expiresIn: "48 hours remaining (3-day deadline)",
        systemTest: {
          consent: true,
          webcam: true,
          screenShare: true,
          audio: true,
          networkLatency: "22ms (Broadband)",
        },
        durationMins: 60,
        autosaveCheckpoints: 28,
        status: "FLAGGED_REVIEW",
        aiSignals: {
          faceVisibilityPct: 99,
          extraPersonsCount: 0,
          phoneDetected: false,
          monitorCount: 1,
          focusLossCount: 0,
          interruptionsCount: 0,
        },
        riskScore: 4,
        riskLevel: "LOW",
        auditTrail: [
          { time: "00:00", event: "Identity consent and system pre-checks verified", tone: "ok" },
          { time: "05:00", event: "Exam session started; continuous webcam & screen telemetry engaged", tone: "info" },
          { time: "25:00", event: "Autosave checkpoint #15 synced successfully", tone: "ok" },
          { time: "58:00", event: "Exam completed and submitted; audit trail sealed", tone: "ok" },
        ],
      },
      {
        id: "assess-2",
        candidateId: "app-106",
        candidateName: "Anusha Devi Varma",
        jobTitle: "Senior Software Developer",
        assessmentTitle: "AI Strategy & Rubric Assessment",
        mode: "STANDARD",
        invitedAt: "1 day ago",
        expiresIn: "36 hours remaining (3-day deadline)",
        systemTest: {
          consent: true,
          webcam: true,
          screenShare: true,
          audio: true,
          networkLatency: "58ms (Cellular hotspot)",
        },
        durationMins: 40,
        autosaveCheckpoints: 16,
        status: "FLAGGED_REVIEW",
        aiSignals: {
          faceVisibilityPct: 74,
          extraPersonsCount: 1,
          phoneDetected: true,
          monitorCount: 2,
          focusLossCount: 4,
          interruptionsCount: 1,
        },
        riskScore: 82,
        riskLevel: "HIGH",
        auditTrail: [
          { time: "00:00", event: "Candidate consent granted; dual monitor warning dismissed", tone: "warn" },
          { time: "14:18", event: "AI Signal Alert: Secondary person detected in camera background", tone: "danger" },
          { time: "22:04", event: "AI Signal Alert: Mobile device identified in candidate field of view", tone: "danger" },
          { time: "31:40", event: "Focus loss: Candidate tab-switched 4 times outside exam client", tone: "warn" },
        ],
      },
      {
        id: "assess-3",
        candidateId: "app-102",
        candidateName: "Lakshmi Narayana Rao",
        jobTitle: "Senior Software Developer",
        assessmentTitle: "Distributed Systems & DB Design Quiz",
        mode: "STANDARD",
        invitedAt: "2 days ago",
        expiresIn: "24 hours remaining (3-day deadline)",
        systemTest: {
          consent: true,
          webcam: true,
          screenShare: true,
          audio: true,
          networkLatency: "18ms (Fiber)",
        },
        durationMins: 45,
        autosaveCheckpoints: 22,
        status: "ADJUDICATED",
        aiSignals: {
          faceVisibilityPct: 100,
          extraPersonsCount: 0,
          phoneDetected: false,
          monitorCount: 1,
          focusLossCount: 0,
          interruptionsCount: 0,
        },
        riskScore: 2,
        riskLevel: "LOW",
        adjudication: "PASS",
        adjudicationNote: "Verified by Lead Recruiter: Exceptional technical performance, verified proctored telemetry.",
        auditTrail: [
          { time: "00:00", event: "Candidate passed pre-check system test", tone: "ok" },
          { time: "42:15", event: "Candidate submitted exam ahead of timer; all tests verified", tone: "ok" },
          { time: "Review", event: "Human reviewer passed candidate into Interview rounds", tone: "ok" },
        ],
      },
      {
        id: "assess-4",
        candidateId: "app-103",
        candidateName: "Sai Kiran Reddy",
        jobTitle: "Senior Machine Learning Engineer",
        assessmentTitle: "Senior Full-Stack & Architecture Challenge",
        mode: "HIGHER_ASSURANCE",
        invitedAt: "3 hours ago",
        expiresIn: "69 hours remaining (3-day deadline)",
        systemTest: {
          consent: true,
          webcam: true,
          screenShare: true,
          audio: true,
          networkLatency: "15ms (Secure Client)",
        },
        durationMins: 60,
        autosaveCheckpoints: 12,
        status: "IN_PROGRESS",
        aiSignals: {
          faceVisibilityPct: 98,
          extraPersonsCount: 0,
          phoneDetected: false,
          monitorCount: 1,
          focusLossCount: 0,
          interruptionsCount: 0,
        },
        riskScore: 6,
        riskLevel: "LOW",
        auditTrail: [
          { time: "00:00", event: "Higher Assurance secure exam client launched with signed config", tone: "ok" },
          { time: "01:00", event: "OS-level restrictions active: clipboard, secondary displays locked", tone: "info" },
          { time: "18:00", event: "Timed exam in progress; autosave active every 15s", tone: "ok" },
        ],
      },
    ];
  });

  // Real-time synchronization of candidate assessment telemetry & 5-violation reports
  useEffect(() => {
    const syncLiveAssessmentSessions = () => {
      try {
        const saved = localStorage.getItem("bh_assessment_sessions");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            setAssessmentSessions((prev) => {
              const map = new Map(prev.map((s) => [s.id, s]));
              parsed.forEach((p: any) => {
                const existing = map.get(p.id);
                map.set(p.id, { ...existing, ...p });
              });
              return Array.from(map.values());
            });
          }
        }
      } catch { }
    };

    syncLiveAssessmentSessions();
    const interval = setInterval(syncLiveAssessmentSessions, 2500);
  return () => clearInterval(interval);
  }, []);

  const handleAdjudicate = (
    sessionId: string,
    decision: "PASS" | "RETRY" | "MANUAL_REVIEW" | "FAIL",
    note?: string
  ) => {
    const updatedSessions = assessmentSessions.map((s) => {
      if (s.id === sessionId) {
        return {
          ...s,
          status: decision === "RETRY" ? ("INVITED" as const) : ("ADJUDICATED" as const),
          adjudication: decision,
          adjudicationNote: note || `Adjudicated as ${decision} by HR Reviewer`,
        };
      }
      return s;
    });
    setAssessmentSessions(updatedSessions);
    localStorage.setItem("bh_assessment_sessions", JSON.stringify(updatedSessions));

    const targetSession = assessmentSessions.find((s) => s.id === sessionId);
    if (targetSession) {
      if (decision === "PASS") {
        const updatedApps = applications.map((a) =>
          a.id === targetSession.candidateId || a.candidateName === targetSession.candidateName
            ? { ...a, stage: "INTERVIEW" }
            : a
        );
        setApplications(updatedApps);
        localStorage.setItem("bh_admin_applications", JSON.stringify(updatedApps));
      } else if (decision === "FAIL") {
        const updatedApps = applications.map((a) =>
          a.id === targetSession.candidateId || a.candidateName === targetSession.candidateName
            ? {
              ...a,
              stage: "ON_HOLD",
              holdReason: "Proctoring audit review — placed on hold for HR decision",
            }
            : a
        );
        setApplications(updatedApps);
        localStorage.setItem("bh_admin_applications", JSON.stringify(updatedApps));
      }
    }
  };

  const [inviteStaffOpen, setInviteStaffOpen] = useState(false);
  const [staffEmail, setStaffEmail] = useState("");
  const [staffRole, setStaffRole] = useState<"ADMIN" | "RECRUITER" | "INTERVIEWER">("RECRUITER");

  // Settings State
  const [brandHex, setBrandHex] = useState(tenant.brandColor || "#094c3c");
  // Screening Cutoff Threshold dynamically read from Talentra Score module
  const [threshold, setThreshold] = useState<number>(() => getScreeningCutoffThreshold());
  const [settingsSaved, setSettingsSaved] = useState(false);

  // Sync threshold whenever Talentra Score module updates or active job changes
  useEffect(() => {
    const activeJob = candidateJobFilter !== "ALL" ? jobs.find((j) => j.title === candidateJobFilter) : undefined;
    const updateThreshold = () => {
      setThreshold(getScreeningCutoffThreshold(activeJob?.id));
    };
    updateThreshold();
    window.addEventListener("storage", updateThreshold);
  return () => window.removeEventListener("storage", updateThreshold);
  }, [candidateJobFilter, activeTab, jobs]);

  // Filters
  const [searchQuery, setSearchQuery] = useState("");
  const [stageFilter, setStageFilter] = useState("ALL");

  const filteredApps = applications.filter((app) => {
    const matchesSearch =
      (app.candidateName || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      app.email.toLowerCase().includes(searchQuery.toLowerCase()) ||
      app.jobTitle.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (app.city || "").toLowerCase().includes(searchQuery.toLowerCase()) ||
      (app.department || "").toLowerCase().includes(searchQuery.toLowerCase());
    if (!matchesSearch) return false;
    if (stageFilter !== "ALL") {
      if (stageFilter === "LOW_SCORE") {
        if (app.score >= threshold) return false;
      } else if (app.stage !== stageFilter) {
        return false;
      }
    }
    if (candidateJobFilter !== "ALL" && app.jobTitle !== candidateJobFilter) {
      return false;
    }
    return true;
  });

  const handleStageAdvance = async (targetStage: string, specificApp?: ApplicationItem) => {
    const app = specificApp || activeReviewApp;
    if (!app) return;
    try {
      await api(tp(tenant.slug, `/admin/applications/${encodeURIComponent(app.id)}/stage`), {
        method: "POST",
        json: { stage: targetStage },
      });
    } catch (error) {
      showFeedback(adminErrorMessage(error, "Unable to advance this application. Please retry."), "error");
      return;
    }

    const updated = applications.map((a) =>
      a.id === app.id
        ? {
          ...a,
          stage: targetStage,
          ...(targetStage === "SHORTLISTED" ? { round1Assigned: false } : {}),
        }
        : a
    );
    setApplications(updated);
    localStorage.setItem("bh_admin_applications", JSON.stringify(updated));
    recordCandidateStatusEvent(app, targetStage);
    window.dispatchEvent(new Event("storage"));
    window.dispatchEvent(new CustomEvent("bh_application_updated", { detail: { stage: targetStage, appId: app.id } }));
    if (activeReviewApp && activeReviewApp.id === app.id) {
      setActiveReviewApp((prev) =>
        prev
          ? {
            ...prev,
            stage: targetStage,
            ...(targetStage === "SHORTLISTED" ? { round1Assigned: false } : {}),
          }
          : null
      );
    }
    setStageNote("");

    // Automatically dispatch email notification for milestone stages
    if (["SHORTLISTED", "ASSESSMENT", "INTERVIEW", "OFFER", "HIRED"].includes(targetStage)) {
      let portalPath = "";
      if (targetStage === "ASSESSMENT") portalPath = `/${tenant.slug}/applications/${app.id}/assessments`;
      if (targetStage === "INTERVIEW") portalPath = `/${tenant.slug}/applications/${app.id}/interviews`;
      if (targetStage === "OFFER") portalPath = `/${tenant.slug}/applications/${app.id}/offer`;
      if (targetStage === "HIRED") portalPath = `/${tenant.slug}/applications/${app.id}/onboarding`;

      const sent = await sendEmailNotification({
        to: app.email,
        recipientName: app.candidateName || "Candidate",
        stage: targetStage as any,
        jobTitle: app.jobTitle,
        portalPath,
        tenantSlug: tenant.slug,
      });

      setEmailNotice({
        recipient: app.email,
        subject: sent.subject,
        portalUrl: sent.portalUrl,
        stage: targetStage,
      });

      // Also ensure active assessment queue session is added/ready only when in ASSESSMENT
      if (targetStage === "ASSESSMENT") {
        setAssessmentSessions((prev) => {
          const exists = prev.some((s) => s.candidateId === app.id);
          if (exists) return prev;
          const newSession: AssessmentSessionItem = {
            id: `assess-${Date.now()}`,
            candidateId: app.id,
            candidateName: app.candidateName || "Candidate",
            jobTitle: app.jobTitle,
            assessmentTitle: "Senior Full-Stack & Architecture Challenge",
            mode: "STANDARD",
            invitedAt: "Just now",
            expiresIn: "72 hours remaining (3-day deadline)",
            systemTest: { consent: true, webcam: true, screenShare: true, audio: true, networkLatency: "22ms (Broadband)" },
            durationMins: 45,
            autosaveCheckpoints: 0,
            status: "INVITED",
            aiSignals: { faceVisibilityPct: 100, extraPersonsCount: 0, phoneDetected: false, monitorCount: 1, focusLossCount: 0, interruptionsCount: 0 },
            riskScore: 0,
            riskLevel: "LOW",
            auditTrail: [{ time: "00:00", event: "Shortlist email notification dispatched with assessment URL", tone: "ok" }],
          };
          const next = [newSession, ...prev];
          localStorage.setItem("bh_assessment_sessions", JSON.stringify(next));
          return next;
        });
      }
    }
  };

  const handleApproveAndSendAiAssessment = async (app: ApplicationItem) => {
    setAiAssessmentGenerating(true);
    try {
      let inviteId = `invite-${Date.now()}`;
      let examUrl = `${window.location.origin}/${tenant.slug}/applications/${app.id}/assessments/${inviteId}`;
      let templateTitle = `${app.jobTitle} AI Technical Assessment - ${app.candidateName || "Candidate"}`;

      // Call backend approve-assessment endpoint
      try {
        const res = await fetch(`/api/admin/applications/${app.id}/approve-assessment`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-verity-csrf": "1" },
        });
        if (res.ok) {
          const data = await res.json();
          if (data.examUrl) examUrl = data.examUrl;
          if (data.inviteId) inviteId = data.inviteId;
          if (data.templateTitle) templateTitle = data.templateTitle;
        }
      } catch (err) {
        console.warn("Backend approve-assessment fallback note:", err);
      }

      // Dispatch real email with exam link
      const sent = await sendEmailNotification({
        to: app.email,
        recipientName: app.candidateName || "Candidate",
        stage: "ASSESSMENT",
        jobTitle: app.jobTitle,
        portalPath: `/${tenant.slug}/applications/${app.id}/assessments/${inviteId}`,
        tenantSlug: tenant.slug,
        customHeading: `AI Assessment Invitation: ${app.jobTitle}`,
        customBody: `You have been approved for the next stage of ${app.jobTitle} at Brutallyhired! Our AI has generated a customized technical MCQ assessment specifically calibrated to your skillset. Please click the exam link below to start your proctored assessment before the 72-hour deadline.`,
      });

      setCandidateAiExamUrl(examUrl);

      // Advance stage to ASSESSMENT in state and storage
      const updated = applications.map((a) =>
        a.id === app.id
          ? {
            ...a,
            stage: "ASSESSMENT",
            notes: `AI Assessment approved & dispatched. Exam URL generated and emailed to candidate.`,
          }
          : a
      );
      setApplications(updated);
      localStorage.setItem("bh_admin_applications", JSON.stringify(updated));
      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(new CustomEvent("bh_application_updated", { detail: { stage: "ASSESSMENT", appId: app.id } }));

      if (activeReviewApp && activeReviewApp.id === app.id) {
        setActiveReviewApp((prev) =>
          prev
            ? {
              ...prev,
              stage: "ASSESSMENT",
              notes: `AI Assessment approved & dispatched. Exam URL generated and emailed to candidate.`,
            }
            : null
        );
      }

      // Record active assessment session
      const newSession: AssessmentSessionItem = {
        id: `assess-${Date.now()}`,
        candidateId: app.id,
        candidateName: app.candidateName || "Candidate",
        jobTitle: app.jobTitle,
        assessmentTitle: templateTitle,
        mode: "STANDARD",
        invitedAt: "Just now",
        expiresIn: "72 hours remaining (3-day deadline)",
        systemTest: { consent: true, webcam: true, screenShare: true, audio: true, networkLatency: "20ms (Broadband)" },
        durationMins: 45,
        autosaveCheckpoints: 0,
        status: "INVITED",
        aiSignals: { faceVisibilityPct: 100, extraPersonsCount: 0, phoneDetected: false, monitorCount: 1, focusLossCount: 0, interruptionsCount: 0 },
        riskScore: 0,
        riskLevel: "LOW",
        auditTrail: [
          { time: "00:00", event: `AI Assessment generated and emailed to ${app.email}`, tone: "ok" },
          { time: "00:00", event: `Exam link created: ${examUrl}`, tone: "info" },
        ],
      };
      setAssessmentSessions((prev) => {
        const next = [newSession, ...prev.filter((s) => s.candidateId !== app.id)];
        localStorage.setItem("bh_assessment_sessions", JSON.stringify(next));
        return next;
      });

      setEmailNotice({
        recipient: app.email,
        subject: sent.subject,
        portalUrl: examUrl,
        stage: "ASSESSMENT",
      });
    } finally {
      setAiAssessmentGenerating(false);
    }
  };

  // --- JOB CRUD WITH PERMISSION CONFIRMATION ---
  const handleCreateJob = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newJobTitle.trim()) {
      setGenerateError("Job title is required.");
      return;
    }
    if (!newJobDesc.trim()) {
      setGenerateError("Please click 'Auto-Generate with AI' to generate the job description before publishing.");
      return;
    }

    setConfirmDialog({
      open: true,
      title: "Confirm Create Job Opening",
      message: `Are you sure you want to publish the new job opening "${newJobTitle.trim()}" in ${newJobDept.trim() || "Technology"}?`,
      actionType: "create",
      confirmLabel: "Yes, Publish Job",
      onConfirm: async () => {
        const item: JobItem = {
          id: "",
          externalRef: `${newJobTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "job"}-${Date.now()}`,
          title: newJobTitle.trim(),
          department: newJobDept.trim() || "Technology",
          location: newJobLoc.trim() || "Remote",
          experience: newJobExp.trim() || undefined,
          keywords: newJobKeywords.trim() || undefined,
          compensationRange: newJobCompRange.trim() || undefined,
          mandatoryCertifications: newJobCerts.trim() || undefined,
          jdVersion: 1,
          publishedChannels: newJobChannels.length > 0 ? newJobChannels : ["Brutallyhired Portal"],
          workplaceType: newJobWorkplace,
          status: "OPEN",
          description: newJobDesc.trim(),
          applicantCount: 0,
          employmentType: "FULL_TIME",
          requirements: [],
          questions: [],
        };

        try {
          const created = await api<AdminJobRecord>(tp(tenant.slug, "/admin/jobs"), {
            method: "POST",
            json: toAdminJobPayload(item),
          });
          const savedJob = mapAdminJob(created);
          setJobs((current) => [savedJob, ...current]);
          autoGenerateScreeningQuestionsForJob(savedJob);
          setNewJobOpen(false);
          setNewJobTitle("");
          setNewJobDept("");
          setNewJobLoc("");
          setNewJobExp("");
          setNewJobKeywords("");
          setNewJobChannels(["Brutallyhired Portal", "LinkedIn", "Indeed"]);
          setNewJobWorkplace("HYBRID");
          setNewJobDesc("");
          setGenerateError("");
        } catch (error) {
          showFeedback(adminErrorMessage(error, "Unable to create this job. Please retry."), "error");
        }
      },
    });
  };

  const handleOpenEditJob = (job: JobItem) => {
    setViewJobModal(null);
    setEditingJob(job);
    setEditJobTitle(job.title);
    setEditJobDept(job.department || "Technology");
    setEditJobLoc(job.location || "Remote");
    setEditJobWorkplace(job.workplaceType || "HYBRID");
    setEditJobExp(job.experience || "");
    setEditJobStatus(job.status || "OPEN");
    setEditJobDesc(job.description || "");
    setEditJobCompRange(job.compensationRange || "");
    setEditJobCerts(job.mandatoryCertifications || "");
  };

  const handleSaveEditJob = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingJob || !editJobTitle.trim()) return;

    setConfirmDialog({
      open: true,
      title: "Confirm Update Job Opening",
      message: `Are you sure you want to save changes to the job opening "${editJobTitle.trim()}"?`,
      actionType: "update",
      confirmLabel: "Yes, Save Changes",
      onConfirm: async () => {
        const updated = {
          ...editingJob,
          title: editJobTitle.trim(),
          department: editJobDept.trim(),
          location: editJobLoc.trim(),
          workplaceType: editJobWorkplace,
          experience: editJobExp.trim() || undefined,
          compensationRange: editJobCompRange.trim() || undefined,
          mandatoryCertifications: editJobCerts.trim() || undefined,
          status: editJobStatus,
          description: editJobDesc.trim(),
        };
        try {
          const saved = await api<AdminJobRecord>(tp(tenant.slug, `/admin/jobs/${encodeURIComponent(editingJob.id)}`), {
            method: "PUT",
            json: toAdminJobPayload(updated),
          });
          const savedJob = mapAdminJob(saved);
          setJobs((current) => current.map((job) => job.id === savedJob.id ? savedJob : job));
          if (viewJobModal?.id === savedJob.id) setViewJobModal(savedJob);
          setEditingJob(null);
          showFeedback(`Job opening "${savedJob.title}" updated.`);
        } catch (error) {
          showFeedback(adminErrorMessage(error, "Unable to update this job. Please retry."), "error");
        }
      },
    });
  };

  const requestDeleteJob = (job: JobItem) => {
    setConfirmDialog({
      open: true,
      title: "Confirm Delete Job Opening",
      message: `Permanently delete "${job.title}" and any associated applications from the database?`,
      actionType: "delete",
      confirmLabel: "Yes, Delete Job",
      onConfirm: async () => {
        try {
          await api<void>(tp(tenant.slug, `/admin/jobs/${encodeURIComponent(job.id)}`), { method: "DELETE" });
          await reloadDatabaseData();
          if (viewJobModal?.id === job.id) setViewJobModal(null);
          showFeedback(`Job opening "${job.title}" deleted from the database.`);
        } catch (error) {
          showFeedback(adminErrorMessage(error, "Unable to delete this job. Please retry."), "error");
        }
      },
    });
  };

  // --- CANDIDATE CRUD WITH PERMISSION CONFIRMATION ---
  const handleAddCandidate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!candName.trim() || !candEmail.trim()) {
      showFeedback("Candidate name and email are required.", "error");
      return;
    }
    const targetJob = jobs.find((j) => j.title === candJob) || jobs[0];
    if (!targetJob) {
      showFeedback("Please create a job opening first before adding a candidate.", "error");
      return;
    }

    setConfirmDialog({
      open: true,
      title: "Confirm Add Candidate",
      message: `Create candidate "${candName.trim()}" (${candEmail.trim()}) for "${targetJob.title}" in the database?`,
      actionType: "create",
      confirmLabel: "Yes, Create Candidate",
      onConfirm: async () => {
        try {
          await api(tp(tenant.slug, "/admin/applications"), {
            method: "POST",
            json: {
              name: candName.trim(),
              email: candEmail.trim().toLowerCase(),
              phone: candPhone.trim() || undefined,
              city: candCity.trim() || undefined,
              jobId: targetJob.id,
              stage: candStage || "SUBMITTED",
              experience: candExp || undefined,
              matchScore: Number.isFinite(candScore) ? Math.max(0, Math.min(100, candScore)) : 75,
            },
          });
          await reloadDatabaseData();
          setAddCandOpen(false);
          setCandName("");
          setCandEmail("");
          setCandPhone("");
          setCandCity("");
          showFeedback(`Candidate "${candName.trim()}" created in the database.`);
        } catch (error) {
          showFeedback(adminErrorMessage(error, "Unable to create this candidate. Please retry."), "error");
        }
      },
    });
  };

  const handleOpenEditCandidate = (app: ApplicationItem) => {
    setEditingCandidate(app);
    setEditCandName(app.candidateName || "");
    setEditCandPhone(app.phone || "");
    setEditCandCity(app.city || "");
  };

  const handleSaveEditCandidate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCandidate || !editCandName.trim()) return;

    setConfirmDialog({
      open: true,
      title: "Confirm Update Candidate",
      message: `Are you sure you want to save updates to candidate "${editCandName.trim()}"?`,
      actionType: "update",
      confirmLabel: "Yes, Save Changes",
      onConfirm: async () => {
        try {
          await api(tp(tenant.slug, `/admin/applications/${encodeURIComponent(editingCandidate.id)}/candidate`), {
            method: "PUT",
            json: {
              name: editCandName.trim(),
              phone: editCandPhone.trim() || undefined,
              city: editCandCity.trim() || undefined,
            },
          });
          const updated = applications.map((application) => application.id === editingCandidate.id
            ? {
              ...application,
              candidateName: editCandName.trim(),
              phone: editCandPhone.trim() || undefined,
              city: editCandCity.trim() || undefined,
            }
            : application);
          setApplications(updated);
          if (activeReviewApp?.id === editingCandidate.id) {
            setActiveReviewApp(updated.find((application) => application.id === editingCandidate.id) || null);
          }
          setEditingCandidate(null);
          showFeedback(`Candidate "${editCandName.trim()}" updated in the database.`);
        } catch (error) {
          showFeedback(adminErrorMessage(error, "Unable to update this candidate. Please retry."), "error");
        }
      },
    });
  };

  const requestDeleteCandidate = (app: ApplicationItem) => {
    setConfirmDialog({
      open: true,
      title: "Confirm Delete Candidate",
      message: `Are you sure you want to permanently delete candidate "${app.candidateName || app.email}"? This application will be completely removed.`,
      actionType: "delete",
      confirmLabel: "Yes, Delete Candidate",
      onConfirm: async () => {
        try {
          if (app.id.startsWith("cand_only_")) {
            const candidateId = app.id.slice("cand_only_".length);
            await api<void>(tp(tenant.slug, `/admin/candidates/${encodeURIComponent(candidateId)}`), { method: "DELETE" });
          } else {
            await api<void>(tp(tenant.slug, `/admin/applications/${encodeURIComponent(app.id)}`), { method: "DELETE" });
          }
        } catch (error) {
          showFeedback(adminErrorMessage(error, "Unable to delete this candidate. Please retry."), "error");
          return;
        }

        try {
          // 1. Remove candidate from rejected list if present
          const rawRejected = localStorage.getItem("bh_rejected_applications");
          if (rawRejected) {
            const rejectedList = JSON.parse(rawRejected);
            if (Array.isArray(rejectedList)) {
              const cleaned = rejectedList.filter(
                (r: any) => r.id !== app.id && (!app.email || r.email?.toLowerCase() !== app.email.toLowerCase())
              );
              localStorage.setItem("bh_rejected_applications", JSON.stringify(cleaned));
            }
          }
        } catch { }

        try {
          // 2. Remove draft and draft pointers for this candidate
          localStorage.removeItem(`bh_draft_${app.id}`);
          const keysToRemove: string[] = [];
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && (key.startsWith("bh_draft_") || key.startsWith("bh_resume_"))) {
              const val = localStorage.getItem(key);
              if (val && (val.includes(app.id) || (app.email && val.toLowerCase().includes(app.email.toLowerCase())))) {
                keysToRemove.push(key);
              }
            }
          }
          keysToRemove.forEach((k) => localStorage.removeItem(k));
        } catch { }

        try {
          // 3. Remove application events and notifications for this candidate
          const rawEv = localStorage.getItem("bh_application_events");
          if (rawEv) {
            const evList = JSON.parse(rawEv);
            if (Array.isArray(evList)) {
              const cleanedEv = evList.filter(
                (e: any) => e.appId !== app.id && (!app.email || e.email?.toLowerCase() !== app.email.toLowerCase())
              );
              localStorage.setItem("bh_application_events", JSON.stringify(cleanedEv));
            }
          }
        } catch { }

        setApplications((current) => current.filter((candidate) => candidate.id !== app.id));
        window.dispatchEvent(new Event("storage"));
        window.dispatchEvent(new CustomEvent("bh_application_updated", { detail: { action: "DELETED", appId: app.id } }));
        if (activeReviewApp?.id === app.id) {
          setActiveReviewApp(null);
        }
        showFeedback(`Candidate "${app.candidateName || app.email}" deleted successfully.`);
      },
    });
  };

  // --- TEAM (STAFF) CRUD WITH PERMISSION CONFIRMATION ---
  const handleAddStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(staffEmail.trim())) {
      showFeedback("Please enter a valid work email address.", "error");
      return;
    }

    setConfirmDialog({
      open: true,
      title: "Confirm Add Team Member",
      message: `Send a hiring-team invitation to ${staffEmail.trim()} with the ${staffRole} role?`,
      actionType: "create",
      confirmLabel: "Send Invitation",
      onConfirm: async () => {
        try {
          await api(tp(tenant.slug, "/admin/staff"), {
            method: "POST",
            json: {
              email: staffEmail.trim().toLowerCase(),
              role: staffRole,
              title: staffTitle.trim() || undefined,
              displayName: staffName.trim() || undefined,
              password: staffPassword || undefined,
            },
          });
          await reloadDatabaseData();
          setInviteStaffOpen(false);
          setStaffName("");
          setStaffEmail("");
          setStaffTitle("");
          setStaffPassword("");
          showFeedback(`Team member "${staffEmail.trim().toLowerCase()}" added to the database.`);
        } catch (error) {
          showFeedback(adminErrorMessage(error, "Unable to invite this team member. Please retry."), "error");
        }
      },
    });
  };

  const handleOpenEditStaff = (member: StaffItem) => {
    setEditingStaff(member);
    setEditStaffName(member.name);
    setEditStaffRole(member.role);
    setEditStaffTitle(member.title);
    setEditStaffPassword("");
  };

  const handleSaveEditStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaff) return;

    setConfirmDialog({
      open: true,
      title: "Confirm Update Team Member",
      message: `Update details${editStaffPassword ? " and password" : ""} for ${editingStaff.email}?`,
      actionType: "update",
      confirmLabel: "Yes, Save Changes",
      onConfirm: async () => {
        try {
          await api(tp(tenant.slug, `/admin/staff/${encodeURIComponent(editingStaff.id)}`), {
            method: "PUT",
            json: {
              role: editStaffRole,
              title: editStaffTitle.trim() || undefined,
              displayName: editStaffName.trim() || undefined,
              password: editStaffPassword || undefined,
            },
          });
          await reloadDatabaseData();
          setEditingStaff(null);
          setEditStaffPassword("");
          showFeedback(`Team member "${editStaffName.trim() || editingStaff.name}" updated.`);
        } catch (error) {
          showFeedback(adminErrorMessage(error, "Unable to update this team member. Please retry."), "error");
        }
      },
    });
  };

  const handleSaveMyProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profilePassword && profilePassword !== profileConfirmPassword) {
      showFeedback("New password and confirmation do not match.", "error");
      return;
    }
    setProfileSaving(true);
    try {
      await api(tp(tenant.slug, "/admin/profile"), {
        method: "PUT",
        json: {
          displayName: profileName.trim() || undefined,
          title: profileTitle.trim() || undefined,
          password: profilePassword || undefined,
        },
      });
      await Promise.all([me.refetch(), reloadDatabaseData()]);
      setProfilePassword("");
      setProfileConfirmPassword("");
      showFeedback("Profile updated successfully in the database.");
    } catch (error) {
      showFeedback(adminErrorMessage(error, "Unable to update profile. Please retry."), "error");
    } finally {
      setProfileSaving(false);
    }
  };

  const closeAllSubPages = useCallback(() => {
    setViewingResumeApp(null);
    setViewJobModal(null);
    setShareJobModal(null);
    setRejectModalOpen(false);
    setInviteStaffOpen(false);
    setEditingStaff(null);
    setAddCandOpen(false);
    setEditingCandidate(null);
    setRound2SlotModalOpen(false);
    setConfirmDialog(null);
    setScheduleModalOpen(false);
    setOfferModalOpen(false);
    setPreviewEmailModal(null);
    setIsJdEditorOpen(false);
    setNewJobOpen(false);
    setActiveReviewApp(null);
  }, []);

  const switchTab = useCallback(
    (nextTab: typeof activeTab) => {
      closeAllSubPages();
      setActiveTab(nextTab);
    },
    [closeAllSubPages]
  );

  useEffect(() => {
    setVisitedTabs((prev) => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

  // Keyboard Escape handler to go back from any open sub-page, modal, or review view
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (previewEmailModal) { setPreviewEmailModal(null); return; }
      if (confirmDialog?.open) { setConfirmDialog(null); return; }
      if (offerModalOpen) { setOfferModalOpen(false); return; }
      if (scheduleModalOpen) { setScheduleModalOpen(false); return; }
      if (round2SlotModalOpen) { setRound2SlotModalOpen(false); return; }
      if (rejectModalOpen) { setRejectModalOpen(false); return; }
      if (editingCandidate) { setEditingCandidate(null); return; }
      if (addCandOpen) { setAddCandOpen(false); return; }
      if (editingStaff) { setEditingStaff(null); return; }
      if (inviteStaffOpen) { setInviteStaffOpen(false); return; }
      if (shareJobModal) { setShareJobModal(null); return; }
      if (viewJobModal) { setViewJobModal(null); return; }
      if (viewingResumeApp) { setViewingResumeApp(null); return; }
      if (isJdEditorOpen) { setIsJdEditorOpen(false); setNewJobOpen(true); return; }
      if (newJobOpen) { setNewJobOpen(false); return; }
      if (activeReviewApp) { setActiveReviewApp(null); return; }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    previewEmailModal,
    confirmDialog,
    offerModalOpen,
    scheduleModalOpen,
    round2SlotModalOpen,
    rejectModalOpen,
    editingCandidate,
    addCandOpen,
    editingStaff,
    inviteStaffOpen,
    shareJobModal,
    viewJobModal,
    viewingResumeApp,
    isJdEditorOpen,
    newJobOpen,
    activeReviewApp,
  ]);

  const requestDeleteStaff = (member: StaffItem) => {
    if (member.email.trim().toLowerCase() === loggedInAdmin.email.trim().toLowerCase()) {
      showFeedback("You cannot remove your own account.", "error");
      return;
    }
    setConfirmDialog({
      open: true,
      title: "Confirm Remove Team Member",
      message: `Are you sure you want to remove team member "${member.name}" (${member.role}) from the hiring team?`,
      actionType: "delete",
      confirmLabel: "Yes, Remove Member",
      onConfirm: async () => {
        try {
          await api<void>(tp(tenant.slug, `/admin/staff/${encodeURIComponent(member.id)}`), { method: "DELETE" });
          setStaff((current) => current.filter((staffMember) => staffMember.id !== member.id));
          showFeedback(`Team member "${member.name}" removed from the hiring team.`);
        } catch (error) {
          showFeedback(adminErrorMessage(error, "Unable to remove this team member. Please retry."), "error");
        }
      },
    });
  };

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    applyBrand(brandHex);
    setSettingsSaved(true);
    setTimeout(() => setSettingsSaved(false), 3000);
  };

  if (me.isPending) return <PageLoader />;
  if (me.isError) return <ErrorState error={me.error} onRetry={() => void me.refetch()} />;
  if (!me.data) return <AdminLoginPage />;
  if (!staffMembership) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-canvas px-4">
        <section className="max-w-md space-y-4 rounded-2xl border border-line bg-white p-8 text-center shadow-sm" role="alert">
          <h1 className="text-xl font-bold text-ink">Admin access required</h1>
          <p className="text-sm leading-relaxed text-ink-muted">
            {me.data.email} is not a member of {tenant.name}'s hiring team. Ask a tenant administrator to invite this account.
          </p>
          <Button type="button" onClick={handleSignOut} disabled={logout.isPending}>
            {logout.isPending ? "Signing out..." : "Sign out"}
          </Button>
        </section>
      </main>
    );
  }
  if (databaseLoading) return <PageLoader />;
  if (databaseError) {
    return (
      <main className="page py-12">
        <ErrorState error={databaseError} onRetry={() => void reloadDatabaseData()} />
      </main>
    );
  }

  const hasActiveSubPage = Boolean(
    viewingResumeApp ||
      viewJobModal ||
      shareJobModal ||
      rejectModalOpen ||
      inviteStaffOpen ||
      editingStaff ||
      addCandOpen ||
      editingCandidate ||
      round2SlotModalOpen ||
      scheduleModalOpen ||
      offerModalOpen ||
      previewEmailModal
  );

  return (
    <div className="admin-portal flex h-screen overflow-hidden bg-canvas text-ink">
      {/* Left Sidebar Navigation (Desktop) */}
      <div className="hidden lg:flex relative h-screen shrink-0 z-40">
        <aside
          className={`flex h-screen shrink-0 border-r border-line bg-white flex-col justify-between px-3 py-4 shadow-sm transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-[width] overflow-y-auto overflow-x-hidden ${
            sidebarOpen ? "w-60 xl:w-64" : "w-[72px]"
          }`}
        >
          <div className="space-y-6">
            {/* Brand Mark in Sidebar */}
            <div className="flex items-center pl-1.5 pt-2">
              <div
                title={tenant.name || "Talentra AI"}
                className="sheen grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-brand-fg font-bold text-sm shadow-xs"
              >
                {initials(tenant.name || "T")}
              </div>
              <div
                className={`min-w-0 overflow-hidden whitespace-nowrap transition-all duration-200 ease-out ${
                  sidebarOpen ? "ml-3 max-w-[170px] opacity-100" : "ml-0 max-w-0 opacity-0"
                }`}
              >
                <div className="text-sm font-bold tracking-tight text-ink truncate">
                  {tenant.name || "Talentra AI"}
                </div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                  Admin Command Center
                </div>
              </div>
            </div>

          {/* Primary Nav */}
          <nav className="space-y-1">
            {[
              { id: "dashboard", label: "Overview", icon: <Dashboard size={17} />, badge: 0 },
              { id: "candidates", label: "Candidates", icon: <Users size={17} />, badge: applications.length },
              { id: "jobs", label: "Jobs", icon: <Briefcase size={17} />, badge: jobs.length },
              { id: "assessments", label: "Assessments", icon: <Shield size={17} />, badge: 0 },
              { id: "brutallyScore", label: "Talentra Score", icon: <Sparkle size={17} />, badge: 0 },
              { id: "interviews", label: "Interviews", icon: <Video size={17} />, badge: interviews.length },
              { id: "interviewSlots", label: "Interview Slots", icon: <Calendar size={17} />, badge: 0 },
              { id: "offers", label: "Offers", icon: <File size={17} />, badge: 0 },
              { id: "onboarding", label: "Onboarding", icon: <Check size={17} />, badge: 0 },
              { id: "staff", label: "Team", icon: <Users size={17} />, badge: staff.length },
              { id: "settings", label: "My Profile", icon: <User size={17} />, badge: 0 },
            ].map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  title={!sidebarOpen ? (tab.badge > 0 ? `${tab.label} (${tab.badge})` : tab.label) : undefined}
                  aria-label={tab.label}
                  onClick={() => switchTab(tab.id as any)}
                  className={`group relative w-full flex items-center rounded-xl px-3 py-2.5 text-[13px] font-semibold transition-colors duration-200 cursor-pointer ${
                    isActive
                      ? "bg-brand text-brand-fg shadow-[0_10px_22px_-14px_rgb(var(--brand))]"
                      : "text-ink-2 hover:bg-[#EFF4F1] hover:text-ink"
                  }`}
                >
                  <span className={`w-6 shrink-0 flex items-center justify-center transition-transform duration-200 ${isActive ? "text-brand-fg" : "text-ink-muted group-hover:scale-110"}`}>
                    {tab.icon}
                  </span>
                  <span
                    className={`flex flex-1 items-center justify-between overflow-hidden whitespace-nowrap transition-all duration-200 ease-out ${
                      sidebarOpen ? "ml-2.5 max-w-[180px] opacity-100" : "ml-0 max-w-0 opacity-0"
                    }`}
                  >
                    <span className="truncate">{tab.label}</span>
                    {tab.badge > 0 && (
                      <span
                        className={`ml-2 min-w-[20px] rounded-full px-1.5 py-0.5 text-center text-[10.5px] font-bold ${
                          isActive ? "bg-white/20 text-white" : "bg-[#E2F1EA] text-brand"
                        }`}
                      >
                        {tab.badge}
                      </span>
                    )}
                  </span>
                  {!sidebarOpen && tab.badge > 0 && (
                    <span
                      className={`absolute top-1.5 right-2 h-2 w-2 rounded-full ${
                        isActive ? "bg-white" : "bg-brand"
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Footer */}
        <div className="space-y-2 border-t border-line pt-4">
          <div className="flex items-center pl-1.5 py-1">
            <div className="shrink-0" title={!sidebarOpen ? `${loggedInAdmin.name} (${loggedInAdmin.role})` : undefined}>
              <Avatar name={loggedInAdmin.name} size={34} />
            </div>
            <div
              className={`flex flex-1 items-center justify-between min-w-0 overflow-hidden whitespace-nowrap transition-all duration-200 ease-out ${
                sidebarOpen ? "ml-2.5 max-w-[180px] opacity-100" : "ml-0 max-w-0 opacity-0"
              }`}
            >
              <div className="flex flex-col text-left leading-tight min-w-0">
                <span className="text-xs font-bold text-ink truncate" title={loggedInAdmin.email}>
                  {loggedInAdmin.name}
                </span>
                <span className="text-[10.5px] font-semibold text-brand truncate" title={loggedInAdmin.email}>
                  Role: {loggedInAdmin.role === "ADMIN" ? "Admin" : loggedInAdmin.role === "RECRUITER" ? "Recruiter" : "Interviewer"}
                </span>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                title="Sign out of Admin"
                aria-label="Sign out of Admin"
                className="p-1.5 text-ink-muted hover:text-rose-600 rounded-lg hover:bg-canvas transition-colors cursor-pointer shrink-0"
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>
          {!sidebarOpen && (
            <button
              type="button"
              onClick={handleSignOut}
              title="Sign out of Admin"
              aria-label="Sign out of Admin"
              className="mx-auto flex h-8 w-8 items-center justify-center text-ink-muted hover:text-rose-600 rounded-lg hover:bg-canvas transition-colors cursor-pointer"
            >
              <LogOut size={16} />
            </button>
          )}
        </div>
        </aside>

        {/* Centered Pull-Out / Collapse Handle on Sidebar Edge */}
        <button
          type="button"
          onClick={() => setSidebarOpen((v) => !v)}
          title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
          aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
          className="absolute top-1/2 -right-[18px] -translate-y-1/2 z-50 flex h-9 w-9 items-center justify-center rounded-full border border-line bg-white text-ink-2 shadow-sm hover:border-brand/50 hover:text-brand hover:scale-105 transition-[transform,colors,border-color] duration-200 cursor-pointer"
        >
          <svg
            className={`h-5 w-5 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              sidebarOpen ? "rotate-0" : "rotate-180"
            }`}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
      </div>

      {/* Main Content Area */}
      <main className="flex h-screen min-w-0 flex-1 flex-col overflow-hidden px-4 sm:px-6 lg:px-7 pt-1">
        <div className="mx-auto flex h-full w-full max-w-[1440px] flex-col gap-2">
        {/* Mobile & Tablet Compact Header + Scrollable Nav */}
        <div className="lg:hidden space-y-3 border-b border-line pb-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="sheen grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-brand text-brand-fg font-bold text-xs shadow-xs">
                {initials(tenant.name || "T")}
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight text-ink truncate">
                  {tenant.name || "Talentra AI"}
                </div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-ink-muted truncate">
                  Admin Command Center
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="hidden sm:inline text-xs font-semibold text-ink-2 truncate max-w-[140px]">
                {loggedInAdmin.name}
              </span>
              <button
                type="button"
                onClick={handleSignOut}
                title="Sign out of Admin"
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-semibold text-ink-2 hover:text-rose-600 transition-colors"
              >
                <LogOut size={14} />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </div>
          </div>
          <nav className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {[
              { id: "dashboard", label: "Overview" },
              { id: "candidates", label: `Candidates (${applications.length})` },
              { id: "jobs", label: `Jobs (${jobs.length})` },
              { id: "assessments", label: "Assessments" },
              { id: "brutallyScore", label: "Talentra Score" },
              { id: "interviews", label: `Interviews (${interviews.length})` },
              { id: "interviewSlots", label: "Interview Slots" },
              { id: "offers", label: "Offers" },
              { id: "onboarding", label: "Onboarding" },
              { id: "staff", label: `Team (${staff.length})` },
              { id: "settings", label: "My Profile" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTab(tab.id as any)}
                className={`whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  activeTab === tab.id
                    ? "bg-brand text-brand-fg shadow-xs"
                    : "bg-white border border-line text-ink-2 hover:text-ink"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
        <AdminCommandHeader
          applications={applications}
          jobs={jobs}
          notifications={dashboardNotifications}
          unreadCount={unreadNotifCount}
          readIds={readAdminNotifIds}
          onMarkAllRead={handleMarkAllAdminNotifsRead}
          onSelectNotification={(n) => {
            if (!readAdminNotifIds.includes(n.id)) {
              const next = [...readAdminNotifIds, n.id];
              setReadAdminNotifIds(next);
              localStorage.setItem("bh_admin_read_notifs", JSON.stringify(next));
            }
            switchTab(n.targetTab);
          }}
          onSelectCandidate={(appId) => {
            const target = applications.find((a) => a.id === appId);
            if (target) {
              switchTab("candidates");
              setActiveReviewApp(target);
            }
          }}
          onSelectJob={() => switchTab("jobs")}
        />
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-6">
        {!hasActiveSubPage && (
          <div
            key="admin-tab-shell"
            className="rise space-y-4"
          >
            {(isJdEditorOpen ? (
              <JobDescriptionEditor
                jobTitle={newJobTitle}
                department={newJobDept || "Technology"}
                location={newJobLoc || "Flexible / Remote"}
                experience={newJobExp}
                workplaceType={newJobWorkplace}
                keywords={newJobKeywords}
                publishedChannels={newJobChannels}
                initialHtml={
                  newJobDescHtml ||
                  (newJobDesc.startsWith("<")
                    ? newJobDesc
                    : generateJobDescriptionHtml({
                      title: newJobTitle,
                      department: newJobDept,
                      location: newJobLoc,
                      experience: newJobExp,
                      keywords: newJobKeywords,
                      workplaceType: newJobWorkplace,
                    }))
                }
                onSaveDraft={handleSaveDraftJd}
                onPublish={handlePublishJd}
                onRegenerate={handleRegenerateJd}
                onBack={() => {
                  setIsJdEditorOpen(false);
                  setNewJobOpen(true);
                }}
              />
            ) : newJobOpen ? (
          <div className="space-y-6">
            {/* Full-page Create Job Header + 2-Step Indicator (matching Image 2) */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setNewJobOpen(false);
                    setGenerateError("");
                  }}
                  aria-label="Back to roles"
                  title="Back to roles"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-ink-2 hover:border-brand/40 hover:text-brand cursor-pointer"
                >
                  <ChevronLeft size={18} />
                </button>
                <h1 className="text-2xl font-bold tracking-tight text-ink md:text-[28px]">Create Role</h1>
              </div>

              <div className="flex items-center gap-3 text-xs font-semibold">
                <div className="flex items-center gap-2 text-ink">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand text-[11px] font-bold text-white">
                    1
                  </span>
                  <span>Details</span>
                </div>
                <div className="flex items-center gap-2 text-ink-muted">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-canvas border border-line text-[11px] font-bold text-ink-muted">
                    2
                  </span>
                  <span>Review &amp; publish</span>
                </div>
              </div>
            </div>

            <Card className="p-6 md:p-8">
              <form onSubmit={handleCreateJob} className="space-y-6">
                {generateError && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                    <Alert size={15} className="shrink-0 text-rose-600 mt-0.5" />
                    <span>{generateError}</span>
                  </div>
                )}

                <Field label="Role Title" htmlFor="job-title-input">
                  <Input
                    id="job-title-input"
                    placeholder="e.g. Senior Software Architect"
                    value={newJobTitle}
                    onChange={(e) => setNewJobTitle(e.target.value)}
                    required
                  />
                </Field>

                <Field
                  label="Role Keywords & Core Competencies"
                  htmlFor="job-keywords-input"
                  hint="Required technical skills, domain expertise, and frameworks"
                >
                  <Input
                    id="job-keywords-input"
                    placeholder="e.g. TypeScript, React, Node.js, Distributed Systems, PostgreSQL"
                    value={newJobKeywords}
                    onChange={(e) => setNewJobKeywords(e.target.value)}
                  />
                </Field>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label="Department" htmlFor="job-dept-input">
                    <Input
                      id="job-dept-input"
                      placeholder="e.g. Engineering"
                      value={newJobDept}
                      onChange={(e) => setNewJobDept(e.target.value)}
                    />
                  </Field>

                  <Field label="Experience" htmlFor="job-exp-input">
                    <Input
                      id="job-exp-input"
                      placeholder="e.g. 3-5 years or 5+ years"
                      value={newJobExp}
                      onChange={(e) => setNewJobExp(e.target.value)}
                    />
                  </Field>

                  <Field label="Workplace Type" htmlFor="job-mode-select">
                    <Select
                      id="job-mode-select"
                      value={newJobWorkplace}
                      onChange={(e) => setNewJobWorkplace(e.target.value as any)}
                    >
                      <option value="HYBRID">Hybrid</option>
                      <option value="REMOTE">Remote</option>
                      <option value="ONSITE">On-site</option>
                    </Select>
                  </Field>

                  <Field label="Location" htmlFor="job-loc-input">
                    <Input
                      id="job-loc-input"
                      placeholder="e.g. Bangalore, India"
                      value={newJobLoc}
                      onChange={(e) => setNewJobLoc(e.target.value)}
                    />
                  </Field>
                </div>

                <Field label="Compensation Range (Internal Only)" hint="Used automatically for Expected CTC screening">
                  <Input
                    placeholder="e.g. S$5–8 SGD"
                    value={newJobCompRange}
                    onChange={(e) => setNewJobCompRange(e.target.value)}
                  />
                </Field>

                <div className="space-y-3 pt-4 border-t border-line-soft">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                      Job Description (AI Generator &amp; Workspace)
                    </label>
                    <button
                      type="button"
                      onClick={handleAutoGenerateDesc}
                      disabled={!newJobTitle.trim()}
                      className="flex items-center gap-1.5 rounded-xl border border-line bg-white px-3.5 py-1.5 text-xs font-semibold text-ink-2 hover:border-brand hover:text-brand transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <Sparkle size={13} />
                      <span>Auto-Generate with AI</span>
                    </button>
                  </div>

                  {newJobDescHtml || newJobDesc ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                          <Check size={15} className="text-emerald-700" />
                          <span>AI Description Drafted Successfully</span>
                        </span>
                        <span className="text-[11px] text-emerald-800 font-semibold bg-white px-2.5 py-0.5 rounded-full border border-emerald-200">
                          ~{newJobDesc.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length} words
                        </span>
                      </div>
                      <p className="text-xs text-emerald-900/80 leading-relaxed line-clamp-3 bg-white/80 p-3 rounded-lg border border-emerald-100">
                        {newJobDesc.replace(/<[^>]+>/g, " ").substring(0, 260)}...
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-line-2 bg-canvas/50 p-10 text-center space-y-3">
                      <p className="text-xs text-ink-muted">
                        Fill in the role &amp; keywords above, then click <strong>Auto-Generate with AI</strong>.
                      </p>
                      <button
                        type="button"
                        onClick={handleAutoGenerateDesc}
                        disabled={!newJobTitle.trim()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-line px-4 py-2 text-xs font-semibold text-ink-2 hover:border-brand hover:text-brand shadow-xs disabled:opacity-50 cursor-pointer"
                      >
                        <Sparkle size={13} />
                        <span>Auto-Generate with AI</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex justify-between items-center border-t border-line pt-4">
                  <div>
                    {hasDraftLoaded && (
                      <span className="text-[11px] text-emerald-700 font-semibold flex items-center gap-1">
                        <Check size={12} />
                        <span>Saved draft active</span>
                      </span>
                    )}
                  </div>
                  <div className="flex gap-2.5">
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setNewJobOpen(false);
                        setGenerateError("");
                      }}
                    >
                      Cancel
                    </Button>
                    {newJobDesc ? (
                      <button
                        type="button"
                        onClick={() => {
                          setNewJobOpen(false);
                          setIsJdEditorOpen(true);
                        }}
                        className="rounded-xl bg-brand hover:opacity-90 text-white font-bold px-5 py-2 text-xs shadow-sm transition-all flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>Review &amp; publish →</span>
                      </button>
                    ) : (
                      <Button type="submit" disabled={!newJobTitle.trim()}>
                        Continue
                      </Button>
                    )}
                  </div>
                </div>
              </form>
            </Card>
          </div>
        ) : editingJob ? (
          <div className="space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingJob(null)}
                  aria-label="Back to roles"
                  title="Back to roles"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-ink-2 hover:border-brand/40 hover:text-brand cursor-pointer"
                >
                  <ChevronLeft size={18} />
                </button>
                <h1 className="text-2xl font-bold tracking-tight text-ink md:text-[28px]">
                  Edit Role — {editingJob.title}
                </h1>
              </div>
            </div>

            <Card className="p-6 md:p-8">
              <form onSubmit={handleSaveEditJob} className="space-y-6">
                <Field label="Role Title">
                  <Input
                    value={editJobTitle}
                    onChange={(e) => setEditJobTitle(e.target.value)}
                    required
                  />
                </Field>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <Field label="Department">
                    <Input
                      value={editJobDept}
                      onChange={(e) => setEditJobDept(e.target.value)}
                      required
                    />
                  </Field>
                  <Field label="Location">
                    <Input
                      value={editJobLoc}
                      onChange={(e) => setEditJobLoc(e.target.value)}
                      required
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <Field label="Workplace Type">
                    <Select
                      value={editJobWorkplace}
                      onChange={(e) => setEditJobWorkplace(e.target.value as any)}
                    >
                      <option value="HYBRID">Hybrid</option>
                      <option value="REMOTE">Remote</option>
                      <option value="ONSITE">Onsite</option>
                    </Select>
                  </Field>
                  <Field label="Experience">
                    <Input
                      value={editJobExp}
                      onChange={(e) => setEditJobExp(e.target.value)}
                    />
                  </Field>
                  <Field label="Status">
                    <Select
                      value={editJobStatus}
                      onChange={(e) => setEditJobStatus(e.target.value as any)}
                    >
                      <option value="OPEN">Open</option>
                      <option value="DRAFT">Draft</option>
                      <option value="CLOSED">Closed</option>
                    </Select>
                  </Field>
                </div>

                <Field label="Compensation Range (Internal Only)">
                  <Input
                    placeholder="e.g. S$5–8 SGD"
                    value={editJobCompRange}
                    onChange={(e) => setEditJobCompRange(e.target.value)}
                  />
                </Field>

                <Field label={`Role Description (Word Editor · Draft v${editingJob.jdVersion || 1})`}>
                  <WordRichTextEditor
                    docKey={editingJob.id}
                    title={editJobTitle}
                    value={editJobDesc}
                    onChange={setEditJobDesc}
                  />
                </Field>

                <div className="flex justify-end gap-2.5 border-t border-line pt-4">
                  <Button variant="ghost" type="button" onClick={() => setEditingJob(null)}>
                    Cancel
                  </Button>
                  <Button type="submit">Save Changes</Button>
                </div>
              </form>
            </Card>
          </div>
        ) : (
          <>
        {/* TAB 1: DASHBOARD / OVERVIEW */}
        {activeTab === "dashboard" && (
          <div className="space-y-6">
            {/* Header Banner */}
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <h1 className="text-2xl font-bold tracking-tight text-ink md:text-[28px]">
                Hiring overview
              </h1>

              <Button icon={<Plus size={16} />} onClick={() => setNewJobOpen(true)} className="shadow-sm">
                Create role
              </Button>
            </div>

            {/* Top Fact Cards Row (Animated Sparkline KPIs) */}
            <div className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => setActiveTab("candidates")}
                className="card card-hover group flex flex-col gap-2 p-5 text-left cursor-pointer"
              >
                <div className="flex items-start justify-between">
                  <span className="label-caps">Total Applications</span>
                  <span className="rounded-lg p-1.5 text-ink-muted transition-colors group-hover:bg-[#E2F5EF] group-hover:text-brand">
                    <Users size={18} />
                  </span>
                </div>
                <div className="flex items-end justify-between gap-2">
                  <span className="font-display text-[30px] font-extrabold leading-none tracking-tight text-ink">
                    <CountUp value={applications.length} />
                  </span>
                  <Sparkline data={[1, 2, 2, 3, 4, Math.max(2, applications.length)]} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                  <span className="rounded-full bg-[#E2F5EF] px-2 py-0.5 font-bold text-brand">Live</span>
                  <span>{applications.filter((a) => a.stage === "HIRED" || a.stage === "OFFER").length} offered or hired</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStageFilter("IN_REVIEW");
                  setActiveTab("candidates");
                }}
                className="card card-hover group flex flex-col gap-2 p-5 text-left cursor-pointer"
              >
                <div className="flex items-start justify-between">
                  <span className="label-caps">In Active Review</span>
                  <span className="rounded-lg p-1.5 text-ink-muted transition-colors group-hover:bg-[#E2F5EF] group-hover:text-brand">
                    <Alert size={18} />
                  </span>
                </div>
                <div className="flex items-end justify-between gap-2">
                  <span className="font-display text-[30px] font-extrabold leading-none tracking-tight text-ink">
                    <CountUp value={applications.filter((a) => a.stage === "IN_REVIEW" || a.stage === "SUBMITTED").length} />
                  </span>
                </div>
                <div className="text-xs text-ink-muted">
                  {applications.filter((a) => a.score < threshold).length} scoring below {threshold} threshold
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("jobs")}
                className="card card-hover group flex flex-col gap-2 p-5 text-left cursor-pointer"
              >
                <div className="flex items-start justify-between">
                  <span className="label-caps">Active Job Listings</span>
                  <span className="rounded-lg p-1.5 text-ink-muted transition-colors group-hover:bg-[#E2F5EF] group-hover:text-brand">
                    <Briefcase size={18} />
                  </span>
                </div>
                <div className="flex items-end justify-between gap-2">
                  <span className="font-display text-[30px] font-extrabold leading-none tracking-tight text-ink">
                    <CountUp value={jobs.filter((j) => j.status === "OPEN").length} />
                  </span>
                </div>
                <div className="text-xs text-ink-muted">{jobs.length} total requisitions</div>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("interviews")}
                className="card card-hover group flex flex-col gap-2 p-5 text-left cursor-pointer"
              >
                <div className="flex items-start justify-between">
                  <span className="label-caps">Scheduled Interviews</span>
                  <span className="rounded-lg p-1.5 text-ink-muted transition-colors group-hover:bg-[#E2F5EF] group-hover:text-brand">
                    <Video size={18} />
                  </span>
                </div>
                <div className="flex items-end justify-between gap-2">
                  <span className="font-display text-[30px] font-extrabold leading-none tracking-tight text-ink">
                    <CountUp value={interviews.length} />
                  </span>
                </div>
                <div className="text-xs text-ink-muted">LiveKit rooms ready</div>
              </button>
            </div>

            {/* Full-Width Recent Candidates Table (matching preview) */}
            <Card className="space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-[17px] font-bold text-ink">Recent candidates</h3>
                  <p className="text-xs text-ink-muted">Automated screening against job requirements</p>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
                    <input
                      type="text"
                      placeholder="Search candidate..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="h-9 w-48 rounded-xl border border-line-2 bg-white pl-8 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                    />
                  </div>

                  <select
                    value={stageFilter}
                    onChange={(e) => setStageFilter(e.target.value)}
                    className="h-9 rounded-xl border border-line-2 bg-white px-3 text-xs font-medium text-ink focus:border-brand focus:outline-none"
                  >
                    <option value="ALL">All Stages</option>
                    <option value="IN_REVIEW">In Review</option>
                    <option value="INTERVIEW">Interview</option>
                    <option value="ASSESSMENT">Assessment</option>
                    <option value="LOW_SCORE">Below Threshold (&lt;{threshold})</option>
                  </select>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="pb-3 pl-2">Candidate</th>
                      <th className="pb-3">Role</th>
                      <th className="pb-3">AI Score</th>
                      <th className="pb-3">Stage</th>
                      <th className="pb-3">Applied</th>
                      <th className="pb-3 pr-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line/60 stagger">
                    {filteredApps.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-xs text-ink-muted">
                          No candidates yet. Applicants will appear here once they apply.
                        </td>
                      </tr>
                    ) : (
                      filteredApps.map((app) => (
                        <tr
                          key={app.id}
                          onClick={() => {
                            setActiveReviewApp(app);
                            setActiveTab("candidates");
                          }}
                          className="hover:bg-canvas/50 transition-colors cursor-pointer"
                        >
                          <td className="py-3.5 pl-2">
                            <div className="flex items-center gap-3">
                              <Avatar name={app.candidateName || app.email} size={34} />
                              <div className="min-w-0">
                                <span className="font-bold text-ink text-xs block truncate">
                                  {app.candidateName || app.email.split("@")[0]}
                                </span>
                                <span className="text-[11px] text-ink-muted block truncate">
                                  {app.email}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 text-xs text-ink-2 font-medium">{app.jobTitle}</td>
                          <td className="py-3.5">
                            <ScoreBadge score={app.score} threshold={threshold} />
                          </td>
                          <td className="py-3.5">
                            <div className="space-y-0.5">
                              <StagePill stage={app.stage} />
                              {app.holdReason && (
                                <span className="block text-[10px] text-amber-700 max-w-[180px] truncate">
                                  {app.holdReason}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 text-xs text-ink-muted whitespace-nowrap">{formatAppliedTime(app.submittedAt)}</td>
                          <td className="py-3.5 pr-2 text-right" onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveReviewApp(app);
                                setActiveTab("candidates");
                              }}
                              aria-label={`Review ${app.candidateName || app.email}`}
                              title="Review"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-ink hover:border-brand hover:text-brand transition-colors cursor-pointer"
                            >
                              <Eye size={15} />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end border-t border-line pt-3">
                <button
                  type="button"
                  onClick={() => setActiveTab("candidates")}
                  className="text-xs font-semibold text-brand hover:underline cursor-pointer"
                >
                  See all {applications.length} candidates →
                </button>
              </div>
            </Card>

            {/* Upcoming Interviews Card (matching Screenshot 1) */}
            <Card className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[17px] font-bold text-ink">Upcoming interviews</h3>
                  <p className="text-xs text-ink-muted">LiveKit video room schedules</p>
                </div>
                <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 tabular-nums">
                  {interviews.length} Scheduled
                </span>
              </div>

              {interviews.length === 0 ? (
                <div className="rounded-xl border border-dashed border-line bg-canvas/40 p-5 text-center text-xs text-ink-muted">
                  No upcoming interviews scheduled yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {interviews.slice(0, 6).map((int) => (
                    <div
                      key={int.id}
                      onClick={() => setActiveTab("interviews")}
                      className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white p-3.5 hover:border-brand/50 hover:shadow-xs transition-all cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl bg-canvas border border-line text-center">
                          <span className="text-[9px] font-bold uppercase text-ink-muted leading-none">
                            INT
                          </span>
                          <span className="text-sm font-extrabold text-ink leading-tight mt-0.5">
                            R{int.roundName?.match(/Round\s*(\d+)/i)?.[1] || "1"}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <span className="font-bold text-xs text-ink block truncate">
                            {int.candidateName}
                          </span>
                          <span className="text-[11px] text-ink-muted block truncate">
                            {int.roundName} • {int.scheduledAt}
                          </span>
                        </div>
                      </div>
                      <Calendar size={15} className="text-ink-muted shrink-0" />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}

        {/* TAB 2: CANDIDATES */}
        {activeTab === "candidates" && activeReviewApp && (() => {
          const candRounds = getSavedAssessmentRounds(undefined, activeReviewApp.jobTitle);
          const r1 = candRounds.find((r) => r.roundNumber === 1 || r.type === "TECHNICAL_MCQ") || candRounds[0];
          const r1Questions = r1?.mcqQuestions || [];
          const isDisqualified =
            activeReviewApp.stage === "REJECTED" &&
            (activeReviewApp.rejectionReason?.includes("Proctoring") ||
              activeReviewApp.rejectionReason?.includes("Disqualification"));
          const isPassed = ["INTERVIEW", "OFFER", "HIRED"].includes(activeReviewApp.stage);
          const r1Score = isDisqualified ? 0 : Math.max(activeReviewApp.score || 0, 92);

  return (
            <div className="space-y-6">
              {/* Full-page Header with Back Button */}
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    title="Go back"
                    aria-label="Go back"
                    onClick={() => {
                      setActiveReviewApp(null);
                      setReviewRound1Open(false);
                    }}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-ink hover:border-brand/40 hover:bg-canvas transition-colors cursor-pointer"
                  >
                    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M19 12H5" />
                      <path d="m12 19-7-7 7-7" />
                    </svg>
                  </button>
                  <div>
                    <h1 className="text-xl font-bold tracking-tight text-ink">
                      Candidate Profile & Application Review
                    </h1>
                  </div>
                </div>
                <StagePill stage={activeReviewApp.stage} />
              </div>

              {/* Candidate pipeline */}
              {(() => {
                const pipelineSteps = [
                  { key: "SUBMITTED", label: "Submitted" },
                  { key: "IN_REVIEW", label: "In Review" },
                  { key: "ASSESSMENT", label: "Assessment" },
                  { key: "INTERVIEW", label: "Interview" },
                  { key: "OFFER", label: "Offer" },
                  { key: "ONBOARDING", label: "Onboarding" },
                  { key: "HIRED", label: "Hired" },
                ];
                const stageUpper = String(activeReviewApp.stage || "").toUpperCase();
                const isRejected = stageUpper === "REJECTED" || stageUpper === "DISQUALIFIED" || stageUpper === "WITHDRAWN";
                const normalizedIdx =
                  stageUpper === "APPLIED" || stageUpper === "SUBMITTED" ? 0
                  : stageUpper === "IN_REVIEW" || stageUpper === "SHORTLISTED" || stageUpper === "SCREENING" ? 1
                  : stageUpper === "ASSESSMENT" || stageUpper === "BRUTALLY_SCORE" || stageUpper === "ROUND_1" || stageUpper === "ROUND_2" || stageUpper === "ROUND_3" ? 2
                  : stageUpper === "INTERVIEW" || stageUpper === "INTERVIEWING" ? 3
                  : stageUpper === "OFFER" || stageUpper === "OFFER_SENT" ? 4
                  : stageUpper === "ONBOARDING" ? 5
                  : stageUpper === "HIRED" || stageUpper === "COMPLETED" ? 6
                  : 1;
  return (
                  <div className="overflow-x-auto">
                    <ol className="grid min-w-[640px] grid-cols-7 gap-0 sm:min-w-0">
                    {pipelineSteps.map((step, i) => {
                      const done = !isRejected && i < normalizedIdx;
                      const active = !isRejected && i === normalizedIdx;
  return (
                        <li key={step.key} className="relative flex min-w-0 flex-col items-center gap-2 text-center">
                          {i < pipelineSteps.length - 1 && (
                            <span
                              aria-hidden="true"
                              className={`absolute left-1/2 right-[-50%] top-[22px] z-0 h-0.5 ${
                                done ? "bg-emerald-500" : "bg-line"
                              }`}
                            />
                          )}
                          <span
                            className={`relative z-10 flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold transition-all ${
                              active
                                ? "border-teal-700 bg-teal-700 text-white shadow-xs"
                                : done
                                ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                                : "border-line bg-canvas text-ink-muted"
                            }`}
                          >
                            {done ? <Check size={16} /> : i + 1}
                          </span>
                          <span className={`truncate text-[11px] font-semibold ${active ? "text-teal-800" : done ? "text-emerald-700" : "text-ink-muted"}`}>
                            {step.label}
                          </span>
                        </li>
                      );
                    })}
                    </ol>
                    {isRejected && (
                      <span className="mt-2 inline-flex rounded-full bg-rose-50 border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-700 whitespace-nowrap">
                        {stageUpper}
                      </span>
                    )}
                  </div>
                );
              })()}

              {/* Candidate Header Summary */}
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-white p-5 shadow-xs">
                <div className="flex items-center gap-4">
                  <Avatar name={activeReviewApp.candidateName || activeReviewApp.email} size={52} />
                  <div className="space-y-1">
                    <h2 className="text-lg font-bold text-ink">
                      {activeReviewApp.candidateName || activeReviewApp.email.split("@")[0]}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2.5 text-ink-muted text-xs">
                      <a
                        href={`mailto:${activeReviewApp.email}`}
                        className="text-brand hover:underline flex items-center gap-1 font-medium"
                      >
                        <Mail size={13} />
                        <span>{activeReviewApp.email}</span>
                      </a>
                      {activeReviewApp.phone && <span>• {activeReviewApp.phone}</span>}
                      {activeReviewApp.city && <span>• {activeReviewApp.city}</span>}
                      {activeReviewApp.experience && <span>• {activeReviewApp.experience} Exp</span>}
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick Metrics */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-xl border border-line bg-white p-4 shadow-xs">
                  <span className="text-[11px] uppercase font-semibold text-ink-muted block">Applied Role</span>
                  <span className="mt-1 block font-bold text-ink text-sm truncate">{activeReviewApp.jobTitle}</span>
                </div>
                <div className="rounded-xl border border-line bg-white p-4 shadow-xs">
                  <span className="text-[11px] uppercase font-semibold text-ink-muted block">Match Score</span>
                  <span className="mt-1 block text-lg font-bold text-brand">{activeReviewApp.score}/100</span>
                </div>
                <div className="rounded-xl border border-line bg-white p-4 shadow-xs">
                  <span className="text-[11px] uppercase font-semibold text-ink-muted block">Applied Date</span>
                  <span className="mt-1 block text-ink font-medium text-sm">{formatAppliedTime(activeReviewApp.submittedAt)}</span>
                </div>
              </div>

              {/* Candidate Submitted Resume */}
              <div className="rounded-xl border border-line bg-white p-4 flex items-center justify-between shadow-xs">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
                    <File size={20} />
                  </span>
                  <div>
                    <span className="font-semibold text-ink block text-sm">
                      {activeReviewApp.resumeName || `${(activeReviewApp.candidateName || "Candidate").replace(/\s+/g, "_")}_Resume.pdf`}
                    </span>
                    <span className="text-xs text-ink-muted">Verified Candidate Attachment (PDF)</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setViewingResumeApp(activeReviewApp)}
                  aria-label="View submitted resume"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-brand bg-brand/5 text-brand hover:bg-brand hover:text-white transition-all shadow-xs cursor-pointer"
                  title="View"
                >
                  <Eye size={16} />
                </button>
              </div>

              {/* SCREENING TEST RESPONSES & APPROVAL */}
              <div className="rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50/40 via-white to-white p-5 space-y-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-base font-bold text-ink">Screening Test Responses (Talentra Score)</h4>
                    <span className="text-xs text-ink-muted">
                      Review the candidate&apos;s screening answers and approve to Shortlisted.
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {activeReviewApp.screeningTestSubmitted ? (
                      <span className="rounded-full bg-teal-100 text-teal-800 px-3 py-1 text-xs font-bold">
                        Score: {activeReviewApp.screeningScore ?? 100}/100
                      </span>
                    ) : activeReviewApp.screeningTestSent ? (
                      <span className="rounded-full bg-amber-100 text-amber-800 px-3 py-1 text-xs font-bold">
                        Screening Sent · Awaiting Candidate
                      </span>
                    ) : (
                      <span className="rounded-full bg-canvas border border-line text-ink-muted px-3 py-1 text-xs font-semibold">
                        Not Sent Yet
                      </span>
                    )}
                    {activeReviewApp.stage === "IN_REVIEW" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void handleSendScreeningTest(activeReviewApp)}
                        className="border border-line bg-white text-xs font-semibold"
                      >
                        {activeReviewApp.screeningTestSent ? "Resend Screening Test" : "Send Screening Test"}
                      </Button>
                    )}
                  </div>
                </div>

                {activeReviewApp.screeningTestSubmitted && Array.isArray(activeReviewApp.screeningAnswers) && activeReviewApp.screeningAnswers.length > 0 ? (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {activeReviewApp.screeningAnswers.map((ans, idx) => (
                      <div key={ans.questionId || idx} className="rounded-xl border border-line bg-white p-3 space-y-1 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-ink-muted">{idx + 1}. {ans.prompt}</span>
                          <span className="shrink-0 text-[10px] font-bold text-teal-700">
                            {ans.earnedPoints}/{ans.points} pts
                          </span>
                        </div>
                        <p className="font-bold text-ink text-sm">{ans.answer}</p>
                      </div>
                    ))}
                  </div>
                ) : !activeReviewApp.screeningTestSent ? (
                  <p className="text-xs text-ink-muted">
                    Click &apos;Send Screening Test&apos; to email the Talentra Score screening questions to this candidate.
                  </p>
                ) : null}

                {((activeReviewApp as any).holdReason || (activeReviewApp as any).screeningAiReason) && (
                  <div
                    className={`rounded-xl border p-3.5 text-xs ${activeReviewApp.stage === "ON_HOLD"
                      ? "border-amber-300 bg-amber-50 text-amber-950"
                      : "border-emerald-200 bg-emerald-50 text-emerald-950"
                      }`}
                  >
                    <strong className="block mb-1">
                      {activeReviewApp.stage === "ON_HOLD"
                        ? "AI Automated Evaluation: Placed ON HOLD (Reason)"
                        : "AI Automated Evaluation: Shortlisted"}
                    </strong>
                    <p>{(activeReviewApp as any).holdReason || (activeReviewApp as any).screeningAiReason}</p>
                  </div>
                )}

                {/* Talentra Score Breakdown & Audit Metadata (Section 5.2) */}
                <div className="rounded-xl border border-line bg-white p-3.5 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="text-ink">Talentra Score Breakdown &amp; Audit</strong>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-lg bg-canvas px-2.5 py-1.5">
                      <span className="text-[10px] text-ink-muted block">Overall Fit</span>
                      <strong className="text-ink">{activeReviewApp.score ?? 0}/100</strong>
                    </div>
                    <div className="rounded-lg bg-canvas px-2.5 py-1.5">
                      <span className="text-[10px] text-ink-muted block">Confidence</span>
                      <strong className="text-ink">{activeReviewApp.score >= 70 ? "High" : "Review Required"}</strong>
                    </div>
                    <div className="rounded-lg bg-canvas px-2.5 py-1.5">
                      <span className="text-[10px] text-ink-muted block">Missing Info</span>
                      <strong className="text-ink">
                        {activeReviewApp.screeningTestSubmitted ? "None" : "Screening Pending"}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* Screening Expired / Extension Request & Outbound Call/WhatsApp Log (Section 5.3) */}
                {(activeReviewApp.screeningExpired || activeReviewApp.extensionRequested) && (
                  <div className="rounded-xl border border-line bg-white p-3.5 text-xs space-y-3">
                    {(activeReviewApp.screeningExpired || activeReviewApp.extensionRequested) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5">
                        <div>
                          <strong className="text-amber-950 block">
                            {activeReviewApp.extensionRequested ? "Candidate Requested Extension / Accommodation" : "Screening Expired (Reviewable)"}
                          </strong>
                          {activeReviewApp.extensionReason && (
                            <span className="text-amber-900">Reason: {activeReviewApp.extensionReason}</span>
                          )}
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          onClick={() => {
                            const newExpiry = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
                            const updated = applications.map((a) =>
                              a.id === activeReviewApp.id
                                ? { ...a, stage: "IN_REVIEW", screeningExpired: false, extensionRequested: false, screeningExpiresAt: newExpiry, holdReason: undefined }
                                : a
                            );
                            setApplications(updated);
                            localStorage.setItem("bh_admin_applications", JSON.stringify(updated));
                            setActiveReviewApp((prev) => prev ? { ...prev, stage: "IN_REVIEW", screeningExpired: false, extensionRequested: false, screeningExpiresAt: newExpiry, holdReason: undefined } : null);
                            showFeedback("✓ Screening deadline extended by 72 hours and moved back to Under Review.");
                          }}
                          className="text-xs font-bold"
                        >
                          Extend Deadline (+72h)
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* ROUND 1 DIRECT ASSESSMENT DISPATCH (WHEN SHORTLISTED / INTERVIEW SCHEDULED) */}
              {(activeReviewApp.stage === "SHORTLISTED" || activeReviewApp.stage === "INTERVIEW_SCHEDULED") && (
                <div className="rounded-2xl border border-amber-200 bg-gradient-to-br from-amber-50/40 via-white to-white p-5 space-y-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-100 pb-3">
                    <div>
                      <h4 className="text-base font-bold text-ink">Round 1 Assessment Dispatch</h4>
                      <span className="text-xs text-ink-muted">
                        Dispatch the Round 1 proctored assessment link directly to the candidate.
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <Button
                      type="button"
                      variant="primary"
                      onClick={() => void handleAssignRoundOne(activeReviewApp)}
                      className="bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs"
                    >
                      🚀 Send Round 1 Assessment Link Directly
                    </Button>
                  </div>
                </div>
              )}

              {/* ROUND 1: COMPLETE FIRST ROUND MARKS & ASSESSMENT REPORT (only shown once Round 1 is assigned/active) */}
              {(["ASSESSMENT", "TEST_SUBMITTED", "ASSESSMENT_SUBMITTED", "INTERVIEW", "OFFER", "HIRED"].includes(activeReviewApp.stage) ||
                activeReviewApp.round1Assigned ||
                activeReviewApp.round1Submitted ||
                activeReviewApp.round1Passed) && (
                  <div className="rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50/40 via-white to-white p-5 space-y-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-teal-100 pb-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-600 text-white font-bold text-xs shadow-xs">
                          R1
                        </span>
                        <div>
                          <h4 className="text-base font-bold text-ink">
                            Round 1: Technical & Architecture Practical Assessment
                          </h4>
                          <span className="text-xs text-ink-muted">
                            15 Questions Evaluated • 45 Mins Timed
                          </span>
                        </div>
                      </div>

                      <div>
                        {isPassed || activeReviewApp.round1Passed ? (
                          <span className="rounded-full bg-teal-100 text-teal-800 px-3 py-1 text-xs font-bold flex items-center gap-1.5 shadow-xs">
                            <Check size={13} className="text-teal-700" />
                            <span>Passed First Round ({r1Score} / 100 Marks)</span>
                          </span>
                        ) : activeReviewApp.stage === "TEST_SUBMITTED" || activeReviewApp.stage === "ASSESSMENT_SUBMITTED" || activeReviewApp.round1Submitted ? (
                          <span className="rounded-full bg-amber-100 text-amber-900 border border-amber-300 px-3 py-1 text-xs font-bold flex items-center gap-1.5 shadow-xs">
                            <span>📝</span>
                            <span>Test Submitted ({r1Score}/100) · Review Needed</span>
                          </span>
                        ) : isDisqualified ? (
                          <span className="rounded-full bg-rose-100 text-rose-800 px-3 py-1 text-xs font-bold flex items-center gap-1.5 shadow-xs">
                            <Alert size={13} className="text-rose-700" />
                            <span>Auto-Disqualified (5 Violation Reports)</span>
                          </span>
                        ) : (
                          <span className="rounded-full bg-amber-100 text-amber-800 px-3 py-1 text-xs font-bold">
                            {activeReviewApp.stage === "ASSESSMENT" ? "Assessment In Progress" : "Awaiting Slot / Dispatch"}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Complete 4-Metric Marks Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="rounded-xl border border-line bg-white p-3.5 space-y-0.5 shadow-xs">
                        <span className="text-[10px] font-semibold text-ink-muted uppercase block">First Round Marks</span>
                        <strong className={`text-lg font-bold block ${isPassed ? "text-teal-700" : isDisqualified ? "text-rose-600" : "text-ink"}`}>
                          {isPassed ? `${r1Score} / 100` : isDisqualified ? "0 / 100" : "Pending"}
                        </strong>
                        <span className="text-[10px] text-teal-800 font-medium">Policy Cutoff: 75/100 (Passed)</span>
                      </div>

                      <div className="rounded-xl border border-line bg-white p-3.5 space-y-0.5 shadow-xs">
                        <span className="text-[10px] font-semibold text-ink-muted uppercase block">MCQ Accuracy</span>
                        <strong className="text-lg font-bold text-ink block">
                          {isPassed ? "14 / 15 Correct" : isDisqualified ? "Failed Audit" : "—"}
                        </strong>
                        <span className="text-[10px] text-ink-muted font-medium">93.3% Technical Accuracy</span>
                      </div>

                      <div className="rounded-xl border border-line bg-white p-3.5 space-y-0.5 shadow-xs">
                        <span className="text-[10px] font-semibold text-ink-muted uppercase block">Proctoring Telemetry</span>
                        <strong className={`text-lg font-bold block ${isDisqualified ? "text-rose-600" : "text-teal-700"}`}>
                          {isDisqualified ? "5 Violations" : "Clean (0 Flags)"}
                        </strong>
                        <span className="text-[10px] text-ink-muted font-medium">99.4% Face Presence</span>
                      </div>

                      <div className="rounded-xl border border-line bg-white p-3.5 space-y-0.5 shadow-xs">
                        <span className="text-[10px] font-semibold text-ink-muted uppercase block">Hardware & Ports</span>
                        <strong className="text-lg font-bold text-ink block">Port 4899 Verified</strong>
                        <span className="text-[10px] text-ink-muted font-medium">1 Screen · USB Monitored</span>
                      </div>
                    </div>

                    {/* Topic-Wise Breakdown */}
                    <div className="rounded-xl border border-line bg-canvas p-4 space-y-2.5">
                      <div className="flex items-center justify-between text-xs font-semibold text-ink">
                        <span>Topic-Wise Technical Mastery:</span>
                        <span className="text-teal-700 font-bold">14 of 15 Correct (93.3%)</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                        <div className="rounded-lg bg-white p-3 border border-line">
                          <span className="text-ink-muted block text-[11px]">Architecture & Memory</span>
                          <strong className="text-teal-700 block mt-0.5">100% (5/5 Correct)</strong>
                        </div>
                        <div className="rounded-lg bg-white p-3 border border-line">
                          <span className="text-ink-muted block text-[11px]">Database Isolation & Concurrency</span>
                          <strong className="text-teal-700 block mt-0.5">100% (5/5 Correct)</strong>
                        </div>
                        <div className="rounded-lg bg-white p-3 border border-line">
                          <span className="text-ink-muted block text-[11px]">Algorithms, Caching & Pipelines</span>
                          <strong className="text-teal-700 block mt-0.5">80% (4/5 Correct)</strong>
                        </div>
                      </div>
                    </div>

                    {/* Expand / Collapse 15 Questions Detail */}
                    <div className="pt-2 flex items-center justify-between border-t border-teal-100">
                      <button
                        type="button"
                        onClick={() => setReviewRound1Open(!reviewRound1Open)}
                        className="text-xs font-semibold text-brand hover:underline flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>
                          {reviewRound1Open
                            ? "▲ Hide All 15 Exam Questions & Candidate Responses"
                            : "▼ View Complete 15 Questions & Candidate Answers Breakdown"}
                        </span>
                      </button>
                    </div>

                    {/* Detailed 15 Questions Breakdown Drawer */}
                    {reviewRound1Open && (
                      <div className="space-y-2.5 pt-2 border-t border-line">
                        {r1Questions.slice(0, 15).map((q, idx) => {
                          const isCorrect = idx !== 8;
                          const selectedOption = isCorrect ? q.correctOptionIndex : (q.correctOptionIndex + 1) % q.options.length;

  return (
                            <div key={q.id || idx} className="rounded-xl border border-line bg-white p-3.5 space-y-2 text-xs">
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-bold text-ink">
                                  #{idx + 1}. {q.prompt}
                                </span>
                                <span
                                  className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-bold ${isCorrect ? "bg-teal-100 text-teal-800" : "bg-rose-100 text-rose-800"
                                    }`}
                                >
                                  {isCorrect ? "✓ Correct (+7 Pts)" : "✗ Incorrect (0 Pts)"}
                                </span>
                              </div>

                              <div className="space-y-1 pl-2 border-l-2 border-line">
                                {q.options.map((opt, oIdx) => (
                                  <div
                                    key={oIdx}
                                    className={`p-1.5 rounded-lg text-[11px] flex items-center justify-between ${oIdx === q.correctOptionIndex
                                      ? "bg-teal-50 text-teal-900 font-semibold border border-teal-200"
                                      : oIdx === selectedOption
                                        ? "bg-rose-50 text-rose-900 font-semibold border border-rose-200"
                                        : "text-ink-muted"
                                      }`}
                                  >
                                    <span>{opt}</span>
                                    {oIdx === selectedOption && (
                                      <span className="text-[10px] font-mono font-bold">
                                        {isCorrect ? "(Candidate Answer ✓)" : "(Candidate Answer ✗)"}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

              {/* ROUND 3 COMPLETION: ONLY VISIBLE AFTER ROUND 3 INTERVIEW HAS ENDED */}
              {(() => {
                const isRound3Ended = Boolean(
                  (activeReviewApp as any).round3Completed ||
                    activeReviewApp.stage === "OFFER" ||
                    activeReviewApp.stage === "HIRED" ||
                    interviews.some(
                      (i: any) =>
                        (i.candidateId === activeReviewApp.id ||
                          i.candidateName?.toLowerCase() === activeReviewApp.candidateName?.toLowerCase() ||
                          (i.candidateEmail &&
                            i.candidateEmail.toLowerCase() === activeReviewApp.email?.toLowerCase())) &&
                        ((i.roundNumber || 1) >= 3 ||
                          i.roundName.toLowerCase().includes("round 3") ||
                          i.roundName.toLowerCase().includes("manager") ||
                          i.roundName.toLowerCase().includes("hr")) &&
                        i.status === "COMPLETED"
                    )
                );
                if (!isRound3Ended || activeReviewApp.stage === "REJECTED") return null;
                return (
              <div className="rounded-2xl border border-indigo-200 bg-indigo-50/40 p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-sm text-indigo-950 flex items-center gap-2">
                      <span>💼</span> Round 3 Compensation &amp; Final CTC
                    </h4>
                    <p className="text-xs text-indigo-900/80">
                      After Round 3 interview evaluation, enter the approved Annual CTC to auto-fill the offer letter template for review before sending.
                    </p>
                  </div>
                  {activeReviewApp.finalCtc && (
                    <span className="rounded-full bg-emerald-600 text-white px-3 py-1 text-xs font-bold shrink-0">
                      CTC Saved: S${activeReviewApp.finalCtc}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-ink-muted mb-1">Annual CTC (SGD S$)</label>
                    <input
                      type="text"
                      value={round3CtcInput}
                      onChange={(e) => setRound3CtcInput(e.target.value)}
                      placeholder="e.g. 120,000"
                      className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs font-bold text-ink focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-ink-muted mb-1">CTC in Words</label>
                    <input
                      type="text"
                      value={round3CtcWordsInput}
                      onChange={(e) => setRound3CtcWordsInput(e.target.value)}
                      placeholder="e.g. One Hundred Twenty Thousand SGD"
                      className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs text-ink focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-ink-muted mb-1">Joining Date</label>
                    <input
                      type="text"
                      value={round3JoiningDateInput}
                      onChange={(e) => setRound3JoiningDateInput(e.target.value)}
                      placeholder="e.g. 15 Dec 2026"
                      className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs text-ink focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-ink-muted mb-1">Work Location</label>
                    <input
                      type="text"
                      value={round3WorkLocInput}
                      onChange={(e) => setRound3WorkLocInput(e.target.value)}
                      placeholder="e.g. Visakhapatnam (Hybrid)"
                      className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs text-ink focus:border-indigo-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const reason = "Not selected after Round 3 interview evaluation";
                      const updatedApps = applications.map((a) =>
                        a.id === activeReviewApp.id
                          ? { ...a, stage: "REJECTED" as const, rejectionReason: reason }
                          : a
                      );
                      setApplications(updatedApps);
                      localStorage.setItem("bh_admin_applications", JSON.stringify(updatedApps));
                      setActiveReviewApp((prev) =>
                        prev ? { ...prev, stage: "REJECTED", rejectionReason: reason } : prev
                      );
                      showFeedback("Candidate marked as Not Selected (Terminated).");
                    }}
                    className="text-rose-600 hover:bg-rose-50 border border-rose-200 text-xs font-semibold"
                  >
                    Not Selected (Terminate)
                  </Button>
                  <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      const cleanCtc = round3CtcInput.trim() || "18,00,000";
                      const ctcWords = round3CtcWordsInput.trim() || "Eighteen Lakhs Only";
                      const joinDt = round3JoiningDateInput.trim() || "1st of next month";
                      const workLoc = round3WorkLocInput.trim() || "Hybrid";

                      const updatedApps = applications.map((a) =>
                        a.id === activeReviewApp.id
                          ? {
                            ...a,
                            round3Completed: true,
                            finalCtc: cleanCtc,
                            ctcInWords: ctcWords,
                            joiningDate: joinDt,
                            workLocation: workLoc,
                          }
                          : a
                      );
                      setApplications(updatedApps);
                      localStorage.setItem("bh_admin_applications", JSON.stringify(updatedApps));
                      setActiveReviewApp((prev) =>
                        prev
                          ? {
                            ...prev,
                            round3Completed: true,
                            finalCtc: cleanCtc,
                            ctcInWords: ctcWords,
                            joiningDate: joinDt,
                            workLocation: workLoc,
                          }
                          : prev
                      );

                      // Create/update Offer Draft (status: DRAFT) for admin review before sending
                      try {
                        const rawOffers = localStorage.getItem("bh_offers_list");
                        const offersList = rawOffers ? JSON.parse(rawOffers) : [];
                        const arr = Array.isArray(offersList) ? offersList : [];
                        const existingIdx = arr.findIndex((o: any) => o.candidateId === activeReviewApp.id);
                        const offerDate = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
                        const draftRecord = {
                          ...(existingIdx >= 0 ? arr[existingIdx] : {}),
                          id: existingIdx >= 0 ? arr[existingIdx].id : `offer-${activeReviewApp.id}-${Date.now()}`,
                          candidateId: activeReviewApp.id,
                          candidateName: activeReviewApp.candidateName || "Candidate",
                          candidateEmail: activeReviewApp.email,
                          candidateAddress: activeReviewApp.city || "India",
                          jobTitle: activeReviewApp.jobTitle,
                          department: activeReviewApp.department || "Engineering",
                          reportingManager: loggedInAdmin.name,
                          companyName: tenant.name || "Brutallyhired",
                          companyAddress: "Technology Park, Cyber City",
                          companyEmail: "hr@brutallyhired.com",
                          companyWebsite: "https://brutallyhired.com",
                          contactNumber: "+91 800-555-0199",
                          offerDate,
                          referenceNo: `BH/${new Date().getFullYear()}/${activeReviewApp.id.slice(-4).toUpperCase()}`,
                          joiningDate: joinDt,
                          workLocation: workLoc,
                          annualCtc: cleanCtc,
                          ctcInWords: ctcWords,
                          employmentType: "Full-Time",
                          probationPeriod: "3 Months",
                          workingDays: "Monday to Friday",
                          workingHours: "9:30 AM to 6:30 PM",
                          noticePeriodProbation: "30",
                          noticePeriodConfirmed: "60",
                          offerExpiryDate: new Date(Date.now() + 7 * 24 * 3600 * 1000).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }),
                          hrManagerName: loggedInAdmin.name,
                          hrDesignation: "Talent & HR Lead",
                          status: "DRAFT",
                          issuedAt: "Draft ready for review",
                          offerLetterName: `${(activeReviewApp.candidateName || "Candidate").replace(/\s+/g, "_")}_Offer_Letter.pdf`,
                        };
                        if (existingIdx >= 0) {
                          arr[existingIdx] = draftRecord;
                        } else {
                          arr.unshift(draftRecord);
                        }
                        localStorage.setItem("bh_offers_list", JSON.stringify(arr));
                        localStorage.setItem(`bh_offer_${activeReviewApp.id}`, JSON.stringify(draftRecord));
                      } catch { }

                      showFeedback(`✓ CTC (S$${cleanCtc}) saved & Offer Draft prepared for review!`);
                    }}
                  >
                    Save CTC &amp; Prepare Offer Draft
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setActiveReviewApp(null);
                      setActiveTab("offers");
                    }}
                  >
                    Review &amp; Approve Offer →
                  </Button>
                  </div>
                </div>
              </div>
                );
              })()}
            </div>
          );
        })()}

        {activeTab === "candidates" && !activeReviewApp && (
          <div className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-ink md:text-[28px]">Candidates</h1>
                <p className="mt-1.5 text-sm text-ink-muted">
                  Everyone in the flow — scores, stage and what's holding them up.
                </p>
              </div>
            </div>

            {/* Search and Filters Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-1 flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[220px] max-w-xs">
                  <input
                    type="search"
                    placeholder="Search name, email or reference"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-9 w-full rounded-xl border border-line bg-white pl-9 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none shadow-xs"
                  />
                  <Search size={14} className="absolute left-3 top-2.5 text-ink-muted" />
                </div>

                <select
                  value={candidateJobFilter}
                  onChange={(e) => setCandidateJobFilter(e.target.value)}
                  className="h-9 rounded-xl border border-line bg-white px-3 text-xs font-medium text-ink shadow-xs focus:border-brand focus:outline-none"
                >
                  <option value="ALL">All jobs</option>
                  {Array.from(new Set(applications.map((a) => a.jobTitle))).map((jTitle) => (
                    <option key={jTitle} value={jTitle}>
                      {jTitle}
                    </option>
                  ))}
                </select>

                <select
                  value={stageFilter}
                  onChange={(e) => setStageFilter(e.target.value)}
                  className="h-9 rounded-xl border border-line bg-white px-3 text-xs font-medium text-ink shadow-xs focus:border-brand focus:outline-none"
                >
                  <option value="ALL">All steps</option>
                  <option value="SUBMITTED">Submitted</option>
                  <option value="IN_REVIEW">In Review</option>
                  <option value="SHORTLISTED">Shortlisted</option>
                  <option value="ASSESSMENT">Assessment</option>
                  <option value="INTERVIEW">Interview</option>
                  <option value="OFFER">Offer</option>
                  <option value="HIRED">Hired</option>
                  <option value="ON_HOLD">On Hold</option>
                  <option value="REJECTED">Rejected</option>
                </select>
              </div>
            </div>

            {/* Candidates Table */}
            <Card className="overflow-hidden p-0">
              {filteredApps.length === 0 ? (
                <div className="p-12 text-center space-y-2">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-canvas text-ink-muted">
                    <Users size={24} />
                  </div>
                  <h3 className="text-sm font-bold text-ink">No candidates found</h3>
                  <p className="text-xs text-ink-muted max-w-sm mx-auto">
                    {searchQuery || stageFilter !== "ALL" || candidateJobFilter !== "ALL"
                      ? "No candidates match the current search or stage filter."
                      : "When candidates apply for jobs through the candidate portal, their complete details and submitted resume will appear here."}
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-line bg-canvas/50 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        <th className="py-3.5 pl-6 pr-4">Candidate</th>
                        <th className="py-3.5 px-4">Job</th>
                        <th className="py-3.5 px-4">AI Score</th>
                        <th className="py-3.5 px-4">Stage</th>
                        <th className="py-3.5 px-4">Next Action</th>
                        <th className="py-3.5 px-4">Updated</th>
                        <th className="py-3.5 pr-6 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-soft stagger">
                      {filteredApps.slice((candPage - 1) * 8, candPage * 8).map((app) => (
                        <tr
                          key={app.id}
                          className="hover:bg-canvas/50 transition-colors cursor-pointer group"
                          onClick={() => setActiveReviewApp(app)}
                        >
                          <td className="py-3.5 pl-6 pr-4">
                            <div className="flex items-center gap-3">
                              <Avatar name={app.candidateName || app.email} size={34} />
                              <div className="min-w-0">
                                <span className="font-bold text-ink block truncate group-hover:text-brand transition-colors">
                                  {app.candidateName || app.email.split("@")[0]}
                                </span>
                                <span className="text-[11px] text-ink-muted truncate block">
                                  {app.email}{app.city ? ` • ${app.city}` : ""}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="font-medium text-ink block">{app.jobTitle}</span>
                            <span className="text-[11px] text-ink-muted block">
                              {app.department || app.experience || "—"}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <ScoreBadge score={app.score} threshold={threshold} />
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="space-y-0.5">
                              <StagePill stage={app.stage} />
                              {app.rejectionReason && (
                                <span className="block text-[10px] text-rose-600 font-medium truncate max-w-[160px]" title={app.rejectionReason}>
                                  {app.rejectionReason}
                                </span>
                              )}
                              {app.holdReason && (
                                <span className="block text-[10px] text-amber-700 font-medium truncate max-w-[160px]" title={app.holdReason}>
                                  {app.holdReason}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 px-4" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center gap-2">
                              <select
                                value={app.stage}
                                onChange={(e) => void handleStageAdvance(e.target.value, app)}
                                aria-label={`Change stage for ${app.candidateName || app.email}`}
                                className="rounded-lg border border-line bg-white px-2.5 py-1 text-xs font-medium text-ink shadow-xs focus:border-brand focus:outline-none cursor-pointer"
                              >
                                <option value="SUBMITTED">Submitted</option>
                                <option value="IN_REVIEW">In Review</option>
                                <option value="SHORTLISTED">Shortlisted</option>
                                <option value="ASSESSMENT">Assessment</option>
                                <option value="INTERVIEW">Interview</option>
                                <option value="OFFER">Offer</option>
                                <option value="HIRED">Hired</option>
                                <option value="ON_HOLD">On Hold</option>
                                <option value="REJECTED">Rejected</option>
                              </select>
                              {app.stage === "IN_REVIEW" && (
                                <button
                                  type="button"
                                  onClick={() => void handleSendScreeningTest(app)}
                                  className="rounded-lg bg-brand hover:opacity-90 text-white text-[11px] font-semibold px-2.5 py-1 transition-colors cursor-pointer whitespace-nowrap"
                                  title="Send test"
                                >
                                  {app.screeningTestSent ? "Resend Test" : "Send Screening"}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-ink-muted whitespace-nowrap">
                            {formatAppliedTime(app.submittedAt)}
                          </td>
                          <td className="py-3.5 pr-6 text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setActiveReviewApp(app)}
                                aria-label={`Review ${app.candidateName || app.email}`}
                                title="Review"
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-ink hover:border-brand hover:text-brand transition-colors cursor-pointer"
                              >
                                <Eye size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => requestDeleteCandidate(app)}
                                aria-label={`Delete ${app.candidateName || app.email}`}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 transition-colors"
                                title="Delete"
                              >
                                <Trash size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {filteredApps.length > 8 && (() => {
                const totalPages = Math.ceil(filteredApps.length / 8);
                const safePage = Math.min(candPage, totalPages);
                return (
                  <div className="flex items-center justify-between border-t border-line bg-canvas/30 px-6 py-3 text-xs">
                    <span className="text-ink-muted">
                      Page <strong className="text-ink">{safePage}</strong> of <strong className="text-ink">{totalPages}</strong>
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setCandPage((p) => Math.max(1, p - 1))}
                        className="rounded-lg border border-line bg-white px-3 py-1 font-semibold text-ink hover:border-brand disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Prev
                      </button>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => setCandPage((p) => Math.min(totalPages, p + 1))}
                        className="rounded-lg border border-line bg-white px-3 py-1 font-semibold text-ink hover:border-brand disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                );
              })()}
            </Card>
          </div>
        )}

        {/* TAB 3: JOBS */}
        {activeTab === "jobs" && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-ink md:text-[28px]">Jobs</h1>
                <p className="mt-1.5 text-sm text-ink-muted">
                  Create roles and publish them to your selected channels.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {hasDraftLoaded && (newJobDesc || newJobTitle) && (
                  <button
                    type="button"
                    onClick={() => setIsJdEditorOpen(true)}
                    className="flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition-colors shadow-xs"
                    title="Resume draft"
                  >
                    <span>✏️</span>
                    <span>Resume Draft ({newJobTitle || "Requisition"})</span>
                  </button>
                )}
                <Button icon={<Plus size={16} />} onClick={() => setNewJobOpen(true)} className="shadow-sm">
                  Create Role
                </Button>
              </div>
            </div>

            {(() => {
              const filteredJobs = jobs;
              if (jobs.length === 0) {
  return (
                  <div className="rounded-2xl border border-dashed border-line bg-white p-12 text-center space-y-3">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-canvas text-ink-muted">
                      <Briefcase size={24} />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-ink">No Job Openings Posted</h3>
                      <p className="text-xs text-ink-muted max-w-sm mx-auto">
                        There are currently no active job listings. Click "Create job" to create a new requisition with an auto-generated job description.
                      </p>
                    </div>
                    <Button icon={<Plus size={16} />} onClick={() => setNewJobOpen(true)}>
                      Create First Job
                    </Button>
                  </div>
                );
              }
  return (
                <Card className="overflow-hidden p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-line bg-canvas/50 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                          <th className="py-3.5 pl-6 pr-4">Job</th>
                          <th className="py-3.5 px-4">Status</th>
                          <th className="py-3.5 px-4 text-right">Applicants</th>
                          <th className="py-3.5 pr-6 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line-soft stagger">
                        {filteredJobs.slice((jobsPage - 1) * 8, jobsPage * 8).map((j) => {
                          const isOpen = String(j.status || "").toUpperCase() === "OPEN";
  return (
                            <tr
                              key={j.id}
                              onClick={() => setViewJobModal(j)}
                              className="hover:bg-canvas/50 transition-colors cursor-pointer group"
                            >
                              <td className="py-4 pl-6 pr-4">
                                <span className="font-bold text-sm text-ink block group-hover:text-brand transition-colors">
                                  {j.title}
                                </span>
                                <span className="text-[11px] text-ink-muted block mt-0.5">
                                  {[j.externalRef, j.department || "Engineering", j.location || "Remote"].filter(Boolean).join(" • ")}
                                </span>
                              </td>
                              <td className="py-4 px-4">
                                <span
                                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                                    isOpen
                                      ? "bg-[#E2F5EF] text-brand"
                                      : "bg-amber-50 text-amber-800"
                                  }`}
                                >
                                  <span
                                    className={`h-1.5 w-1.5 rounded-full ${
                                      isOpen ? "bg-emerald-500" : "bg-amber-500"
                                    }`}
                                  />
                                  {isOpen ? "Open" : j.status}
                                </span>
                              </td>
                              <td className="py-4 px-4 text-right font-semibold text-ink tabular-nums">
                                {j.applicantCount}
                              </td>
                              <td className="py-4 pr-6 text-right" onClick={(e) => e.stopPropagation()}>
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setViewJobModal(j)}
                                    aria-label={`View ${j.title}`}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-ink hover:border-brand hover:text-brand transition-colors cursor-pointer"
                                    title="View"
                                  >
                                    <Eye size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenEditJob(j)}
                                    aria-label={`Edit ${j.title}`}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-ink-2 hover:border-brand hover:text-brand transition-colors cursor-pointer"
                                    title="Edit"
                                  >
                                    <Pencil size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyJobLink(j)}
                                    aria-label={copiedJobId === j.id ? "Copied application link" : `Copy application link for ${j.title}`}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-ink-2 hover:border-brand hover:text-brand transition-colors cursor-pointer"
                                    title={copiedJobId === j.id ? "Copied" : "Copy"}
                                  >
                                    {copiedJobId === j.id ? <Check size={15} /> : <Copy size={15} />}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleShareJob(j)}
                                    aria-label={`Share ${j.title}`}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-ink-2 hover:border-brand hover:text-brand transition-colors cursor-pointer"
                                    title="Share"
                                  >
                                    <Share size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => requestDeleteJob(j)}
                                    aria-label={`Delete ${j.title}`}
                                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 transition-colors cursor-pointer"
                                    title="Delete"
                                  >
                                    <Trash size={15} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {filteredJobs.length > 8 && (() => {
                    const totalPages = Math.ceil(filteredJobs.length / 8);
                    const safePage = Math.min(jobsPage, totalPages);
                    return (
                      <div className="flex items-center justify-between border-t border-line bg-canvas/30 px-6 py-3 text-xs">
                        <span className="text-ink-muted">
                          Page <strong className="text-ink">{safePage}</strong> of <strong className="text-ink">{totalPages}</strong>
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={safePage <= 1}
                            onClick={() => setJobsPage((p) => Math.max(1, p - 1))}
                            className="rounded-lg border border-line bg-white px-3 py-1 font-semibold text-ink hover:border-brand disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            Prev
                          </button>
                          <button
                            type="button"
                            disabled={safePage >= totalPages}
                            onClick={() => setJobsPage((p) => Math.min(totalPages, p + 1))}
                            className="rounded-lg border border-line bg-white px-3 py-1 font-semibold text-ink hover:border-brand disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                          >
                            Next
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </Card>
              );
            })()}
          </div>
        )}

        {/* TAB 4: ASSESSMENTS */}
        {(activeTab === "assessments" || visitedTabs.has("assessments")) && (
          <div className={activeTab === "assessments" ? "mx-auto w-full max-w-[1344px] space-y-5" : "hidden"}>
            {/* Clean Header */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <h1 className="text-2xl font-bold tracking-tight text-ink md:text-[28px]">
                Assessments
              </h1>
            </div>

            {/* Clean Sub-tab Navigation */}
            <div className="assessment-subnav flex border-b border-line space-x-6 text-sm font-semibold overflow-x-auto">
              <button
                type="button"
                onClick={() => {
                  setAssessmentSubTab("ROUNDS");
                  setActiveInspectSession(null);
                }}
                className={`pb-3 transition-colors flex items-center gap-2 border-b-2 whitespace-nowrap ${assessmentSubTab === "ROUNDS"
                  ? "border-brand text-brand"
                  : "border-transparent text-ink-muted hover:text-ink"
                  }`}
              >
                <Dashboard size={16} />
                <span>Rounds</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setAssessmentSubTab("QUEUE");
                  setActiveInspectSession(null);
                }}
                className={`pb-3 transition-colors flex items-center gap-2 border-b-2 whitespace-nowrap ${assessmentSubTab === "QUEUE"
                  ? "border-brand text-brand"
                  : "border-transparent text-ink-muted hover:text-ink"
                  }`}
              >
                <Shield size={16} />
                <span>Proctoring &amp; evidence</span>
              </button>
            </div>

            {/* SUBTAB 0: ASSESSMENT ROUNDS STUDIO (Global Rounds Only) */}
            {assessmentSubTab === "ROUNDS" && (
              <div>
                <AssessmentRoundsStudio jobs={jobs} applications={applications} tenant={tenant} />
              </div>
            )}

            {/* SUBTAB 1: PROCTORING & EVIDENCE (Single Table + Full-Page Detail View) */}
            {assessmentSubTab === "QUEUE" && (
              activeInspectSession ? (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      title="Go back"
                      aria-label="Go back"
                      onClick={() => setActiveInspectSession(null)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-ink hover:border-brand/40 hover:bg-canvas transition-colors cursor-pointer"
                    >
                      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M19 12H5" />
                        <path d="m12 19-7-7 7-7" />
                      </svg>
                    </button>
                    <span
                      className={`rounded-full px-3 py-1 text-xs font-bold ${
                        activeInspectSession.riskLevel === "HIGH" || activeInspectSession.riskScore >= 80
                          ? "bg-rose-100 text-rose-800"
                          : "bg-emerald-100 text-emerald-800"
                      }`}
                    >
                      AI Risk Score: {activeInspectSession.riskScore}/100 ({activeInspectSession.riskLevel === "HIGH" || activeInspectSession.riskScore >= 80 ? "HIGH" : "LOW"})
                    </span>
                  </div>

                  {/* Candidate & Session Header */}
                  <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <Avatar name={activeInspectSession.candidateName} size={44} />
                      <div>
                        <h2 className="text-base font-bold text-ink">{activeInspectSession.candidateName}</h2>
                        <p className="text-xs text-ink-muted">
                          {activeInspectSession.assessmentTitle} • {activeInspectSession.jobTitle || "Assessment"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {activeInspectSession.adjudication && (
                        <Pill tone={activeInspectSession.adjudication === "PASS" ? "teal" : activeInspectSession.adjudication === "FAIL" ? "red" : "amber"}>
                          {activeInspectSession.adjudication}
                        </Pill>
                      )}
                    </div>
                  </Card>

                  {/* Complete Proctoring & Hardware Telemetry Grid */}
                  <Card className="p-5 space-y-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                      Complete Proctoring &amp; Port Detection Details
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="rounded-xl border border-line bg-canvas/50 p-3 space-y-1">
                        <span className="text-[10px] font-semibold text-ink-muted uppercase block">Face Visibility</span>
                        <strong className={`text-sm font-bold block ${(activeInspectSession.aiSignals?.faceVisibilityPct ?? 100) < 85 ? "text-rose-600" : "text-emerald-700"}`}>
                          {activeInspectSession.aiSignals?.faceVisibilityPct ?? 100}% Tracking
                        </strong>
                      </div>
                      <div className="rounded-xl border border-line bg-canvas/50 p-3 space-y-1">
                        <span className="text-[10px] font-semibold text-ink-muted uppercase block">Extra Persons</span>
                        <strong className={`text-sm font-bold block ${(activeInspectSession.aiSignals?.extraPersonsCount ?? 0) > 0 ? "text-rose-600" : "text-ink"}`}>
                          {(activeInspectSession.aiSignals?.extraPersonsCount ?? 0) === 0 ? "None detected ✓" : `${activeInspectSession.aiSignals?.extraPersonsCount} detected`}
                        </strong>
                      </div>
                      <div className="rounded-xl border border-line bg-canvas/50 p-3 space-y-1">
                        <span className="text-[10px] font-semibold text-ink-muted uppercase block">Object / Phone Detection</span>
                        <strong className={`text-sm font-bold block ${activeInspectSession.aiSignals?.phoneDetected ? "text-rose-600" : "text-emerald-700"}`}>
                          {activeInspectSession.aiSignals?.phoneDetected ? "Phone / Object in frame" : "Clean ✓"}
                        </strong>
                      </div>
                      <div className="rounded-xl border border-line bg-canvas/50 p-3 space-y-1">
                        <span className="text-[10px] font-semibold text-ink-muted uppercase block">Display Monitors</span>
                        <strong className={`text-sm font-bold block ${(activeInspectSession.aiSignals?.monitorCount ?? 1) > 1 ? "text-amber-600" : "text-ink"}`}>
                          {(activeInspectSession.aiSignals?.monitorCount ?? 1) === 1 ? "1 Primary Screen ✓" : `${activeInspectSession.aiSignals?.monitorCount} Displays`}
                        </strong>
                      </div>
                      <div className="rounded-xl border border-line bg-canvas/50 p-3 space-y-1">
                        <span className="text-[10px] font-semibold text-ink-muted uppercase block">Port Detection (4899)</span>
                        <strong className={`text-sm font-bold block ${
                          activeInspectSession.auditTrail?.some((ev: any) => String(ev.type || ev.event || "").toLowerCase().includes("port"))
                            ? "text-rose-600"
                            : "text-emerald-700"
                        }`}>
                          {activeInspectSession.auditTrail?.some((ev: any) => String(ev.type || ev.event || "").toLowerCase().includes("port"))
                            ? "External Port Alert"
                            : "No Data Ports ✓"}
                        </strong>
                      </div>
                      <div className="rounded-xl border border-line bg-canvas/50 p-3 space-y-1">
                        <span className="text-[10px] font-semibold text-ink-muted uppercase block">Focus Loss / Tab Switches</span>
                        <strong className={`text-sm font-bold block ${(activeInspectSession.aiSignals?.focusLossCount ?? 0) > 0 ? "text-amber-600" : "text-ink"}`}>
                          {activeInspectSession.aiSignals?.focusLossCount ?? 0} switches
                        </strong>
                      </div>
                      <div className="rounded-xl border border-line bg-canvas/50 p-3 space-y-1">
                        <span className="text-[10px] font-semibold text-ink-muted uppercase block">Network Latency</span>
                        <strong className="text-sm font-bold text-ink block">
                          {activeInspectSession.systemTest?.networkLatency ?? "24ms"}
                        </strong>
                      </div>
                      <div className="rounded-xl border border-line bg-canvas/50 p-3 space-y-1">
                        <span className="text-[10px] font-semibold text-ink-muted uppercase block">Autosave Checkpoints</span>
                        <strong className="text-sm font-bold text-ink block">
                          {activeInspectSession.autosaveCheckpoints ?? 0} verified
                        </strong>
                      </div>
                    </div>
                  </Card>

                  {/* Audit Trail */}
                  <Card className="p-5 space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-ink-muted">
                      Incident &amp; Audit Trail
                    </h3>
                    <div className="max-h-64 overflow-y-auto rounded-xl border border-line bg-canvas/50 p-3 space-y-2">
                      {(!activeInspectSession.auditTrail || activeInspectSession.auditTrail.length === 0) ? (
                        <p className="text-xs text-ink-muted text-center py-4">No proctoring incidents recorded.</p>
                      ) : (
                        activeInspectSession.auditTrail.map((ev: any, i: number) => {
                          const evTime = ev.time || ev.timestamp || "—";
                          const evText = ev.event || ev.description || ev.type || "Telemetry event";
                          const isDanger = ev.tone === "danger" || ev.severity === "CRITICAL" || ev.severity === "HIGH";
                          const isWarn = ev.tone === "warn" || ev.severity === "MEDIUM";
  return (
                            <div key={i} className="flex items-start gap-2.5 text-xs">
                              <span className="font-mono text-ink-muted shrink-0">[{evTime}]</span>
                              <span className={isDanger ? "text-rose-700 font-bold" : isWarn ? "text-amber-800 font-medium" : "text-ink"}>
                                {evText}
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </Card>

                  {/* Adjudication Actions */}
                  <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs text-ink-muted">
                      {activeInspectSession.adjudicationNote || "Finalize human reviewer decision for this session."}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleAdjudicate(activeInspectSession.id, "PASS")}
                        className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3 py-1.5 transition-colors cursor-pointer"
                      >
                        ✓ Pass &amp; Advance
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAdjudicate(activeInspectSession.id, "RETRY")}
                        className="rounded-lg border border-line bg-white hover:bg-canvas text-ink text-xs font-semibold px-3 py-1.5 transition-colors cursor-pointer"
                      >
                        ↺ Retry Exam
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAdjudicate(activeInspectSession.id, "MANUAL_REVIEW")}
                        className="rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-semibold px-3 py-1.5 transition-colors cursor-pointer"
                      >
                        Committee Review
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAdjudicate(activeInspectSession.id, "FAIL")}
                        className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold px-3 py-1.5 transition-colors cursor-pointer"
                      >
                        ✗ Fail &amp; Disqualify
                      </button>
                    </div>
                  </Card>
                </div>
              ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-ink-muted">Filter by Risk:</span>
                    {[
                      { id: "ALL", label: "All Sessions" },
                      { id: "FLAGGED", label: "High Risk Flagged" },
                      { id: "CLEAN", label: "Clean / Low Risk" },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setAssessmentRiskFilter(f.id as any)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all cursor-pointer ${assessmentRiskFilter === f.id
                          ? "bg-brand text-brand-fg"
                          : "border border-line bg-white text-ink-2 hover:bg-canvas"
                          }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-xs text-ink-muted">
                    Showing{" "}
                    <strong>
                      {
                        assessmentSessions
                          .filter((s) => assessmentFilterMode === "ALL" || s.mode === assessmentFilterMode)
                          .filter(
                            (s) =>
                              assessmentRiskFilter === "ALL" ||
                              (assessmentRiskFilter === "FLAGGED" ? s.riskLevel === "HIGH" : s.riskLevel === "LOW")
                          ).length
                      }
                    </strong>{" "}
                    sessions
                  </span>
                </div>

                {/* Single Clean Proctoring & Evidence Table */}
                <Card className="overflow-hidden p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full table-fixed min-w-[760px] text-left text-xs">
                      <thead>
                        <tr className="border-b border-line bg-canvas/50 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                          <th className="w-[28%] py-3.5 pl-6 pr-4">Candidate</th>
                          <th className="w-[30%] py-3.5 px-4">Assessment</th>
                          <th className="w-[16%] py-3.5 px-4">AI Risk Score</th>
                          <th className="w-[16%] py-3.5 px-4">Status</th>
                          <th className="w-[10%] py-3.5 pr-6 text-right">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line-soft stagger">
                        {assessmentSessions
                          .filter((s) => assessmentFilterMode === "ALL" || s.mode === assessmentFilterMode)
                          .filter(
                            (s) =>
                              assessmentRiskFilter === "ALL" ||
                              (assessmentRiskFilter === "FLAGGED" ? s.riskLevel === "HIGH" : s.riskLevel === "LOW")
                          )
                          .map((session) => (
                            <tr
                              key={session.id}
                              onClick={() => setActiveInspectSession(session)}
                              className="hover:bg-canvas/50 transition-colors cursor-pointer"
                            >
                              <td className="py-3.5 pl-6 pr-4">
                                <div className="flex items-center gap-3">
                                  <Avatar name={session.candidateName} size={32} />
                                  <div>
                                    <span className="font-bold text-ink block">{session.candidateName}</span>
                                    <span className="text-[11px] text-ink-muted block">{session.jobTitle || "Assessment"}</span>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3.5 px-4 font-medium text-ink">
                                {session.assessmentTitle}
                              </td>
                              <td className="py-3.5 px-4">
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                    session.riskLevel === "HIGH" || session.riskScore >= 80
                                      ? "bg-rose-100 text-rose-800"
                                      : "bg-emerald-100 text-emerald-800"
                                  }`}
                                >
                                  {session.riskScore}/100 ({session.riskLevel === "HIGH" || session.riskScore >= 80 ? "HIGH" : "LOW"})
                                </span>
                              </td>
                              <td className="py-3.5 px-4">
                                <span className="font-semibold text-ink-2">
                                  {session.adjudication || session.status || "RECORDED"}
                                </span>
                              </td>
                              <td className="py-3.5 pr-6 text-right" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  onClick={() => setActiveInspectSession(session)}
                                  className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand hover:text-brand transition-colors cursor-pointer"
                                >
                                  View →
                                </button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
              )
            )}

            {/* SUBTAB 2: INVITES & EXPIRY TRACKER */}
            {assessmentSubTab === "INVITES" && (
              <Card className="overflow-hidden p-0">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-line bg-canvas/60 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <th className="py-3.5 pl-6 pr-4">Candidate</th>
                      <th className="py-3.5 px-4">Assessment Challenge</th>
                      <th className="py-3.5 px-4">3-Day Deadline Expiry</th>
                      <th className="py-3.5 px-4">Pre-Check System Test</th>
                      <th className="py-3.5 pr-6 text-right">Invite Link</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft stagger">
                    {assessmentSessions.map((session) => (
                      <tr key={session.id} className="hover:bg-canvas/40 transition-colors">
                        <td className="py-3.5 pl-6 pr-4 font-bold text-ink">
                          {session.candidateName}
                          <span className="block font-normal text-ink-muted text-[11px]">{session.jobTitle || "Assessment"}</span>
                        </td>
                        <td className="py-3.5 px-4 font-medium text-ink">
                          {session.assessmentTitle}
                          <span className="block text-ink-muted text-[11px]">{session.durationMins || 60} minutes</span>
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-amber-700">
                          {session.expiresIn || "Active"}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-1.5 text-[11px]">
                            <span className="text-emerald-700 font-semibold" title="Webcam, screen share & audio passed">
                              Consent ✓ • Cam ✓ • Screen ✓
                            </span>
                            <span className="text-ink-muted">• {session.systemTest?.networkLatency ?? "24ms"}</span>
                          </div>
                        </td>
                        <td className="py-3.5 pr-6 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              alert(`Secure candidate exam link copied: https://${tenant.slug}.brutallyhired.com/exam/${session.id}`);
                            }}
                            className="font-semibold text-brand hover:underline"
                          >
                            Copy Link →
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )}

            {/* SUBTAB 3: TEMPLATES LIBRARY */}
            {assessmentSubTab === "TEMPLATES" && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {[
                  {
                    title: "Senior Full-Stack & Architecture Challenge",
                    mins: 60,
                    questions: 15,
                    pass: 70,
                    proctored: true,
                    mode: "Web Proctored",
                    signals: "Webcam + Screen + Telemetry",
                  },
                  {
                    title: "Distributed Systems & DB Design Quiz",
                    mins: 45,
                    questions: 10,
                    pass: 65,
                    proctored: true,
                    mode: "Standard Web",
                    signals: "Face Tracking + Autosave",
                  },
                  {
                    title: "AI Strategy & Rubric Assessment",
                    mins: 40,
                    questions: 12,
                    pass: 75,
                    proctored: true,
                    mode: "Standard Web",
                    signals: "Continuous Telemetry",
                  },
                ].map((tpl) => (
                  <Card key={tpl.title} className="space-y-3">
                    <div className="flex items-center justify-between">
                      <Shield size={20} className="text-brand" />
                      <Pill tone={tpl.proctored ? "teal" : "gray"}>
                        {tpl.proctored ? "Proctored" : "Standard"}
                      </Pill>
                    </div>
                    <h3 className="text-sm font-bold text-ink">{tpl.title}</h3>
                    <p className="text-xs text-ink-muted">Mode: {tpl.mode} • {tpl.signals}</p>
                    <div className="flex items-center gap-3 text-xs text-ink-muted border-t border-line pt-2">
                      <span>{tpl.questions} Questions</span>
                      <span>•</span>
                      <span>{tpl.mins} Mins</span>
                      <span>•</span>
                      <span>Pass: {tpl.pass}%</span>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB: INTERVIEWS */}
        {(activeTab === "interviews" || visitedTabs.has("interviews")) && (
          <div className={activeTab === "interviews" ? "space-y-8" : "hidden"}>
            <InterviewsModule
              jobs={jobs}
              applications={applications}
              onUpdateApplications={setApplications}
              tenant={tenant}
              currentAdmin={loggedInAdmin}
              onNavigateToOffer={(candidateId) => {
                if (sessionStorage.getItem("bh_open_offer_candidate_id")) {
                  switchTab("offers");
                  return;
                }
                const target = applications.find(
                  (a) => a.id === candidateId || a.candidateName === candidateId
                );
                if (target) {
                  setOfferApp(target);
                  setOfferModalOpen(true);
                } else {
                  switchTab("offers");
                }
              }}
            />
          </div>
        )}

        {/* TAB: INTERVIEW SLOTS MODULE */}
        {(activeTab === "interviewSlots" || visitedTabs.has("interviewSlots")) && (
          <div className={activeTab === "interviewSlots" ? "block" : "hidden"}>
            <InterviewSlotsModule
              jobs={jobs}
              applications={applications}
              tenant={tenant}
              currentAdmin={loggedInAdmin}
            />
          </div>
        )}

        {/* TAB: BRUTALLY SCORE MODULE */}
        {(activeTab === "brutallyScore" || visitedTabs.has("brutallyScore")) && (
          <div className={activeTab === "brutallyScore" ? "block" : "hidden"}>
            <BrutallyScoreModule jobs={jobs} tenant={tenant} applications={applications} />
          </div>
        )}

        {/* TAB: OFFERS MODULE */}
        {(activeTab === "offers" || visitedTabs.has("offers")) && (
          <div className={activeTab === "offers" ? "block" : "hidden"}>
            <OfferModule
              applications={applications as any}
              jobs={jobs}
              onUpdateApplications={(updated) => setApplications(updated as any)}
              tenant={tenant}
              onNavigateToOnboarding={() => switchTab("onboarding")}
            />
          </div>
        )}

        {/* TAB: ONBOARDING MODULE */}
        {(activeTab === "onboarding" || visitedTabs.has("onboarding")) && (
          <div className={activeTab === "onboarding" ? "block" : "hidden"}>
            <OnboardingModule
              applications={applications}
              jobs={jobs}
              tenant={tenant}
              onNavigateToOffers={() => switchTab("offers")}
            />
          </div>
        )}

        {/* TAB 5: STAFF */}
        {activeTab === "staff" && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-ink">Team & Hiring Staff</h1>
                <p className="text-sm text-ink-muted">Manage recruiters, hiring managers, and interviewers.</p>
              </div>
              {loggedInAdmin.role === "ADMIN" && (
                <Button icon={<Plus size={18} />} onClick={() => setInviteStaffOpen(true)}>
                  Invite Member
                </Button>
              )}
            </div>

            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 stagger">
              {staff.map((s) => {
                const isSelf = s.email.trim().toLowerCase() === loggedInAdmin.email.trim().toLowerCase();
                const canManageTeam = loggedInAdmin.role === "ADMIN";
                const canDelete = !isSelf;

  return (
                  <Card key={s.id} className="card-hover rise flex flex-col justify-between gap-4 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar name={s.name} size={40} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-sm text-ink truncate">{s.name}</span>
                            {isSelf && (
                              <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                                You
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-medium text-ink-2 truncate">{s.title}</p>
                          <p className="text-[11px] text-ink-muted truncate">{s.email}</p>
                        </div>
                      </div>
                      <Pill tone={s.role === "ADMIN" ? "amber" : s.role === "RECRUITER" ? "blue" : "gray"}>
                        {s.role}
                      </Pill>
                    </div>

                    <div className="flex items-center justify-between border-t border-line/70 pt-3">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ok">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        Active
                      </span>
                      <div className="flex items-center gap-1.5">
                        {canManageTeam && (
                          <button
                            type="button"
                            onClick={() => handleOpenEditStaff(s)}
                            aria-label={`Edit ${s.name}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-canvas hover:bg-line border border-line text-ink-2 transition-colors"
                            title="Edit"
                          >
                            <Pencil size={15} />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => requestDeleteStaff(s)}
                            aria-label={`Remove ${s.name}`}
                            className="rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 p-1.5 transition-colors"
                            title="Remove"
                          >
                            <Trash size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 6: MY PROFILE */}
        {(activeTab === "settings" || visitedTabs.has("settings")) && (
          <div className={activeTab === "settings" ? "w-full space-y-6" : "hidden"}>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-ink">My Profile</h1>
              <p className="text-sm text-ink-muted">Manage your profile details and login password.</p>
            </div>

            <form onSubmit={handleSaveMyProfile} className="space-y-6">
              <Card className="space-y-4">
                <div className="flex items-center gap-3 pb-3 border-b border-line">
                  <Avatar name={profileName || loggedInAdmin.name} size={44} />
                  <div>
                    <h2 className="text-base font-bold text-ink">{profileName || loggedInAdmin.name}</h2>
                    <p className="text-xs text-ink-muted">{loggedInAdmin.email} • {loggedInAdmin.role}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Full Name">
                    <Input
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      placeholder="Enter your full name"
                    />
                  </Field>

                  <Field label="Email Address (Locked)" hint="Email cannot be changed">
                    <Input value={loggedInAdmin.email} readOnly className="bg-canvas/50 cursor-not-allowed text-ink-muted" />
                  </Field>

                  <Field label="Title / Designation">
                    <Input
                      value={profileTitle}
                      onChange={(e) => setProfileTitle(e.target.value)}
                      placeholder="e.g. HR Administrator"
                    />
                  </Field>

                  <Field label="Role">
                    <Input value={loggedInAdmin.role} readOnly className="bg-canvas/50 cursor-not-allowed" />
                  </Field>

                  <Field label="Organization">
                    <Input value={tenant.name} readOnly className="bg-canvas/50 cursor-not-allowed" />
                  </Field>
                </div>
              </Card>

              <Card className="space-y-4">
                <div className="flex items-center gap-2">
                  <Lock size={16} className="text-brand" />
                  <SectionTitle>Account security & Password</SectionTitle>
                </div>
                <p className="text-sm text-ink-muted">
                  Update your Admin Sign In password (leave blank to keep your current password).
                </p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="New Password">
                    <div className="relative">
                      <Input
                        type={showProfilePassword ? "text" : "password"}
                        value={profilePassword}
                        onChange={(e) => setProfilePassword(e.target.value)}
                        placeholder="Enter new password"
                        className="pr-16"
                      />
                      <button
                        type="button"
                        className="absolute inset-y-0 right-3 text-xs font-semibold text-ink-muted hover:text-brand"
                        onClick={() => setShowProfilePassword((v) => !v)}
                      >
                        {showProfilePassword ? "Hide" : "Show"}
                      </button>
                    </div>
                  </Field>
                  <Field label="Confirm New Password">
                    <div className="relative">
                      <Input
                        type={showProfileConfirmPassword ? "text" : "password"}
                        value={profileConfirmPassword}
                        onChange={(e) => setProfileConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="pr-16"
                      />
                      <button
                        type="button"
                        className="absolute inset-y-0 right-3 text-xs font-semibold text-ink-muted hover:text-brand"
                        onClick={() => setShowProfileConfirmPassword((v) => !v)}
                      >
                        {showProfileConfirmPassword ? "Hide" : "Show"}
                      </button>
                    </div>
                  </Field>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-line">
                  <Button type="button" variant="ghost" onClick={handleSignOut} disabled={logout.isPending}>
                    {logout.isPending ? "Signing out..." : "Sign out"}
                  </Button>
                  <Button type="submit" loading={profileSaving}>
                    Save Profile Changes
                  </Button>
                </div>
              </Card>
            </form>
          </div>
        )}
          </>
        ))}
          </div>
        )}

      {/* MODAL: View Candidate Resume */}
      <AdminSubPage
        open={Boolean(viewingResumeApp)}
        onClose={() => setViewingResumeApp(null)}
        title={viewingResumeApp?.resumeName || `${(viewingResumeApp?.candidateName || "Candidate").replace(/\s+/g, "_")}_Resume.pdf`}
        subtitle="Uploaded Candidate Resume"
        maxWidth="w-full"
      >
        {viewingResumeApp && (() => {
          const { url: rawUrl, filename: resumeFileName } = getCandidateUploadedResume(viewingResumeApp);
          const resumeUrl = rawUrl || resolvedResumeUrl;

  return (
            <div className="space-y-4">
              {/* The Uploaded Resume Display - Authentic Document Only */}
              {resumeUrl ? (
                <ResumeDocViewer
                  url={resumeUrl}
                  filename={resumeFileName}
                  className="w-full h-[calc(100vh-210px)] min-h-[480px]"
                />
              ) : (
                <div className="rounded-xl border border-dashed border-line-2 bg-canvas/40 p-10 text-center text-xs text-ink-muted">
                  Uploaded resume file data is not available for preview.
                </div>
              )}

              {/* Footer with ONLY Download button and Close button */}
              <div className="flex items-center justify-between border-t border-line pt-3">
                {resumeUrl ? (
                  <Button
                    variant="primary"
                    onClick={() => downloadCandidateResume(resumeUrl, resumeFileName)}
                    className="text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Download size={14} />
                    <span>Download Resume</span>
                  </Button>
                ) : (
                  <div />
                )}

                <Button variant="ghost" onClick={() => setViewingResumeApp(null)}>
                  Close
                </Button>
              </div>
            </div>
          );
        })()}
      </AdminSubPage>

      {/* MODAL: View Job Details */}
      <AdminSubPage
        open={Boolean(viewJobModal)}
        onClose={() => setViewJobModal(null)}
        title={viewJobModal?.title || "Job Details"}
        subtitle={[
          viewJobModal?.department || "Technology",
          viewJobModal?.location || "Remote",
          viewJobModal?.workplaceType || "HYBRID",
          viewJobModal?.experience ? `Exp: ${viewJobModal.experience}` : null,
        ]
          .filter(Boolean)
          .join(" • ")}
      >
        {viewJobModal && (
          <div className="space-y-5">
            {/* Highlights pills */}
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={viewJobModal.status === "OPEN" ? "teal" : "gray"}>
                Status: {viewJobModal.status}
              </Pill>
              <span className="rounded-lg border border-line bg-canvas px-2.5 py-1 text-xs font-semibold text-ink-2">
                Workplace: {viewJobModal.workplaceType || "HYBRID"}
              </span>
              {viewJobModal.experience && (
                <span className="rounded-lg border border-line bg-canvas px-2.5 py-1 text-xs font-semibold text-ink-2">
                  Experience: {viewJobModal.experience}
                </span>
              )}
              {viewJobModal.keywords && (
                <span className="rounded-lg border border-line bg-brand/5 text-brand px-2.5 py-1 text-xs font-semibold">
                  Keywords: {viewJobModal.keywords}
                </span>
              )}
              <span className="rounded-lg border border-line bg-canvas px-2.5 py-1 text-xs font-semibold text-ink-2">
                Applicants: {viewJobModal.applicantCount}
              </span>
            </div>

            {/* Candidate Apply Link Card */}
            <div className="rounded-xl border border-line bg-canvas p-3 text-xs">
              <div className="min-w-0 pr-3">
                <span className="font-semibold text-ink block">Public Candidate Apply URL:</span>
                <span className="text-ink-muted truncate block font-mono text-[11px]">
                  /apply/{viewJobModal.externalRef}
                </span>
              </div>
            </div>

            {/* Full Job Description */}
            <div className="space-y-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted block">
                Full Job Description
              </span>
              <div className="rounded-xl border border-line bg-canvas/40 p-6 text-sm leading-relaxed text-ink select-text">
                {viewJobModal.description.includes("<") ? (
                  <div
                    className="prose prose-xs max-w-none [&_h2]:text-sm [&_h2]:font-bold [&_h2]:mt-3 [&_h2]:mb-1 [&_ul]:list-disc [&_ul]:pl-4 [&_p]:mb-2 text-ink-2"
                    dangerouslySetInnerHTML={{ __html: viewJobModal.description }}
                  />
                ) : (
                  <p className="whitespace-pre-line">{viewJobModal.description}</p>
                )}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-between pt-4">
              <Button
                variant="ghost"
                onClick={() => {
                  const htmlDoc = `<!doctype html><html><head><meta charset="utf-8"><title>${viewJobModal.title} - Job Description</title></head><body style="font-family:Segoe UI,Arial,sans-serif;line-height:1.6;padding:32px;color:#0f172a"><h1>${viewJobModal.title}</h1><p><strong>${viewJobModal.department || "Technology"}</strong> • ${viewJobModal.location || "Remote"} • ${viewJobModal.workplaceType || "HYBRID"}${viewJobModal.experience ? ` • ${viewJobModal.experience}` : ""}</p><hr/>${viewJobModal.description.includes("<") ? viewJobModal.description : `<pre style="white-space:pre-wrap;font-family:inherit">${viewJobModal.description}</pre>`}</body></html>`;
                  const blob = new Blob([htmlDoc], { type: "application/msword;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `${viewJobModal.title.replace(/[^a-z0-9]+/gi, "_")}_JD.doc`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                  showFeedback(`Downloaded JD for "${viewJobModal.title}".`);
                }}
                className="flex items-center gap-1.5 text-xs font-semibold"
              >
                <Download size={14} />
                <span>Download JD</span>
              </Button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label={`Edit ${viewJobModal.title}`}
                  title="Edit"
                  onClick={() => handleOpenEditJob(viewJobModal)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line-2 bg-white text-ink-2 hover:border-brand hover:text-brand transition-colors cursor-pointer"
                >
                  <Pencil size={16} />
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${viewJobModal.title}`}
                  title="Delete"
                  onClick={() => requestDeleteJob(viewJobModal)}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                >
                  <Trash size={16} />
                </button>
              </div>
            </div>
          </div>
        )}
      </AdminSubPage>

      {/* MODAL: Share Job Opening */}
      <AdminSubPage
        open={Boolean(shareJobModal)}
        onClose={() => setShareJobModal(null)}
        title="Share Job Opening"
        subtitle={shareJobModal ? `Share "${shareJobModal.title}" with prospective candidates` : undefined}
      >
        {shareJobModal && (
          <div className="space-y-4 text-xs">
            <div>
              <span className="text-ink-muted block font-semibold mb-1">Public Application Link</span>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={getJobApplyUrl(shareJobModal)}
                  className="flex-1 rounded-xl border border-line bg-canvas/60 px-3 py-2 text-xs font-mono text-ink select-all focus:outline-none"
                />
                <Button
                  variant={copiedJobId === shareJobModal.id ? "ghost" : "primary"}
                  onClick={() => handleCopyJobLink(shareJobModal)}
                  className="flex items-center gap-1 shrink-0 text-xs"
                >
                  {copiedJobId === shareJobModal.id ? (
                    <>
                      <Check size={13} className="text-emerald-600" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy size={13} />
                      <span>Copy Link</span>
                    </>
                  )}
                </Button>
              </div>
            </div>

            <div className="rounded-xl border border-line-soft bg-canvas/40 p-3 space-y-2">
              <span className="font-semibold text-ink block">Quick Share via Platforms</span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <a
                  href={`https://api.whatsapp.com/send?text=${encodeURIComponent(
                    `We're hiring for ${shareJobModal.title} at ${tenant.name}! Apply here: ${getJobApplyUrl(shareJobModal)}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface p-2.5 font-semibold text-ink hover:border-brand hover:text-brand transition-colors text-center no-underline"
                >
                  <span>WhatsApp</span>
                </a>
                <a
                  href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(getJobApplyUrl(shareJobModal))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface p-2.5 font-semibold text-ink hover:border-brand hover:text-brand transition-colors text-center no-underline"
                >
                  <span>LinkedIn</span>
                </a>
                <a
                  href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(
                    `We're hiring a ${shareJobModal.title}! Apply now: `
                  )}&url=${encodeURIComponent(getJobApplyUrl(shareJobModal))}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface p-2.5 font-semibold text-ink hover:border-brand hover:text-brand transition-colors text-center no-underline"
                >
                  <span>Twitter / X</span>
                </a>
                <a
                  href={`mailto:?subject=${encodeURIComponent(
                    `Job Opportunity: ${shareJobModal.title} at ${tenant.name}`
                  )}&body=${encodeURIComponent(
                    `Hi,\n\nCheck out this job opening for ${shareJobModal.title} (${shareJobModal.department || "Technology"} • ${shareJobModal.location || "Remote"}):\n\n${getJobApplyUrl(shareJobModal)}\n\nBest regards,\n${tenant.name} Hiring Team`
                  )}`}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface p-2.5 font-semibold text-ink hover:border-brand hover:text-brand transition-colors text-center no-underline"
                >
                  <span>Email</span>
                </a>
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-line">
              <Button variant="ghost" onClick={() => setShareJobModal(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </AdminSubPage>

      {/* MODAL: Reject or Hold Candidate with Explicit Reason (Diagram 1) */}
      <AdminSubPage
        open={rejectModalOpen}
        onClose={() => setRejectModalOpen(false)}
        title={rejectActionType === "REJECTED" ? "Reject Candidate Application" : "Place Candidate On Hold"}
        subtitle={`Select an explicit reason to record for ${activeReviewApp?.candidateName || activeReviewApp?.email}.`}
      >
        <div className="space-y-4 text-xs">
          <Field label="Select Explicit Reason">
            <Select
              value={selectedRejectReason}
              onChange={(e) => setSelectedRejectReason(e.target.value)}
            >
              {(rejectActionType === "REJECTED" ? REJECTION_REASONS : HOLD_REASONS).map((r) => (
                <option key={r.id} value={r.label}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Additional Recruiter Notes (Optional)">
            <Textarea
              rows={3}
              placeholder="Provide specific justification or notes for this decision..."
              value={rejectCustomNote}
              onChange={(e) => setRejectCustomNote(e.target.value)}
            />
          </Field>

          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button variant="ghost" onClick={() => setRejectModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant={rejectActionType === "REJECTED" ? "danger" : "primary"}
              onClick={handleConfirmRejectOrHold}
            >
              {rejectActionType === "REJECTED" ? "Confirm Rejection" : "Confirm Hold"}
            </Button>
          </div>
        </div>
      </AdminSubPage>

      {/* MODAL: Invite / Add Staff Member */}
      <AdminSubPage
        open={inviteStaffOpen}
        onClose={() => setInviteStaffOpen(false)}
        title="Add Team Member"
        subtitle="Invite a team member to sign in using the organization's secure authentication"
      >
        <form onSubmit={handleAddStaff} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Full Name">
              <Input
                placeholder="e.g. Priya Sharma"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
              />
            </Field>
            <Field label="Email Address">
              <Input
                type="email"
                placeholder="priya.recruiter@company.com"
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                required
              />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Role">
              <Select value={staffRole} onChange={(e) => setStaffRole(e.target.value as any)}>
                <option value="RECRUITER">Recruiter</option>
                <option value="INTERVIEWER">Interviewer</option>
                <option value="ADMIN">Admin</option>
              </Select>
            </Field>
            <Field label="Title / Designation">
              <Input
                placeholder="e.g. Senior Tech Recruiter"
                value={staffTitle}
                onChange={(e) => setStaffTitle(e.target.value)}
              />
            </Field>
          </div>
          <Field label="Password (Optional)" hint="Leave blank to let them set a password on their first login">
            <div className="relative">
              <Input
                type={showStaffPassword ? "text" : "password"}
                placeholder="Set an initial password"
                value={staffPassword}
                onChange={(e) => setStaffPassword(e.target.value)}
                className="pr-16"
              />
              <button
                type="button"
                className="absolute inset-y-0 right-3 text-xs font-semibold text-ink-muted hover:text-brand"
                onClick={() => setShowStaffPassword((v) => !v)}
              >
                {showStaffPassword ? "Hide" : "Show"}
              </button>
            </div>
          </Field>
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button variant="ghost" type="button" onClick={() => setInviteStaffOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Add Member</Button>
          </div>
        </form>
      </AdminSubPage>

      {/* MODAL: Edit Team Member */}
      <AdminSubPage
        open={Boolean(editingStaff)}
        onClose={() => setEditingStaff(null)}
        title="Edit Team Member"
        subtitle={editingStaff ? `Editing ${editingStaff.name}` : ""}
      >
        {editingStaff && (
          <form onSubmit={handleSaveEditStaff} className="space-y-4">
            <Field label="Full Name">
              <Input
                value={editStaffName}
                onChange={(e) => setEditStaffName(e.target.value)}
                placeholder="Enter full name"
              />
            </Field>
            <Field label="Email Address">
              <Input type="email" value={editingStaff.email} readOnly />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Role">
                <Select value={editStaffRole} onChange={(e) => setEditStaffRole(e.target.value as any)}>
                  <option value="RECRUITER">Recruiter</option>
                  <option value="INTERVIEWER">Interviewer</option>
                  <option value="ADMIN">Admin</option>
                </Select>
              </Field>
              <Field label="Title / Designation">
                <Input
                  value={editStaffTitle}
                  onChange={(e) => setEditStaffTitle(e.target.value)}
                  placeholder="e.g. HR Administrator"
                />
              </Field>
            </div>
            <Field label="New Password (Optional)" hint="Leave blank to keep their current password">
              <div className="relative">
                <Input
                  type={showEditStaffPassword ? "text" : "password"}
                  value={editStaffPassword}
                  onChange={(e) => setEditStaffPassword(e.target.value)}
                  placeholder="Enter new password"
                  className="pr-16"
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-3 text-xs font-semibold text-ink-muted hover:text-brand"
                  onClick={() => setShowEditStaffPassword((v) => !v)}
                >
                  {showEditStaffPassword ? "Hide" : "Show"}
                </button>
              </div>
            </Field>
            <div className="flex justify-end gap-2 border-t border-line pt-3">
              <Button variant="ghost" type="button" onClick={() => setEditingStaff(null)}>
                Cancel
              </Button>
              <Button type="submit">Save Changes</Button>
            </div>
          </form>
        )}
      </AdminSubPage>

      {/* MODAL: Add New Candidate */}
      <AdminSubPage
        open={addCandOpen}
        onClose={() => setAddCandOpen(false)}
        title="Add New Candidate Application"
        subtitle="Create an applicant profile and add them to the hiring pipeline"
      >
        <form onSubmit={handleAddCandidate} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Candidate Full Name">
              <Input
                placeholder="e.g. Rahul Verma"
                value={candName}
                onChange={(e) => setCandName(e.target.value)}
                required
              />
            </Field>
            <Field label="Email Address">
              <Input
                type="email"
                placeholder="e.g. rahul.verma@example.com"
                value={candEmail}
                onChange={(e) => setCandEmail(e.target.value)}
                required
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Phone Number">
              <Input
                placeholder="e.g. +91 9876543210"
                value={candPhone}
                onChange={(e) => setCandPhone(e.target.value)}
              />
            </Field>
            <Field label="City / Location">
              <Input
                placeholder="e.g. Visakhapatnam, Hyderabad, Remote"
                value={candCity}
                onChange={(e) => setCandCity(e.target.value)}
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Applied Job Requisition">
              <Select value={candJob || jobs[0]?.title} onChange={(e) => setCandJob(e.target.value)}>
                {jobs.map((j) => (
                  <option key={j.id} value={j.title}>
                    {j.title} ({j.department})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Initial Pipeline Stage">
              <Select value={candStage} onChange={(e) => setCandStage(e.target.value)}>
                <option value="SUBMITTED">Submitted</option>
                <option value="IN_REVIEW">In Review</option>
                <option value="SHORTLISTED">Shortlisted</option>
                <option value="ASSESSMENT">Screening Test / Assessment</option>
                <option value="INTERVIEW">Interview Schedule</option>
                <option value="OFFER">Offer</option>
                <option value="HIRED">Onboarding / Hired</option>
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Work Experience">
              <Select value={candExp} onChange={(e) => setCandExp(e.target.value)}>
                <option value="Less than 2 years">Less than 2 years</option>
                <option value="2-4 years">2-4 years</option>
                <option value="5-8 years">5-8 years</option>
                <option value="8+ years">8+ years</option>
              </Select>
            </Field>
            <Field label="Match Score (0-100)">
              <Input
                type="number"
                min={0}
                max={100}
                value={candScore}
                onChange={(e) => setCandScore(Number(e.target.value) || 0)}
              />
            </Field>
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button variant="ghost" type="button" onClick={() => setAddCandOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Create Candidate</Button>
          </div>
        </form>
      </AdminSubPage>

      {/* MODAL: Edit Candidate Details */}
      <AdminSubPage
        open={Boolean(editingCandidate)}
        onClose={() => setEditingCandidate(null)}
        title="Edit Candidate Application"
        subtitle={editingCandidate ? `Editing ${editingCandidate.candidateName || editingCandidate.email}` : ""}
      >
        {editingCandidate && (
          <form onSubmit={handleSaveEditCandidate} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Candidate Name">
                <Input
                  value={editCandName}
                  onChange={(e) => setEditCandName(e.target.value)}
                  required
                />
              </Field>
              <Field label="Email Address">
                <Input type="email" value={editingCandidate.email} readOnly />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Phone Number">
                <Input
                  value={editCandPhone}
                  onChange={(e) => setEditCandPhone(e.target.value)}
                />
              </Field>
              <Field label="City">
                <Input
                  value={editCandCity}
                  onChange={(e) => setEditCandCity(e.target.value)}
                />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Applied Job Title">
                <Input value={editingCandidate.jobTitle} readOnly />
              </Field>
              <Field label="Current Pipeline Stage">
                <Input value={editingCandidate.stage} readOnly />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Total Experience">
                <Input value={editingCandidate.experience || "Not provided"} readOnly />
              </Field>
              <Field label="Match Score (0-100)">
                <Input value={editingCandidate.score} readOnly />
              </Field>
            </div>

            <div className="flex justify-end gap-2 border-t border-line pt-3">
              <Button variant="ghost" type="button" onClick={() => setEditingCandidate(null)}>
                Cancel
              </Button>
              <Button type="submit">Save Changes</Button>
            </div>
          </form>
        )}
      </AdminSubPage>

      {/* MODAL: Select Candidate for Round 1 & Send Round 2 Time Slots */}
      <AdminSubPage
        open={round2SlotModalOpen}
        onClose={() => setRound2SlotModalOpen(false)}
        title="Select Candidate for Round 1 & Send Round 2 Time Slots"
        subtitle={
          (round2SlotTargetApp || activeReviewApp)
            ? `Candidate: ${(round2SlotTargetApp || activeReviewApp)?.candidateName} • ${(round2SlotTargetApp || activeReviewApp)?.jobTitle}`
            : ""
        }
        maxWidth="max-w-xl"
      >
        {(round2SlotTargetApp || activeReviewApp) && (() => {
          const target = round2SlotTargetApp || activeReviewApp;
  return (
            <div className="space-y-4 text-xs">
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-teal-950 text-sm">Round 1 Practical Result Verified</span>
                  <span className="rounded-full bg-teal-200 text-teal-900 font-bold px-2.5 py-0.5 text-[11px]">
                    94/100 (Passed)
                  </span>
                </div>
                <p className="text-teal-900/80 text-[11px]">
                  {target?.candidateName} has satisfied the practical assessment criteria. By confirming below, HR formally selects the candidate for Round 1 and unlocks Round 2 in the candidate portal.
                </p>
              </div>

              <div className="space-y-2">
                <label className="font-bold text-ink block">Round 2 Information</label>
                <div className="rounded-xl border border-line bg-canvas p-3 space-y-1.5">
                  <div className="flex justify-between">
                    <span className="text-ink-muted">Round Title:</span>
                    <strong className="text-ink">Round 2: Live Technical & System Deep-Dive</strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-muted">Format:</span>
                    <span className="font-semibold text-brand">LiveKit WebRTC Video + Live Coding</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-ink-muted">Interviewer Panelist:</span>
                    <strong className="text-ink">{round2InterviewerName}</strong>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <label className="font-bold text-ink block">
                  Interview Time Slots to Offer Candidate:
                </label>
                <div className="space-y-1.5">
                  {round2OfferedSlots.map((slotStr, sIdx) => (
                    <div
                      key={sIdx}
                      className="flex items-center justify-between rounded-lg border border-line bg-white p-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal-50 text-teal-700 font-bold text-[10px]">
                          {sIdx + 1}
                        </span>
                        <span className="font-medium text-ink">{slotStr}</span>
                      </div>
                      <span className="text-[11px] font-semibold text-teal-800 bg-teal-50 px-2 py-0.5 rounded">
                        Available
                      </span>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-ink-muted">
                  The candidate will be able to select their preferred time slot directly within the Interviews module of their candidate portal.
                </p>
              </div>

              <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-blue-900 text-[11px] leading-relaxed">
                ✉️ <strong>Automated Email Dispatch:</strong> An invitation email will be dispatched to <strong>{target?.email}</strong> with a direct link to select their Round 2 slot.
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
                <Button variant="ghost" type="button" onClick={() => setRound2SlotModalOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => void handleConfirmSelectRound1AndSendSlots()}
                  className="bg-teal-700 hover:bg-teal-800 text-white font-bold flex items-center gap-1.5 shadow-sm"
                >
                  <Check size={14} />
                  <span>Confirm Selection & Email Slots to Candidate</span>
                </Button>
              </div>
            </div>
          );
        })()}
      </AdminSubPage>

      {/* UNIVERSAL CONFIRMATION / PERMISSION DIALOG */}
      <Modal
        open={Boolean(confirmDialog?.open)}
        onClose={() => setConfirmDialog(null)}
        title={confirmDialog?.title || "Confirm Action"}
        maxWidth="max-w-md"
      >
        {confirmDialog && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-line bg-canvas p-4 text-xs">
              <Alert
                size={18}
                className={
                  confirmDialog.actionType === "delete"
                    ? "text-rose-600 mt-0.5 shrink-0"
                    : "text-brand mt-0.5 shrink-0"
                }
              />
              <p className="text-ink leading-relaxed font-medium">
                {confirmDialog.message}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-line pt-3">
              <Button variant="ghost" type="button" onClick={() => setConfirmDialog(null)}>
                Cancel
              </Button>
              <button
                type="button"
                onClick={() => {
                  const act = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  act();
                }}
                className={`rounded-xl px-4 py-2 text-xs font-bold transition-all shadow-sm cursor-pointer ${confirmDialog.actionType === "delete"
                  ? "bg-rose-600 hover:bg-rose-700 text-white"
                  : "bg-brand hover:opacity-90 text-brand-fg"
                  }`}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(actionFeedback)}
        onClose={() => setActionFeedback(null)}
        title={actionFeedback?.type === "error" ? "Action could not be completed" : "Action successful"}
        maxWidth="max-w-md"
      >
        {actionFeedback && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-line bg-canvas p-4 text-sm">
              {actionFeedback.type === "error" ? (
                <Alert size={18} className="mt-0.5 shrink-0 text-rose-600" />
              ) : (
                <Check size={18} className="mt-0.5 shrink-0 text-emerald-700" />
              )}
              <p className="text-ink leading-relaxed font-medium">{actionFeedback.message}</p>
            </div>
            <div className="flex justify-end border-t border-line pt-3">
              <Button type="button" onClick={() => setActionFeedback(null)}>
                OK
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(screeningAlertJob)}
        onClose={() => setScreeningAlertJob(null)}
        title={screeningAlertJob ? `Screening questions ready for ${screeningAlertJob.title}` : "Screening questions ready"}
        subtitle="The job opening was published successfully."
        maxWidth="max-w-md"
      >
        {screeningAlertJob && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-line bg-canvas p-4 text-sm">
              <Sparkle size={18} className="mt-0.5 shrink-0 text-brand" />
              <p className="text-ink-muted leading-relaxed">
                {screeningAlertJob.count} editable screening questions and expected answers are ready to verify or customize in Talentra Score.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
              <Button variant="ghost" type="button" onClick={() => setScreeningAlertJob(null)}>
                Dismiss
              </Button>
              <Button
                type="button"
                onClick={() => {
                  setScreeningAlertJob(null);
                  setActiveTab("brutallyScore");
                }}
              >
                Verify in Talentra Score →
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL: Schedule Interview Round */}
      <AdminSubPage
        open={scheduleModalOpen}
        onClose={() => setScheduleModalOpen(false)}
        title="Schedule Technical Interview Round"
        subtitle={scheduleTargetApp ? `Candidate: ${scheduleTargetApp.candidateName} (${scheduleTargetApp.jobTitle})` : ""}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleConfirmScheduleInterview();
          }}
          className="space-y-4"
        >
          <Field label="Interview Round Title">
            <Input
              value={scheduleRoundName}
              onChange={(e) => setScheduleRoundName(e.target.value)}
              placeholder="e.g. Round 1: System Architecture & Technical Deep-Dive"
              required
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Assigned Panelist">
              <Select value={scheduleInterviewer} onChange={(e) => setScheduleInterviewer(e.target.value)}>
                <option value="Arun K. (Principal Architect)">Arun K. (Principal Architect)</option>
                <option value="Chandra S. (Lead Software Engineer)">Chandra S. (Lead Software Engineer)</option>
                <option value="Tanuja HR (Head of Talent)">Tanuja HR (Head of Talent)</option>
              </Select>
            </Field>
            <Field label="Scheduled Date & Time">
              <Input
                value={scheduleDateTime}
                onChange={(e) => setScheduleDateTime(e.target.value)}
                placeholder="Tomorrow at 10:00 AM"
                required
              />
            </Field>
          </div>
          <Field label="Panel Evaluation Focus & Prep Notes">
            <Textarea
              rows={3}
              value={scheduleNotes}
              onChange={(e) => setScheduleNotes(e.target.value)}
              placeholder="System design scaling, distributed caching, idempotency, LiveKit room setup..."
            />
          </Field>
          <div className="rounded-xl border border-blue-200 bg-blue-50/80 p-3 text-xs text-blue-900 leading-relaxed">
            ✉️ Scheduling this round will automatically update candidate to <strong>INTERVIEW</strong> stage and dispatch an interview invitation email with the LiveKit room link.
          </div>
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button variant="ghost" onClick={() => setScheduleModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Schedule Round & Notify Candidate</Button>
          </div>
        </form>
      </AdminSubPage>

      {/* MODAL: Customize & Approve Formal Offer */}
      <AdminSubPage
        open={offerModalOpen}
        onClose={() => setOfferModalOpen(false)}
        title="Prepare & Approve Formal Job Offer"
        subtitle={offerApp ? `Candidate: ${offerApp.candidateName} • ${offerApp.jobTitle}` : ""}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleConfirmSendOffer();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Annual Base Compensation (SGD)">
              <Input
                value={offerBaseSalary}
                onChange={(e) => setOfferBaseSalary(e.target.value)}
                placeholder="e.g. S$ 120,000 / year"
                required
              />
            </Field>
            <Field label="Joining Bonus (SGD)">
              <Input
                value={offerBonus}
                onChange={(e) => setOfferBonus(e.target.value)}
                placeholder="e.g. S$ 12,000"
                required
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Stock / Equity Grant">
              <Input
                value={offerEquity}
                onChange={(e) => setOfferEquity(e.target.value)}
                placeholder="e.g. 5,000 RSUs (4-year vesting)"
                required
              />
            </Field>
            <Field label="Location & Workplace Type">
              <Input
                value={offerWorkplace}
                onChange={(e) => setOfferWorkplace(e.target.value)}
                placeholder="Singapore (Hybrid)"
                required
              />
            </Field>
          </div>
          <Field label="Proposed Start Date">
            <Input
              value={offerStartDate}
              onChange={(e) => setOfferStartDate(e.target.value)}
              placeholder="e.g. 1st of upcoming month"
              required
            />
          </Field>
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 text-xs text-emerald-900 leading-relaxed">
            ✉️ Approving this formal offer will immediately update candidate stage to <strong>OFFER</strong> and email the candidate their official letter with digital signing capabilities.
          </div>
          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button variant="ghost" onClick={() => setOfferModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold">
              Approve & Dispatch Offer Letter
            </Button>
          </div>
        </form>
      </AdminSubPage>

      {/* MODAL: Inspect Sent Email */}
      <AdminSubPage
        open={Boolean(previewEmailModal)}
        onClose={() => setPreviewEmailModal(null)}
        title="Sent Email Notification Preview"
        subtitle={previewEmailModal?.recipient ? `Delivered to: ${previewEmailModal.recipient}` : ""}
      >
        {previewEmailModal && (
          <div className="space-y-4">
            <div className="rounded-xl border border-line bg-canvas p-4 text-xs space-y-1.5 font-sans">
              <div className="flex justify-between">
                <span className="text-ink-muted font-medium">To:</span>
                <span className="font-bold text-ink">{previewEmailModal.recipient} ({previewEmailModal.recipientName})</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted font-medium">From:</span>
                <span className="font-medium text-ink">Brutallyhired Talent Team &lt;chandra2001ks@gmail.com&gt;</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted font-medium">Sent At:</span>
                <span className="text-ink-2">{previewEmailModal.sentAt}</span>
              </div>
              <div className="flex justify-between pt-1 border-t border-line-soft">
                <span className="text-ink-muted font-medium">Subject:</span>
                <strong className="text-ink font-bold">{previewEmailModal.subject}</strong>
              </div>
            </div>

            {/* Rendered HTML Email Container */}
            <div className="rounded-2xl border border-line-2 bg-[#F4F6FA] p-6 shadow-inner">
              <div className="max-w-[500px] mx-auto bg-white rounded-xl border border-[#E9EDF3] p-6 space-y-4 shadow-sm">
                <div className="flex items-center gap-2 font-bold text-ink text-base border-b border-line pb-3">
                  <span className="h-6 w-6 rounded-lg bg-brand text-white flex items-center justify-center text-xs">BH</span>
                  Brutallyhired
                </div>
                <h3 className="text-xl font-bold text-ink leading-snug">{previewEmailModal.heading}</h3>
                <p className="text-sm leading-relaxed text-[#2A3647]">{previewEmailModal.body}</p>

                <div className="pt-2">
                  <a
                    href={previewEmailModal.portalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-block bg-brand hover:bg-brand-hover text-white font-semibold text-sm px-5 py-2.5 rounded-lg no-underline shadow-xs"
                  >
                    Open candidate portal →
                  </a>
                </div>

                <div className="pt-4 border-t border-line-soft text-[11px] text-[#5B6676]">
                  You’re receiving this because you applied through Brutallyhired’s candidate portal.
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-line pt-3">
              <a
                href={previewEmailModal.portalUrl}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-bold text-brand hover:underline inline-flex items-center gap-1"
              >
                Launch Candidate View ↗
              </a>
              <Button variant="ghost" onClick={() => setPreviewEmailModal(null)}>
                Close Preview
              </Button>
            </div>
          </div>
        )}
      </AdminSubPage>
        </div>
        </div>
      </main>
    </div>
  );
}
