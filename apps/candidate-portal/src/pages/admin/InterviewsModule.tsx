import { useState, useMemo, useEffect } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import {
  Bell,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  Search,
  Shield,
  Users,
  Video,
} from "@/components/ui/icons";
import { Avatar } from "@/components/ui/misc";
import {
  getSavedAssessmentRounds,
  type AssessmentRoundItem,
} from "./AssessmentRoundsStudio";
import { AdminInterviewRoomModal, type AdminInterviewerInfo } from "./AdminInterviewRoomModal";

export interface InterviewItem {
  id: string;
  roundName: string;
  candidateName: string;
  candidateEmail?: string;
  jobTitle: string;
  department?: string;
  scheduledAt: string;
  interviewerName: string;
  roundNumber?: number; // 1, 2, 3...
  status?: "PENDING" | "IN_PROGRESS" | "COMPLETED" | "SCHEDULED" | "ON_HOLD";
  holdReason?: string;
  meetingUrl?: string;
  candidateId?: string;
  updatedOn?: string;
}

interface InterviewsModuleProps {
  jobs: any[];
  applications: any[];
  onUpdateApplications?: (apps: any[]) => void;
  tenant: { slug: string; name: string };
  currentAdmin?: AdminInterviewerInfo;
  onNavigateToOffer?: (candidateId: string) => void;
}

export function InterviewsModule({
  jobs,
  applications,
  onUpdateApplications,
  tenant,
  currentAdmin,
  onNavigateToOffer,
}: InterviewsModuleProps) {
  const activeInterviewer: AdminInterviewerInfo = useMemo(() => {
    if (currentAdmin?.name) return currentAdmin;
    const email = sessionStorage.getItem("admin_email") || "admin@brutallyhired.com";
    const name = sessionStorage.getItem("admin_name") || (email === "admin@brutallyhired.com" ? "Tanuja HR" : email.split("@")[0] || "Interviewer");
    const role = sessionStorage.getItem("admin_role") || "ADMIN";
    return { name, email, role };
  }, [currentAdmin]);

  const [joiningInterview, setJoiningInterview] = useState<InterviewItem | null>(null);
  // 1. DYNAMIC ASSESSMENT ROUNDS FROM ASSESSMENT MODULE
  const assessmentRounds: AssessmentRoundItem[] = useMemo(() => {
    return getSavedAssessmentRounds();
  }, []);

  // 2. INTERVIEWS STATE (Persisted via existing bh_admin_interviews key)
  const [ctcModalInterview, setCtcModalInterview] = useState<InterviewItem | null>(null);
  const [ctcInput, setCtcInput] = useState<string>("1800000");
  const [holdInterview, setHoldInterview] = useState<InterviewItem | null>(null);
  const [holdReasonInput, setHoldReasonInput] = useState<string>("");

  const [interviews, setInterviews] = useState<InterviewItem[]>(() => {
    const saved = localStorage.getItem("bh_admin_interviews");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {}
    }
    // Initialize based on existing candidates and assessment rounds
    return [
      {
        id: "int-1",
        roundName: assessmentRounds[0]?.name
          ? `Round 1: ${assessmentRounds[0].name}`
          : "Round 1: Technical Assessment",
        candidateName: "Priya Nair",
        candidateEmail: "priya.nair@example.com",
        jobTitle: "Software Developer",
        scheduledAt: "Today at 3:00 PM",
        interviewerName: "Arun K. (Principal Arch)",
        roundNumber: 1,
        status: "COMPLETED",
        updatedOn: "20 mins ago",
      },
      {
        id: "int-2",
        roundName: assessmentRounds[1]?.name
          ? `Round 2: ${assessmentRounds[1].name}`
          : "Round 2: Practical Assessment Task",
        candidateName: "Rahul Sharma",
        candidateEmail: "rahul.sharma@example.com",
        jobTitle: "Software Developer",
        scheduledAt: "Tomorrow at 11:30 AM",
        interviewerName: "Chandra S. (Lead Eng)",
        roundNumber: 2,
        status: "IN_PROGRESS",
        updatedOn: "1 hour ago",
      },
      {
        id: "int-3",
        roundName: assessmentRounds[2]?.name
          ? `Round 3: ${assessmentRounds[2].name}`
          : "Round 3: Manager Round",
        candidateName: "Aditya Kumar",
        candidateEmail: "aditya.k@example.com",
        jobTitle: "Software Developer",
        scheduledAt: "Friday at 4:00 PM",
        interviewerName: "Tanuja M. (Head of Product)",
        roundNumber: 3,
        status: "SCHEDULED",
        meetingUrl: "https://meet.livekit.io/bh-manager-fullstack-r3",
        updatedOn: "Just now",
      },
    ];
  });

  // Save changes to localStorage whenever interviews change
  useEffect(() => {
    try {
      localStorage.setItem("bh_admin_interviews", JSON.stringify(interviews));
    } catch {}
  }, [interviews]);

  // 3. FILTERS STATE
  const [selectedRoundFilter, setSelectedRoundFilter] = useState<number | "ALL">("ALL");
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 10;

  // Real-time round counts for filter pills (dynamically generated per assessment round)
  const roundCounts = useMemo(() => {
    const counts: Record<number | string, number> = { ALL: interviews.length };
    assessmentRounds.forEach((r) => {
      counts[r.roundNumber] = interviews.filter((int) => {
        if (int.roundNumber) return int.roundNumber === r.roundNumber;
        return (
          int.roundName.toLowerCase().includes(`round ${r.roundNumber}`) ||
          int.roundName.toLowerCase().includes(r.name.toLowerCase())
        );
      }).length;
    });
    return counts;
  }, [interviews, assessmentRounds]);

  // 4. FILTERED INTERVIEWS (Hide automated Round 1 assessments — show live call rounds only)
  const filteredInterviews = useMemo(() => {
    return interviews.filter((item) => {
      const itemRoundNum = item.roundNumber || (item.roundName.includes("Round 1") ? 1 : item.roundName.includes("Round 2") ? 2 : item.roundName.includes("Round 3") ? 3 : 0);
      const isAutoAssessment =
        itemRoundNum === 1 ||
        item.roundName.toLowerCase().includes("technical assessment") ||
        item.roundName.toLowerCase().includes("mcq");
      if (isAutoAssessment) return false;

      // Round Filter
      if (selectedRoundFilter !== "ALL") {
        if (itemRoundNum !== selectedRoundFilter) return false;
      }

      // Status Filter
      if (selectedStatusFilter !== "ALL") {
        const itemStatus = item.status || "SCHEDULED";
        if (itemStatus !== selectedStatusFilter) return false;
      }

      // Search Query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = item.candidateName.toLowerCase().includes(q);
        const matchesJob = item.jobTitle.toLowerCase().includes(q);
        const matchesRound = item.roundName.toLowerCase().includes(q);
        const matchesPanelist = item.interviewerName.toLowerCase().includes(q);
        if (!matchesName && !matchesJob && !matchesRound && !matchesPanelist) {
          return false;
        }
      }

      return true;
    });
  }, [interviews, selectedRoundFilter, selectedStatusFilter, searchQuery]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [selectedRoundFilter, selectedStatusFilter, searchQuery]);

  // 5. PAGINATION SLICE (10 records per page)
  const totalRecords = filteredInterviews.length;
  const totalPages = Math.max(1, Math.ceil(totalRecords / PAGE_SIZE));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedInterviews = useMemo(() => {
    const start = (safeCurrentPage - 1) * PAGE_SIZE;
    return filteredInterviews.slice(start, start + PAGE_SIZE);
  }, [filteredInterviews, safeCurrentPage, PAGE_SIZE]);

  // 6. SCHEDULE NEW INTERVIEW MODAL
  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleCandidateName, setScheduleCandidateName] = useState("");
  const [scheduleJobTitle, setScheduleJobTitle] = useState("");
  const [scheduleSelectedRoundNum, setScheduleSelectedRoundNum] = useState<number>(
    assessmentRounds[0]?.roundNumber || 1
  );
  const [scheduleInterviewer, setScheduleInterviewer] = useState("Arun K. (Principal Architect)");
  const [scheduleDateTime, setScheduleDateTime] = useState("Tomorrow at 10:00 AM");
  const [scheduleStatus, setScheduleStatus] = useState<"PENDING" | "IN_PROGRESS" | "COMPLETED" | "SCHEDULED">("SCHEDULED");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!notice) return;
    const isErr = /could not|error|invalid|please/i.test(notice);
    window.dispatchEvent(new CustomEvent("bh_admin_toast", { detail: { message: notice, type: isErr ? "error" : "success" } }));
  }, [notice]);

  const handleOpenScheduleModal = () => {
    const firstCandidate = applications[0];
    if (firstCandidate) {
      setScheduleCandidateName(firstCandidate.candidateName || "Candidate");
      setScheduleJobTitle(firstCandidate.jobTitle || "Software Developer");
    } else {
      setScheduleCandidateName("Candidate");
      setScheduleJobTitle("Software Developer");
    }
    setScheduleSelectedRoundNum(assessmentRounds[0]?.roundNumber || 1);
    setScheduleInterviewer("Arun K. (Principal Architect)");
    setScheduleDateTime("Tomorrow at 10:00 AM");
    setScheduleStatus("SCHEDULED");
    setScheduleModalOpen(true);
  };

  const handleConfirmScheduleInterview = () => {
    if (!scheduleCandidateName.trim()) return;

    const roundDef = assessmentRounds.find((r) => r.roundNumber === scheduleSelectedRoundNum);
    const roundTitle = roundDef
      ? `Round ${roundDef.roundNumber}: ${roundDef.name}`
      : `Round ${scheduleSelectedRoundNum}: Technical Round`;

    const isManagerRound = roundDef?.type === "MANAGERIAL" || scheduleSelectedRoundNum === 3;
    const meetingUrl = isManagerRound
      ? roundDef?.livekitRoom?.roomUrl || `https://meet.livekit.io/bh-manager-${Math.random().toString(36).slice(2, 7)}`
      : undefined;

    const newInterview: InterviewItem = {
      id: `int-${Date.now()}`,
      roundName: roundTitle,
      candidateName: scheduleCandidateName.trim(),
      jobTitle: scheduleJobTitle.trim() || "Software Developer",
      scheduledAt: scheduleDateTime.trim() || "Upcoming",
      interviewerName: activeInterviewer.name,
      roundNumber: scheduleSelectedRoundNum,
      status: scheduleStatus,
      meetingUrl,
      updatedOn: "Just now",
    };

    const updated = [newInterview, ...interviews];
    setInterviews(updated);
    setScheduleModalOpen(false);
    setNotice(`✓ Interview scheduled for ${newInterview.candidateName}!`);
    setTimeout(() => setNotice(""), 3500);
  };

  // Quick Status Update
  const handleUpdateStatus = (id: string, newStatus: "PENDING" | "IN_PROGRESS" | "COMPLETED" | "SCHEDULED") => {
    setInterviews((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, status: newStatus, updatedOn: "Just now" } : item
      )
    );
  };

  const handleAdmitExam = (item: InterviewItem) => {
    handleUpdateStatus(item.id, "IN_PROGRESS");
    try {
      const cid = item.candidateId || applications.find((a) => a.email === item.candidateEmail || a.candidateName === item.candidateName)?.id;
      if (cid) localStorage.setItem(`bh_exam_admitted_${cid}`, "1");
      const rawMap = localStorage.getItem("bh_exam_admitted_map");
      const map = rawMap ? JSON.parse(rawMap) : {};
      if (item.candidateEmail) map[item.candidateEmail.toLowerCase()] = true;
      if (item.candidateName) map[item.candidateName.toLowerCase()] = true;
      localStorage.setItem("bh_exam_admitted_map", JSON.stringify(map));

      const rawApps = localStorage.getItem("bh_admin_applications");
      if (rawApps) {
        const apps = JSON.parse(rawApps);
        if (Array.isArray(apps)) {
          const updated = apps.map((a: any) =>
            (cid && a.id === cid) || (item.candidateEmail && a.email === item.candidateEmail)
              ? { ...a, examAdmitted: true }
              : a
          );
          localStorage.setItem("bh_admin_applications", JSON.stringify(updated));
        }
      }
      const rawNotifs = localStorage.getItem("bh_interview_lobby_notifications");
      if (rawNotifs) {
        const notifs = JSON.parse(rawNotifs);
        if (Array.isArray(notifs)) {
          const updatedNotifs = notifs.map((n: any) =>
            (cid && n.candidateId === cid) ||
            (item.candidateEmail && n.candidateEmail?.toLowerCase() === item.candidateEmail.toLowerCase()) ||
            (item.candidateName && n.candidateName?.toLowerCase() === item.candidateName.toLowerCase())
              ? { ...n, read: true, admitted: true }
              : n
          );
          localStorage.setItem("bh_interview_lobby_notifications", JSON.stringify(updatedNotifs));
        }
      }
      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(new CustomEvent("bh_application_updated", { detail: { appId: cid, examAdmitted: true } }));
      window.dispatchEvent(new Event("bh_interview_notifications_updated"));
    } catch {}
  };

  const [notifOpen, setNotifOpen] = useState(false);
  const [lobbyNotifs, setLobbyNotifs] = useState<
    Array<{
      id: string;
      candidateId: string;
      candidateName: string;
      candidateEmail?: string;
      jobTitle?: string;
      roundLabel: string;
      joinedAt: string;
      read: boolean;
      admitted?: boolean;
    }>
  >([]);

  useEffect(() => {
    const syncNotifs = () => {
      try {
        const raw = localStorage.getItem("bh_interview_lobby_notifications");
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) setLobbyNotifs(parsed);
      } catch {}
    };
    syncNotifs();
    window.addEventListener("storage", syncNotifs);
    window.addEventListener("bh_interview_notifications_updated", syncNotifs);
    const id = window.setInterval(syncNotifs, 2000);
    return () => {
      window.removeEventListener("storage", syncNotifs);
      window.removeEventListener("bh_interview_notifications_updated", syncNotifs);
      window.clearInterval(id);
    };
  }, []);

  const unreadNotifCount = lobbyNotifs.filter((n) => !n.read).length;

  const handleToggleNotifs = () => {
    const nextOpen = !notifOpen;
    setNotifOpen(nextOpen);
    if (nextOpen && unreadNotifCount > 0) {
      const marked = lobbyNotifs.map((n) => ({ ...n, read: true }));
      setLobbyNotifs(marked);
      try {
        localStorage.setItem("bh_interview_lobby_notifications", JSON.stringify(marked));
        window.dispatchEvent(new Event("bh_interview_notifications_updated"));
      } catch {}
    }
  };

  const handleAdmitFromNotif = (notif: (typeof lobbyNotifs)[number]) => {
    try {
      if (notif.candidateId) localStorage.setItem(`bh_exam_admitted_${notif.candidateId}`, "1");
      const rawMap = localStorage.getItem("bh_exam_admitted_map");
      const map = rawMap ? JSON.parse(rawMap) : {};
      if (notif.candidateEmail) map[notif.candidateEmail.toLowerCase()] = true;
      if (notif.candidateName) map[notif.candidateName.toLowerCase()] = true;
      localStorage.setItem("bh_exam_admitted_map", JSON.stringify(map));

      const updatedNotifs = lobbyNotifs.map((n) =>
        n.id === notif.id ? { ...n, read: true, admitted: true } : n
      );
      setLobbyNotifs(updatedNotifs);
      localStorage.setItem("bh_interview_lobby_notifications", JSON.stringify(updatedNotifs));

      setInterviews((prev) =>
        prev.map((it) =>
          it.candidateId === notif.candidateId ||
          (notif.candidateEmail && it.candidateEmail?.toLowerCase() === notif.candidateEmail.toLowerCase()) ||
          it.candidateName.toLowerCase() === notif.candidateName.toLowerCase()
            ? { ...it, status: "IN_PROGRESS", updatedOn: "Just now" }
            : it
        )
      );
      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(new CustomEvent("bh_application_updated", { detail: { appId: notif.candidateId, examAdmitted: true } }));
      window.dispatchEvent(new Event("bh_interview_notifications_updated"));
    } catch {}
  };

  return (
    <div className="space-y-6">
      {!scheduleModalOpen && !ctcModalInterview && !holdInterview ? (
        <>
      {/* CLEAN HEADER (notifications live in top command bar; candidates book their own slots) */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink md:text-[28px]">Interviews</h1>
          <p className="text-xs text-ink-muted mt-0.5">
            Join the LiveKit room and record scorecards. Final-round completions unlock CTC &amp; Offer approval.
          </p>
        </div>
      </div>

      {notice && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold rounded-xl flex items-center justify-between">
          <span>{notice}</span>
          <button onClick={() => setNotice("")} className="text-emerald-700 hover:underline">
            ✕
          </button>
        </div>
      )}

      {/* SEGMENTED FILTER BAR (matching Screenshot 2) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-line bg-white p-1.5 shadow-xs">
          {([
            { id: "ALL", label: "Upcoming" },
            { id: "SCHEDULED", label: "To schedule" },
            { id: "PENDING", label: "Awaiting booking" },
            { id: "IN_PROGRESS", label: "Outcome needed" },
            { id: "COMPLETED", label: "Past" },
          ] as const).map((tab) => {
            const active = selectedStatusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedStatusFilter(tab.id)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? "bg-[#0D1B17] text-white shadow-xs"
                    : "text-ink-2 hover:text-ink hover:bg-canvas"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative min-w-[210px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search candidate..."
              className="h-9 w-full pl-8 pr-3 text-xs rounded-xl border border-line bg-white text-ink placeholder:text-ink-muted focus:outline-none focus:border-brand shadow-xs"
            />
          </div>
          <select
            value={selectedRoundFilter}
            onChange={(e) => {
              const val = e.target.value;
              setSelectedRoundFilter(val === "ALL" ? "ALL" : Number(val));
            }}
            className="h-9 text-xs font-medium rounded-xl border border-line bg-white px-3 text-ink focus:outline-none focus:border-brand shadow-xs"
          >
            <option value="ALL">All Rounds</option>
            {assessmentRounds.map((round) => (
              <option key={round.id} value={round.roundNumber}>
                Round {round.roundNumber}: {round.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* CLEAN INTERVIEW CARDS LIST (matching Screenshot 2) */}
      <div className="space-y-3">
        {paginatedInterviews.length === 0 ? (
          <Card className="p-10 text-center text-xs text-ink-muted">
            No interviews found matching your filter criteria.
          </Card>
        ) : (
          paginatedInterviews.map((int) => {
            const status = int.status || "SCHEDULED";
            const isCompleted = status === "COMPLETED";
            const isInProgress = status === "IN_PROGRESS";
            const isScheduled = status === "SCHEDULED";
            const isOnHold = status === "ON_HOLD";
            const lobbyMatch = lobbyNotifs.find(
              (n) =>
                n.candidateName?.toLowerCase() === int.candidateName?.toLowerCase() &&
                !n.admitted
            );

            return (
              <Card
                key={int.id}
                className={`card-hover p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between ${
                  lobbyMatch ? "border-emerald-300 bg-emerald-50/30" : ""
                }`}
              >
                {/* Left: Round Badge + Candidate + Round & Job */}
                <div className="flex items-center gap-4 min-w-0">
                  <div className="flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl bg-canvas border border-line text-center">
                    <span className="text-[9px] font-bold uppercase text-ink-muted leading-none">
                      RND
                    </span>
                    <span className="text-sm font-extrabold text-ink leading-tight mt-0.5">
                      {int.roundNumber || 3}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-ink truncate">{int.candidateName}</span>
                      <span className="text-[11px] text-ink-muted">• {int.interviewerName}</span>
                      {lobbyMatch && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 border border-emerald-300 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-600 animate-pulse" />
                          Candidate Joined (Waiting)
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink-muted truncate mt-0.5">
                      {int.roundName} • {int.jobTitle}
                    </p>
                    {isOnHold && int.holdReason && (
                      <p className="text-[11px] font-medium text-amber-800 mt-1">
                        On Hold Reason: {int.holdReason}
                      </p>
                    )}
                  </div>
                </div>

                {/* Right: Time + Status Pill + Actions */}
                <div className="flex flex-wrap items-center gap-2.5 lg:justify-end">
                  <span className="text-xs font-medium text-ink mr-1">{int.scheduledAt}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      isCompleted
                        ? "bg-emerald-50 text-emerald-700"
                        : isOnHold
                        ? "bg-amber-100 text-amber-900"
                        : isInProgress
                        ? "bg-amber-50 text-amber-800"
                        : isScheduled
                        ? "bg-indigo-50 text-indigo-700"
                        : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {isCompleted ? "Completed" : isOnHold ? "On Hold" : isInProgress ? "In Progress" : isScheduled ? "Scheduled" : status}
                  </span>

                  {!isCompleted && !isOnHold && (
                    <button
                      type="button"
                      onClick={() => {
                        setHoldReasonInput(int.holdReason || "");
                        setHoldInterview(int);
                      }}
                      className="rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-[11px] font-bold px-3 py-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Put On Hold
                    </button>
                  )}

                  {(() => {
                    const startIso = (int as any).scheduledStartIso as string | undefined;
                    const sDate = (int as any).scheduledDate as string | undefined;
                    const sTime = (int as any).startTime as string | undefined;
                    const parsedStart = startIso
                      ? new Date(startIso)
                      : sDate && sTime
                        ? new Date(`${sDate}T${sTime}:00`)
                        : int.scheduledAt
                          ? new Date(int.scheduledAt)
                          : null;
                    const hasValidStart = parsedStart && !Number.isNaN(parsedStart.getTime());
                    const minsUntilStart = hasValidStart
                      ? Math.ceil((parsedStart.getTime() - Date.now()) / 60000)
                      : 0;
                    const canJoinNow = isInProgress || !hasValidStart || minsUntilStart <= 5;
                    return (
                  <button
                    type="button"
                    disabled={!canJoinNow}
                    onClick={() => {
                      if (!canJoinNow) return;
                      if (lobbyMatch) {
                        handleAdmitFromNotif(lobbyMatch);
                      } else if (!isInProgress && !isCompleted) {
                        handleAdmitExam(int);
                      }
                      const params = new URLSearchParams({
                        tenant: tenant.slug,
                        roomName: `bh-int-${int.id}`,
                        candidateId: int.candidateId || "",
                        candidateName: int.candidateName,
                        candidateEmail: int.candidateEmail || "",
                        jobTitle: int.jobTitle || "",
                        roundName: int.roundName || "Live Interview",
                        scheduledTimeLabel: int.scheduledAt || "",
                        interviewerName: activeInterviewer.name,
                        interviewerEmail: activeInterviewer.email,
                      });
                      window.open(`/admin/interview-room?${params.toString()}`, "_blank", "noopener,noreferrer");
                      setInterviews((prev) =>
                        prev.map((item) =>
                          item.id === int.id
                            ? {
                                ...item,
                                status: "IN_PROGRESS",
                                interviewerName: activeInterviewer.name,
                                updatedOn: "In live call now",
                              }
                            : item
                        )
                      );
                    }}
                    className={`rounded-lg text-[11px] font-bold px-3.5 py-1.5 transition-all inline-flex items-center gap-1.5 shadow-xs whitespace-nowrap ${
                      canJoinNow
                        ? "bg-brand hover:opacity-90 text-white cursor-pointer"
                        : "bg-slate-100 text-slate-500 border border-slate-200 cursor-not-allowed"
                    }`}
                    title={
                      canJoinNow
                        ? `Admit & Join Call as ${activeInterviewer.name}`
                        : `Join opens 5 mins before scheduled time (${minsUntilStart}m remaining)`
                    }
                  >
                    <Video size={12} />
                    <span>
                      {!canJoinNow
                        ? `Opens 5m before (${minsUntilStart}m)`
                        : isInProgress
                          ? "Join Call"
                          : "Admit & Join"}
                    </span>
                  </button>
                    );
                  })()}

                  {((int.roundNumber || 1) >= 3 ||
                    int.roundName.toLowerCase().includes("round 3") ||
                    int.roundName.toLowerCase().includes("manager") ||
                    int.roundName.toLowerCase().includes("hr")) &&
                    isCompleted && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const reason = "Not selected after Round 3 interview evaluation";
                            const updatedApps = applications.map((a) =>
                              a.id === int.candidateId ||
                              a.candidateName === int.candidateName ||
                              (int.candidateEmail && a.email === int.candidateEmail)
                                ? { ...a, stage: "REJECTED", rejectionReason: reason }
                                : a
                            );
                            onUpdateApplications?.(updatedApps);
                            localStorage.setItem("bh_admin_applications", JSON.stringify(updatedApps));
                            setNotice(`Marked ${int.candidateName} as Not Selected (Terminated).`);
                            setTimeout(() => setNotice(""), 3500);
                          }}
                          className="rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold px-3 py-1.5 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Not Selected (Terminate)
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCtcInput("1800000");
                            setCtcModalInterview(int);
                          }}
                          className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold px-3 py-1.5 transition-colors whitespace-nowrap cursor-pointer shadow-xs"
                        >
                          Set CTC &amp; Generate Offer
                        </button>
                      </>
                    )}
                </div>
              </Card>
            );
          })
        )}

        {/* PAGINATION (AFTER 10 RECORDS) */}
        {totalRecords > PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between border-t border-line pt-3 px-2 text-xs text-ink-muted">
            <div>
              Showing{" "}
              <strong className="text-ink">
                {(safeCurrentPage - 1) * PAGE_SIZE + 1}
              </strong>{" "}
              to{" "}
              <strong className="text-ink">
                {Math.min(safeCurrentPage * PAGE_SIZE, totalRecords)}
              </strong>{" "}
              of <strong className="text-ink">{totalRecords}</strong> interviews
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={safeCurrentPage === 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg border border-line bg-surface hover:bg-canvas disabled:opacity-40 disabled:cursor-not-allowed text-ink"
              >
                <ChevronLeft size={14} />
              </button>

              {Array.from({ length: totalPages }).map((_, idx) => {
                const pageNum = idx + 1;
                return (
                  <button
                    key={pageNum}
                    type="button"
                    onClick={() => setCurrentPage(pageNum)}
                    className={`min-w-[28px] h-7 px-2 rounded-lg text-xs font-bold transition-colors ${
                      safeCurrentPage === pageNum
                        ? "bg-brand text-white"
                        : "bg-surface border border-line hover:bg-canvas text-ink-2"
                    }`}
                  >
                    {pageNum}
                  </button>
                );
              })}

              <button
                type="button"
                disabled={safeCurrentPage === totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-lg border border-line bg-surface hover:bg-canvas disabled:opacity-40 disabled:cursor-not-allowed text-ink"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
        </>
      ) : scheduleModalOpen ? (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-4">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setScheduleModalOpen(false)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-ink transition-colors cursor-pointer"
              >
                <span>&larr; Back to Interviews</span>
              </button>
              <h1 className="text-2xl font-bold tracking-tight text-ink">Schedule Interview Round</h1>
              <p className="text-xs text-ink-muted">
                Schedule a candidate for an assessment round configured in Assessment Studio.
              </p>
            </div>
          </div>
          <Card className="max-w-2xl p-6 border-line">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleConfirmScheduleInterview();
          }}
          className="space-y-4"
        >
          {/* Candidate Selector */}
          <Field label="Candidate">
            <select
              value={scheduleCandidateName}
              onChange={(e) => {
                const candName = e.target.value;
                setScheduleCandidateName(candName);
                const matchingApp = applications.find((a) => a.candidateName === candName);
                if (matchingApp?.jobTitle) setScheduleJobTitle(matchingApp.jobTitle);
              }}
              className="w-full text-xs rounded-xl border border-line bg-surface px-3 py-2 text-ink focus:outline-none focus:border-brand"
            >
              {applications.map((app) => (
                <option key={app.id} value={app.candidateName || "Candidate"}>
                  {app.candidateName} — {app.jobTitle}
                </option>
              ))}
            </select>
          </Field>

          {/* Assessment Round (Dynamically fetched from Assessment Module, NO FINAL ROUND) */}
          <Field label="Assessment Round">
            <select
              value={scheduleSelectedRoundNum}
              onChange={(e) => setScheduleSelectedRoundNum(Number(e.target.value))}
              className="w-full text-xs rounded-xl border border-line bg-surface px-3 py-2 text-ink focus:outline-none focus:border-brand font-semibold text-brand"
            >
              {assessmentRounds.map((round) => (
                <option key={round.id} value={round.roundNumber}>
                  Round {round.roundNumber}: {round.name} ({round.type === "MANAGERIAL" ? "LiveKit Video Call" : round.type})
                </option>
              ))}
            </select>
          </Field>

          {/* Logged-in Interviewer (Auto-detected, No Dropdown) */}
          <Field label="Conducted By (Logged-in Interviewer)">
            <div className="rounded-xl border border-line bg-canvas/40 px-3 py-2 text-xs font-semibold text-ink">
              {activeInterviewer.name} ({activeInterviewer.email})
            </div>
          </Field>

          {/* Scheduled Date & Time */}
          <Field label="Scheduled Date & Time">
            <Input
              value={scheduleDateTime}
              onChange={(e) => setScheduleDateTime(e.target.value)}
              placeholder="e.g. Tomorrow at 11:00 AM"
            />
          </Field>

          {/* Initial Status */}
          <Field label="Initial Round Status">
            <select
              value={scheduleStatus}
              onChange={(e) =>
                setScheduleStatus(e.target.value as "PENDING" | "IN_PROGRESS" | "COMPLETED" | "SCHEDULED")
              }
              className="w-full text-xs rounded-xl border border-line bg-surface px-3 py-2 text-ink focus:outline-none focus:border-brand"
            >
              <option value="SCHEDULED">Scheduled</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="COMPLETED">Completed</option>
              <option value="PENDING">Pending</option>
            </select>
          </Field>

          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <Button variant="ghost" onClick={() => setScheduleModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Schedule Round</Button>
          </div>
        </form>
          </Card>
        </div>
      ) : holdInterview ? (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-4">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setHoldInterview(null)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-ink transition-colors cursor-pointer"
              >
                <span>&larr; Back to Interviews</span>
              </button>
              <h1 className="text-2xl font-bold tracking-tight text-ink">
                Place Interview On Hold — {holdInterview.candidateName}
              </h1>
              <p className="text-xs text-ink-muted">
                {holdInterview.roundName} • {holdInterview.jobTitle}
              </p>
            </div>
          </div>
          <Card className="w-full max-w-2xl p-6 border-line space-y-4">
            <Field label="Reason for Placing On Hold">
              <textarea
                rows={4}
                value={holdReasonInput}
                onChange={(e) => setHoldReasonInput(e.target.value)}
                placeholder="Enter the reason for putting this interview and candidate on hold (e.g., pending panel calibration, proctoring review, or candidate reschedule request)..."
                className="w-full rounded-xl border border-line bg-surface p-3 text-xs text-ink focus:border-brand focus:outline-none"
              />
            </Field>
            <div className="flex justify-end gap-2 pt-2 border-t border-line">
              <Button variant="ghost" onClick={() => setHoldInterview(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                disabled={!holdReasonInput.trim()}
                onClick={() => {
                  const reason = holdReasonInput.trim();
                  setInterviews((prev) =>
                    prev.map((item) =>
                      item.id === holdInterview.id
                        ? { ...item, status: "ON_HOLD", holdReason: reason, updatedOn: "Put on hold" }
                        : item
                    )
                  );
                  const updatedApps = applications.map((a) =>
                    a.id === holdInterview.candidateId ||
                    a.candidateName === holdInterview.candidateName ||
                    (holdInterview.candidateEmail && a.email === holdInterview.candidateEmail)
                      ? { ...a, stage: "ON_HOLD", holdReason: reason }
                      : a
                  );
                  onUpdateApplications?.(updatedApps);
                  localStorage.setItem("bh_admin_applications", JSON.stringify(updatedApps));
                  setNotice(`✓ Interview & candidate ${holdInterview.candidateName} placed on hold.`);
                  setTimeout(() => setNotice(""), 3500);
                  setHoldInterview(null);
                  setHoldReasonInput("");
                }}
              >
                Confirm Put On Hold
              </Button>
            </div>
          </Card>
        </div>
      ) : (
        /* FINAL ROUND CTC & AUTO OFFER GENERATION PAGE */
        ctcModalInterview && (() => {
        const numericCtc = Math.max(100000, Number(String(ctcInput).replace(/[^0-9]/g, "")) || 0);
        const basicAnnual = Math.round(numericCtc * 0.4);
        const hraAnnual = Math.round(numericCtc * 0.2);
        const employerPfAnnual = Math.round(basicAnnual * 0.12);
        const gratuityAnnual = Math.round(basicAnnual * 0.0481);
        const grossAnnual = Math.max(0, numericCtc - employerPfAnnual - gratuityAnnual);
        const specialAllowanceAnnual = Math.max(0, grossAnnual - basicAnnual - hraAnnual);
        const employeePfAnnual = Math.round(basicAnnual * 0.12);
        const professionalTaxAnnual = 2400;
        const estimatedTdsAnnual = numericCtc > 1200000 ? Math.round((numericCtc - 1200000) * 0.15) : 0;
        const totalDeductionsAnnual = employeePfAnnual + professionalTaxAnnual + estimatedTdsAnnual;
        const netAnnual = Math.max(0, grossAnnual - totalDeductionsAnnual);
        const netMonthly = Math.round(netAnnual / 12);
        const fmt = (n: number) => n.toLocaleString("en-SG");

        return (
          <div className="space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-4">
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => setCtcModalInterview(null)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-ink transition-colors cursor-pointer"
                >
                  <span>&larr; Back to Interviews</span>
                </button>
                <h1 className="text-2xl font-bold tracking-tight text-ink">
                  Set Final CTC — {ctcModalInterview.candidateName}
                </h1>
                <p className="text-xs text-ink-muted">
                  {ctcModalInterview.jobTitle} • Automatically calculates SGD Gross/Net &amp; creates Offer Letter for HR approval
                </p>
              </div>
            </div>
            <Card className="max-w-2xl p-6 border-line">
            <div className="space-y-4">
              <Field label="Annual CTC (SGD S$)">
                <Input
                  type="text"
                  value={ctcInput}
                  onChange={(e) => setCtcInput(e.target.value)}
                  placeholder="e.g. 120000"
                />
              </Field>

              <div className="rounded-xl border border-line bg-canvas/50 p-4 space-y-2 text-xs">
                <div className="flex justify-between font-bold text-ink border-b border-line pb-1.5">
                  <span>Salary Component</span>
                  <span>Annual (SGD S$)</span>
                </div>
                <div className="flex justify-between text-ink-2">
                  <span>Base Salary (40%)</span>
                  <span className="tabular-nums font-semibold">S$ {fmt(basicAnnual)}</span>
                </div>
                <div className="flex justify-between text-ink-2">
                  <span>Housing / Transport Allowance (20%)</span>
                  <span className="tabular-nums font-semibold">S$ {fmt(hraAnnual)}</span>
                </div>
                <div className="flex justify-between text-ink-2">
                  <span>Special Allowance</span>
                  <span className="tabular-nums font-semibold">S$ {fmt(specialAllowanceAnnual)}</span>
                </div>
                <div className="flex justify-between font-bold text-ink border-t border-line pt-1.5">
                  <span>Gross Annual Salary</span>
                  <span className="tabular-nums">S$ {fmt(grossAnnual)}</span>
                </div>
                <div className="flex justify-between text-rose-700">
                  <span>Est. Employee CPF &amp; Statutory Deductions</span>
                  <span className="tabular-nums">- S$ {fmt(totalDeductionsAnnual)}</span>
                </div>
                <div className="flex justify-between text-emerald-800 font-extrabold text-sm border-t border-line pt-2">
                  <span>Net Annual Take-Home (Monthly: S$ {fmt(netMonthly)})</span>
                  <span className="tabular-nums">S$ {fmt(netAnnual)}</span>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button variant="ghost" onClick={() => setCtcModalInterview(null)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    const formattedCtc = fmt(numericCtc);
                    const matchedApp = applications.find(
                      (a) =>
                        a.id === ctcModalInterview.candidateId ||
                        a.candidateName === ctcModalInterview.candidateName ||
                        (ctcModalInterview.candidateEmail && a.email === ctcModalInterview.candidateEmail)
                    );
                    const candId = matchedApp?.id || ctcModalInterview.candidateId || `cand-${Date.now()}`;
                    const updatedApps = applications.map((a) =>
                      a.id === candId ? { ...a, finalCtc: formattedCtc } : a
                    );
                    onUpdateApplications?.(updatedApps);
                    localStorage.setItem("bh_admin_applications", JSON.stringify(updatedApps));
                    sessionStorage.setItem("bh_open_offer_candidate_id", candId);
                    sessionStorage.setItem("bh_open_offer_ctc", formattedCtc);
                    setCtcModalInterview(null);
                    if (onNavigateToOffer) {
                      onNavigateToOffer(candId);
                    }
                  }}
                >
                  Create Offer for Approval →
                </Button>
              </div>
            </div>
            </Card>
          </div>
        );
      })()
      )}

      {joiningInterview && (
        <AdminInterviewRoomModal
          open={Boolean(joiningInterview)}
          onClose={() => setJoiningInterview(null)}
          tenantSlug={tenant.slug}
          roomName={`bh-int-${joiningInterview.id}`}
          candidateName={joiningInterview.candidateName}
          candidateEmail={joiningInterview.candidateEmail}
          jobTitle={joiningInterview.jobTitle}
          roundName={joiningInterview.roundName}
          scheduledTimeLabel={joiningInterview.scheduledAt}
          interviewer={activeInterviewer}
          onJoinStarted={(interviewer) => {
            setInterviews((prev) =>
              prev.map((item) =>
                item.id === joiningInterview.id
                  ? {
                      ...item,
                      status: "IN_PROGRESS",
                      interviewerName: interviewer.name,
                      updatedOn: "In live call now",
                    }
                  : item
              )
            );
          }}
          onMarkCompleted={(interviewer) => {
            setInterviews((prev) =>
              prev.map((item) =>
                item.id === joiningInterview.id
                  ? {
                      ...item,
                      status: "COMPLETED",
                      interviewerName: interviewer.name,
                      updatedOn: "Completed just now",
                    }
                  : item
              )
            );
            setNotice(`✓ Interview with ${joiningInterview.candidateName} completed by ${interviewer.name}.`);
            setTimeout(() => setNotice(""), 3500);
          }}
        />
      )}
    </div>
  );
}
