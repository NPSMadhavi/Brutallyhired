/**
 * Composite Risk Scoring Engine.
 * Calculates a normalized 0..100 risk score from confirmed active and recent resolved incidents,
 * weighted by incident type, severity, confidence, and duration/occurrence — NOT raw frame counts.
 * Includes time-based score decay when candidate behavior remains clean.
 */

import type { RiskScoreTelemetry } from "@verity/shared";
import type {
  AlertSeverity,
  ProctoringAlertRecord,
  RiskContribution,
  RiskHistoryPoint,
  RiskScoreData,
} from "@verity/proctoring-contracts";

const BASE_TYPE_WEIGHTS: Record<string, number> = {
  PHONE_DETECTED: 42,
  phone_detected: 42,
  SECONDARY_PERSON_DETECTED: 38,
  secondary_person_detected: 38,
  MULTI_FACE: 36,
  multiple_faces: 36,
  IDENTITY_MISMATCH: 35,
  face_mismatch: 35,
  CAMERA_OBSTRUCTION: 32,
  camera_obstructed: 32,
  camera_frozen: 28,
  FACE_ABSENCE: 30,
  face_absent: 30,
  SUSPICIOUS_OBJECT: 24,
  prohibited_object_detected: 24,
  SCREEN_SHARE_STOPPED: 28,
  screen_capture_stopped: 28,
  HARDWARE_DEVICE_CONNECTED: 22,
  TAB_SWITCH: 18,
  tab_hidden: 15,
  WINDOW_BLUR: 12,
  window_blur: 12,
  HEAD_POSE_DEVIATION: 14,
  head_pose_deviation: 14,
  GAZE_DEVIATION: 12,
  gaze_away_sustained: 12,
  BODY_POSITION_VIOLATION: 14,
  body_not_visible: 16,
  candidate_too_far_from_camera: 10,
};

const SEVERITY_MULTIPLIER: Record<AlertSeverity, number> = {
  CRITICAL: 1.25,
  HIGH: 1.0,
  MEDIUM: 0.75,
  LOW: 0.45,
};

interface RiskSessionState {
  lastScore: number;
  lastLevel: "LOW" | "ELEVATED" | "HIGH" | "CRITICAL";
  lastCleanDecayAt: number;
  history: RiskHistoryPoint[];
}

const riskStates = new Map<string, RiskSessionState>();

export function clearRiskState(attemptId: string): void {
  riskStates.delete(attemptId);
}

export function evaluateCompositeRisk(
  attemptId: string,
  activeIncidents: ProctoringAlertRecord[],
  resolvedIncidents: ProctoringAlertRecord[],
  now = Date.now(),
): RiskScoreData {
  let st = riskStates.get(attemptId);
  if (!st) {
    st = {
      lastScore: 0,
      lastLevel: "LOW",
      lastCleanDecayAt: now,
      history: [],
    };
    riskStates.set(attemptId, st);
  }

  const contributions: RiskContribution[] = [];
  let activeSum = 0;

  // 1. Active incidents contribute full weighted impact + modest persistence bonus
  for (const inc of activeIncidents) {
    const baseWeight = BASE_TYPE_WEIGHTS[inc.type] ?? 15;
    const sevMult = SEVERITY_MULTIPLIER[inc.severity] ?? 1.0;
    const conf = Math.max(0.4, Math.min(1.0, inc.confidence || 0.85));
    const persistenceBonus = Math.min(12, Math.floor((inc.durationMs || 0) / 4000) * 3);
    const contribution = Math.round(baseWeight * sevMult * conf + persistenceBonus);
    activeSum += contribution;

    contributions.push({
      incidentId: inc.id,
      incidentType: inc.type,
      severity: inc.severity,
      weight: baseWeight,
      confidence: conf,
      contribution,
      reason: `${inc.type} (${inc.state}, ${Math.round((inc.durationMs || 0) / 1000)}s)`,
    });
  }

  // 2. Recently resolved incidents retain decaying residual weight over 3 minutes
  let residualSum = 0;
  for (const inc of resolvedIncidents) {
    if (!inc.resolvedAt) continue;
    const ageMs = now - new Date(inc.resolvedAt).getTime();
    if (ageMs > 180_000) continue; // Fully decayed after 3 minutes
    const decayFactor = Math.max(0, 1 - ageMs / 180_000) * 0.5;
    const baseWeight = BASE_TYPE_WEIGHTS[inc.type] ?? 15;
    const contribution = Math.round(baseWeight * decayFactor);
    if (contribution > 0) {
      residualSum += contribution;
      contributions.push({
        incidentId: inc.id,
        incidentType: inc.type,
        severity: inc.severity,
        weight: baseWeight,
        confidence: inc.confidence || 0.8,
        contribution,
        reason: `${inc.type} (RESOLVED ${Math.round(ageMs / 1000)}s ago, decaying)`,
      });
    }
  }

  const rawScore = Math.min(100, activeSum + residualSum);

  // Smooth rapid drops on clean frames (score decay max 4 pts per 5s)
  let score = rawScore;
  if (rawScore < st.lastScore) {
    const elapsedSinceDecay = now - st.lastCleanDecayAt;
    if (elapsedSinceDecay >= 4000) {
      score = Math.max(rawScore, st.lastScore - 5);
      st.lastCleanDecayAt = now;
    } else {
      score = st.lastScore;
    }
  } else {
    st.lastCleanDecayAt = now;
  }

  const level: "LOW" | "ELEVATED" | "HIGH" | "CRITICAL" =
    score >= 75 ? "CRITICAL" : score >= 50 ? "HIGH" : score >= 25 ? "ELEVATED" : "LOW";

  const delta = score - st.lastScore;
  const isoNow = new Date(now).toISOString();

  let explanation = "No active integrity violations";
  if (delta > 0 && contributions.length > 0) {
    explanation = `Score increased by +${delta} due to ${contributions[0]!.reason}`;
  } else if (delta < 0) {
    explanation = `Score decayed by ${delta} during clean observation window`;
  } else if (contributions.length > 0) {
    explanation = `Active risk factors: ${contributions.slice(0, 2).map((c) => c.incidentType).join(", ")}`;
  }

  if (delta !== 0 || level !== st.lastLevel || st.history.length === 0) {
    st.history.push({
      timestamp: isoNow,
      score,
      level,
      delta,
      reason: explanation,
    });
    if (st.history.length > 25) st.history.shift();
  }

  st.lastScore = score;
  st.lastLevel = level;

  contributions.sort((a, b) => b.contribution - a.contribution);

  return {
    score,
    level,
    contributingFactors: contributions.slice(0, 4).map((c) => `${c.reason} (+${c.contribution})`),
    contributingIncidents: contributions.slice(0, 6),
    history: [...st.history],
    lastCalculatedAt: isoNow,
    explanation,
  };
}

/** Backward-compatible legacy helper preserved for existing unit tests */
export function computeRiskScore(session: any, tracking: any = {}): RiskScoreTelemetry {
  let score = 0;
  const incidents: string[] = [];
  const factors: string[] = [];

  if (session.faceCount === 0) {
    score += tracking.absenceDurationMs >= 2000 ? 35 : 10;
    incidents.push("face_absent");
    factors.push("Candidate face absent from camera frame");
  } else if (session.faceCount > 1) {
    score += 40;
    incidents.push("multiple_faces");
    factors.push(`Multiple visible faces detected (${session.faceCount})`);
  }

  if (session.similarityScore > 0 && session.similarityScore < 0.55) {
    score += 35;
    incidents.push("face_mismatch");
    factors.push(`Low identity match score (${session.similarityScore.toFixed(2)})`);
  }

  const hasPhone = session.objects?.some((o: any) => o.label === "cell phone");
  if (hasPhone) {
    score += 50;
    incidents.push("phone_detected");
    factors.push("Mobile phone detected in examination area");
  }

  const otherProhibited = session.objects?.filter(
    (o: any) => o.label !== "cell phone" && (o.label === "laptop" || o.label === "remote")
  );
  if (otherProhibited && otherProhibited.length > 0) {
    score += 25;
    incidents.push("prohibited_object_detected");
    factors.push(`Prohibited item visible: ${otherProhibited[0]?.label}`);
  }

  if (session.bodyVisibility) {
    const bv = session.bodyVisibility;
    if (!bv.bodyDetected || bv.framingStatus === "OUT_OF_FRAME") {
      score += 35;
      incidents.push("body_not_visible");
      factors.push("Candidate upper body not visible in camera frame");
    } else if (bv.framingStatus === "TOO_FAR" || (bv.bodyFrameHeightPercentage > 0 && bv.bodyFrameHeightPercentage < (session.minBodyFrameHeightPercent ?? 25))) {
      score += 20;
      incidents.push("candidate_too_far_from_camera");
      factors.push(`Candidate too far from camera (${bv.bodyFrameHeightPercentage}% frame height)`);
    } else if (bv.framingStatus === "LEANING_OR_OCCLUDED") {
      score += 20;
      incidents.push(!bv.bothShouldersVisible ? "body_occluded" : "upper_body_out_of_frame");
      factors.push("Candidate shoulders partially occluded or turned away");
    }
  }

  if (session.gaze && session.gaze.zone !== "CENTER" && session.gaze.sustainedDurationMs >= 3000) {
    score += 20;
    incidents.push("gaze_away_sustained");
    factors.push(`Sustained eye gaze deviation: ${session.gaze.zone}`);
  }

  if (session.headPose && session.headPose.orientation !== "CENTER" && session.headPose.sustainedDurationMs >= 2500) {
    score += 15;
    incidents.push("head_pose_deviation");
    factors.push(`Head turned away (${session.headPose.orientation}, ${session.headPose.deviationDeg}°)`);
  }

  if (session.facialActivity && session.facialActivity.eyeClosed && session.facialActivity.prolongedClosureMs >= 2500) {
    score += 15;
    incidents.push("eye_closure_sustained");
    factors.push("Prolonged eye closure detected");
  }

  if (session.facialActivity?.speaking) {
    score += 15;
    incidents.push("talking_activity_detected");
    factors.push("Mouth movement / speaking detected");
  }

  if (session.integrity?.isObstructed) {
    score += 45;
    incidents.push("camera_obstructed");
    factors.push("Camera lens covered or blocked");
  }
  if (session.integrity?.isFrozen) {
    score += 35;
    incidents.push("camera_frozen");
    factors.push("Camera video stream frozen / repetitive frames");
  }

  const overallScore = Math.min(100, score);
  const riskLevel: "LOW" | "MEDIUM" | "HIGH" =
    overallScore >= 60 ? "HIGH" : overallScore >= 30 ? "MEDIUM" : "LOW";

  return {
    overallScore,
    riskLevel,
    activeIncidents: incidents,
    topContributingFactors: factors.slice(0, 3),
  };
}
