import { useCallback, useEffect, useState } from "react";
import { Shield } from "@/components/ui/icons";
import { Button } from "@/components/ui/Button";

interface LabSessionItem {
  id: string;
  title: string;
  candidateName: string;
  status: string;
  createdAt?: string;
}

export function ProctoringLabExaminerPanel() {
  const [sessions, setSessions] = useState<LabSessionItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [events, setEvents] = useState<any[]>([]);
  const [aiStatus, setAiStatus] = useState<any>(null);
  const [hardware, setHardware] = useState<any>(null);
  const [controlBusy, setControlBusy] = useState(false);

  const loadSessions = useCallback(async () => {
    try {
      const res = await fetch("/proctor-lab/sessions", { credentials: "include" });
      if (!res.ok) return;
      const list = await res.json();
      if (Array.isArray(list)) {
        setSessions(list);
        if (!selectedId && list[0]?.id) setSelectedId(list[0].id);
      }
    } catch {}
  }, [selectedId]);

  useEffect(() => {
    void loadSessions();
    const id = window.setInterval(() => void loadSessions(), 4000);
    return () => window.clearInterval(id);
  }, [loadSessions]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    const poll = async () => {
      try {
        await fetch(`/proctor-lab/sessions/${selectedId}/examiner-auth`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        const [evRes, aiRes, hwRes] = await Promise.all([
          fetch(`/proctor-lab/sessions/${selectedId}/events`, { credentials: "include" }),
          fetch(`/proctor-lab/sessions/${selectedId}/ai-status`, { credentials: "include" }),
          fetch(`/proctor-lab/sessions/${selectedId}/hardware/snapshot`, { credentials: "include" }),
        ]);
        if (!active) return;
        if (evRes.ok) setEvents(await evRes.json());
        if (aiRes.ok) setAiStatus(await aiRes.json());
        if (hwRes.ok) setHardware(await hwRes.json());
      } catch {}
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [selectedId]);

  const sendControl = async (action: "PAUSE" | "RESUME" | "TERMINATE") => {
    if (!selectedId) return;
    setControlBusy(true);
    try {
      await fetch(`/proctor-lab/sessions/${selectedId}/control`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason: `Examiner action: ${action}` }),
      });
      await loadSessions();
    } finally {
      setControlBusy(false);
    }
  };

  const activeSession = sessions.find((s) => s.id === selectedId);

  return (
    <div className="rounded-2xl border border-indigo-200 bg-indigo-50/30 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Shield size={16} className="text-indigo-600" />
          <div>
            <h3 className="text-sm font-bold text-ink">Live Proctoring-Lab Examiner Console (ONNX Vision AI)</h3>
            <p className="text-[11px] text-ink-muted">
              Real-time AI detections, hardware telemetry, and examiner controls across Rounds 1, 2 & 3.
            </p>
          </div>
        </div>
        {sessions.length > 0 && (
          <select
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink"
          >
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title} · {s.candidateName} ({s.status})
              </option>
            ))}
          </select>
        )}
      </div>

      {sessions.length === 0 ? (
        <p className="text-xs text-ink-muted">No active Proctoring-Lab AI sessions yet. Start an exam in Candidate Portal to stream live telemetry here.</p>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white p-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span>Status: <strong>{activeSession?.status || "UNKNOWN"}</strong></span>
              <span>AI Worker: <strong>{aiStatus?.running ? "Running" : "Standby"}</strong></span>
              <span>Provider: <strong>{aiStatus?.provider || "ONNX"}</strong></span>
              <span>USB: <strong>{hardware?.usb?.count ?? 0}</strong></span>
              <span>Displays: <strong>{hardware?.displays?.count ?? 1}</strong></span>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant="ghost" disabled={controlBusy} onClick={() => void sendControl("PAUSE")}>Pause</Button>
              <Button size="sm" variant="ghost" disabled={controlBusy} onClick={() => void sendControl("RESUME")}>Resume</Button>
              <Button size="sm" variant="primary" disabled={controlBusy} onClick={() => void sendControl("TERMINATE")}>Terminate</Button>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-white p-3 max-h-48 overflow-y-auto space-y-1.5">
            <div className="text-[11px] font-bold text-ink-muted uppercase">Live AI Incident Feed ({events.length})</div>
            {events.length === 0 ? (
              <p className="text-xs text-emerald-700">No AI incidents detected for this session.</p>
            ) : (
              events.slice(-15).reverse().map((ev, idx) => (
                <div key={ev.id || idx} className="flex items-center justify-between rounded-lg bg-canvas px-2.5 py-1.5 text-[11px]">
                  <span className="font-semibold text-ink">{ev.type} — {ev.description || "AI flag"}</span>
                  <span className="font-mono text-ink-muted">{ev.severity || "INFO"}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
