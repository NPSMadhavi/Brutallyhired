import { useState, useEffect } from "react";
import { PreJoin, type LocalUserChoices } from "@livekit/components-react";
import "@livekit/components-styles";
import type { JoinTokenDto } from "@verity/shared";
import { LiveKitRoom } from "@/pages/interviews/LiveKitRoom";
import { Check, Clock, Shield, User, Video, X } from "@/components/ui/icons";

export interface AdminInterviewerInfo {
  name: string;
  email: string;
  role?: string;
}

interface AdminInterviewRoomModalProps {
  open: boolean;
  onClose: () => void;
  tenantSlug: string;
  roomName: string;
  candidateName: string;
  candidateEmail?: string;
  jobTitle?: string;
  roundName?: string;
  scheduledTimeLabel?: string;
  interviewer: AdminInterviewerInfo;
  onJoinStarted?: (interviewer: AdminInterviewerInfo) => void;
  onMarkCompleted?: (interviewer: AdminInterviewerInfo, notes: string) => void;
}

export function AdminInterviewRoomModal({
  open,
  onClose,
  tenantSlug,
  roomName,
  candidateName,
  candidateEmail,
  jobTitle,
  roundName,
  scheduledTimeLabel,
  interviewer,
  onJoinStarted,
  onMarkCompleted,
}: AdminInterviewRoomModalProps) {
  const [choices, setChoices] = useState<LocalUserChoices | null>(null);
  const [conn, setConn] = useState<JoinTokenDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [notes, setNotes] = useState("");
  const [completedSaved, setCompletedSaved] = useState(false);

  useEffect(() => {
    if (!open) {
      setChoices(null);
      setConn(null);
      setError(null);
      setJoining(false);
      setCompletedSaved(false);
    }
  }, [open]);

  if (!open) return null;

  const handleJoin = async (userChoices: LocalUserChoices) => {
    setError(null);
    setJoining(true);
    try {
      const res = await fetch(`/api/t/${tenantSlug}/interview-room-token`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-verity-csrf": "1" },
        body: JSON.stringify({
          roomName,
          participantName: interviewer.name,
          participantIdentity: `admin:${interviewer.email}`,
          isHost: true,
        }),
      });
      if (!res.ok) {
        throw new Error(`Token request failed (${res.status})`);
      }
      const data = (await res.json()) as JoinTokenDto;
      setConn(data);
      setChoices(userChoices);
      onJoinStarted?.(interviewer);
    } catch (err: any) {
      setError(err?.message || "Could not connect to LiveKit server. Check LIVEKIT_URL configuration.");
    } finally {
      setJoining(false);
    }
  };

  const handleComplete = () => {
    onMarkCompleted?.(interviewer, notes);
    setCompletedSaved(true);
    setTimeout(() => {
      onClose();
    }, 800);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-5xl rounded-2xl border border-line bg-white shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-canvas/50 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
              <Video size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-ink font-display">
                  Live Interview Room — {candidateName}
                </h2>
                {roundName && (
                  <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[10px] font-bold text-indigo-700">
                    {roundName}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-ink-muted mt-0.5">
                {jobTitle && <span>Role: <strong className="text-ink">{jobTitle}</strong></span>}
                {candidateEmail && <span>• {candidateEmail}</span>}
                {scheduledTimeLabel && (
                  <span className="inline-flex items-center gap-1 text-indigo-700 font-semibold">
                    <Clock size={11} />
                    {scheduledTimeLabel}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-800">
              <User size={13} />
              <span>Conducted by: {interviewer.name}</span>
              <span className="text-emerald-600 font-normal">({interviewer.email})</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-ink-muted hover:bg-line hover:text-ink transition-colors cursor-pointer"
              title="Close Interview Room"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
              {error}
            </div>
          )}

          {!choices || !conn ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-8 rounded-2xl border border-line bg-slate-950 p-4 overflow-hidden">
                <PreJoin
                  defaults={{ username: interviewer.name, videoEnabled: true, audioEnabled: true }}
                  joinLabel={joining ? "Connecting to LiveKit..." : "Join & Conduct Interview"}
                  onSubmit={handleJoin}
                />
              </div>
              <div className="lg:col-span-4 space-y-3 rounded-2xl border border-line bg-canvas/40 p-4">
                <div className="flex items-center gap-2 text-xs font-bold text-ink">
                  <Shield size={15} className="text-indigo-600" />
                  <span>Interviewer Session Details</span>
                </div>
                <div className="space-y-2 text-xs text-ink-muted">
                  <div className="rounded-xl bg-white border border-line p-3 space-y-1">
                    <div className="text-[10px] font-bold uppercase text-ink-muted">Logged-in Interviewer</div>
                    <div className="font-bold text-ink">{interviewer.name}</div>
                    <div className="text-[11px]">{interviewer.email}</div>
                  </div>
                  <div className="rounded-xl bg-white border border-line p-3 space-y-1">
                    <div className="text-[10px] font-bold uppercase text-ink-muted">Candidate & Room</div>
                    <div className="font-bold text-ink">{candidateName}</div>
                    <div className="text-[11px] font-mono text-indigo-700 break-all">Room: {roomName}</div>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    Joining this room automatically records <strong>{interviewer.name}</strong> as the interviewer conducting this session.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <LiveKitRoom
                conn={conn}
                choices={choices}
                onLeave={() => {
                  setChoices(null);
                  setConn(null);
                }}
                onError={(e) => setError(String(e))}
              />
            </div>
          )}

          {/* Interviewer Notes & Complete Bar */}
          {onMarkCompleted && (
            <div className="rounded-2xl border border-line bg-canvas/40 p-4 flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
              <div className="flex-1">
                <label className="block text-[11px] font-bold text-ink-muted mb-1">
                  Interviewer Evaluation Notes (Recorded under {interviewer.name})
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Enter technical feedback, system design notes, or hiring recommendation..."
                  className="w-full rounded-xl border border-line bg-white px-3 py-2 text-xs text-ink focus:border-indigo-500 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={handleComplete}
                disabled={completedSaved}
                className="shrink-0 flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white px-4 py-2.5 text-xs font-bold shadow-xs transition-colors cursor-pointer"
              >
                <Check size={14} />
                <span>{completedSaved ? "Saved & Completed ✓" : "Complete Interview"}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
