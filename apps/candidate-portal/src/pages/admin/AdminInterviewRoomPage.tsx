import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import {
  LiveKitRoom as Room,
  RoomAudioRenderer,
  VideoTrack,
  isTrackReference,
  useLocalParticipant,
  useRoomContext,
  useTracks,
  type LocalUserChoices,
} from "@livekit/components-react";
import "@livekit/components-styles";
import { RoomEvent, Track } from "livekit-client";
import type { JoinTokenDto } from "@verity/shared";
import { Alert, Check, Monitor, Shield, User, Video, X } from "@/components/ui/icons";

interface ProctorAlertItem {
  id: string;
  eventType: string;
  description: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "INFO";
  timestamp: string;
  actor: "Candidate" | "Interviewer" | "System";
}

function CustomInterviewerStage({
  candidateName,
  interviewerName,
  onLeave,
  micMuted,
  camOff,
  onToggleMic,
  onToggleCam,
  hardwareStatus,
  auditLogs,
  taskSubmitted,
  onCompleteInterview,
  completedSaved,
  notes,
  onChangeNotes,
  onRoomAlert,
}: {
  candidateName: string;
  interviewerName: string;
  onLeave: () => void;
  micMuted: boolean;
  camOff: boolean;
  onToggleMic: () => void;
  onToggleCam: () => void;
  hardwareStatus: { displaysCount: number; usbCount: number };
  auditLogs: ProctorAlertItem[];
  taskSubmitted: boolean;
  onCompleteInterview: () => void;
  completedSaved: boolean;
  notes: string;
  onChangeNotes: (v: string) => void;
  onRoomAlert?: (item: ProctorAlertItem) => void;
}) {
  const { localParticipant } = useLocalParticipant();
  const room = useRoomContext();

  useEffect(() => {
    if (!room || !onRoomAlert) return;
    const nowTs = () =>
      new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    const onParticipantConnected = (p: { name?: string; identity?: string }) => {
      onRoomAlert({
        id: `pjoin-${Date.now()}`,
        eventType: "CANDIDATE_JOINED",
        description: `${p.name || candidateName} joined the live interview call`,
        severity: "INFO",
        timestamp: nowTs(),
        actor: "Candidate",
      });
    };
    const onParticipantDisconnected = (p: { name?: string; identity?: string }) => {
      onRoomAlert({
        id: `pleft-${Date.now()}`,
        eventType: "CANDIDATE_LEFT",
        description: `${p.name || candidateName} disconnected from the call`,
        severity: "MEDIUM",
        timestamp: nowTs(),
        actor: "Candidate",
      });
    };
    room.on(RoomEvent.ParticipantConnected, onParticipantConnected);
    room.on(RoomEvent.ParticipantDisconnected, onParticipantDisconnected);
    return () => {
      room.off(RoomEvent.ParticipantConnected, onParticipantConnected);
      room.off(RoomEvent.ParticipantDisconnected, onParticipantDisconnected);
    };
  }, [room, candidateName, onRoomAlert]);

  useEffect(() => {
    if (!localParticipant) return;
    localParticipant.setMicrophoneEnabled(!micMuted).catch(() => {});
  }, [localParticipant, micMuted]);

  useEffect(() => {
    if (!localParticipant) return;
    localParticipant.setCameraEnabled(!camOff).catch(() => {});
  }, [localParticipant, camOff]);

  const screenTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }]);
  const cameraTracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: false }]);

  const candidateScreen = screenTracks.filter(isTrackReference).find((t) => !t.participant.isLocal);
  const candidateCam = cameraTracks.filter(isTrackReference).find((t) => !t.participant.isLocal);
  const interviewerCam = cameraTracks.filter(isTrackReference).find((t) => t.participant.isLocal);

  const flagCount = auditLogs.filter((l) => l.severity === "CRITICAL" || l.severity === "HIGH").length;
  const candidateInitials = candidateName
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 bg-[#F6F8F7]">
      {/* Left Column: Candidate Screen + Bottom Proctoring & Audit Log */}
      <div className="lg:col-span-9 flex flex-col gap-3 min-h-0">
        {/* Candidate Shared Screen Card */}
        <div className="flex-1 min-h-0 rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col shadow-xs">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100 bg-white">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <span className={`h-2 w-2 rounded-full ${candidateScreen ? "bg-emerald-500" : "bg-slate-300"}`} />
              <span>{candidateName}&apos;s screen</span>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${
                  taskSubmitted
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-slate-200 bg-slate-50 text-slate-600"
                }`}
              >
                {taskSubmitted ? "Task submitted" : "Task not submitted"}
              </span>
            </div>
          </div>

          <div className="flex-1 min-h-0 flex items-center justify-center bg-[#FAFBFA] relative">
            {candidateScreen ? (
              <VideoTrack trackRef={candidateScreen} className="w-full h-full object-contain bg-black" />
            ) : (
              <div className="text-center space-y-2 px-6">
                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 shadow-xs">
                  <Monitor size={20} />
                </div>
                <p className="text-sm font-bold text-slate-900">
                  {candidateCam ? `${candidateName} hasn't shared screen yet` : `Waiting for ${candidateName} in the call`}
                </p>
                <p className="text-xs text-slate-500">
                  Everything they do is recorded in the audit log below.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Bottom Proctoring & Audit Log Card */}
        <div className="h-44 shrink-0 rounded-2xl border border-slate-200 bg-white flex flex-col overflow-hidden shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-100">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold text-slate-800 mr-1">
                <Shield size={14} className="text-slate-600" />
                Proctoring
              </span>
              <span className="rounded-lg bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                Screen: {candidateScreen ? "Active" : "Waiting"}
              </span>
              <span className="rounded-lg bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700">
                Face: {candidateCam ? "Verified" : "Waiting"}
              </span>
              <span
                className={`rounded-lg px-2.5 py-0.5 text-[11px] font-semibold ${
                  hardwareStatus.displaysCount > 1 || hardwareStatus.usbCount > 0
                    ? "bg-rose-100 text-rose-800"
                    : "bg-emerald-50 text-emerald-700"
                }`}
              >
                Displays: {hardwareStatus.displaysCount > 1 ? `${hardwareStatus.displaysCount} (External)` : "One"}
                {hardwareStatus.usbCount > 0 ? ` • USB: ${hardwareStatus.usbCount}` : ""}
              </span>
            </div>

            <div className="flex items-center gap-2 text-[11px]">
              <span className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 font-semibold text-slate-700">
                Audit log · {auditLogs.length}
              </span>
              <span
                className={`rounded-lg border px-2 py-0.5 font-semibold ${
                  flagCount > 0
                    ? "border-rose-200 bg-rose-50 text-rose-700"
                    : "border-slate-200 bg-slate-50 text-slate-700"
                }`}
              >
                Flags · {flagCount}
              </span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 px-4">
            {auditLogs.map((log) => (
              <div key={log.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-[11px] font-mono text-slate-400 shrink-0">{log.timestamp}</span>
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      log.severity === "CRITICAL" || log.severity === "HIGH"
                        ? "bg-rose-500"
                        : log.severity === "MEDIUM"
                        ? "bg-amber-400"
                        : "bg-slate-400"
                    }`}
                  />
                  <span className="text-slate-700 truncate">{log.description}</span>
                </div>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 shrink-0">
                  {log.actor}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right Rail: Candidate Camera + Interviewer Camera + Controls */}
      <div className="lg:col-span-3 flex flex-col gap-3 min-h-0">
        {/* Candidate Camera */}
        <div className="flex-1 min-h-[160px] rounded-2xl border border-slate-200 bg-[#E6EFEA] overflow-hidden relative flex items-center justify-center shadow-xs">
          {candidateCam ? (
            <VideoTrack trackRef={candidateCam} className="w-full h-full object-cover" />
          ) : (
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-lg font-bold text-slate-700 shadow-xs">
              {candidateInitials || "C"}
            </div>
          )}
          <span className="absolute bottom-2.5 left-2.5 rounded-lg bg-black/65 px-2.5 py-0.5 text-[11px] font-semibold text-white">
            {candidateName}
          </span>
        </div>

        {/* Interviewer Own Camera */}
        <div className="flex-1 min-h-[160px] rounded-2xl border border-slate-200 bg-slate-900 overflow-hidden relative flex items-center justify-center shadow-xs">
          {!camOff && interviewerCam ? (
            <VideoTrack trackRef={interviewerCam} className="w-full h-full object-cover scale-x-[-1]" />
          ) : (
            <div className="text-center text-xs text-slate-400">
              <Video size={22} className="mx-auto mb-1 text-slate-500" />
              Camera Off
            </div>
          )}
          <span className="absolute top-2.5 left-2.5 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-bold text-rose-400">
            ● Live
          </span>
          <span className="absolute bottom-2.5 left-2.5 rounded-lg bg-black/65 px-2.5 py-0.5 text-[11px] font-semibold text-white">
            You ({interviewerName})
          </span>
        </div>

        {/* Mic / Camera / Complete Controls */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3 space-y-2.5 shadow-xs">
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={onToggleMic}
              title={micMuted ? "Unmute microphone" : "Mute microphone"}
              aria-label={micMuted ? "Unmute microphone" : "Mute microphone"}
              className={`flex-1 flex items-center justify-center rounded-xl border py-2.5 transition-colors cursor-pointer ${
                micMuted
                  ? "border-rose-300 bg-rose-50 text-rose-700"
                  : "border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800"
              }`}
            >
              {micMuted ? (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="2" x2="22" y1="2" y2="22" />
                  <path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2" />
                  <path d="M5 10v2a7 7 0 0 0 12 5" />
                  <path d="M15 9.34V5a3 3 0 0 0-5.68-1.33" />
                  <path d="M9 9v3a3 3 0 0 0 5.12 2.12" />
                  <line x1="12" x2="12" y1="19" y2="22" />
                </svg>
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
                  <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
                  <line x1="12" x2="12" y1="19" y2="22" />
                </svg>
              )}
            </button>
            <button
              type="button"
              onClick={onToggleCam}
              title={camOff ? "Turn camera on" : "Turn camera off"}
              aria-label={camOff ? "Turn camera on" : "Turn camera off"}
              className={`flex-1 flex items-center justify-center rounded-xl border py-2.5 transition-colors cursor-pointer ${
                camOff
                  ? "border-rose-300 bg-rose-50 text-rose-700"
                  : "border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800"
              }`}
            >
              {camOff ? (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10.66 6H14a2 2 0 0 1 2 2v2.34l1 1L22 8v8" />
                  <path d="M16 16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h2l10 10Z" />
                  <line x1="2" x2="22" y1="2" y2="22" />
                </svg>
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" />
                  <rect x="2" y="6" width="14" height="12" rx="2" />
                </svg>
              )}
            </button>
          </div>
          <input
            type="text"
            value={notes}
            onChange={(e) => onChangeNotes(e.target.value)}
            placeholder="Quick evaluation notes..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCompleteInterview}
              disabled={completedSaved}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-xl bg-[#0F5C46] hover:opacity-95 disabled:opacity-60 text-white py-2 text-xs font-bold cursor-pointer"
            >
              <Check size={14} />
              <span>{completedSaved ? "Completed ✓" : "Complete Interview"}</span>
            </button>
            <button
              type="button"
              onClick={onLeave}
              className="rounded-xl bg-rose-600 hover:bg-rose-700 px-3 py-2 text-xs font-bold text-white cursor-pointer"
            >
              Leave
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AdminInterviewRoomPage() {
  const { tenant } = useParams();
  const [searchParams] = useSearchParams();

  const tenantSlug = searchParams.get("tenant") || tenant || "demo";
  const roomName = searchParams.get("roomName") || "bh-interview-room";
  const candidateId = searchParams.get("candidateId") || "";
  const candidateName = searchParams.get("candidateName") || "Candidate";
  const jobTitle = searchParams.get("jobTitle") || "";
  const roundName = searchParams.get("roundName") || "Round 2 · Live Task";
  const interviewerName = searchParams.get("interviewerName") || "Interviewer";
  const interviewerEmail = searchParams.get("interviewerEmail") || "admin@brutallyhired.com";
  const slotId = searchParams.get("slotId") || "";

  const [choices, setChoices] = useState<LocalUserChoices | null>(null);
  const [conn, setConn] = useState<JoinTokenDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [notes, setNotes] = useState(() => {
    try {
      return localStorage.getItem(`bh_interview_notes_${roomName}`) || "";
    } catch {
      return "";
    }
  });
  const handleNotesChange = (val: string) => {
    setNotes(val);
    try {
      localStorage.setItem(`bh_interview_notes_${roomName}`, val);
    } catch {}
  };
  const [completedSaved, setCompletedSaved] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [alerts, setAlerts] = useState<ProctorAlertItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<ProctorAlertItem[]>(() => [
    {
      id: `init-${Date.now()}`,
      eventType: "SESSION_READY",
      description: `${interviewerName} opened the interview room`,
      severity: "INFO",
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      actor: "Interviewer",
    },
  ]);
  const [hardwareStatus, setHardwareStatus] = useState<{ displaysCount: number; usbCount: number }>({
    displaysCount: 1,
    usbCount: 0,
  });

  const seenAlertKeys = useMemo(() => new Set<string>(), []);

  const pushAlert = (item: ProctorAlertItem) => {
    const dedupKey = `${item.eventType}:${item.description}`;
    if (seenAlertKeys.has(dedupKey)) return;
    seenAlertKeys.add(dedupKey);
    setAuditLogs((prev) => [item, ...prev].slice(0, 40));
    if (
      item.severity === "CRITICAL" ||
      item.severity === "HIGH" ||
      item.severity === "MEDIUM" ||
      item.eventType === "CANDIDATE_JOINED" ||
      item.eventType === "INTERVIEWER_JOINED"
    ) {
      setAlerts((prev) => [item, ...prev].slice(0, 5));
    }
  };

  useEffect(() => {
    if (!conn) return;
    const t = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [conn]);

  // Poll backend proctoring telemetry + listen for live BroadcastChannel alerts
  useEffect(() => {
    const channel = new BroadcastChannel("bh_proctor_alerts");
    channel.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg) return;
      if (candidateId && msg.candidateId && msg.candidateId !== candidateId) return;
      if (typeof msg.displaysCount === "number" || typeof msg.usbCount === "number") {
        setHardwareStatus((prev) => ({
          displaysCount: msg.displaysCount ?? prev.displaysCount,
          usbCount: msg.usbCount ?? prev.usbCount,
        }));
      }
      if (msg.eventType && msg.description) {
        pushAlert({
          id: `bc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          eventType: msg.eventType,
          description: msg.description,
          severity: msg.severity || "CRITICAL",
          timestamp: msg.timestamp || new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
          actor: "Candidate",
        });
      }
    };

    const pollTelemetry = async () => {
      if (!candidateId) return;
      try {
        const res = await fetch(`/api/t/${tenantSlug}/proctoring/telemetry/${encodeURIComponent(candidateId)}`, {
          credentials: "include",
        });
        if (!res.ok) return;
        const json = await res.json();
        const data = json?.data;
        if (data?.hardwareSnapshot) {
          const dCount = data.hardwareSnapshot.displaysCount ?? 1;
          const uCount = data.hardwareSnapshot.usbCount ?? 0;
          setHardwareStatus({ displaysCount: dCount, usbCount: uCount });
          if (dCount > 1) {
            pushAlert({
              id: `disp-${Date.now()}`,
              eventType: "EXTERNAL_SCREEN_CONNECTED",
              description: `External screen connected (${dCount} displays detected).`,
              severity: "CRITICAL",
              timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
              actor: "Candidate",
            });
          }
          if (uCount > 0) {
            pushAlert({
              id: `usb-${Date.now()}`,
              eventType: "PORT_DETECTED",
              description: `External USB / data port detected (${uCount} device).`,
              severity: "CRITICAL",
              timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
              actor: "Candidate",
            });
          }
        }
        if (Array.isArray(data?.reports)) {
          for (const r of data.reports) {
            pushAlert({
              id: r.id || `rep-${r.eventType}-${r.timestamp}`,
              eventType: r.eventType || "PROCTOR_ALERT",
              description: r.description || r.eventType,
              severity: r.severity || "HIGH",
              timestamp: r.timestamp || new Date().toLocaleTimeString(),
              actor: "Candidate",
            });
          }
        }
      } catch {}
    };

    void pollTelemetry();
    const timer = window.setInterval(pollTelemetry, 3000);
    return () => {
      window.clearInterval(timer);
      channel.close();
    };
  }, [tenantSlug, candidateId]);

  const [leftCall, setLeftCall] = useState(false);

  const handleJoin = async (userChoices: LocalUserChoices) => {
    setLeftCall(false);
    setError(null);
    setJoining(true);
    try {
      const res = await fetch(`/api/t/${tenantSlug}/interview-room-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-verity-csrf": "1" },
        body: JSON.stringify({
          roomName,
          participantName: interviewerName,
          participantIdentity: `admin:${interviewerEmail}`,
          isHost: true,
        }),
      });
      if (!res.ok) throw new Error(`Token request failed (${res.status})`);
      const data = (await res.json()) as JoinTokenDto;
      setConn(data);
      setChoices(userChoices);
      setMicMuted(!userChoices.audioEnabled);
      setCamOff(!userChoices.videoEnabled);
      pushAlert({
        id: `join-${Date.now()}`,
        eventType: "INTERVIEWER_JOINED",
        description: `${interviewerName} joined the call`,
        severity: "INFO",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        actor: "Interviewer",
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not connect to LiveKit server.");
    } finally {
      setJoining(false);
    }
  };

  useEffect(() => {
    void handleJoin({
      username: interviewerName,
      videoEnabled: true,
      audioEnabled: true,
      videoDeviceId: "",
      audioDeviceId: "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantSlug, roomName]);

  const handleComplete = () => {
    try {
      if (slotId) {
        const raw = localStorage.getItem("bh_interview_slots_all");
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            const updated = parsed.map((s: Record<string, unknown>) =>
              s.id === slotId
                ? {
                    ...s,
                    status: "COMPLETED",
                    interviewerName,
                    interviewerEmail,
                    conductedByName: interviewerName,
                    conductedByEmail: interviewerEmail,
                    notes: notes || s.notes,
                  }
                : s
            );
            localStorage.setItem("bh_interview_slots_all", JSON.stringify(updated));
          }
        }
      }
    } catch {}
    setCompletedSaved(true);
  };

  const remSec = Math.max(0, 60 * 60 - elapsedSec);
  const mm = String(Math.floor(remSec / 60)).padStart(2, "0");
  const ss = String(remSec % 60).padStart(2, "0");

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#F6F8F7] text-slate-900 flex flex-col">
      {/* Top Bar matching Image 4 */}
      <header className="shrink-0 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-2.5">
        <div className="flex items-center gap-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F5C46] text-xs font-extrabold text-white">
            T
          </span>
          <div className="leading-tight">
            <h1 className="text-xs font-bold text-slate-900">{roundName}</h1>
            <p className="text-[11px] text-slate-500">
              {jobTitle ? `${jobTitle} • ${candidateName}` : candidateName}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            Live
          </span>
          <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-mono font-bold text-slate-800">
            {mm}:{ss}
          </span>
          {conn && (
            <button
              type="button"
              onClick={() => {
                setLeftCall(true);
                setChoices(null);
                setConn(null);
              }}
              className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1 text-xs font-bold text-white cursor-pointer"
            >
              Leave
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="mx-4 mt-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}

      {!choices || !conn ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E2F5EF] text-[#0F5C46]">
              <Video size={22} />
            </div>
            {leftCall ? (
              <>
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-slate-900">Left Interview Room</h2>
                  <p className="text-xs text-slate-500">
                    You have disconnected from {candidateName}&apos;s session.
                  </p>
                </div>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      void handleJoin({
                        username: interviewerName,
                        videoEnabled: true,
                        audioEnabled: true,
                        videoDeviceId: "",
                        audioDeviceId: "",
                      })
                    }
                    className="rounded-xl bg-[#0F5C46] hover:opacity-90 px-4 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    Rejoin Call
                  </button>
                  <button
                    type="button"
                    onClick={() => window.close()}
                    className="rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Close Tab
                  </button>
                </div>
              </>
            ) : error ? (
              <>
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-slate-900">Unable to Connect</h2>
                  <p className="text-xs text-slate-500">{error}</p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void handleJoin({
                      username: interviewerName,
                      videoEnabled: true,
                      audioEnabled: true,
                      videoDeviceId: "",
                      audioDeviceId: "",
                    })
                  }
                  className="rounded-xl bg-[#0F5C46] hover:opacity-90 px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  Retry Connection
                </button>
              </>
            ) : (
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-900">Joining Interview Room...</h2>
                <p className="text-xs text-slate-500">
                  Connecting {interviewerName} with {candidateName}
                </p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <Room
          serverUrl={conn.url}
          token={conn.token}
          connect
          video={choices.videoEnabled ? (choices.videoDeviceId ? { deviceId: choices.videoDeviceId } : true) : false}
          audio={choices.audioEnabled ? (choices.audioDeviceId ? { deviceId: choices.audioDeviceId } : true) : false}
          onDisconnected={() => {
            setLeftCall(true);
            setChoices(null);
            setConn(null);
          }}
          onError={(e) => setError(String(e))}
          className="flex-1 min-h-0 flex flex-col"
        >
          <CustomInterviewerStage
            candidateName={candidateName}
            interviewerName={interviewerName}
            onLeave={() => {
              setLeftCall(true);
              setChoices(null);
              setConn(null);
            }}
            micMuted={micMuted}
            camOff={camOff}
            onToggleMic={() => setMicMuted((m) => !m)}
            onToggleCam={() => setCamOff((c) => !c)}
            hardwareStatus={hardwareStatus}
            auditLogs={auditLogs}
            taskSubmitted={completedSaved}
            onCompleteInterview={handleComplete}
            completedSaved={completedSaved}
            notes={notes}
            onChangeNotes={handleNotesChange}
            onRoomAlert={pushAlert}
          />
          <RoomAudioRenderer />
        </Room>
      )}

      {/* Bottom-Right External Screen & Port Detection Alert Stack */}
      {alerts.length > 0 && (
        <div className="fixed bottom-5 right-5 z-50 w-96 max-w-[calc(100vw-2.5rem)] space-y-2.5">
          {alerts.map((a) => {
            const isInfo = a.severity === "INFO";
            const isMed = a.severity === "MEDIUM";
            return (
            <div
              key={a.id}
              className={`rounded-xl border bg-white p-3.5 shadow-2xl flex items-start gap-3 ${
                isInfo ? "border-emerald-300" : isMed ? "border-amber-300" : "border-rose-300"
              }`}
            >
              <div
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                  isInfo
                    ? "bg-emerald-100 text-emerald-700"
                    : isMed
                      ? "bg-amber-100 text-amber-700"
                      : "bg-rose-100 text-rose-600"
                }`}
              >
                <Alert size={16} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[11px] font-extrabold uppercase tracking-wide ${
                      isInfo ? "text-emerald-700" : isMed ? "text-amber-700" : "text-rose-700"
                    }`}
                  >
                    {a.eventType.replace(/_/g, " ")}
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">{a.timestamp}</span>
                </div>
                <p className="text-xs text-slate-800 mt-0.5 leading-snug">{a.description}</p>
              </div>
              <button
                type="button"
                onClick={() => setAlerts((prev) => prev.filter((item) => item.id !== a.id))}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                title="Dismiss alert"
              >
                <X size={14} />
              </button>
            </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
