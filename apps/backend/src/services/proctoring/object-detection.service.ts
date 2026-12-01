/**
 * High-Performance Object Detection Service using YOLOX-Tiny ONNX.
 * - Uses BGR channel order matching Megvii YOLOX ONNX export.
 * - Reuses pre-allocated 416x416 canvas and Float32Array tensor buffers to minimize GC churn.
 * - Applies configurable ObjectDetectionPolicy (prohibited vs permitted classes, class-specific thresholds).
 * - Maintains cross-frame IoU object tracking for fast temporal confirmation (<1.2s) and deduplication.
 *
 * Licensing: Apache 2.0 (Commercially Permissive)
 * Hardware Acceleration: Windows DirectML (NVIDIA RTX 3050) with CPU fallback.
 */

import fs from "node:fs";
import path from "node:path";
import { createCanvas, loadImage, type Canvas, type Image } from "canvas";
import * as ortModule from "onnxruntime-node";
const ort = (ortModule as any).default || ortModule;

import { logger } from "../../utils/logger.js";
import type { DetectedObjectTelemetry } from "@verity/shared";
import {
  DEFAULT_OBJECT_DETECTION_POLICY,
  type ObjectDetectionPolicy,
  type ObjectTrackData,
} from "@verity/proctoring-contracts";

export interface DetectedObject {
  trackId?: string;
  label: string;
  cocoClassId: number;
  confidence: number;
  bbox: [number, number, number, number]; // [x, y, width, height] normalized to [0, 1]
  isProhibited: boolean;
  isPermitted: boolean;
  consecutiveFrames: number;
  confirmed: boolean;
}

export interface ObjectDetectionResult {
  objects: DetectedObject[];
  prohibitedTracks: ObjectTrackData[];
  hasPhone: boolean;
  confirmedPhone: boolean;
  hasProhibitedObject: boolean;
  confirmedProhibitedObject: boolean;
  additionalPersonDetected: boolean;
  personCount: number;
  personBoxes: Array<{ bbox: [number, number, number, number]; confidence: number }>;
  prohibitedLabels: string[];
  telemetry: DetectedObjectTelemetry[];
  inferenceMs: number;
}

export const COCO_CLASSES = [
  "person", "bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat", "traffic light",
  "fire hydrant", "stop sign", "parking meter", "bench", "bird", "cat", "dog", "horse", "sheep", "cow",
  "elephant", "bear", "zebra", "giraffe", "backpack", "umbrella", "handbag", "tie", "suitcase", "frisbee",
  "skis", "snowboard", "sports ball", "kite", "baseball bat", "baseball glove", "skateboard", "surfboard",
  "tennis racket", "bottle", "wine glass", "cup", "fork", "knife", "spoon", "bowl", "banana", "apple",
  "sandwich", "orange", "broccoli", "carrot", "hot dog", "pizza", "donut", "cake", "chair", "couch",
  "potted plant", "bed", "dining table", "toilet", "tv", "laptop", "mouse", "remote", "keyboard", "cell phone",
  "microwave", "oven", "toaster", "sink", "refrigerator", "book", "clock", "vase", "scissors", "teddy bear",
  "hair drier", "toothbrush",
];

let objectSession: any = null;
let isInitialized = false;
let activeProvider: "dml" | "cpu" = "cpu";

const TARGET_SIZE = 640;
const PLANE_SIZE = TARGET_SIZE * TARGET_SIZE;

// YOLOX-S 640x640 anchor-free grid layout: strides [8, 16, 32] -> 80x80 + 40x40 + 20x20 = 8400
const YOLOX_GRIDS: Array<{ stride: number; gridX: number; gridY: number }> = [];
for (const stride of [8, 16, 32]) {
  const numGrid = Math.floor(TARGET_SIZE / stride);
  for (let y = 0; y < numGrid; y++) {
    for (let x = 0; x < numGrid; x++) {
      YOLOX_GRIDS.push({ stride, gridX: x, gridY: y });
    }
  }
}
let reusableCanvas: Canvas | null = null;
let reusableCtx: any = null;
const reusableTensorData = new Float32Array(1 * 3 * PLANE_SIZE);

// Cross-frame object tracker per attemptId
const attemptObjectTracks = new Map<string, Map<string, ObjectTrackData>>();
let trackSeq = 0;

function getReusableCanvas() {
  if (!reusableCanvas) {
    reusableCanvas = createCanvas(TARGET_SIZE, TARGET_SIZE);
    reusableCtx = reusableCanvas.getContext("2d");
  }
  return { canvas: reusableCanvas, ctx: reusableCtx };
}

export function clearObjectTracks(attemptId: string): void {
  attemptObjectTracks.delete(attemptId);
}

export async function initObjectDetectionPipeline(
  preferredProvider: "dml" | "cpu" = "dml",
  deviceId = 0
): Promise<boolean> {
  if (isInitialized && objectSession) return true;

  let modelPath = path.resolve(process.cwd(), "storage/models/yolox_s.onnx");
  if (!fs.existsSync(modelPath) && fs.existsSync(path.resolve(process.cwd(), "../../storage/models/yolox_s.onnx"))) {
    modelPath = path.resolve(process.cwd(), "../../storage/models/yolox_s.onnx");
  }
  if (!fs.existsSync(modelPath)) {
    logger.warn({ modelPath }, "yolox_s.onnx not found; object detection pipeline uninitialized");
    return false;
  }

  if (preferredProvider === "dml") {
    try {
      objectSession = await ort.InferenceSession.create(modelPath, {
        executionProviders: [{ name: "dml", deviceId }],
        graphOptimizationLevel: "all",
      });
      activeProvider = "dml";
      isInitialized = true;
      logger.info({ provider: "dml", deviceId }, "Object Detection pipeline initialized via DirectML");
      return true;
    } catch (dmlErr: any) {
      logger.warn({ err: dmlErr.message }, "DirectML Object Detection init failed; falling back to CPU");
    }
  }

  try {
    objectSession = await ort.InferenceSession.create(modelPath, {
      executionProviders: ["cpu"],
      graphOptimizationLevel: "all",
    });
    activeProvider = "cpu";
    isInitialized = true;
    logger.info("Object Detection pipeline initialized via CPU");
    return true;
  } catch (cpuErr: any) {
    logger.error({ err: cpuErr.message }, "Failed to initialize Object Detection pipeline on CPU");
    return false;
  }
}

export function isObjectDetectionReady(): boolean {
  return isInitialized && objectSession !== null;
}

export function getObjectDetectionProvider(): "dml" | "cpu" {
  return activeProvider;
}

export function computeIoU(
  a: [number, number, number, number],
  b: [number, number, number, number]
): number {
  const x1 = Math.max(a[0], b[0]);
  const y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[0] + a[2], b[0] + b[2]);
  const y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;
  const unionArea = a[2] * a[3] + b[2] * b[3] - interArea;
  return unionArea > 0 ? interArea / unionArea : 0;
}

function centerDistance(
  a: [number, number, number, number],
  b: [number, number, number, number]
): number {
  const ax = a[0] + a[2] / 2;
  const ay = a[1] + a[3] / 2;
  const bx = b[0] + b[2] / 2;
  const by = b[1] + b[3] / 2;
  return Math.hypot(ax - bx, ay - by);
}

/** Class-aware Non-Maximum Suppression (preserves background people partially overlapping candidate) */
function applyNms(boxes: DetectedObject[], iouThreshold = 0.45): DetectedObject[] {
  boxes.sort((a, b) => b.confidence - a.confidence);
  const selected: DetectedObject[] = [];

  for (const box of boxes) {
    let keep = true;
    const effectiveIou = box.cocoClassId === 0 ? 0.68 : iouThreshold;
    for (const chosen of selected) {
      if (box.cocoClassId !== chosen.cocoClassId) continue;
      const iou = computeIoU(box.bbox, chosen.bbox);
      if (iou > effectiveIou) {
        keep = false;
        break;
      }
    }
    if (keep) selected.push(box);
  }

  return selected;
}

function updateTracks(
  attemptId: string,
  detections: DetectedObject[],
  policy: ObjectDetectionPolicy,
  now: number
): ObjectTrackData[] {
  let tracks = attemptObjectTracks.get(attemptId);
  if (!tracks) {
    tracks = new Map();
    attemptObjectTracks.set(attemptId, tracks);
  }

  // Prune stale tracks outside confirmation window
  for (const [id, t] of tracks.entries()) {
    if (now - t.lastSeenAt > policy.confirmationWindowMs) {
      tracks.delete(id);
    }
  }

  const matchedIds = new Set<string>();

  for (const det of detections) {
    if (!det.isProhibited) continue;

    let bestTrack: ObjectTrackData | null = null;
    let bestScore = 0;

    for (const track of tracks.values()) {
      if (matchedIds.has(track.trackId) || track.label !== det.label) continue;
      const iou = computeIoU(det.bbox, track.bbox);
      const dist = centerDistance(det.bbox, track.bbox);
      // Match by IoU or close center proximity (handles handheld phone motion)
      if (iou >= policy.iouTrackingThreshold || dist <= 0.25) {
        const score = iou + (1 - dist) * 0.5;
        if (score > bestScore) {
          bestScore = score;
          bestTrack = track;
        }
      }
    }

    if (bestTrack) {
      matchedIds.add(bestTrack.trackId);
      bestTrack.bbox = det.bbox;
      bestTrack.confidence = Number((bestTrack.confidence * 0.4 + det.confidence * 0.6).toFixed(2));
      bestTrack.lastSeenAt = now;
      bestTrack.consecutiveFrames += 1;
      bestTrack.confirmed =
        bestTrack.consecutiveFrames >= policy.confirmationFramesRequired ||
        (det.label === "cell phone" && det.confidence >= 0.36);
      det.trackId = bestTrack.trackId;
      det.consecutiveFrames = bestTrack.consecutiveFrames;
      det.confirmed = bestTrack.confirmed;
    } else {
      const trackId = `obj-${++trackSeq}`;
      const instantConfirm = det.label === "cell phone" && det.confidence >= 0.36;
      const newTrack: ObjectTrackData = {
        trackId,
        label: det.label,
        cocoClassId: det.cocoClassId,
        confidence: det.confidence,
        bbox: det.bbox,
        isProhibited: det.isProhibited,
        firstSeenAt: now,
        lastSeenAt: now,
        consecutiveFrames: 1,
        confirmed: policy.confirmationFramesRequired <= 1 || instantConfirm,
      };
      tracks.set(trackId, newTrack);
      matchedIds.add(trackId);
      det.trackId = trackId;
      det.consecutiveFrames = 1;
      det.confirmed = newTrack.confirmed;
    }
  }

  return Array.from(tracks.values()).filter((t) => t.isProhibited);
}

/**
 * Runs YOLOX-Tiny object detection on an image Buffer or pre-decoded Image.
 */
async function runYoloxCropPass(
  img: Image,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  origW: number,
  origH: number,
  policy: ObjectDetectionPolicy,
  prohibitedSet: Set<string>,
  permittedSet: Set<string>,
  zoomedEdgePhoneMode: boolean
): Promise<DetectedObject[]> {
  const { ctx } = getReusableCanvas();
  ctx.fillStyle = "rgb(114, 114, 114)";
  ctx.fillRect(0, 0, TARGET_SIZE, TARGET_SIZE);

  const scale = Math.min(TARGET_SIZE / sw, TARGET_SIZE / sh);
  const scaledW = Math.round(sw * scale);
  const scaledH = Math.round(sh * scale);
  const padX = Math.round((TARGET_SIZE - scaledW) / 2);
  const padY = Math.round((TARGET_SIZE - scaledH) / 2);

  ctx.drawImage(img, sx, sy, sw, sh, padX, padY, scaledW, scaledH);
  const { data } = ctx.getImageData(0, 0, TARGET_SIZE, TARGET_SIZE);

  // YOLOX ONNX expects BGR channel ordering [1, 3, 416, 416] float32 (0..255)
  for (let i = 0; i < PLANE_SIZE; i++) {
    const px = i * 4;
    reusableTensorData[i] = data[px + 2]!;
    reusableTensorData[PLANE_SIZE + i] = data[px + 1]!;
    reusableTensorData[2 * PLANE_SIZE + i] = data[px]!;
  }

  const inputTensor = new ort.Tensor("float32", reusableTensorData, [1, 3, TARGET_SIZE, TARGET_SIZE]);
  const outputs = await objectSession.run({ images: inputTensor });
  const rawOutput = outputs["output"].data as Float32Array;
  const numBoxes = YOLOX_GRIDS.length;
  const numClasses = 80;

  const candidateBoxes: DetectedObject[] = [];
  const cellPhoneThresh = Math.max(0.28, policy.classConfidenceThresholds["cell phone"] ?? 0.28);

  for (let i = 0; i < numBoxes; i++) {
    const offset = i * 85;
    const objConf = rawOutput[offset + 4]!;
    if (objConf < 0.18) continue;

    let maxClassScore = 0;
    let maxClassId = 0;
    for (let c = 0; c < numClasses; c++) {
      const clsScore = rawOutput[offset + 5 + c]!;
      if (clsScore > maxClassScore) {
        maxClassScore = clsScore;
        maxClassId = c;
      }
    }

    const effectiveClassId = maxClassId;
    const label = COCO_CLASSES[effectiveClassId] ?? `class_${effectiveClassId}`;
    const finalScore = objConf * maxClassScore;

    if (zoomedEdgePhoneMode && label !== "cell phone") continue;

    const classThreshold =
      label === "cell phone"
        ? cellPhoneThresh
        : (policy.classConfidenceThresholds[label] ?? policy.defaultConfidenceThreshold);

    if (finalScore >= classThreshold) {
      const grid = YOLOX_GRIDS[i]!;
      const cx = (rawOutput[offset]! + grid.gridX) * grid.stride;
      const cy = (rawOutput[offset + 1]! + grid.gridY) * grid.stride;
      const w = Math.exp(Math.min(6, Math.max(-6, rawOutput[offset + 2]!))) * grid.stride;
      const h = Math.exp(Math.min(6, Math.max(-6, rawOutput[offset + 3]!))) * grid.stride;

      const x1Orig = sx + Math.max(0, (cx - w / 2 - padX) / scale);
      const y1Orig = sy + Math.max(0, (cy - h / 2 - padY) / scale);
      const wOrig = Math.min(origW - x1Orig, w / scale);
      const hOrig = Math.min(origH - y1Orig, h / scale);

      const normX = Math.max(0, Math.min(1, x1Orig / origW));
      const normY = Math.max(0, Math.min(1, y1Orig / origH));
      const normW = Math.max(0, Math.min(1 - normX, wOrig / origW));
      const normH = Math.max(0, Math.min(1 - normY, hOrig / origH));

      const area = normW * normH;
      if (label === "cell phone" ? area < 0.004 : area < 0.008) continue;

      const isPermitted = permittedSet.has(label) && !prohibitedSet.has(label);
      const isProhibited = prohibitedSet.has(label) && !isPermitted;

      candidateBoxes.push({
        label,
        cocoClassId: effectiveClassId,
        confidence: Number(finalScore.toFixed(2)),
        bbox: [Number(normX.toFixed(3)), Number(normY.toFixed(3)), Number(normW.toFixed(3)), Number(normH.toFixed(3))],
        isProhibited,
        isPermitted,
        consecutiveFrames: 1,
        confirmed: false,
      });
    }
  }

  return candidateBoxes;
}

export async function runObjectDetection(
  imageOrBuffer: Buffer | Image,
  policyOrThreshold: ObjectDetectionPolicy | number = DEFAULT_OBJECT_DETECTION_POLICY,
  attemptId = "default",
  focusBox?: { x: number; y: number; width: number; height: number } | null
): Promise<ObjectDetectionResult | null> {
  if (!isObjectDetectionReady()) {
    const ok = await initObjectDetectionPipeline("dml", 0);
    if (!ok) return null;
  }

  const policy: ObjectDetectionPolicy =
    typeof policyOrThreshold === "number"
      ? { ...DEFAULT_OBJECT_DETECTION_POLICY, defaultConfidenceThreshold: policyOrThreshold }
      : policyOrThreshold;

  const t0 = performance.now();
  const img = Buffer.isBuffer(imageOrBuffer) ? await loadImage(imageOrBuffer) : imageOrBuffer;
  const origW = img.width || 640;
  const origH = img.height || 480;

  const prohibitedSet = new Set(policy.prohibitedClasses.map((s) => s.toLowerCase()));
  const permittedSet = new Set(policy.permittedClasses.map((s) => s.toLowerCase()));

  const candidateBoxes = await runYoloxCropPass(
    img, 0, 0, origW, origH, origW, origH, policy, prohibitedSet, permittedSet, false
  );

  const filteredObjects = applyNms(candidateBoxes, 0.45);
  const now = Date.now();
  const prohibitedTracks = updateTracks(attemptId, filteredObjects, policy, now);

  const hasPhone = filteredObjects.some((o) => o.label === "cell phone" && o.isProhibited);
  const confirmedPhone = filteredObjects.some((o) => o.label === "cell phone" && o.isProhibited && o.confirmed);
  const hasProhibitedObject = filteredObjects.some((o) => o.isProhibited);
  const confirmedProhibitedObject = filteredObjects.some((o) => o.isProhibited && o.confirmed);

  const personBoxes = filteredObjects
    .filter((o) => o.label === "person")
    .map((o) => ({ bbox: o.bbox, confidence: o.confidence }));
  const personCount = personBoxes.length;
  const additionalPersonDetected = personCount > 1;

  const prohibitedLabels = Array.from(
    new Set(filteredObjects.filter((o) => o.isProhibited && o.confirmed).map((o) => o.label))
  );

  const telemetry: DetectedObjectTelemetry[] = filteredObjects
    .filter((o) => !o.isPermitted || o.label === "person")
    .map((o) => ({
      label: o.label,
      confidence: o.confidence,
      bbox: o.bbox,
      durationMs: 0,
    }));

  const inferenceMs = Math.round(performance.now() - t0);

  return {
    objects: filteredObjects,
    prohibitedTracks,
    hasPhone,
    confirmedPhone,
    hasProhibitedObject,
    confirmedProhibitedObject,
    additionalPersonDetected,
    personCount,
    personBoxes,
    prohibitedLabels,
    telemetry,
    inferenceMs,
  };
}
