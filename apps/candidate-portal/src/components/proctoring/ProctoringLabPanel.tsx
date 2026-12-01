import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Shield } from "@/components/ui/icons";
import type { CalibrationTarget, LabAiTelemetry } from "@/hooks/useProctoringLab";

const TARGET_POSITIONS: Record<CalibrationTarget, string> = {
  CENTER: "top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2",
  TOP: "top-16 left-12",
  RIGHT: "top-16 right-12",
  BOTTOM: "bottom-20 right-12",
  LEFT: "bottom-20 left-12",
};

export function GazeCalibrationModal({
  open,
  stream,
  target,
  step,
  total,
  error,
  sampling = false,
  progress = 0,
  remainingSec = 0,
  onCaptureDot,
  onCancel,
}: {
  open: boolean;
  stream: MediaStream | null;
  target: CalibrationTarget;
  step: number;
  total: number;
  error: string | null;
  sampling?: boolean;
  progress?: number;
  remainingSec?: number;
  onCaptureDot: () => void;
  onCancel: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    if (!open) {
      setStarted(false);
    }
  }, [open]);

  useEffect(() => {
    if (open && started && videoRef.current && stream) {
      videoRef.current.srcObject = stream;
    }
  }, [open, started, stream]);

  useEffect(() => {
    if (!open || started) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        e.preventDefault();
        setStarted(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, started]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#091210] text-white select-none"
      style={{
        backgroundImage:
          "linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)",
        backgroundSize: "48px 48px",
      }}
    >
      {/* Top Pill */}
      <div className="absolute top-5 left-1/2 -translate-x-1/2 flex items-center gap-3 rounded-full border border-white/15 bg-[#101c19]/95 px-4 py-1.5 shadow-2xl">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          Look check
        </span>
        <div className="flex items-center gap-1">
          {Array.from({ length: total }).map((_, idx) => (
            <span
              key={idx}
              className={`h-1.5 rounded-full transition-all ${
                idx + 1 < step
                  ? "w-3 bg-emerald-400"
                  : idx + 1 === step && started
                  ? "w-3 bg-white"
                  : "w-1.5 bg-white/25"
              }`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="text-[11px] font-medium text-slate-300 hover:text-white cursor-pointer pl-1"
        >
          Cancel
        </button>
      </div>

      {!started ? (
        <div className="h-full w-full flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#121e1b] p-6 text-center shadow-2xl space-y-5">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
              👁
            </div>
            <div className="space-y-1.5">
              <h3 className="text-lg font-bold text-white">Follow the dot</h3>
              <p className="text-xs text-slate-400 leading-relaxed">
                Keep your head still and move only your eyes. When the ring fills, click the dot.
              </p>
            </div>

            {/* 5-point path diagram */}
            <div className="relative h-28 rounded-xl border border-white/10 bg-[#0b1412] p-3">
              <svg viewBox="0 0 200 90" className="w-full h-full">
                <polyline
                  points="100,45 20,15 180,15 180,75 20,75"
                  fill="none"
                  stroke="rgba(52, 211, 153, 0.35)"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />
                {[
                  { x: 100, y: 45, n: 1 },
                  { x: 20, y: 15, n: 2 },
                  { x: 180, y: 15, n: 3 },
                  { x: 180, y: 75, n: 4 },
                  { x: 20, y: 75, n: 5 },
                ].map((pt) => (
                  <g key={pt.n}>
                    <circle cx={pt.x} cy={pt.y} r="7" fill="#34d399" />
                    <text
                      x={pt.x}
                      y={pt.y + 3}
                      textAnchor="middle"
                      fontSize="8"
                      fontWeight="bold"
                      fill="#06281e"
                    >
                      {pt.n}
                    </text>
                  </g>
                ))}
              </svg>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] text-slate-400">⏱ About 15 seconds</div>
              <button
                type="button"
                onClick={() => setStarted(true)}
                className="w-full rounded-xl bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-bold py-2.5 text-sm transition-colors cursor-pointer"
              >
                Begin
              </button>
              <div className="text-[11px] text-slate-500">or press Space</div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {error && (
            <div className="absolute top-16 left-1/2 -translate-x-1/2 rounded-xl border border-rose-500/40 bg-rose-950/90 px-4 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          {/* Path lines */}
          <svg className="absolute inset-0 w-full h-full pointer-events-none">
            <rect
              x="52"
              y="72"
              width="calc(100% - 104px)"
              height="calc(100% - 160px)"
              fill="none"
              stroke="rgba(52, 211, 153, 0.25)"
              strokeWidth="1"
              strokeDasharray="4 4"
            />
          </svg>

          <button
            type="button"
            disabled={sampling}
            onClick={onCaptureDot}
            className={`absolute ${TARGET_POSITIONS[target]} group flex flex-col items-center gap-2 focus:outline-none disabled:cursor-wait`}
          >
            <span
              className={`relative flex h-12 w-12 items-center justify-center rounded-full border-2 border-emerald-400 transition-transform ${
                sampling ? "bg-emerald-500/30 scale-110 animate-pulse" : "bg-emerald-500/15 group-hover:scale-110"
              }`}
            >
              <span className="h-3.5 w-3.5 rounded-full bg-emerald-400" />
            </span>
            <span className="rounded-full bg-emerald-400 px-3 py-0.5 text-[11px] font-bold text-slate-950 shadow">
              {sampling ? `${remainingSec}s (${progress}%)` : "Click"}
            </span>
          </button>

          {/* Bottom-center Live Camera Preview */}
          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5">
            <div className="overflow-hidden rounded-xl border border-white/20 bg-black shadow-2xl w-36 aspect-video relative">
              <video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover scale-x-[-1]" />
              <span className="absolute top-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-bold text-rose-400">
                ● Live
              </span>
            </div>
            <span className="text-[11px] text-slate-400">Keep your face in view</span>
          </div>
        </>
      )}
    </div>
  );
}

export function ProctoringLabStatusCard({
  telemetry,
  calibrated,
  baselineOk,
  onStartCalibration,
  compact = false,
}: {
  telemetry: LabAiTelemetry;
  calibrated: boolean;
  baselineOk: boolean;
  onStartCalibration?: () => void;
  compact?: boolean;
}) {
  return (
    <div className="rounded-xl border border-line bg-white p-3 space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold text-ink">
          <Shield size={14} className="text-brand" />
          <span>Proctoring-Lab Vision AI</span>
        </div>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
            telemetry.active
              ? "bg-emerald-100 text-emerald-800"
              : telemetry.online
                ? "bg-blue-100 text-blue-800"
                : "bg-slate-100 text-slate-600"
          }`}
        >
          {telemetry.active ? "ONNX ACTIVE" : telemetry.online ? "READY" : "STANDBY"}
        </span>
      </div>

      {!compact && (
        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          <div className="rounded-lg bg-canvas px-2 py-1">
            <span className="text-ink-muted block">Identity</span>
            <strong className="text-ink">{baselineOk ? "Verified" : "Pending"}</strong>
          </div>
          <div className="rounded-lg bg-canvas px-2 py-1">
            <span className="text-ink-muted block">Eye Gaze</span>
            <strong className="text-ink">{calibrated ? telemetry.gazeStatus : "Uncalibrated"}</strong>
          </div>
          <div className="rounded-lg bg-canvas px-2 py-1">
            <span className="text-ink-muted block">Body Framing</span>
            <strong className={telemetry.bodyFramingOk === false ? "text-rose-600" : "text-ink"}>
              {telemetry.bodyFramingOk === false ? "Adjust (<25%)" : "OK (25%+)"}
            </strong>
          </div>
          <div className="rounded-lg bg-canvas px-2 py-1">
            <span className="text-ink-muted block">Phone / Objects</span>
            <strong className={telemetry.phoneDetected ? "text-rose-600" : "text-emerald-700"}>
              {telemetry.phoneDetected ? "Detected!" : "Clear"}
            </strong>
          </div>
        </div>
      )}

      {telemetry.lastError && <p className="text-[10px] text-amber-700">{telemetry.lastError}</p>}

      {onStartCalibration && !calibrated && (
        <Button type="button" size="sm" variant="primary" onClick={onStartCalibration} className="w-full text-[11px]">
          Run Full-Screen Eye Gaze Calibration
        </Button>
      )}
    </div>
  );
}
