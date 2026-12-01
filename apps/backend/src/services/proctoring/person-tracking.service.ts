/**
 * Dedicated Second-Person Detection & Candidate Region Association Service.
 * Combines YOLOX 'person' bounding boxes with YuNet face detections across frames:
 * - Associates the primary candidate with the largest / face-matched person bounding box.
 * - Tracks additional person regions across frames using IoU & center-proximity matching.
 * - Prevents double-counting the candidate as multiple people.
 * - Requires short temporal confirmation before raising 'secondary_person_detected',
 *   and applies hysteresis before resolving the incident.
 */

import type { PersonTrackData, SecondaryPersonTelemetry } from "@verity/proctoring-contracts";
import { computeIoU } from "./object-detection.service.js";

interface PersonTrackerState {
  tracks: Map<string, PersonTrackData>;
  primaryTrackId: string | null;
  secondaryDetectedStartMs: number | null;
  secondaryClearedStartMs: number | null;
  confirmed: boolean;
  seq: number;
}

const attemptStates = new Map<string, PersonTrackerState>();

const CONFIRMATION_MS = 700; // Fast confirmation (~2 frames at 3 FPS)
const RESOLUTION_GRACE_MS = 2200; // Hysteresis before resolving
const TRACK_STALE_MS = 1800;

export function clearPersonTracking(attemptId: string): void {
  attemptStates.delete(attemptId);
}

function getOrCreateState(attemptId: string): PersonTrackerState {
  let st = attemptStates.get(attemptId);
  if (!st) {
    st = {
      tracks: new Map(),
      primaryTrackId: null,
      secondaryDetectedStartMs: null,
      secondaryClearedStartMs: null,
      confirmed: false,
      seq: 0,
    };
    attemptStates.set(attemptId, st);
  }
  return st;
}

function boxCenter(b: [number, number, number, number]): [number, number] {
  return [b[0] + b[2] / 2, b[1] + b[3] / 2];
}

function pointInsideBox(pt: [number, number], box: [number, number, number, number]): boolean {
  return pt[0] >= box[0] && pt[0] <= box[0] + box[2] && pt[1] >= box[1] && pt[1] <= box[1] + box[3];
}

export function evaluateSecondaryPerson(params: {
  attemptId: string;
  personBoxes: Array<{ bbox: [number, number, number, number]; confidence: number }>;
  faceBoxesNormalized: Array<[number, number, number, number]>;
  faceCount: number;
  now?: number;
}): SecondaryPersonTelemetry {
  const now = params.now ?? Date.now();
  const state = getOrCreateState(params.attemptId);

  // Prune stale tracks
  for (const [id, tr] of state.tracks.entries()) {
    if (now - tr.lastSeenAt > TRACK_STALE_MS) {
      state.tracks.delete(id);
    }
  }

  // Deduplicate only nearly-identical overlapping personBoxes (>0.68 IoU), preserving people behind candidate
  const dedupedBoxes: Array<{ bbox: [number, number, number, number]; confidence: number }> = [];
  for (const pb of [...params.personBoxes].sort((a, b) => b.confidence - a.confidence)) {
    const overlapsExisting = dedupedBoxes.some((ex) => computeIoU(pb.bbox, ex.bbox) > 0.68);
    if (!overlapsExisting) dedupedBoxes.push(pb);
  }

  const matchedIds = new Set<string>();
  const activeTracks: PersonTrackData[] = [];

  for (const pb of dedupedBoxes) {
    let best: PersonTrackData | null = null;
    let bestScore = 0;

    for (const tr of state.tracks.values()) {
      if (matchedIds.has(tr.trackId)) continue;
      const iou = computeIoU(pb.bbox, tr.bbox);
      const [cx1, cy1] = boxCenter(pb.bbox);
      const [cx2, cy2] = boxCenter(tr.bbox);
      const dist = Math.hypot(cx1 - cx2, cy1 - cy2);
      if (iou >= 0.25 || dist <= 0.22) {
        const s = iou + (1 - dist) * 0.5;
        if (s > bestScore) {
          bestScore = s;
          best = tr;
        }
      }
    }

    const faceMatched = params.faceBoxesNormalized.some((fb) => pointInsideBox(boxCenter(fb), pb.bbox));

    if (best) {
      matchedIds.add(best.trackId);
      best.bbox = pb.bbox;
      best.confidence = pb.confidence;
      best.faceMatched = faceMatched;
      best.lastSeenAt = now;
      best.consecutiveFrames += 1;
      activeTracks.push(best);
    } else {
      const trackId = `person-${++state.seq}`;
      const tr: PersonTrackData = {
        trackId,
        bbox: pb.bbox,
        confidence: pb.confidence,
        isPrimaryCandidate: false,
        faceMatched,
        firstSeenAt: now,
        lastSeenAt: now,
        consecutiveFrames: 1,
      };
      state.tracks.set(trackId, tr);
      matchedIds.add(trackId);
      activeTracks.push(tr);
    }
  }

  // Assign primary candidate track: prefer face-matched & largest area near center
  if (activeTracks.length > 0) {
    let primary = activeTracks[0]!;
    let bestPrimaryScore = -1;
    for (const tr of activeTracks) {
      const area = tr.bbox[2] * tr.bbox[3];
      const [cx, cy] = boxCenter(tr.bbox);
      const centerDist = Math.hypot(cx - 0.5, cy - 0.5);
      const score = (tr.faceMatched ? 1.5 : 0) + area * 2.0 - centerDist * 0.5 + (tr.trackId === state.primaryTrackId ? 0.3 : 0);
      if (score > bestPrimaryScore) {
        bestPrimaryScore = score;
        primary = tr;
      }
    }
    for (const tr of activeTracks) {
      tr.isPrimaryCandidate = tr.trackId === primary.trackId;
    }
    state.primaryTrackId = primary.trackId;
  }

  const effectivePersonCount = Math.max(activeTracks.length, params.faceCount);
  const rawAdditional = activeTracks.length > 1 || params.faceCount > 1;

  if (rawAdditional) {
    state.secondaryClearedStartMs = null;
    if (!state.secondaryDetectedStartMs) {
      state.secondaryDetectedStartMs = now;
    }
    const elapsed = now - state.secondaryDetectedStartMs;
    const highConfSecondPerson =
      params.faceCount > 1 ||
      (activeTracks.length > 1 && activeTracks.filter((t) => t.confidence >= 0.42).length > 1);
    if (elapsed >= CONFIRMATION_MS || highConfSecondPerson) {
      state.confirmed = true;
    }
  } else {
    if (state.confirmed) {
      if (!state.secondaryClearedStartMs) {
        state.secondaryClearedStartMs = now;
      }
      if (now - state.secondaryClearedStartMs >= RESOLUTION_GRACE_MS) {
        state.confirmed = false;
        state.secondaryDetectedStartMs = null;
        state.secondaryClearedStartMs = null;
      }
    } else {
      state.secondaryDetectedStartMs = null;
    }
  }

  const sustainedDurationMs = state.secondaryDetectedStartMs ? now - state.secondaryDetectedStartMs : 0;

  return {
    personCount: effectivePersonCount,
    faceCount: params.faceCount,
    additionalPersonDetected: rawAdditional,
    confirmed: state.confirmed,
    primaryPersonTrackId: state.primaryTrackId,
    tracks: activeTracks,
    sustainedDurationMs,
  };
}

