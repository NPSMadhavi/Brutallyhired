export type SessionStateLabel =
  | "CREATED"
  | "READY"
  | "IDLE"
  | "INITIALIZING"
  | "CALIBRATING"
  | "ACTIVE"
  | "PAUSED"
  | "TERMINATED"
  | "COMPLETED";

export type ProctoringRole = "candidate" | "examiner";

export type CapabilityStatus =
  | "ACTIVE"
  | "INACTIVE"
  | "UNKNOWN"
  | "UNSUPPORTED"
  | "NOT_INSTALLED"
  | "ERROR";

export interface ObjectDetectionPolicy {
  prohibitedClasses: string[];
  permittedClasses: string[];
  classConfidenceThresholds: Record<string, number>;
  defaultConfidenceThreshold: number;
  confirmationFramesRequired: number;
  confirmationWindowMs: number;
  resolutionGraceMs: number;
  iouTrackingThreshold: number;
}

export const DEFAULT_OBJECT_DETECTION_POLICY: ObjectDetectionPolicy = {
  prohibitedClasses: ["cell phone", "laptop", "remote"],
  permittedClasses: [
    "bottle",
    "cup",
    "wine glass",
    "bowl",
    "chair",
    "couch",
    "potted plant",
    "dining table",
    "keyboard",
    "mouse",
    "tv",
    "clock",
    "vase",
    "backpack",
    "handbag",
    "tie",
    "scissors",
    "toothbrush",
  ],
  classConfidenceThresholds: {
    "cell phone": 0.30,
    person: 0.32,
    laptop: 0.45,
    remote: 0.48,
    book: 0.45,
  },
  defaultConfidenceThreshold: 0.40,
  confirmationFramesRequired: 2,
  confirmationWindowMs: 2200,
  resolutionGraceMs: 2500,
  iouTrackingThreshold: 0.25,
};

export interface ProctoringPolicy {
  requireWebcam: boolean;
  requireMic: boolean;
  requireScreen: boolean;
  allowCopyPaste: boolean;
  allowedDisplayCount: number;
  bodyVisibilityThresholdPct: number;
  maxGazeDeviationSeconds: number;
  maxHeadTurnSeconds: number;
  enableAiInference: boolean;
  targetFrameRateFps: number;
  sameBrowserTestMode?: boolean;
  objectPolicy?: ObjectDetectionPolicy;
  headPoseDeviationThresholdDeg?: number;
  gazeDwellThresholdMs?: number;
  headPoseDwellThresholdMs?: number;
  enableHardwareMonitoring?: boolean;
}

export const DEFAULT_PROCTORING_POLICY: ProctoringPolicy = {
  requireWebcam: true,
  requireMic: true,
  requireScreen: true,
  allowCopyPaste: false,
  allowedDisplayCount: 1,
  bodyVisibilityThresholdPct: 25,
  maxGazeDeviationSeconds: 3,
  maxHeadTurnSeconds: 3,
  enableAiInference: true,
  targetFrameRateFps: 3,
  sameBrowserTestMode: false,
  objectPolicy: DEFAULT_OBJECT_DETECTION_POLICY,
  headPoseDeviationThresholdDeg: 22,
  gazeDwellThresholdMs: 2500,
  headPoseDwellThresholdMs: 2500,
  enableHardwareMonitoring: true,
};

export interface CalibrationSampleResult {
  accepted: boolean;
  target: "CENTER" | "TOP" | "RIGHT" | "BOTTOM" | "LEFT";
  faceCount: number;
  brightness: number;
  yaw: number | null;
  pitch: number | null;
  roll: number | null;
  hRatio: number | null;
  vRatio: number | null;
  reason?: string;
}

export interface CalibrationSummary {
  quality: "GOOD" | "FAIR" | "FAILED" | "UNVERIFIED";
  hOffset: number;
  vOffset: number;
  neutralYaw: number;
  neutralPitch: number;
  neutralRoll: number;
  lightingBrightness: number;
  sampleCount: number;
  reason?: string;
  calibratedAt: string;
}

export interface GazeTelemetryData {
  direction: "CENTER" | "LEFT" | "RIGHT" | "UP" | "DOWN" | "OFF_SCREEN_OR_UNCERTAIN" | "UNKNOWN";
  confidence: number;
  isDeviated: boolean;
  horizontalRatio?: number;
  verticalRatio?: number;
  sustainedDurationMs?: number;
  hOffset?: number;
  vOffset?: number;
  status?: CapabilityStatus;
  trackingMode?: "IRIS_AND_HEAD_POSE" | "HEAD_POSE_ONLY" | "UNAVAILABLE";
  updatedAt?: string;
}

export interface HeadPoseTelemetryData {
  yaw: number | null;
  pitch: number | null;
  roll: number | null;
  status: "NORMAL" | "LEFT" | "RIGHT" | "UP" | "DOWN" | "TURNED_AWAY" | "LOOKING_DOWN" | "LOOKING_UP" | "UNKNOWN";
  deviationDeg: number | null;
  isDeviated: boolean;
  sustainedDurationMs?: number;
  availability?: CapabilityStatus;
  updatedAt?: string;
}

export interface DetectedObjectData {
  trackId?: string;
  label: string;
  confidence: number;
  box: [number, number, number, number];
  isProhibited: boolean;
  isPermitted?: boolean;
  consecutiveFrames?: number;
  confirmed?: boolean;
}

export interface ObjectTrackData {
  trackId: string;
  label: string;
  cocoClassId: number;
  confidence: number;
  bbox: [number, number, number, number];
  isProhibited: boolean;
  firstSeenAt: number;
  lastSeenAt: number;
  consecutiveFrames: number;
  confirmed: boolean;
}

export interface PersonTrackData {
  trackId: string;
  bbox: [number, number, number, number];
  confidence: number;
  isPrimaryCandidate: boolean;
  faceMatched: boolean;
  firstSeenAt: number;
  lastSeenAt: number;
  consecutiveFrames: number;
}

export interface SecondaryPersonTelemetry {
  personCount: number;
  faceCount: number;
  additionalPersonDetected: boolean;
  confirmed: boolean;
  primaryPersonTrackId: string | null;
  tracks: PersonTrackData[];
  sustainedDurationMs: number;
}

export interface BodyVisibilityData {
  framingStatus: "PROPER_FRAMING" | "TOO_CLOSE" | "TOO_FAR" | "OFF_CENTER" | "OUT_OF_FRAME" | "UNKNOWN";
  heightRatio: number;
  minRequiredRatio: number;
  isCompliant: boolean;
}

export interface FrameIntegrityData {
  status: "NORMAL" | "FROZEN" | "BLACKOUT" | "OCCLUDED";
  brightness: number;
  isSuspicious: boolean;
}

export interface AudioActivityData {
  rms: number;
  peak: number;
  isSpeaking: boolean;
}

export interface ModelTelemetryData {
  modelName: string;
  loaded: boolean;
  active: boolean;
  status: CapabilityStatus;
  latencyMs: number;
  lastInferenceAt: string | null;
  outputSummary: string;
  error: string | null;
}

export interface RiskContribution {
  incidentId: string;
  incidentType: string;
  severity: AlertSeverity;
  weight: number;
  confidence: number;
  contribution: number;
  reason: string;
}

export interface RiskHistoryPoint {
  timestamp: string;
  score: number;
  level: "LOW" | "ELEVATED" | "HIGH" | "CRITICAL";
  delta: number;
  reason: string;
}

export interface RiskScoreData {
  score: number;
  level: "LOW" | "ELEVATED" | "HIGH" | "CRITICAL";
  contributingFactors: string[];
  contributingIncidents?: RiskContribution[];
  history?: RiskHistoryPoint[];
  lastCalculatedAt?: string;
  explanation?: string;
}

export interface ModelSchedulerMetrics {
  capturedFrames: number;
  ingestedFrames: number;
  processedFrames: number;
  droppedFrames: number;
  queueDepth: number;
  maxQueueDepth: number;
  avgInferenceMs: number;
  endToEndAlertLatencyMs: number;
  perModelLatencyMs: Record<string, number>;
  activeProvider: "dml" | "cpu";
  gpuAccelerated: boolean;
  adapterName?: string;
}

export interface BrowserCapabilityTelemetry {
  tabVisible: boolean;
  windowFocused: boolean;
  fullscreenActive: boolean;
  screenShareActive: boolean;
  screenTrackLabel?: string;
  displaySurface?: string;
  extendedDisplaysDetected?: boolean | "UNKNOWN";
  tabSwitchCount: number;
  focusLossCount: number;
  lastEventAt?: string;
  limitationsNote: string;
}

export type WindowsPolicyEnforcementState =
  | "NOT_INSTALLED"
  | "NOT_CONFIGURED"
  | "NOT_ENFORCED"
  | "ENFORCED"
  | "FAILED"
  | "UNKNOWN"
  | "NOT_SUPPORTED";

export interface WindowsPolicyCapability {
  windowsEdition: string;
  windowsBuild: string;
  isElevatedAdmin: boolean;
  assignedAccessSupported: boolean;
  appLockerSupported: boolean;
  wdacSupported: boolean;
  enforcementState: WindowsPolicyEnforcementState;
  restrictedAppsDetected: string[];
  note: string;
}

export interface ClientTrustStatus {
  mode: "BROWSER_ONLY" | "NATIVE_WINDOWS_CLIENT";
  clientId?: string;
  clientVersion?: string;
  appBlockingStatus: WindowsPolicyEnforcementState;
  codeSignatureStatus: "VALID_TRUSTED" | "DEV_UNSIGNED" | "INVALID_SIGNATURE" | "NOT_INSTALLED";
  codeSignatureVerified: boolean | "NOT_INSTALLED";
  publisher?: string;
  binarySha256?: string;
  integrityCheck: CapabilityStatus;
  policyAllowlistApplied: boolean;
  lastHeartbeatAt?: string | null;
  windowsCapabilities?: WindowsPolicyCapability;
  note: string;
}

export type HardwareDeviceCategory =
  | "USB"
  | "DISPLAY"
  | "ETHERNET"
  | "HIGH_SPEED_BUS"
  | "REMOVABLE_STORAGE"
  | "POWER";

export interface HardwareDeviceItem {
  id: string;
  category: HardwareDeviceCategory;
  name: string;
  vidPid?: string;
  location?: string;
  connectedAtStartup: boolean;
  connected: boolean;
  timestamp: string;
}

export interface HardwareEventRecord {
  id: string;
  sessionId: string;
  category: HardwareDeviceCategory;
  action: "CONNECTED" | "DISCONNECTED" | "STATUS_UNKNOWN";
  deviceId: string;
  deviceName: string;
  vidPid?: string;
  connectedAtStartup: boolean;
  timestamp: string;
}

export interface HardwareMonitoringSnapshot {
  status: CapabilityStatus;
  consentGranted: boolean;
  platform: string;
  companionConnected: boolean;
  lastHeartbeatAt: string | null;
  error?: string;
  sensorStatus: Record<HardwareDeviceCategory, CapabilityStatus>;
  startupInventory: HardwareDeviceItem[];
  liveDevices: HardwareDeviceItem[];
  recentEvents: HardwareEventRecord[];
  limitationNotice: string;
}

export interface ProctoringTelemetryPayload {
  sessionId: string;
  timestamp: string;
  frameId: number;
  gaze?: GazeTelemetryData;
  headPose?: HeadPoseTelemetryData;
  faceCount: number;
  faceBoxes?: Array<{ x: number; y: number; width: number; height: number; confidence: number }>;
  calibration?: CalibrationSummary;
  identityScore: number;
  identityStatus?: string;
  objects?: DetectedObjectData[];
  secondaryPerson?: SecondaryPersonTelemetry;
  bodyVisibility?: BodyVisibilityData;
  integrity?: FrameIntegrityData;
  audio?: AudioActivityData;
  riskScore: RiskScoreData;
  models: Record<string, ModelTelemetryData>;
  schedulerStats?: {
    queueDepth: number;
    droppedFrames: number;
    totalIngestedFrames: number;
    totalProcessedFrames: number;
    avgInferenceMs: number;
    endToEndAlertLatencyMs?: number;
    perModelLatencyMs?: Record<string, number>;
    activeProvider: "dml" | "cpu";
    gpuAccelerated: boolean;
    adapterName?: string;
  };
  browserCapabilities?: BrowserCapabilityTelemetry;
  hardwareMonitoring?: HardwareMonitoringSnapshot;
  clientTrust?: ClientTrustStatus;
}

export type ProctoringAlertType =
  | "FACE_ABSENCE"
  | "MULTI_FACE"
  | "SECONDARY_PERSON_DETECTED"
  | "GAZE_DEVIATION"
  | "HEAD_POSE_DEVIATION"
  | "SUSPICIOUS_OBJECT"
  | "PHONE_DETECTED"
  | "BODY_POSITION_VIOLATION"
  | "CAMERA_OBSTRUCTION"
  | "AUDIO_RMS_ANOMALY"
  | "IDENTITY_MISMATCH"
  | "TAB_SWITCH"
  | "WINDOW_BLUR"
  | "SCREEN_SHARE_STOPPED"
  | "HARDWARE_DEVICE_CONNECTED"
  | "HARDWARE_DEVICE_DISCONNECTED";

export type AlertSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type IncidentLifecycleState = "DETECTED" | "ONGOING" | "RESOLVED";

export interface ProctoringAlertRecord {
  id: string;
  incidentKey?: string;
  sessionId: string;
  type: ProctoringAlertType | string;
  severity: AlertSeverity;
  state: IncidentLifecycleState;
  occurrenceCount: number;
  firstDetectedAt: string;
  lastUpdatedAt: string;
  resolvedAt?: string | null;
  durationMs: number;
  confidence: number;
  message: string;
  timestamp: string;
  evidence: Record<string, unknown>;
}

export interface ProctoringEventRecord {
  id: string;
  sessionId: string;
  type: string;
  at: string;
  detail: Record<string, unknown>;
}

export interface LabSessionRecord {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  sessionState: SessionStateLabel;
  candidateName: string;
  examinerName: string;
  policy: ProctoringPolicy;
  startedAt?: string;
  pausedAt?: string;
  totalPausedMs: number;
  terminatedAt?: string;
  terminationReason?: string;
  candidateJoinedAt?: string;
  examinerJoinedAt?: string;
  candidateToken?: string;
  examinerToken?: string;
  livekitRoomName: string;
  calibration?: {
    hOffset: number;
    vOffset: number;
    neutralYaw?: number;
    neutralPitch?: number;
    neutralRoll?: number;
    quality?: "GOOD" | "FAIR" | "FAILED" | "UNVERIFIED";
    calibratedAt?: string;
  };
  baselineCaptured: boolean;
  baselineBodyPose?: {
    heightRatio: number;
    framingStatus: string;
    capturedAt: string;
  };
  hardwareConsentGranted?: boolean;
  systemReadiness?: {
    camera: boolean;
    microphone: boolean;
    screen: boolean;
    browserCompliant: boolean;
    hardwareMonitor?: CapabilityStatus;
  };
}

export interface LiveKitTokenResponse {
  url: string;
  token: string;
  roomName: string;
  identity: string;
  role: "candidate" | "proctor" | "examiner";
}

export interface ExaminerControlPayload {
  action: "PAUSE" | "RESUME" | "TERMINATE";
  reason?: string;
}

export interface FrameIngestionResult {
  accepted: boolean;
  frameId: number;
  queueDepth: number;
  droppedFrames: number;
  message?: string;
}

export interface HostApplicationContext {
  externalUserId: string;
  externalAssessmentId?: string;
  tenantId: string;
  role: ProctoringRole;
  policy?: Partial<ProctoringPolicy>;
}

export interface ProctoringSessionCallbacks {
  onSessionStateChange?: (state: SessionStateLabel) => void;
  onTrackAttached?: (kind: "camera" | "screen", track: unknown) => void;
  onTrackDetached?: (kind: "camera" | "screen") => void;
  onTelemetry?: (telemetry: ProctoringTelemetryPayload) => void;
  onAlert?: (alert: ProctoringAlertRecord) => void;
  onHardwareEvent?: (event: HardwareEventRecord) => void;
  onError?: (error: Error) => void;
}
