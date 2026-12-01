import { useCallback, useEffect, useRef, useState } from "react";

export type CalibrationTarget = "CENTER" | "TOP" | "RIGHT" | "BOTTOM" | "LEFT";
export const CALIBRATION_TARGETS: CalibrationTarget[] = ["CENTER", "TOP", "RIGHT", "BOTTOM", "LEFT"];

export interface LabIncident {
  id: string;
  type: string;
  severity?: string;
  description?: string;
  timestamp?: string;
  at?: string;
  metadata?: Record<string, unknown>;
}

export interface LabAiTelemetry {
  online: boolean;
  active: boolean;
  provider?: string;
  fps?: number;
  faceCount: number;
  identityVerified: boolean | null;
  gazeStatus: string;
  headPoseStatus: string;
  bodyFramingOk: boolean | null;
  phoneDetected: boolean;
  lastError: string | null;
}

export interface UseProctoringLabOptions {
  roundLabel: "Round 1 (MCQ)" | "Round 2 (Coding)" | "Round 3 (Interview)";
  candidateName?: string;
  onViolation?: (
    eventType: string,
    description: string,
    severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
    source: "VISION_AI",
  ) => void;
}

async function captureJpegFromStream(stream: MediaStream, videoEl?: HTMLVideoElement | null): Promise<Blob | null> {
  const track = stream.getVideoTracks()[0];
  if (!track || track.readyState !== "live") return null;

  let tempVideo: HTMLVideoElement | null = null;
  let targetVideo = videoEl ?? null;

  if (!targetVideo || targetVideo.readyState < 2) {
    tempVideo = document.createElement("video");
    tempVideo.muted = true;
    tempVideo.playsInline = true;
    tempVideo.srcObject = stream;
    await tempVideo.play().catch(() => undefined);
    await new Promise((r) => setTimeout(r, 120));
    targetVideo = tempVideo;
  }

  const w = targetVideo.videoWidth || 640;
  const h = targetVideo.videoHeight || 480;
  if (!w || !h) {
    if (tempVideo) tempVideo.srcObject = null;
    return null;
  }

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    if (tempVideo) tempVideo.srcObject = null;
    return null;
  }
  ctx.drawImage(targetVideo, 0, 0, w, h);

  if (tempVideo) {
    tempVideo.pause();
    tempVideo.srcObject = null;
  }

  return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.82));
}

function mapSeverity(raw?: string): "LOW" | "MEDIUM" | "HIGH" | "CRITICAL" {
  const up = String(raw || "HIGH").toUpperCase();
  if (up === "LOW" || up === "MEDIUM" || up === "HIGH" || up === "CRITICAL") return up;
  return "HIGH";
}

function extractErrorText(payload: any, fallback: string): string {
  if (!payload) return fallback;
  if (typeof payload === "string") return payload;
  if (typeof payload.message === "string" && payload.message) return payload.message;
  if (typeof payload.error === "string" && payload.error) return payload.error;
  if (payload.error && typeof payload.error === "object") {
    if (typeof payload.error.message === "string" && payload.error.message) return payload.error.message;
    if (typeof payload.error.code === "string" && payload.error.code) return payload.error.code;
  }
  if (typeof payload.code === "string" && payload.code) return payload.code;
  return fallback;
}

export function useProctoringLab({ roundLabel, candidateName, onViolation }: UseProctoringLabOptions) {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [baselineOk, setBaselineOk] = useState(false);
  const [baselineLoading, setBaselineLoading] = useState(false);
  const [baselineError, setBaselineError] = useState<string | null>(null);
  const [calibrated, setCalibrated] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const [calibrationIndex, setCalibrationIndex] = useState(0);
  const [calibrationError, setCalibrationError] = useState<string | null>(null);
  const [calibrationSampling, setCalibrationSampling] = useState(false);
  const [calibrationProgress, setCalibrationProgress] = useState(0);
  const [calibrationRemainingSec, setCalibrationRemainingSec] = useState(0);
  const [telemetry, setTelemetry] = useState<LabAiTelemetry>({
    online: false,
    active: false,
    faceCount: 0,
    identityVerified: null,
    gazeStatus: "Waiting",
    headPoseStatus: "Waiting",
    bodyFramingOk: null,
    phoneDetected: false,
    lastError: null,
  });

  const sessionIdRef = useRef<string | null>(null);
  const seenIncidentIds = useRef<Set<string>>(new Set());
  const frameTimerRef = useRef<number | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const hiddenVideoRef = useRef<HTMLVideoElement | null>(null);
  const onViolationRef = useRef(onViolation);
  onViolationRef.current = onViolation;

  const ensureSession = useCallback(async (): Promise<string | null> => {
    if (sessionIdRef.current) return sessionIdRef.current;
    try {
      const createRes = await fetch("/proctor-lab/sessions", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `Talentra AI ${roundLabel}`,
          candidateName: candidateName || "Candidate",
          examinerName: "HR Proctor",
          policy: {
            requireWebcam: true,
            requireMic: true,
            requireScreen: true,
            enableAiInference: true,
            targetFrameRateFps: 2,
            sameBrowserTestMode: true,
          },
        }),
      });
      if (!createRes.ok) {
        setTelemetry((t) => ({ ...t, online: false, lastError: `AI Lab HTTP ${createRes.status}` }));
        return null;
      }
      const created = await createRes.json();
      const id = String(created.id);

      const authRes = await fetch(`/proctor-lab/sessions/${id}/candidate-auth`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!authRes.ok) {
        setTelemetry((t) => ({ ...t, online: false, lastError: `Candidate auth failed (${authRes.status})` }));
        return null;
      }

      sessionIdRef.current = id;
      setSessionId(id);
      setTelemetry((t) => ({ ...t, online: true, lastError: null }));
      return id;
    } catch {
      setTelemetry((t) => ({ ...t, online: false, lastError: "Proctoring AI service offline" }));
      return null;
    }
  }, [candidateName, roundLabel]);

  const captureBaseline = useCallback(
    async (stream: MediaStream): Promise<boolean> => {
      setBaselineLoading(true);
      setBaselineError(null);
      try {
        const id = await ensureSession();
        if (!id) {
          setBaselineError("Proctoring-Lab AI service is offline.");
          return false;
        }
        const blob = await captureJpegFromStream(stream, hiddenVideoRef.current);
        if (!blob) {
          setBaselineError("Could not capture camera frame for baseline check.");
          return false;
        }
        const res = await fetch(`/proctor-lab/sessions/${id}/baseline`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "image/jpeg" },
          signal: AbortSignal.timeout(15000),
          body: blob,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.success) {
          setBaselineError(
            extractErrorText(
              data,
              "Face/body baseline check failed. Ensure face and upper body (25%+) are visible.",
            ),
          );
          setBaselineOk(false);
          return false;
        }
        setBaselineOk(true);
        setTelemetry((t) => ({ ...t, online: true, identityVerified: true, bodyFramingOk: true, faceCount: 1 }));
        return true;
      } catch {
        setBaselineError("Failed to connect to Proctoring-Lab baseline endpoint.");
        return false;
      } finally {
        setBaselineLoading(false);
      }
    },
    [ensureSession],
  );

  const startCalibration = useCallback(async () => {
    setCalibrationError(null);
    const id = await ensureSession();
    if (!id) {
      setCalibrationError("Proctoring-Lab AI service is offline.");
      return false;
    }
    setCalibrationIndex(0);
    setCalibrating(true);
    return true;
  }, [ensureSession]);

  const submitCalibrationDot = useCallback(
    async (stream: MediaStream) => {
      const id = sessionIdRef.current;
      if (!id || calibrationSampling) return;
      const target = CALIBRATION_TARGETS[calibrationIndex] || "CENTER";
      setCalibrationError(null);
      setCalibrationSampling(true);
      setCalibrationProgress(0);
      setCalibrationRemainingSec(4);

      const TOTAL_DURATION_MS = 4000; // 4 seconds per gaze target (3-5s window)
      const SAMPLE_COUNT = 5;
      const STEP_MS = TOTAL_DURATION_MS / SAMPLE_COUNT;
      let acceptedCount = 0;
      let lastErrText = "";

      try {
        for (let s = 0; s < SAMPLE_COUNT; s++) {
          const remainingMs = TOTAL_DURATION_MS - s * STEP_MS;
          setCalibrationRemainingSec(Math.max(1, Math.ceil(remainingMs / 1000)));
          setCalibrationProgress(Math.round((s / SAMPLE_COUNT) * 100));

          const blob = await captureJpegFromStream(stream, hiddenVideoRef.current);
          if (blob) {
            const res = await fetch(`/proctor-lab/sessions/${id}/calibrate-sample?target=${target}`, {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "image/jpeg" },
              signal: AbortSignal.timeout(15000),
              body: blob,
            });
            if (res.ok) {
              acceptedCount++;
            } else {
              const err = await res.json().catch(() => ({}));
              lastErrText = extractErrorText(err, `Calibration sample failed (${res.status})`);
            }
          }
          if (s < SAMPLE_COUNT - 1) {
            await new Promise((r) => setTimeout(r, STEP_MS));
          }
        }

        setCalibrationProgress(100);
        setCalibrationRemainingSec(0);

        if (acceptedCount === 0) {
          setCalibrationError(lastErrText || "Camera frame unavailable during calibration. Keep face clearly visible and retry.");
          return;
        }

        if (calibrationIndex + 1 < CALIBRATION_TARGETS.length) {
          setCalibrationIndex((i) => i + 1);
        } else {
          const fin = await fetch(`/proctor-lab/sessions/${id}/calibration/complete`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          });
          if (!fin.ok) {
            setCalibrationError("Calibration finalization failed. Please retry.");
            return;
          }
          setCalibrated(true);
          setCalibrating(false);
          setTelemetry((t) => ({ ...t, gazeStatus: "Calibrated (5-pt / 4s)", headPoseStatus: "Aligned" }));
        }
      } finally {
        setCalibrationSampling(false);
        setCalibrationProgress(0);
        setCalibrationRemainingSec(0);
      }
    },
    [calibrationIndex, calibrationSampling],
  );

  const cancelCalibration = useCallback(() => {
    setCalibrating(false);
  }, []);

  const stop = useCallback(async () => {
    if (frameTimerRef.current) {
      window.clearInterval(frameTimerRef.current);
      frameTimerRef.current = null;
    }
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (hiddenVideoRef.current) {
      hiddenVideoRef.current.pause();
      hiddenVideoRef.current.srcObject = null;
      hiddenVideoRef.current = null;
    }
    const id = sessionIdRef.current;
    if (id) {
      await fetch(`/proctor-lab/sessions/${id}/stop`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }).catch(() => undefined);
    }
    setTelemetry((t) => ({ ...t, active: false }));
  }, []);

  const start = useCallback(
    async (stream: MediaStream | null) => {
      if (!stream) return;
      const id = await ensureSession();
      if (!id) return;

      await fetch(`/proctor-lab/sessions/${id}/start`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }).catch(() => undefined);

      if (!hiddenVideoRef.current) {
        const v = document.createElement("video");
        v.muted = true;
        v.playsInline = true;
        v.srcObject = stream;
        await v.play().catch(() => undefined);
        hiddenVideoRef.current = v;
      }

      setTelemetry((t) => ({ ...t, online: true, active: true, lastError: null }));

      if (frameTimerRef.current) window.clearInterval(frameTimerRef.current);
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);

      let inFlight = false;
      frameTimerRef.current = window.setInterval(async () => {
        if (inFlight || !sessionIdRef.current) return;
        inFlight = true;
        try {
          const blob = await captureJpegFromStream(stream, hiddenVideoRef.current);
          if (blob) {
            await fetch(`/proctor-lab/sessions/${sessionIdRef.current}/frame`, {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "image/jpeg" },
              body: blob,
            });
          }
        } catch {
          // ignore transient frame errors
        } finally {
          inFlight = false;
        }
      }, 650);

      pollTimerRef.current = window.setInterval(async () => {
        if (!sessionIdRef.current) return;
        try {
          const res = await fetch(`/proctor-lab/sessions/${sessionIdRef.current}/candidate-events`, {
            credentials: "include",
          });
          if (!res.ok) return;
          const data = await res.json();
          const events: LabIncident[] = Array.isArray(data?.events) ? data.events : [];
          const aiStatus = data?.aiStatus;

          let phoneDetected = false;
          let bodyOut = false;
          let gazeAway = false;

          for (const ev of events) {
            const evId = String(ev.id || `${ev.type}-${ev.at || ev.timestamp || ""}`);
            const evType = String(ev.type || "").toUpperCase();
            if (evType.includes("PHONE") || evType.includes("OBJECT")) phoneDetected = true;
            if (evType.includes("BODY")) bodyOut = true;
            if (evType.includes("GAZE")) gazeAway = true;

            if (!seenIncidentIds.current.has(evId)) {
              seenIncidentIds.current.add(evId);
              const isNonViolationInfo =
                !evType ||
                evType.startsWith("SESSION_") ||
                evType.startsWith("CALIBRATION_") ||
                evType.startsWith("BASELINE_") ||
                evType === "CANDIDATE_JOINED" ||
                evType === "EXAMINER_JOINED" ||
                evType === "HEARTBEAT" ||
                evType === "FRAME_PROCESSED";
              const isRound2AllowedViolation =
                evType.includes("PERSON") ||
                evType.includes("MULTI") ||
                evType.includes("SECONDARY") ||
                evType.includes("OBJECT") ||
                evType.includes("PHONE") ||
                evType.includes("DEVICE") ||
                evType.includes("FACE_ABSENCE") ||
                evType.includes("IDENTITY") ||
                evType.includes("BODY") ||
                evType.includes("GAZE") ||
                evType.includes("HEAD");
              const shouldForward =
                !isNonViolationInfo &&
                (roundLabel !== "Round 2 (Coding)" || isRound2AllowedViolation);
              if (shouldForward) {
                onViolationRef.current?.(
                  evType.toLowerCase(),
                  ev.description || `Vision AI Alert: ${evType.replaceAll("_", " ")}`,
                  mapSeverity(ev.severity),
                  "VISION_AI",
                );
              }
            }
          }

          setTelemetry((t) => ({
            ...t,
            online: true,
            active: true,
            provider: aiStatus?.provider || t.provider,
            fps: aiStatus?.fps ?? t.fps,
            faceCount: typeof aiStatus?.lastFaceCount === "number" ? aiStatus.lastFaceCount : t.faceCount || 1,
            gazeStatus: gazeAway ? "Looking Away" : calibrated ? "Focused (Calibrated)" : "Tracking",
            headPoseStatus: "Monitored",
            bodyFramingOk: bodyOut ? false : t.bodyFramingOk ?? true,
            phoneDetected,
          }));
        } catch {
          // ignore polling glitch
        }
      }, 1500);
    },
    [calibrated, ensureSession],
  );

  useEffect(() => () => void stop(), [stop]);

  return {
    sessionId,
    baselineOk,
    baselineLoading,
    baselineError,
    calibrated,
    calibrating,
    calibrationTarget: CALIBRATION_TARGETS[calibrationIndex] || "CENTER",
    calibrationStep: calibrationIndex + 1,
    calibrationTotal: CALIBRATION_TARGETS.length,
    calibrationError,
    calibrationSampling,
    calibrationProgress,
    calibrationRemainingSec,
    telemetry,
    captureBaseline,
    startCalibration,
    submitCalibrationDot,
    cancelCalibration,
    start,
    stop,
  };
}
