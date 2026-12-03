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
  Shield,
  Users,
  Video,
  X,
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
  scheduledStartIso?: string;
  scheduledDate?: string;
  startTime?: string;
  endTime?: string;
  durationMinutes?: number;
  outcome?: "PASSED" | "FAILED";
  proctoringFlags?: number;
  proctoringNote?: string;
  taskSummary?: string;
  interviewerNotes?: string;
}

function getInterviewScheduleDetails(value: string) {
  const raw = value.trim();
  const now = new Date();
  let date = new Date(raw);
  let hasDate = !Number.isNaN(date.getTime());

  if (!hasDate) {
    const lower = raw.toLowerCase();
    date = new Date(now);
    date.setHours(0, 0, 0, 0);
    if (lower.startsWith("tomorrow")) {
      date.setDate(date.getDate() + 1);
      hasDate = true;
    } else if (lower.startsWith("today")) {
      hasDate = true;
    } else {
      const weekday = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
        .findIndex((name) => lower.startsWith(name));
      if (weekday >= 0) {
        const offset = (weekday - date.getDay() + 7) % 7 || 7;
        date.setDate(date.getDate() + offset);
        hasDate = true;
      }
    }
  }

  const times = raw.match(/\d{1,2}(?::\d{2})?\s*(?:am|pm)/gi) || [];
  const explicitTime = times[0];
  const hasIsoTime = /T\d{2}:\d{2}/i.test(raw);
  if (hasDate && explicitTime) {
    const match = explicitTime.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
    if (match?.[3]) {
      let hour = Number(match[1]) % 12;
      if (match[3].toLowerCase() === "pm") hour += 12;
      date.setHours(hour, Number(match[2] || 0), 0, 0);
    }
  }

  const sameDay = hasDate && date.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const isTomorrow = hasDate && date.toDateString() === tomorrow.toDateString();
  const dayLabel = sameDay
    ? "Today"
    : isTomorrow
      ? "Tomorrow"
      : hasDate
        ? date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })
        : "Date to be confirmed";
  const timeLabel = times.length > 1
    ? `${times[0]} – ${times[1]}`
    : explicitTime || (hasDate && hasIsoTime
      ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
      : "Time to be confirmed");

  return {
    date: hasDate ? date : null,
    month: hasDate ? date.toLocaleDateString(undefined, { month: "short" }).toUpperCase() : "TBD",
    day: hasDate ? String(date.getDate()) : "—",
    dayLabel,
    timeLabel,
    startDateTime: hasDate && (Boolean(explicitTime) || hasIsoTime) ? date : null,
  };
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
  const [selectedInterviewId, setSelectedInterviewId] = useState<string | null>(null);
  const [candidateProfileOpen, setCandidateProfileOpen] = useState(false);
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

  // 3. INTERVIEW LIST STATE
  const [interviewTab, setInterviewTab] = useState<"UPCOMING" | "PAST">("UPCOMING");
  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 10;

  // 4. FILTERED INTERVIEWS (Hide automated Round 1 assessments — show live call rounds only)
  const filteredInterviews = useMemo(() => {
    return interviews.filter((item) => {
      const itemRoundNum = item.roundNumber || (item.roundName.includes("Round 1") ? 1 : item.roundName.includes("Round 2") ? 2 : item.roundName.includes("Round 3") ? 3 : 0);
      const isAutoAssessment =
        itemRoundNum === 1 ||
        item.roundName.toLowerCase().includes("technical assessment") ||
        item.roundName.toLowerCase().includes("mcq");
      if (isAutoAssessment) return false;

      const isPast = item.status === "COMPLETED";
      if ((interviewTab === "PAST") !== isPast) return false;

      return true;
    });
  }, [interviews, interviewTab]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [interviewTab]);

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

  const selectedInterview = interviews.find((interview) => interview.id === selectedInterviewId) || null;
  const selectedInterviewRound = selectedInterview
    ? assessmentRounds.find((round) => round.roundNumber === selectedInterview.roundNumber)
    : undefined;
  const selectedApplication = selectedInterview
    ? applications.find((application) =>
        (selectedInterview.candidateId && application.id === selectedInterview.candidateId) ||
        (selectedInterview.candidateEmail && application.email?.toLowerCase() === selectedInterview.candidateEmail.toLowerCase()) ||
        application.candidateName?.toLowerCase() === selectedInterview.candidateName.toLowerCase()
      )
    : undefined;
  const selectedSchedule = selectedInterview
    ? getInterviewScheduleDetails(selectedInterview.scheduledAt)
    : null;
  const selectedTaskSummary = selectedInterview?.taskSummary ||
    selectedInterviewRound?.practicalTask?.title ||
    selectedInterviewRound?.codingTask?.title ||
    "";
  const visibleLiveInterviews = interviews.filter((interview) => {
    const roundNumber = interview.roundNumber ||
      (interview.roundName.includes("Round 1") ? 1 : interview.roundName.includes("Round 2") ? 2 : interview.roundName.includes("Round 3") ? 3 : 0);
    return roundNumber !== 1 &&
      !interview.roundName.toLowerCase().includes("technical assessment") &&
      !interview.roundName.toLowerCase().includes("mcq");
  });
  const upcomingCount = visibleLiveInterviews.filter((interview) => interview.status !== "COMPLETED").length;
  const pastCount = visibleLiveInterviews.filter((interview) => interview.status === "COMPLETED").length;

  const handleJoinInterview = (interview: InterviewItem, lobbyMatch?: (typeof lobbyNotifs)[number]) => {
    const status = interview.status || "SCHEDULED";
    if (lobbyMatch) {
      handleAdmitFromNotif(lobbyMatch);
    } else if (status !== "IN_PROGRESS" && status !== "COMPLETED") {
      handleAdmitExam(interview);
    }

    const params = new URLSearchParams({
      tenant: tenant.slug,
      roomName: `bh-int-${interview.id}`,
      candidateId: interview.candidateId || "",
      candidateName: interview.candidateName,
      candidateEmail: interview.candidateEmail || "",
      jobTitle: interview.jobTitle || "",
      roundName: interview.roundName || "Live Interview",
      scheduledTimeLabel: interview.scheduledAt || "",
      interviewerName: activeInterviewer.name,
      interviewerEmail: activeInterviewer.email,
    });
    window.open(`/admin/interview-room?${params.toString()}`, "_blank", "noopener,noreferrer");
    setInterviews((prev) =>
      prev.map((item) =>
        item.id === interview.id
          ? { ...item, status: "IN_PROGRESS", interviewerName: activeInterviewer.name, updatedOn: "In live call now" }
          : item
      )
    );
  };

  return (
    <div className="space-y-6">
      {!scheduleModalOpen && !ctcModalInterview && !holdInterview && !selectedInterview ? (
        <>
      <header>
        <h1 className="text-[30px] font-semibold tracking-tight text-[#14211D]">Interviews</h1>
      </header>

      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice("")} className="text-emerald-700 hover:underline" aria-label="Dismiss notification">
            ×
          </button>
        </div>
      )}

      <div className="relative flex w-full flex-wrap items-end justify-between gap-4">
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-[#E0E9E5]" />
        <div className="relative flex min-w-[240px] gap-7">
          {([
            { id: "UPCOMING", label: "Upcoming", count: upcomingCount },
            { id: "PAST", label: "Past", count: pastCount },
          ] as const).map((tab) => {
            const active = interviewTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setInterviewTab(tab.id);
                  setSelectedInterviewId(null);
                }}
                className={`relative inline-flex items-center gap-2 pb-3 text-[15px] font-semibold transition-colors ${
                  active ? "text-[#0F624D]" : "text-[#687771] hover:text-[#14211D]"
                }`}
              >
                {tab.label}
                <span className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] ${
                  active ? "bg-[#E8F2EE] text-[#0F624D]" : "bg-[#EEF2F0] text-[#687771]"
                }`}>
                  {tab.count}
                </span>
                {active && <span className="absolute inset-x-0 bottom-0 z-10 h-0.5 rounded-full bg-[#0F624D]" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-2">
        {paginatedInterviews.length === 0 ? (
          <Card className="rounded-2xl border-[#E3ECE8] p-10 text-center text-sm text-[#687771]">
            No interviews to show.
          </Card>
        ) : (
          paginatedInterviews.map((int) => {
            const status = int.status || "SCHEDULED";
            const isCompleted = status === "COMPLETED";
            const isInProgress = status === "IN_PROGRESS";
            const isOnHold = status === "ON_HOLD";
            const schedule = getInterviewScheduleDetails(int.scheduledAt);
            const parsedStart = int.scheduledStartIso
              ? new Date(int.scheduledStartIso)
              : int.scheduledDate && int.startTime
                ? new Date(`${int.scheduledDate}T${int.startTime}:00`)
                : schedule.startDateTime;
            const hasValidStart = parsedStart && !Number.isNaN(parsedStart.getTime());
            const minsUntilStart = hasValidStart
              ? Math.ceil((parsedStart.getTime() - Date.now()) / 60000)
              : 0;
            const canJoinNow = isInProgress || !hasValidStart || minsUntilStart <= 5;
            const joinAt = hasValidStart
              ? new Date(parsedStart.getTime() - 5 * 60000).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
              : "";
            const lobbyMatch = lobbyNotifs.find(
              (n) =>
                n.candidateName?.toLowerCase() === int.candidateName?.toLowerCase() &&
                !n.admitted
            );

            return (
              <Card
                key={int.id}
                className="flex flex-col gap-4 rounded-2xl border-[#E2EAE6] bg-white p-4 shadow-[0_1px_2px_rgba(16,39,30,0.04)] transition-shadow hover:shadow-[0_5px_16px_rgba(16,39,30,0.07)] sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="flex h-[60px] w-[62px] shrink-0 flex-col items-center justify-center rounded-2xl bg-[#F1F6F4]">
                    <span className="text-[10px] font-bold uppercase leading-4 text-[#718078]">{schedule.month}</span>
                    <span className="text-[22px] font-semibold leading-6 text-[#14211D]">{schedule.day}</span>
                  </div>
                  <Avatar name={int.candidateName} size={44} />
                  <button
                    type="button"
                    onClick={() => setSelectedInterviewId(int.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block truncate text-[17px] font-semibold leading-6 text-[#14211D]">{int.candidateName}</span>
                    <span className="mt-0.5 block truncate text-sm text-[#687771]">
                      Round {int.roundNumber || 1} · {int.roundName.replace(/^Round \d+:\s*/i, "")} · {int.jobTitle}
                    </span>
                    {lobbyMatch && (
                      <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                        Candidate waiting
                      </span>
                    )}
                  </button>
                </div>

                <div className="flex shrink-0 flex-wrap items-center justify-end gap-3 pl-[76px] sm:pl-0">
                  {isCompleted ? (
                    <>
                      <span className="text-sm font-medium text-[#687771]">
                        {schedule.date?.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) || schedule.dayLabel}
                      </span>
                      <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        int.outcome === "FAILED" ? "bg-rose-50 text-rose-700" : "bg-[#E4F4EF] text-[#087E67]"
                      }`}>
                        {int.outcome === "FAILED" ? "Not selected" : int.outcome === "PASSED" ? "Passed" : "Completed"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedInterviewId(int.id)}
                        aria-label={`View ${int.candidateName} interview details`}
                        className="flex h-9 w-8 items-center justify-center text-[#65736D] transition-colors hover:text-[#0F624D]"
                      >
                        <ChevronRight size={19} />
                      </button>
                    </>
                  ) : isOnHold ? (
                    <span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">On hold</span>
                  ) : (
                    <>
                      <span className="text-sm font-semibold text-[#33423C]">
                        {schedule.dayLabel} · {schedule.timeLabel}
                      </span>
                      <button
                        type="button"
                        disabled={!canJoinNow}
                        onClick={() => canJoinNow && handleJoinInterview(int, lobbyMatch)}
                        title={canJoinNow ? `Join as ${activeInterviewer.name}` : `Join opens 5 minutes before the interview`}
                        className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold transition-colors ${
                          canJoinNow
                            ? "bg-[#0F624D] text-white shadow-[0_4px_12px_rgba(15,98,77,0.16)] hover:bg-[#0B513F]"
                            : "cursor-not-allowed bg-[#9AB9B0] text-white"
                        }`}
                      >
                        <Video size={15} />
                        {canJoinNow ? (isInProgress ? "Join now" : "Join") : `Join at ${joinAt}`}
                      </button>
                    </>
                  )}
                </div>
              </Card>
            );
          })
        )}

        {totalRecords > PAGE_SIZE && (
          <div className="flex flex-wrap items-center justify-between px-2 pt-3 text-sm text-[#687771]">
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
      ) : selectedInterview ? (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => {
                  setSelectedInterviewId(null);
                  setCandidateProfileOpen(false);
                }}
                className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-[#718078] transition-colors hover:text-[#0F624D]"
              >
                <ChevronLeft size={17} />
                {selectedInterview.status === "COMPLETED" ? "Past interviews" : "Upcoming interviews"}
              </button>
              <div className="flex items-center gap-3">
                <Avatar name={selectedInterview.candidateName} size={48} />
                <div className="min-w-0">
                  <h1 className="truncate text-[27px] font-semibold tracking-tight text-[#14211D]">
                    {selectedInterview.candidateName}
                  </h1>
                  <p className="mt-0.5 truncate text-sm text-[#687771]">
                    Round {selectedInterview.roundNumber || 1} · {selectedInterview.roundName.replace(/^Round \d+:\s*/i, "")} · {selectedInterview.jobTitle}
                  </p>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedInterview.status !== "COMPLETED" && selectedInterview.status !== "ON_HOLD" && (
                <button
                  type="button"
                  onClick={() => {
                    setHoldReasonInput(selectedInterview.holdReason || "");
                    setHoldInterview(selectedInterview);
                  }}
                  className="rounded-xl border border-[#DDE7E2] bg-white px-4 py-2.5 text-sm font-semibold text-[#33423C] hover:bg-[#F5F8F6]"
                >
                  Put on hold
                </button>
              )}
              {selectedInterview.status === "COMPLETED" &&
                ((selectedInterview.roundNumber || 1) >= 3 || /round 3|manager|hr/i.test(selectedInterview.roundName)) && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const reason = "Not selected after Round 3 interview evaluation";
                        const updatedApps = applications.map((application) =>
                          application.id === selectedInterview.candidateId ||
                          application.candidateName === selectedInterview.candidateName ||
                          (selectedInterview.candidateEmail && application.email === selectedInterview.candidateEmail)
                            ? { ...application, stage: "REJECTED", rejectionReason: reason }
                            : application
                        );
                        onUpdateApplications?.(updatedApps);
                        localStorage.setItem("bh_admin_applications", JSON.stringify(updatedApps));
                        setNotice(`Marked ${selectedInterview.candidateName} as Not Selected.`);
                      }}
                      className="rounded-xl border border-rose-200 bg-white px-4 py-2.5 text-sm font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      Not selected
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCtcInput("1800000");
                        setCtcModalInterview(selectedInterview);
                      }}
                      className="rounded-xl bg-[#0F624D] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0B513F]"
                    >
                      Set CTC &amp; create offer
                    </button>
                  </>
                )}
              <button
                type="button"
                disabled={!selectedApplication}
                onClick={() => setCandidateProfileOpen(true)}
                className="rounded-xl border border-[#DDE7E2] bg-white px-4 py-2.5 text-sm font-semibold text-[#14211D] transition-colors hover:bg-[#F5F8F6] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Open candidate profile
              </button>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {[
                  {
                    label: "Date",
                    value: selectedSchedule?.date?.toLocaleDateString(undefined, {
                      weekday: "long", day: "numeric", month: "long",
                    }) || selectedSchedule?.dayLabel || "Date to be confirmed",
                  },
                  {
                    label: "Time",
                    value: selectedInterview.startTime && selectedInterview.endTime
                      ? `${selectedInterview.startTime} – ${selectedInterview.endTime}`
                      : selectedSchedule?.timeLabel || "Time to be confirmed",
                  },
                  {
                    label: "Duration",
                    value: selectedInterview.durationMinutes || selectedInterviewRound?.durationMinutes
                      ? `${selectedInterview.durationMinutes || selectedInterviewRound?.durationMinutes} min`
                      : "Not set",
                  },
                  { label: "Interviewer", value: selectedInterview.interviewerName || "Not assigned" },
                ].map((item) => (
                  <div key={item.label} className="min-w-0 rounded-2xl bg-[#F4F8F6] px-4 py-4">
                    <span className="block text-[10px] font-bold uppercase tracking-[0.08em] text-[#7A8982]">{item.label}</span>
                    <span className="mt-1.5 block truncate text-sm font-semibold text-[#14211D]" title={item.value}>{item.value}</span>
                  </div>
                ))}
              </div>

              <Card className="rounded-2xl border-[#E3ECE8] p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-[#14211D]">Proctoring</h2>
                  <span className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    selectedInterview.proctoringFlags === 0
                      ? "bg-[#E4F4EF] text-[#087E67]"
                      : selectedInterview.proctoringFlags
                        ? "bg-amber-50 text-amber-800"
                        : "bg-[#F1F5F3] text-[#687771]"
                  }`}>
                    {selectedInterview.proctoringFlags === 0
                      ? "No flags"
                      : selectedInterview.proctoringFlags
                        ? `${selectedInterview.proctoringFlags} flags`
                        : "Not recorded"}
                  </span>
                </div>
                <p className="mt-3 text-sm leading-6 text-[#687771]">
                  {selectedInterview.proctoringNote || "No proctoring details are available for this round."}
                </p>
              </Card>

              <Card className="rounded-2xl border-[#E3ECE8] p-5 sm:p-6">
                <h2 className="text-base font-semibold text-[#14211D]">Interviewer notes</h2>
                {selectedInterview.interviewerNotes ? (
                  <div className="mt-4 rounded-2xl border border-[#E5ECE8] p-4">
                    <div className="mb-2 flex items-center gap-2.5">
                      <Avatar name={selectedInterview.interviewerName} size={28} tone="blue" />
                      <span className="text-sm font-semibold text-[#14211D]">{selectedInterview.interviewerName}</span>
                    </div>
                    <p className="text-sm leading-6 text-[#48564F]">{selectedInterview.interviewerNotes}</p>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-[#687771]">No interviewer notes recorded.</p>
                )}
              </Card>
            </div>

            <aside className="space-y-5">
              <Card className="rounded-2xl border-[#E3ECE8] p-5">
                <h2 className="text-base font-semibold text-[#14211D]">Outcome</h2>
                <div className="mt-4 flex items-center gap-3 rounded-2xl bg-[#EEF5F2] px-4 py-3.5">
                  <span className={`flex h-9 w-9 items-center justify-center rounded-full text-white ${
                    selectedInterview.outcome === "FAILED" ? "bg-rose-600" : "bg-[#0F624D]"
                  }`}>
                    {selectedInterview.outcome === "FAILED" ? <X size={17} /> : <Check size={17} />}
                  </span>
                  <span className="text-base font-semibold text-[#14211D]">
                    {selectedInterview.outcome === "PASSED"
                      ? "Passed"
                      : selectedInterview.outcome === "FAILED"
                        ? "Not selected"
                        : selectedInterview.status === "COMPLETED"
                          ? "Completed"
                          : selectedInterview.status === "ON_HOLD"
                            ? "On hold"
                            : "Upcoming"}
                  </span>
                </div>
              </Card>

              <Card className="rounded-2xl border-[#E3ECE8] p-5">
                <h2 className="text-base font-semibold text-[#14211D]">Task</h2>
                <p className="mt-3 text-sm leading-6 text-[#48564F]">
                  {selectedTaskSummary || "Task details are not available for this round."}
                </p>
                {selectedInterviewRound && (
                  <span className="mt-3 inline-flex rounded-full bg-[#F1F5F3] px-3 py-1 text-xs font-semibold text-[#687771]">
                    {selectedInterviewRound.type === "LIVE_CODING" ? "Live task" : selectedInterviewRound.name}
                  </span>
                )}
              </Card>
            </aside>
          </div>
        </div>
      ) : scheduleModalOpen ? (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-line pb-4">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => setScheduleModalOpen(false)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-ink-2 hover:border-brand/40 hover:text-ink transition-colors cursor-pointer"
                title="Go back"
                aria-label="Go back"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 12H5" />
                  <path d="m12 19-7-7 7-7" />
                </svg>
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
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-ink-2 hover:border-brand/40 hover:text-ink transition-colors cursor-pointer"
                title="Go back"
                aria-label="Go back"
              >
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M19 12H5" />
                  <path d="m12 19-7-7 7-7" />
                </svg>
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
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-white text-ink-2 hover:border-brand/40 hover:text-ink transition-colors cursor-pointer"
                  title="Go back"
                  aria-label="Go back"
                >
                  <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M19 12H5" />
                    <path d="m12 19-7-7 7-7" />
                  </svg>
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

      {candidateProfileOpen && selectedInterview && (
        <Modal
          open
          onClose={() => setCandidateProfileOpen(false)}
          title={selectedInterview.candidateName}
          subtitle="Candidate profile"
          maxWidth="max-w-lg"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-[#F4F8F6] p-4">
              <span className="text-xs font-semibold text-[#718078]">Email</span>
              <p className="mt-1 break-all text-sm font-medium text-[#14211D]">
                {selectedApplication?.email || selectedInterview.candidateEmail || "Not provided"}
              </p>
            </div>
            <div className="rounded-xl bg-[#F4F8F6] p-4">
              <span className="text-xs font-semibold text-[#718078]">Role</span>
              <p className="mt-1 text-sm font-medium text-[#14211D]">
                {selectedApplication?.jobTitle || selectedInterview.jobTitle}
              </p>
            </div>
            <div className="rounded-xl bg-[#F4F8F6] p-4">
              <span className="text-xs font-semibold text-[#718078]">Experience</span>
              <p className="mt-1 text-sm font-medium text-[#14211D]">
                {selectedApplication?.experience || "Not provided"}
              </p>
            </div>
            <div className="rounded-xl bg-[#F4F8F6] p-4">
              <span className="text-xs font-semibold text-[#718078]">Application stage</span>
              <p className="mt-1 text-sm font-medium text-[#14211D]">
                {selectedApplication?.stage || "Not available"}
              </p>
            </div>
          </div>
          <div className="mt-5 flex justify-end">
            <Button variant="primary" onClick={() => setCandidateProfileOpen(false)}>Done</Button>
          </div>
        </Modal>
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
