/**
 * Real ONNX Neural Pipeline for Live Frame Face Detection (YuNet) and Face Recognition (SFace).
 * Accelerated via Windows DirectML on NVIDIA RTX 3050 Laptop GPU with automatic CPU fallback.
 *
 * Licensing:
 * - YuNet: Apache 2.0 (Commercial OK)
 * - SFace: Apache 2.0 (Commercial OK)
 * - MiniFASNet V2: DISABLED in production (CC BY-NC 4.0 Non-Commercial License)
 */

import fs from "node:fs";
import path from "node:path";
import { createCanvas, loadImage, type Image } from "canvas";
import * as ortModule from "onnxruntime-node";
const ort = (ortModule as any).default || ortModule;

import { discoverHardwareGpuAdapters, type DxgiHardwareDiscoveryResult } from "./gpu-dxgi.service.js";
import type { BoundingBox, DetectedFace, FaceLandmarks } from "./face-detection.service.js";
import type { ActiveSessionRecord } from "./ai-worker-process.js";
import { logger } from "../../utils/logger.js";

export interface OnnxPipelineStatus {
  initialized: boolean;
  activeProvider: "dml" | "cpu";
  gpuAccelerated: boolean;
  gpuDeviceId: number | null;
  adapterName: string;
  gpuDiscovery: DxgiHardwareDiscoveryResult | null;
  sessionRegistry: ActiveSessionRecord[];
}

export interface LiveFrameInferenceResult {
  detectedFaces: DetectedFace[];
  faceCount: number;
  primaryFace: DetectedFace | null;
  embedding: number[] | null;
  similarityScore: number;
  inferenceMs: number;
  provider: "dml" | "cpu";
  adapterName: string;
  gpuDeviceId: number | null;
}

let isPipelineInitialized = false;
let detectorSession: any = null;
let embedderSession: any = null;
let activeProvider: "dml" | "cpu" = "cpu";
let gpuAccelerated = false;
let verifiedGpuDeviceId: number | null = null;
let activeAdapterName = "CPUExecutionProvider (x64 AVX2)";
let gpuDiscoveryResult: DxgiHardwareDiscoveryResult | null = null;
const sessionRegistry: ActiveSessionRecord[] = [];

// Cache for enrolled candidate baseline embeddings: attemptId -> 128-D embedding
const baselineEmbeddingsCache = new Map<string, number[]>();
const sfaceFrameCounters = new Map<string, number>();
const lastSimilarityCache = new Map<string, number>();

/**
 * Concurrency Lock: Serializes access to DirectML inference sessions across all callers and attempts.
 * Prevents concurrent `.run()` invocations on the same D3D12 device session.
 */
export class DirectMlLock {
  private locked = false;
  private queue: Array<() => void> = [];

  async acquire(): Promise<() => void> {
    return new Promise((resolve) => {
      const proceed = () => {
        this.locked = true;
        resolve(() => {
          this.locked = false;
          if (this.queue.length > 0) {
            const next = this.queue.shift()!;
            next();
          }
        });
      };

      if (!this.locked) {
        proceed();
      } else {
        this.queue.push(proceed);
      }
    });
  }

  async runWithLock<T>(fn: () => Promise<T>): Promise<T> {
    const release = await this.acquire();
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

export const directMlLock = new DirectMlLock();

/**
 * Canonical 5-point facial landmark coordinates for SFace (112x112 target canvas).
 * In OpenCV FaceRecognizerSF convention:
 * - Landmark 0: Subject's Right Eye (viewer's left, x ~ 38.29)
 * - Landmark 1: Subject's Left Eye (viewer's right, x ~ 73.53)
 * - Landmark 2: Nose Tip (center, x ~ 56.03)
 * - Landmark 3: Subject's Right Mouth Corner (x ~ 41.55)
 * - Landmark 4: Subject's Left Mouth Corner (x ~ 70.73)
 */
export const CANONICAL_SFACE_POINTS: Array<[number, number]> = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];

export interface AffineTransformMatrix {
  a: number;
  b: number;
  c: number;
  d: number;
  tx: number;
  ty: number;
}

/**
 * Solves for the 2D similarity transform (rotation, isotropic scale, translation)
 * mapping source facial landmarks to canonical target landmarks using Umeyama's formulation.
 */
export function getSimilarityTransform(
  src: Array<[number, number]>,
  dst: Array<[number, number]> = CANONICAL_SFACE_POINTS
): AffineTransformMatrix | null {
  if (!src || src.length < 5 || !dst || dst.length < 5) return null;
  let meanSrcX = 0, meanSrcY = 0, meanDstX = 0, meanDstY = 0;
  for (let i = 0; i < 5; i++) {
    meanSrcX += src[i]![0];
    meanSrcY += src[i]![1];
    meanDstX += dst[i]![0];
    meanDstY += dst[i]![1];
  }
  meanSrcX /= 5; meanSrcY /= 5;
  meanDstX /= 5; meanDstY /= 5;

  let varSrc = 0, sxx = 0, sxy = 0, syx = 0, syy = 0;
  for (let i = 0; i < 5; i++) {
    const x = src[i]![0] - meanSrcX;
    const y = src[i]![1] - meanSrcY;
    const u = dst[i]![0] - meanDstX;
    const v = dst[i]![1] - meanDstY;
    varSrc += x * x + y * y;
    sxx += x * u;
    sxy += x * v;
    syx += y * u;
    syy += y * v;
  }
  varSrc /= 5; sxx /= 5; sxy /= 5; syx /= 5; syy /= 5;

  const A = sxx + syy;
  const B = sxy - syx;
  const normAB = Math.hypot(A, B);
  if (normAB === 0 || varSrc === 0) return null;

  const cosTheta = A / normAB;
  const sinTheta = B / normAB;
  const scale = normAB / varSrc;

  const a = scale * cosTheta;
  const b = scale * sinTheta;
  const c = -scale * sinTheta;
  const d = scale * cosTheta;
  const tx = meanDstX - (a * meanSrcX + c * meanSrcY);
  const ty = meanDstY - (b * meanSrcX + d * meanSrcY);

  return { a, b, c, d, tx, ty };
}

export interface LetterboxInfo {
  scale: number;
  padX: number;
  padY: number;
  origWidth: number;
  origHeight: number;
}

/**
 * Prepares input image for YuNet with aspect-ratio preservation (letterboxing).
 * Prevents face elongation/stretching when camera frame aspect ratio (e.g. 16:9)
 * differs from the model's 640x640 square input tensor.
 */
const YUNET_PLANE = 640 * 640;
let yunetCanvas: any = null;
let yunetCtx: any = null;
const yunetBgrBuffer = new Float32Array(3 * YUNET_PLANE);

export function prepareYuNetLetterbox(img: any): {
  tensor: any;
  letterbox: LetterboxInfo;
  canvas: any;
} {
  const origWidth = img.width || 640;
  const origHeight = img.height || 480;

  const scale = Math.min(640 / origWidth, 640 / origHeight);
  const scaledW = Math.round(origWidth * scale);
  const scaledH = Math.round(origHeight * scale);
  const padX = Math.round((640 - scaledW) / 2);
  const padY = Math.round((640 - scaledH) / 2);

  if (!yunetCanvas) {
    yunetCanvas = createCanvas(640, 640);
    yunetCtx = yunetCanvas.getContext("2d");
  }
  const ctx = yunetCtx;
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, 640, 640);
  ctx.drawImage(img, padX, padY, scaledW, scaledH);

  const imgData = ctx.getImageData(0, 0, 640, 640).data;
  for (let i = 0; i < YUNET_PLANE; i++) {
    yunetBgrBuffer[i] = imgData[i * 4 + 2] ?? 0; // B
    yunetBgrBuffer[YUNET_PLANE + i] = imgData[i * 4 + 1] ?? 0; // G
    yunetBgrBuffer[2 * YUNET_PLANE + i] = imgData[i * 4] ?? 0; // R
  }

  const tensor = new ort.Tensor("float32", yunetBgrBuffer, [1, 3, 640, 640]);
  return {
    tensor,
    letterbox: { scale, padX, padY, origWidth, origHeight },
    canvas: yunetCanvas,
  };
}

export function getPipelineStatus(): OnnxPipelineStatus {
  return {
    initialized: isPipelineInitialized,
    activeProvider,
    gpuAccelerated,
    gpuDeviceId: verifiedGpuDeviceId,
    adapterName: activeAdapterName,
    gpuDiscovery: gpuDiscoveryResult,
    sessionRegistry: [...sessionRegistry],
  };
}

/**
 * Initializes YuNet and SFace ONNX inference sessions with DirectML GPU or CPU fallback.
 */
export async function initializeOnnxPipeline(forceCpuFallback: boolean = false): Promise<OnnxPipelineStatus> {
  if (isPipelineInitialized && !forceCpuFallback && detectorSession && embedderSession) {
    return getPipelineStatus();
  }

  sessionRegistry.length = 0;

  // 1. Enumerate DXGI Adapters to locate NVIDIA GPU (Vendor ID 0x10DE)
  gpuDiscoveryResult = discoverHardwareGpuAdapters();
  const isNvidiaVerified = gpuDiscoveryResult.status === "VERIFIED" && gpuDiscoveryResult.nvidiaDirectMlDeviceId !== null;

  const allowGpu = !forceCpuFallback && isNvidiaVerified;
  const targetDeviceId = allowGpu ? gpuDiscoveryResult.nvidiaDirectMlDeviceId! : 0;
  const targetAdapterName = allowGpu
    ? (gpuDiscoveryResult.nvidiaAdapterName || "NVIDIA DirectML Adapter")
    : "CPUExecutionProvider (x64 AVX2)";

  // Record MiniFASNet disabled state due to CC BY-NC 4.0 license
  sessionRegistry.push({
    modelName: "MiniFASNet Liveness Detector",
    modelFilename: "minifasnet_v2.onnx",
    executionProvider: "cpu",
    deviceId: null,
    adapterName: "Disabled: Non-Commercial License (CC BY-NC 4.0)",
    initializationResult: "FAILED",
    cpuFallbackStatus: "NONE",
  });

  const models = [
    {
      name: "YuNet Face Detector",
      file: "storage/models/face_detection_yunet.onnx",
      testInput: { input: new ort.Tensor("float32", new Float32Array(1 * 3 * 640 * 640), [1, 3, 640, 640]) },
      ref: (s: any) => { detectorSession = s; },
    },
    {
      name: "SFace Face Embedder",
      file: "storage/models/face_recognition_sface.onnx",
      testInput: { data: new ort.Tensor("float32", new Float32Array(1 * 3 * 112 * 112), [1, 3, 112, 112]) },
      ref: (s: any) => { embedderSession = s; },
    },
  ];

  let anyGpuActive = false;

  await Promise.all(models.map(async (model) => {
    let fullPath = path.resolve(process.cwd(), model.file);
    if (!fs.existsSync(fullPath) && fs.existsSync(path.resolve(process.cwd(), "../../", model.file))) {
      fullPath = path.resolve(process.cwd(), "../../", model.file);
    }
    if (!fs.existsSync(fullPath)) {
      logger.error({ file: model.file }, `Model file not found on disk`);
      return;
    }

    if (allowGpu) {
      try {
        const session = await ort.InferenceSession.create(fullPath, {
          executionProviders: [{ name: "dml", deviceId: targetDeviceId }, "cpu"],
        });
        const t0 = performance.now();
        await session.run(model.testInput);
        const warmupMs = performance.now() - t0;

        model.ref(session);
        anyGpuActive = true;

        sessionRegistry.push({
          modelName: model.name,
          modelFilename: path.basename(model.file),
          executionProvider: "dml",
          deviceId: targetDeviceId,
          adapterName: targetAdapterName,
          initializationResult: "SUCCESS",
          cpuFallbackStatus: "NONE",
          warmupLatencyMs: Number(warmupMs.toFixed(2)),
        });
      } catch (dmlErr: any) {
        logger.warn({ model: model.name, err: dmlErr.message }, "DirectML session creation failed. Falling back to CPU");
        try {
          const cpuSession = await ort.InferenceSession.create(fullPath, { executionProviders: ["cpu"] });
          const t0 = performance.now();
          await cpuSession.run(model.testInput);
          const warmupMs = performance.now() - t0;

          model.ref(cpuSession);

          sessionRegistry.push({
            modelName: model.name,
            modelFilename: path.basename(model.file),
            executionProvider: "cpu",
            deviceId: null,
            adapterName: "CPUExecutionProvider (x64 AVX2)",
            initializationResult: "FALLBACK_CPU",
            cpuFallbackStatus: "ACTIVE",
            warmupLatencyMs: Number(warmupMs.toFixed(2)),
          });
        } catch (cpuErr: any) {
          logger.error({ model: model.name, err: cpuErr.message }, "CPU fallback also failed");
        }
      }
    } else {
      try {
        const cpuSession = await ort.InferenceSession.create(fullPath, { executionProviders: ["cpu"] });
        const t0 = performance.now();
        await cpuSession.run(model.testInput);
        const warmupMs = performance.now() - t0;

        model.ref(cpuSession);

        sessionRegistry.push({
          modelName: model.name,
          modelFilename: path.basename(model.file),
          executionProvider: "cpu",
          deviceId: null,
          adapterName: "CPUExecutionProvider (x64 AVX2)",
          initializationResult: forceCpuFallback ? "SUCCESS" : "FALLBACK_CPU",
          cpuFallbackStatus: "ACTIVE",
          warmupLatencyMs: Number(warmupMs.toFixed(2)),
        });
      } catch (err: any) {
        logger.error({ model: model.name, err: err.message }, "CPU session initialization failed");
      }
    }
  }));

  if (anyGpuActive) {
    activeProvider = "dml";
    gpuAccelerated = true;
    verifiedGpuDeviceId = targetDeviceId;
    activeAdapterName = targetAdapterName;
  } else {
    activeProvider = "cpu";
    gpuAccelerated = false;
    verifiedGpuDeviceId = null;
    activeAdapterName = forceCpuFallback
      ? "CPUExecutionProvider (x64 AVX2)"
      : "CPUExecutionProvider (Fallback - NVIDIA Unverified)";
  }

  isPipelineInitialized = Boolean(detectorSession && embedderSession);
  return getPipelineStatus();
}

/**
 * Decodes YuNet FPN outputs across strides 8, 16, 32 with non-maximum suppression (NMS).
 * If letterbox info is provided, un-pads and scales coordinates back to the original image space.
 */
export function decodeYuNetOutputs(
  out: Record<string, any>,
  width = 640,
  height = 640,
  confThreshold = 0.50,
  nmsThreshold = 0.4,
  letterbox?: LetterboxInfo
): DetectedFace[] {
  const strides = [8, 16, 32];
  const candidates: DetectedFace[] = [];

  const scale = letterbox?.scale ?? 1.0;
  const padX = letterbox?.padX ?? 0;
  const padY = letterbox?.padY ?? 0;
  const origW = letterbox?.origWidth ?? width;
  const origH = letterbox?.origHeight ?? height;

  for (const s of strides) {
    const clsTensor = out[`cls_${s}`];
    const objTensor = out[`obj_${s}`];
    const bboxTensor = out[`bbox_${s}`];
    const kpsTensor = out[`kps_${s}`];

    if (!clsTensor || !objTensor || !bboxTensor || !kpsTensor) continue;

    const cls = clsTensor.data as Float32Array;
    const obj = objTensor.data as Float32Array;
    const bbox = bboxTensor.data as Float32Array;
    const kps = kpsTensor.data as Float32Array;

    const cols = Math.floor(width / s);
    const rows = Math.floor(height / s);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const idx = r * cols + c;
        const clsVal = cls[idx] ?? 0;
        const objVal = obj[idx] ?? 0;
        const score = Math.sqrt(Math.max(0, clsVal * objVal));

        if (score >= confThreshold) {
          const cxPadded = (c + (bbox[idx * 4 + 0] ?? 0)) * s;
          const cyPadded = (r + (bbox[idx * 4 + 1] ?? 0)) * s;
          const wPadded = Math.exp(bbox[idx * 4 + 2] ?? 0) * s;
          const hPadded = Math.exp(bbox[idx * 4 + 3] ?? 0) * s;

          // Map back from 640x640 padded tensor space to original camera image space
          const cx = (cxPadded - padX) / scale;
          const cy = (cyPadded - padY) / scale;
          const w = wPadded / scale;
          const h = hPadded / scale;

          const x = Math.max(0, Math.min(origW, cx - w / 2));
          const y = Math.max(0, Math.min(origH, cy - h / 2));
          const actualW = Math.min(origW - x, w);
          const actualH = Math.min(origH - y, h);

          const lms: FaceLandmarks = {
            rightEye: [
              ((c + (kps[idx * 10 + 0] ?? 0)) * s - padX) / scale,
              ((r + (kps[idx * 10 + 1] ?? 0)) * s - padY) / scale,
            ],
            leftEye: [
              ((c + (kps[idx * 10 + 2] ?? 0)) * s - padX) / scale,
              ((r + (kps[idx * 10 + 3] ?? 0)) * s - padY) / scale,
            ],
            noseTip: [
              ((c + (kps[idx * 10 + 4] ?? 0)) * s - padX) / scale,
              ((r + (kps[idx * 10 + 5] ?? 0)) * s - padY) / scale,
            ],
            mouthRight: [
              ((c + (kps[idx * 10 + 6] ?? 0)) * s - padX) / scale,
              ((r + (kps[idx * 10 + 7] ?? 0)) * s - padY) / scale,
            ],
            mouthLeft: [
              ((c + (kps[idx * 10 + 8] ?? 0)) * s - padX) / scale,
              ((r + (kps[idx * 10 + 9] ?? 0)) * s - padY) / scale,
            ],
          };

          candidates.push({
            bbox: {
              x: Math.round(x),
              y: Math.round(y),
              width: Math.round(actualW),
              height: Math.round(actualH),
            },
            confidence: Number(score.toFixed(4)),
            landmarks: lms,
          });
        }
      }
    }
  }

  // Non-Maximum Suppression (NMS)
  candidates.sort((a, b) => b.confidence - a.confidence);
  const picked: DetectedFace[] = [];

  for (const item of candidates) {
    let keep = true;
    for (const p of picked) {
      const xx1 = Math.max(item.bbox.x, p.bbox.x);
      const yy1 = Math.max(item.bbox.y, p.bbox.y);
      const xx2 = Math.min(item.bbox.x + item.bbox.width, p.bbox.x + p.bbox.width);
      const yy2 = Math.min(item.bbox.y + item.bbox.height, p.bbox.y + p.bbox.height);

      const interW = Math.max(0, xx2 - xx1);
      const interH = Math.max(0, yy2 - yy1);
      const inter = interW * interH;
      const union = item.bbox.width * item.bbox.height + p.bbox.width * p.bbox.height - inter;

      if (union > 0 && inter / union > nmsThreshold) {
        keep = false;
        break;
      }
    }
    if (keep) {
      picked.push(item);
    }
  }

  return picked;
}

/**
 * Extracts 128-D normalized facial embedding vector using SFace on an aligned 112x112 face canvas.
 * Implements 5-point similarity transformation (Umeyama alignment) using canonical SFace coordinates.
 * Falls back to padded rectangular crop only if landmarks are degenerate or unavailable.
 * Serialized under DirectMlLock to prevent concurrent execution collisions.
 */
export async function extractSFaceEmbedding(
  sourceImageOrCanvas: any,
  landmarks?: FaceLandmarks | null,
  faceBbox?: BoundingBox | null
): Promise<number[] | null> {
  if (!embedderSession) return null;

  const faceCanvas = createCanvas(112, 112);
  const faceCtx = faceCanvas.getContext("2d");
  faceCtx.imageSmoothingEnabled = true;

  let isAligned = false;
  if (
    landmarks &&
    landmarks.rightEye &&
    landmarks.leftEye &&
    landmarks.noseTip &&
    landmarks.mouthRight &&
    landmarks.mouthLeft
  ) {
    const srcPoints: Array<[number, number]> = [
      landmarks.rightEye,
      landmarks.leftEye,
      landmarks.noseTip,
      landmarks.mouthRight,
      landmarks.mouthLeft,
    ];
    const tf = getSimilarityTransform(srcPoints, CANONICAL_SFACE_POINTS);
    if (tf) {
      (faceCtx as any).setTransform(tf.a, tf.b, tf.c, tf.d, tf.tx, tf.ty);
      faceCtx.drawImage(sourceImageOrCanvas, 0, 0);
      isAligned = true;
    }
  }

  if (!isAligned && faceBbox) {
    // Add margin around face box as graceful fallback
    const marginX = faceBbox.width * 0.15;
    const marginY = faceBbox.height * 0.15;
    const cropX = Math.max(0, faceBbox.x - marginX);
    const cropY = Math.max(0, faceBbox.y - marginY);
    const cropW = Math.min(sourceImageOrCanvas.width - cropX, faceBbox.width + marginX * 2);
    const cropH = Math.min(sourceImageOrCanvas.height - cropY, faceBbox.height + marginY * 2);

    faceCtx.resetTransform();
    faceCtx.drawImage(sourceImageOrCanvas, cropX, cropY, cropW, cropH, 0, 0, 112, 112);
  }

  const imgData = faceCtx.getImageData(0, 0, 112, 112).data;
  const bgr = new Float32Array(3 * 112 * 112);
  const plane = 112 * 112;
  for (let i = 0; i < plane; i++) {
    bgr[i] = imgData[i * 4 + 2] ?? 0; // B
    bgr[plane + i] = imgData[i * 4 + 1] ?? 0; // G
    bgr[2 * plane + i] = imgData[i * 4] ?? 0; // R
  }

  const tensor = new ort.Tensor("float32", bgr, [1, 3, 112, 112]);

  // Execute forward pass under DirectML concurrency lock
  const out = await directMlLock.runWithLock(async () => {
    return await embedderSession.run({ data: tensor });
  });

  const raw = out.fc1.data as Float32Array;

  // L2 unit normalization
  let sumSq = 0;
  for (let i = 0; i < raw.length; i++) {
    sumSq += raw[i]! * raw[i]!;
  }
  const norm = Math.sqrt(sumSq) || 1;
  const normEmb: number[] = new Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    normEmb[i] = raw[i]! / norm;
  }
  return normEmb;
}

/**
 * Computes cosine similarity between two 128-D normalized embedding vectors.
 */
export function computeCosineSimilarity(a: number[], b: number[]): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }
  const denom = Math.sqrt(normA * normB);
  if (denom === 0) return 0;
  return Number((dot / denom).toFixed(4));
}

/**
 * Sets or caches the enrolled baseline embedding for an attempt.
 */
export function setCandidateBaselineEmbedding(attemptId: string, embedding: number[]) {
  baselineEmbeddingsCache.set(attemptId, embedding);
}

/**
 * Gets the candidate's enrolled baseline embedding from cache.
 */
export function getCandidateBaselineEmbedding(attemptId: string): number[] | null {
  return baselineEmbeddingsCache.get(attemptId) ?? null;
}

/**
 * Clears baseline cache for an attempt.
 */
export function clearCandidateBaseline(attemptId: string) {
  baselineEmbeddingsCache.delete(attemptId);
}

/**
 * Computes face embedding from an enrolled baseline photo buffer.
 */
export async function computeBaselineFromImageBuffer(buffer: Buffer): Promise<number[] | null> {
  if (!isPipelineInitialized) {
    await initializeOnnxPipeline();
  }
  try {
    const img = await loadImage(buffer);
    const { tensor, letterbox } = prepareYuNetLetterbox(img);

    const out = await directMlLock.runWithLock(async () => {
      return await detectorSession.run({ input: tensor });
    });

    const faces = decodeYuNetOutputs(out, 640, 640, 0.45, 0.4, letterbox);

    if (faces.length === 0) {
      // Fallback: center crop for baseline if low contrast
      const fallbackBbox: BoundingBox = {
        x: Math.round((img.width || 640) * 0.25),
        y: Math.round((img.height || 480) * 0.2),
        width: Math.round((img.width || 640) * 0.5),
        height: Math.round((img.height || 480) * 0.5),
      };
      return await extractSFaceEmbedding(img, null, fallbackBbox);
    }

    const primaryFace = faces[0]!;
    return await extractSFaceEmbedding(img, primaryFace.landmarks, primaryFace.bbox);
  } catch (err: any) {
    logger.error({ err: err.message }, "Failed to compute baseline embedding from image buffer");
    return null;
  }
}

/**
 * Core Live Frame Inference Pipeline:
 * Ingests a real JPEG/PNG buffer, decodes it with canvas, runs YuNet with aspect-ratio letterboxing on DirectML GPU,
 * runs SFace 5-point similarity transformation alignment, and measures cosine similarity against baseline.
 * Serialized under DirectMlLock for robust concurrent execution across attempts.
 */
export async function processLiveCandidateFrame(
  attemptId: string,
  frameBufferOrImage: Buffer | Image,
  knownBaseline?: number[] | null
): Promise<LiveFrameInferenceResult> {
  if (!isPipelineInitialized) {
    await initializeOnnxPipeline();
  }

  const tStart = performance.now();

  // 1. Decode raw image buffer only if not pre-decoded
  const img = Buffer.isBuffer(frameBufferOrImage) ? await loadImage(frameBufferOrImage) : frameBufferOrImage;

  // 2. Prepare aspect-ratio preserving BGR Float32 Tensor for YuNet
  const { tensor, letterbox } = prepareYuNetLetterbox(img);

  // 3. YuNet Forward Pass under DirectML lock (NVIDIA RTX 3050 or CPU fallback)
  const yunetOutputs = await directMlLock.runWithLock(async () => {
    return await detectorSession.run({ input: tensor });
  });

  // 4. Decode detections with coordinate re-mapping and apply NMS
  const detectedFaces = decodeYuNetOutputs(yunetOutputs, 640, 640, 0.50, 0.4, letterbox);
  const faceCount = detectedFaces.length;
  const primaryFace = detectedFaces[0] ?? null;

  let embedding: number[] | null = null;
  let similarityScore = 0.0;
  const sfaceCounter = (sfaceFrameCounters.get(attemptId) || 0) + 1;
  sfaceFrameCounters.set(attemptId, sfaceCounter);

  // 5. Run SFace embedding on every 4th frame (or first frame) to keep DirectML latency ultra-low
  const cachedSim = lastSimilarityCache.get(attemptId);
  if (primaryFace && (sfaceCounter % 4 === 1 || cachedSim === undefined)) {
    embedding = await extractSFaceEmbedding(img, primaryFace.landmarks, primaryFace.bbox);

    let baseline = knownBaseline ?? getCandidateBaselineEmbedding(attemptId);
    if (!baseline && embedding) {
      setCandidateBaselineEmbedding(attemptId, embedding);
      baseline = embedding;
    }

    if (baseline && embedding) {
      similarityScore = computeCosineSimilarity(embedding, baseline);
      lastSimilarityCache.set(attemptId, similarityScore);
    }
  } else if (primaryFace && cachedSim !== undefined) {
    similarityScore = cachedSim;
  }

  const inferenceMs = Number((performance.now() - tStart).toFixed(2));

  return {
    detectedFaces,
    faceCount,
    primaryFace,
    embedding,
    similarityScore,
    inferenceMs,
    provider: activeProvider,
    adapterName: activeAdapterName,
    gpuDeviceId: verifiedGpuDeviceId,
  };
}
