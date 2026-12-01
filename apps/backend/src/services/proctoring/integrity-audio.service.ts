/**
 * Integrity & Audio Activity Monitoring Service.
 * Evaluates:
 * 1. Camera Obstruction (blackout / blocked / covered lens) via image intensity variance
 * 2. Frozen Frame / Stale Camera Stream detection via cryptographic frame hashes
 * 3. Audio Energy & Voice Activity Detection (VAD) under explicit policy consent
 *
 * Privacy Notice: Raw audio is NOT transcribed, speech content is NOT logged,
 * and speaker identity is NOT inferred.
 */

import crypto from "node:crypto";
import type { AudioActivityTelemetry } from "@verity/shared";

export interface FrameIntegrityStatus {
  isObstructed: boolean;
  isFrozen: boolean;
  averageBrightness: number;
  variance: number;
  consecutiveFrozenCount: number;
  frameHash: string;
}

export interface AudioActivityResult {
  telemetry: AudioActivityTelemetry;
  speechDetected: boolean;
  rmsLevelDb: number;
}

// In-memory tracker for consecutive identical frames per attempt
const attemptFrameState = new Map<string, { lastHash: string; identicalCount: number }>();

/**
 * Analyzes raw RGB image buffer pixels for camera lens obstruction (blank / blackout)
 * and camera feed freezing.
 */
export function checkFrameIntegrity(attemptId: string, imageBuffer: Buffer): FrameIntegrityStatus {
  // Compute MD5 hash of buffer to detect frozen camera feed
  const frameHash = crypto.createHash("md5").update(imageBuffer).digest("hex");

  let state = attemptFrameState.get(attemptId);
  if (!state) {
    state = { lastHash: frameHash, identicalCount: 1 };
    attemptFrameState.set(attemptId, state);
  } else if (state.lastHash === frameHash) {
    state.identicalCount++;
  } else {
    state.lastHash = frameHash;
    state.identicalCount = 1;
  }

  const isFrozen = state.identicalCount >= 6; // 6 consecutive identical frames (~3 seconds at 2 FPS)

  // Sample pixel brightness variance across buffer to detect covered camera lens
  // Sample every 16th byte for fast O(1) performance
  let sum = 0;
  let count = 0;
  const step = 16;
  for (let i = 0; i < imageBuffer.length; i += step) {
    sum += imageBuffer[i]!;
    count++;
  }

  const mean = count > 0 ? sum / count : 128;

  let sumSquares = 0;
  for (let i = 0; i < imageBuffer.length; i += step) {
    const diff = imageBuffer[i]! - mean;
    sumSquares += diff * diff;
  }

  const variance = count > 0 ? sumSquares / count : 100;
  // If brightness is near zero or variance is virtually zero (blank solid cover)
  const isObstructed = (mean < 8 && variance < 4) || (variance < 1.0);

  return {
    isObstructed,
    isFrozen,
    averageBrightness: Math.round(mean),
    variance: Math.round(variance),
    consecutiveFrozenCount: state.identicalCount,
    frameHash,
  };
}

/**
 * Clears frame tracking state when an attempt terminates or completes
 */
export function clearAttemptIntegrityState(attemptId: string) {
  attemptFrameState.delete(attemptId);
}

/**
 * Evaluates audio activity from an audio buffer or RMS level
 */
export function evaluateAudioActivity(
  audioBuffer: Buffer | null,
  policyEnabled = false,
  explicitConsent = false
): AudioActivityResult {
  if (!policyEnabled || !explicitConsent || !audioBuffer || audioBuffer.length === 0) {
    return {
      telemetry: {
        enabled: Boolean(policyEnabled && explicitConsent),
        active: false,
        rmsLevel: -100,
        speechDetected: false,
      },
      speechDetected: false,
      rmsLevelDb: -100,
    };
  }

  // Calculate RMS energy across PCM audio samples (assuming 16-bit LE PCM)
  let sumSquare = 0;
  const sampleCount = Math.floor(audioBuffer.length / 2);
  for (let i = 0; i < audioBuffer.length - 1; i += 2) {
    const sample = audioBuffer.readInt16LE(i) / 32768.0;
    sumSquare += sample * sample;
  }

  const rms = sampleCount > 0 ? Math.sqrt(sumSquare / sampleCount) : 0;
  const rmsDb = rms > 0.00001 ? Math.round(20 * Math.log10(rms)) : -100;

  // Speech threshold: typical conversational speech is -40 dB to -15 dB
  const speechDetected = rmsDb > -38;

  return {
    telemetry: {
      enabled: true,
      active: speechDetected,
      rmsLevel: rmsDb,
      speechDetected,
    },
    speechDetected,
    rmsLevelDb: rmsDb,
  };
}
