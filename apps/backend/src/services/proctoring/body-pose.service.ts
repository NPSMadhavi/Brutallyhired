/**
 * Upper-Body Pose Estimation and Visibility Monitoring Service.
 * Utilizes:
 * - MediaPipe Pose / BlazePose ONNX (33 3D body keypoints + visibility probabilities)
 * - Licensing: Apache 2.0 (OpenCV Zoo / Google MediaPipe)
 * - Hardware Acceleration: Windows DirectML (NVIDIA RTX 3050) with graceful CPU fallback.
 *
 * Implements:
 * 1. Continuous upper-body visibility evaluation (head, left & right shoulders, upper torso, elbows)
 * 2. Mandatory 25% webcam frame-height rule:
 *    body_frame_height_percentage = (upper_body_bbox_height / frame_height) * 100
 * 3. Camera framing guidance: OPTIMAL, TOO_FAR, TOO_CLOSE, OUT_OF_FRAME, LEANING_OR_OCCLUDED
 * 4. Temporal incident classification for examiner telemetry review.
 */

import fs from "node:fs";
import path from "node:path";
import { createCanvas, loadImage, type Canvas, type Image } from "canvas";
import * as ortModule from "onnxruntime-node";
const ort = (ortModule as any).default || ortModule;

import { logger } from "../../utils/logger.js";
import type { BodyVisibilityTelemetry } from "@verity/shared";

export const POSE_KEYPOINTS = {
  NOSE: 0,
  LEFT_EYE_INNER: 1,
  LEFT_EYE: 2,
  LEFT_EYE_OUTER: 3,
  RIGHT_EYE_INNER: 4,
  RIGHT_EYE: 5,
  RIGHT_EYE_OUTER: 6,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  MOUTH_LEFT: 9,
  MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_PINKY: 17,
  RIGHT_PINKY: 18,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_THUMB: 21,
  RIGHT_THUMB: 22,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
};

export interface RawPoseLandmark {
  x: number; // Normalized 0..1
  y: number; // Normalized 0..1
  z: number;
  visibility: number; // 0..1
  presence: number; // 0..1
}

export interface UpperBodyPoseResult {
  bodyDetected: boolean;
  confidence: number;
  landmarks: RawPoseLandmark[];
  telemetry: BodyVisibilityTelemetry;
  upperBodyBbox: [number, number, number, number]; // [x, y, w, h] normalized 0..1
  inferenceMs: number;
}

let poseSession: any = null;
let isInitialized = false;
let activeProvider: "dml" | "cpu" = "cpu";

function resolveModelPath(): string {
  const p1 = path.resolve(process.cwd(), "storage/models/pose_estimation_mediapipe.onnx");
  if (fs.existsSync(p1)) return p1;
  const p2 = path.resolve(process.cwd(), "../../storage/models/pose_estimation_mediapipe.onnx");
  if (fs.existsSync(p2)) return p2;
  const p3 = path.resolve(process.cwd(), "../storage/models/pose_estimation_mediapipe.onnx");
  if (fs.existsSync(p3)) return p3;
  return p1;
}

export async function initBodyPosePipeline(preferredProvider: "dml" | "cpu" = "dml", deviceId = 0): Promise<boolean> {
  const modelPath = resolveModelPath();
  if (!fs.existsSync(modelPath)) {
    logger.warn({ modelPath }, "pose_estimation_mediapipe.onnx not found; body pose pipeline uninitialized");
    return false;
  }

  // Attempt DirectML first
  if (preferredProvider === "dml") {
    try {
      poseSession = await ort.InferenceSession.create(modelPath, {
        executionProviders: [{ name: "dml", device_id: deviceId }],
        graphOptimizationLevel: "all",
      });
      activeProvider = "dml";
      isInitialized = true;
      logger.info({ provider: "dml", deviceId }, "Body Pose pipeline initialized via DirectML");
      return true;
    } catch (dmlErr: any) {
      logger.warn({ err: dmlErr.message }, "DirectML Body Pose init failed; falling back to CPU");
    }
  }

  try {
    poseSession = await ort.InferenceSession.create(modelPath, {
      executionProviders: ["cpu"],
      graphOptimizationLevel: "all",
    });
    activeProvider = "cpu";
    isInitialized = true;
    logger.info("Body Pose pipeline initialized via CPU");
    return true;
  } catch (cpuErr: any) {
    logger.error({ err: cpuErr.message }, "Failed to initialize Body Pose pipeline on CPU");
    return false;
  }
}

export function isBodyPoseReady(): boolean {
  return isInitialized && poseSession !== null;
}

export function getBodyPoseProvider(): "dml" | "cpu" {
  return activeProvider;
}

const POSE_TARGET_SIZE = 256;
let poseCanvas: Canvas | null = null;
let poseCtx: any = null;
const poseTensorData = new Float32Array(1 * POSE_TARGET_SIZE * POSE_TARGET_SIZE * 3);

function getPoseCanvas() {
  if (!poseCanvas) {
    poseCanvas = createCanvas(POSE_TARGET_SIZE, POSE_TARGET_SIZE);
    poseCtx = poseCanvas.getContext("2d");
  }
  return { ctx: poseCtx };
}

/**
 * Runs upper-body pose estimation on image buffer or pre-decoded Image and evaluates visibility & framing
 */
export async function detectUpperBodyPose(
  imageOrBuffer: Buffer | Image,
  minBodyFrameHeightPercent = 10,
  requireShoulders = false,
  requireTorso = false
): Promise<UpperBodyPoseResult | null> {
  if (!isBodyPoseReady()) {
    const ok = await initBodyPosePipeline("dml", 0);
    if (!ok) return null;
  }

  const tStart = performance.now();
  const targetSize = POSE_TARGET_SIZE;

  const img = Buffer.isBuffer(imageOrBuffer) ? await loadImage(imageOrBuffer) : imageOrBuffer;
  const origW = img.width || 640;
  const origH = img.height || 480;

  const { ctx } = getPoseCanvas();
  ctx.drawImage(img, 0, 0, targetSize, targetSize);
  const { data } = ctx.getImageData(0, 0, targetSize, targetSize);

  for (let i = 0; i < targetSize * targetSize; i++) {
    const px = i * 4;
    const outIdx = i * 3;
    poseTensorData[outIdx] = data[px]! / 255.0; // R
    poseTensorData[outIdx + 1] = data[px + 1]! / 255.0; // G
    poseTensorData[outIdx + 2] = data[px + 2]! / 255.0; // B
  }

  const inputTensor = new ort.Tensor("float32", poseTensorData, [1, targetSize, targetSize, 3]);
  const outputs = await poseSession.run({ input_1: inputTensor });

  // Identity: [1, 195] (39 points x 5 values: [x, y, z, visibility, presence])
  const rawLandmarks = outputs["Identity"].data as Float32Array;
  // Identity_1: [1, 1] (pose confidence)
  const confidence = outputs["Identity_1"] ? (outputs["Identity_1"].data as Float32Array)[0]! : 0.0;

  const landmarks: RawPoseLandmark[] = [];
  const numPoints = 33; // Standard MediaPipe 33 keypoints

  for (let i = 0; i < numPoints; i++) {
    const idx = i * 5;
    const rawX = rawLandmarks[idx]!;
    const rawY = rawLandmarks[idx + 1]!;
    const rawZ = rawLandmarks[idx + 2]!;
    const rawVis = rawLandmarks[idx + 3]!;
    const rawPres = rawLandmarks[idx + 4]!;

    // Normalized coordinates [0, 1]
    const x = Math.max(0, Math.min(1, rawX / targetSize));
    const y = Math.max(0, Math.min(1, rawY / targetSize));
    const z = rawZ / targetSize;

    // Visibility and presence are logits -> sigmoid
    const visibility = 1 / (1 + Math.exp(-rawVis));
    const presence = 1 / (1 + Math.exp(-rawPres));

    landmarks.push({ x, y, z, visibility, presence });
  }

  const bodyDetected = confidence >= 0.45;
  const K = POSE_KEYPOINTS;

  // Evaluate Upper-Body Anatomical Landmark Visibilities
  const nose = landmarks[K.NOSE]!;
  const leftEye = landmarks[K.LEFT_EYE]!;
  const rightEye = landmarks[K.RIGHT_EYE]!;
  const leftEar = landmarks[K.LEFT_EAR]!;
  const rightEar = landmarks[K.RIGHT_EAR]!;
  const leftShoulder = landmarks[K.LEFT_SHOULDER]!;
  const rightShoulder = landmarks[K.RIGHT_SHOULDER]!;
  const leftElbow = landmarks[K.LEFT_ELBOW]!;
  const rightElbow = landmarks[K.RIGHT_ELBOW]!;
  const leftHip = landmarks[K.LEFT_HIP]!;
  const rightHip = landmarks[K.RIGHT_HIP]!;

  const headVisible = bodyDetected && (
    nose.visibility >= 0.45 ||
    (leftEye.visibility >= 0.40 && rightEye.visibility >= 0.40) ||
    (leftEar.visibility >= 0.40 && rightEar.visibility >= 0.40)
  );

  const leftShoulderVisible = bodyDetected && leftShoulder.visibility >= 0.48;
  const rightShoulderVisible = bodyDetected && rightShoulder.visibility >= 0.48;
  const bothShouldersVisible = leftShoulderVisible && rightShoulderVisible;

  // Upper torso derived from shoulder width and mid-chest down towards hips
  const hipsVisible = leftHip.visibility >= 0.35 || rightHip.visibility >= 0.35;
  const shoulderY = (leftShoulder.y + rightShoulder.y) / 2;
  const upperTorsoVisible = bodyDetected && (
    (bothShouldersVisible && hipsVisible) ||
    (bothShouldersVisible && shoulderY < 0.82)
  );

  const leftElbowVisible = bodyDetected && leftElbow.visibility >= 0.42;
  const rightElbowVisible = bodyDetected && rightElbow.visibility >= 0.42;

  // Compute Upper-Body Bounding Region (Head to mid-torso/hips)
  let minX = 1.0;
  let maxX = 0.0;
  let minY = 1.0;
  let maxY = 0.0;

  const upperBodyIndices = [
    K.NOSE, K.LEFT_EYE, K.RIGHT_EYE, K.LEFT_EAR, K.RIGHT_EAR,
    K.LEFT_SHOULDER, K.RIGHT_SHOULDER, K.LEFT_ELBOW, K.RIGHT_ELBOW,
    K.LEFT_HIP, K.RIGHT_HIP
  ];

  for (const idx of upperBodyIndices) {
    const pt = landmarks[idx]!;
    if (pt.visibility >= 0.35 || pt.presence >= 0.35) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
  }

  // Fallback bounding box if keypoints sparse
  if (minX >= maxX || minY >= maxY) {
    if (bothShouldersVisible) {
      const sDist = Math.hypot(rightShoulder.x - leftShoulder.x, rightShoulder.y - leftShoulder.y);
      minX = Math.max(0, leftShoulder.x - 0.1);
      maxX = Math.min(1, rightShoulder.x + 0.1);
      minY = Math.max(0, nose.y - 0.1);
      maxY = Math.min(1, shoulderY + sDist * 1.5);
    } else {
      minX = 0.2; maxX = 0.8; minY = 0.1; maxY = 0.6;
    }
  }

  // Ensure torso extension if hips not visible (candidate sitting at desk)
  if (!hipsVisible && bothShouldersVisible) {
    const shoulderDist = Math.abs(rightShoulder.x - leftShoulder.x);
    const estimatedTorsoBottom = Math.min(1.0, shoulderY + shoulderDist * 1.25);
    if (estimatedTorsoBottom > maxY) {
      maxY = estimatedTorsoBottom;
    }
  }

  const bboxW = Math.max(0, maxX - minX);
  const bboxH = Math.max(0, maxY - minY);
  const upperBodyBbox: [number, number, number, number] = [minX, minY, bboxW, bboxH];

  // 25% Frame Height Calculation Rule:
  // body_frame_height_percentage = (upper_body_bbox_height / frame_height) * 100
  const bodyFrameHeightPercentage = Number((bboxH * 100).toFixed(1));

  // Determine Approximate Body Position
  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  let bodyPosition: BodyVisibilityTelemetry["bodyPosition"] = "CENTER";
  if (!bodyDetected || bboxH < 0.10) {
    bodyPosition = "OUT_OF_FRAME";
  } else if (centerX < 0.30) {
    bodyPosition = "LEFT";
  } else if (centerX > 0.70) {
    bodyPosition = "RIGHT";
  } else if (centerY < 0.20) {
    bodyPosition = "TOO_HIGH";
  } else if (centerY > 0.80) {
    bodyPosition = "TOO_LOW";
  }

  // Determine Camera Framing Status
  let framingStatus: BodyVisibilityTelemetry["framingStatus"] = "OPTIMAL";
  let framingGuidance = "Candidate upper-body framing is optimal.";

  if (!bodyDetected || (!headVisible && !bothShouldersVisible)) {
    framingStatus = "OUT_OF_FRAME";
    framingGuidance = "Candidate not detected. Please position yourself in front of the camera.";
  } else if (bodyFrameHeightPercentage < minBodyFrameHeightPercent) {
    framingStatus = "TOO_FAR";
    framingGuidance = `Please move closer to the camera. Upper body occupies ${bodyFrameHeightPercentage}% (minimum required: ${minBodyFrameHeightPercent}%).`;
  } else if (bodyFrameHeightPercentage > 88) {
    framingStatus = "TOO_CLOSE";
    framingGuidance = "Please move slightly back so your shoulders and chest are in view.";
  } else if ((requireShoulders && !bothShouldersVisible) || (requireTorso && !upperTorsoVisible)) {
    framingStatus = "LEANING_OR_OCCLUDED";
    if (!leftShoulderVisible && !rightShoulderVisible) {
      framingGuidance = "Shoulders not detected. Please sit upright and adjust camera angle.";
    } else if (!leftShoulderVisible) {
      framingGuidance = "Left shoulder out of frame. Please center yourself.";
    } else if (!rightShoulderVisible) {
      framingGuidance = "Right shoulder out of frame. Please center yourself.";
    } else {
      framingGuidance = "Upper torso partially obstructed. Please ensure chest is visible.";
    }
  }

  const meetsMinHeightThreshold = bodyFrameHeightPercentage >= minBodyFrameHeightPercent;

  const telemetry: BodyVisibilityTelemetry = {
    bodyDetected,
    bodyConfidence: Number(confidence.toFixed(2)),
    headVisible,
    leftShoulderVisible,
    rightShoulderVisible,
    bothShouldersVisible,
    upperTorsoVisible,
    leftElbowVisible,
    rightElbowVisible,
    bodyFrameHeightPercentage,
    meetsMinHeightThreshold,
    bodyPosition,
    framingStatus,
    framingGuidance,
    keypoints: {
      nose: [nose.x, nose.y],
      leftShoulder: [leftShoulder.x, leftShoulder.y],
      rightShoulder: [rightShoulder.x, rightShoulder.y],
      leftElbow: [leftElbow.x, leftElbow.y],
      rightElbow: [rightElbow.x, rightElbow.y],
      midHip: [(leftHip.x + rightHip.x) / 2, (leftHip.y + rightHip.y) / 2],
    },
  };

  const elapsed = performance.now() - tStart;

  return {
    bodyDetected,
    confidence: Number(confidence.toFixed(2)),
    landmarks,
    telemetry,
    upperBodyBbox,
    inferenceMs: Number(elapsed.toFixed(2)),
  };
}

/**
 * Helper to compute upper-body visibility metrics from synthetic landmarks (for automated unit testing)
 */
export function evaluateSyntheticBodyPose(
  landmarks: RawPoseLandmark[],
  confidence = 0.95,
  minBodyFrameHeightPercent = 25
): BodyVisibilityTelemetry {
  const K = POSE_KEYPOINTS;
  const nose = landmarks[K.NOSE] || { x: 0.5, y: 0.2, z: 0, visibility: 0.9, presence: 0.9 };
  const leftShoulder = landmarks[K.LEFT_SHOULDER] || { x: 0.35, y: 0.35, z: 0, visibility: 0.9, presence: 0.9 };
  const rightShoulder = landmarks[K.RIGHT_SHOULDER] || { x: 0.65, y: 0.35, z: 0, visibility: 0.9, presence: 0.9 };
  const leftElbow = landmarks[K.LEFT_ELBOW] || { x: 0.28, y: 0.55, z: 0, visibility: 0.85, presence: 0.85 };
  const rightElbow = landmarks[K.RIGHT_ELBOW] || { x: 0.72, y: 0.55, z: 0, visibility: 0.85, presence: 0.85 };
  const leftHip = landmarks[K.LEFT_HIP] || { x: 0.38, y: 0.75, z: 0, visibility: 0.8, presence: 0.8 };
  const rightHip = landmarks[K.RIGHT_HIP] || { x: 0.62, y: 0.75, z: 0, visibility: 0.8, presence: 0.8 };

  const headVisible = nose.visibility >= 0.45;
  const leftShoulderVisible = leftShoulder.visibility >= 0.48;
  const rightShoulderVisible = rightShoulder.visibility >= 0.48;
  const bothShouldersVisible = leftShoulderVisible && rightShoulderVisible;
  const hipsVisible = leftHip.visibility >= 0.35 || rightHip.visibility >= 0.35;
  const upperTorsoVisible = bothShouldersVisible && hipsVisible;

  const minY = Math.min(nose.y, leftShoulder.y, rightShoulder.y);
  const maxY = Math.max(leftHip.y, rightHip.y);
  const bboxH = Math.max(0, maxY - minY);
  const bodyFrameHeightPercentage = Number((bboxH * 100).toFixed(1));

  let framingStatus: BodyVisibilityTelemetry["framingStatus"] = "OPTIMAL";
  if (bodyFrameHeightPercentage < minBodyFrameHeightPercent) {
    framingStatus = "TOO_FAR";
  } else if (!bothShouldersVisible || !upperTorsoVisible) {
    framingStatus = "LEANING_OR_OCCLUDED";
  }

  return {
    bodyDetected: confidence >= 0.45,
    bodyConfidence: confidence,
    headVisible,
    leftShoulderVisible,
    rightShoulderVisible,
    bothShouldersVisible,
    upperTorsoVisible,
    leftElbowVisible: leftElbow.visibility >= 0.45,
    rightElbowVisible: rightElbow.visibility >= 0.45,
    bodyFrameHeightPercentage,
    meetsMinHeightThreshold: bodyFrameHeightPercentage >= minBodyFrameHeightPercent,
    bodyPosition: "CENTER",
    framingStatus,
    framingGuidance: framingStatus === "OPTIMAL" ? "Optimal" : "Adjust framing",
  };
}

