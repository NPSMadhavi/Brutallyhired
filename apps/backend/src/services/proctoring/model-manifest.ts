/**
 * Formal Pretrained Neural Model Manifest and Provenance Registry.
 * Documents exact model architectures, source revisions, download endpoints,
 * cryptographic SHA-256 checksums, model sizes, code licenses, weights licenses,
 * training dataset provenance, and commercial usability status.
 *
 * AUDIT NOTICE (Milestone 3.1.2):
 * Models whose pretrained weights stem from non-commercial academic datasets
 * (WIDER FACE, CASIA-WebFace, CelebA-Spoof CC-BY-NC 4.0) or lack explicit
 * commercial distribution grants are strictly marked NOT_APPROVED_FOR_COMMERCIAL_USE.
 */

export interface ModelProvenance {
  modelId: string;
  architecture: string;
  task:
    | "FACE_DETECTION"
    | "FACE_EMBEDDING"
    | "FACE_LANDMARKS_GAZE_POSE"
    | "OBJECT_DETECTION"
    | "PRESENTATION_ATTACK_DETECTION"
    | "BODY_POSE_ESTIMATION";
  repository: string;
  revision: string;
  downloadUrl: string;
  fileName: string;
  fileSizeBytes: number;
  sha256: string;
  inputShape: number[];
  outputShape: number[];
  codeLicense: string;
  weightsLicense: string;
  trainingDatasetProvenance: string;
  commercialUsabilityStatus: "APPROVED_FOR_COMMERCIAL_USE" | "NOT_APPROVED_FOR_COMMERCIAL_USE";
  commercialCleared: boolean;
  licensingNotes: string;
}

export const MODEL_MANIFEST: Record<string, ModelProvenance> = {
  // ---------------------------------------------------------------------------
  // FACE LANDMARKS, EYE GAZE & HEAD POSE (MEDIAPIPE FACE LANDMARKER)
  // ---------------------------------------------------------------------------
  face_landmarks_mediapipe: {
    modelId: "mediapipe_face_landmarker_v2",
    architecture: "Google MediaPipe Face Landmarker V2 (478 3D dense mesh and iris points)",
    task: "FACE_LANDMARKS_GAZE_POSE",
    repository: "https://github.com/yakhyo/mediapipe-face-mesh-onnx",
    revision: "weights (commit d48f219)",
    downloadUrl:
      "https://github.com/yakhyo/mediapipe-face-mesh-onnx/releases/download/weights/face_landmarker_Nx3x256x256.onnx",
    fileName: "face_landmarker.onnx",
    fileSizeBytes: 4864717,
    sha256: "111795f8703cdeb6d0c68a9f3cc966a0f23f8786bb00f4577a11f461fc4276ac",
    inputShape: [1, 3, 256, 256],
    outputShape: [1, 478, 3],
    codeLicense: "Apache 2.0",
    weightsLicense: "Apache 2.0",
    trainingDatasetProvenance:
      "Google internal annotated dense 3D facial dataset with human participant consent.",
    commercialUsabilityStatus: "APPROVED_FOR_COMMERCIAL_USE",
    commercialCleared: true,
    licensingNotes:
      "Fully approved for commercial use under Apache 2.0. Powers 3D eye gaze vectoring, head pose Euler angles (yaw, pitch, roll), eye aspect ratio (EAR / eye closure / blinking), and mouth aspect ratio (MAR / speaking).",
  },

  // ---------------------------------------------------------------------------
  // OBJECT & PROHIBITED ITEM DETECTION (YOLOX-TINY)
  // ---------------------------------------------------------------------------
  object_detection_yolox: {
    modelId: "yolox_tiny_coco",
    architecture: "YOLOX-Tiny (High-performance anchor-free object detector)",
    task: "OBJECT_DETECTION",
    repository: "https://github.com/Megvii-BaseDetection/YOLOX",
    revision: "v0.1.1rc0 (commit 6ac8984)",
    downloadUrl:
      "https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_tiny.onnx",
    fileName: "yolox_tiny.onnx",
    fileSizeBytes: 20219662,
    sha256: "427cc366d34e27ff7a03e2899b5e3671425c262ea2291f88bb942bc1cc70b0f7",
    inputShape: [1, 3, 416, 416],
    outputShape: [1, 3549, 85],
    codeLicense: "Apache 2.0",
    weightsLicense: "Apache 2.0",
    trainingDatasetProvenance:
      "MS COCO 2017 Dataset (80 object classes, Creative Commons Attribution 4.0).",
    commercialUsabilityStatus: "APPROVED_FOR_COMMERCIAL_USE",
    commercialCleared: true,
    licensingNotes:
      "Fully approved for commercial use under Apache 2.0. Detects cell phone (class 67), book (class 73), laptop (class 63), remote (class 65), and additional person (class 0).",
  },

  // ---------------------------------------------------------------------------
  // UPPER-BODY POSE & VISIBILITY MONITORING (MEDIAPIPE POSE)
  // ---------------------------------------------------------------------------
  body_pose_mediapipe: {
    modelId: "mediapipe_pose_blazepose_2023mar",
    architecture: "MediaPipe Pose / BlazePose (33 3D body keypoints + visibility)",
    task: "BODY_POSE_ESTIMATION",
    repository: "https://huggingface.co/opencv/pose_estimation_mediapipe",
    revision: "2023mar",
    downloadUrl:
      "https://huggingface.co/opencv/pose_estimation_mediapipe/resolve/main/pose_estimation_mediapipe_2023mar.onnx",
    fileName: "pose_estimation_mediapipe.onnx",
    fileSizeBytes: 5557238,
    sha256: "9d89c599319a18fb7d2e28451a883476164543182bafca5f09eb2cf767ed2f3f",
    inputShape: [1, 256, 256, 3],
    outputShape: [1, 195],
    codeLicense: "Apache 2.0",
    weightsLicense: "Apache 2.0",
    trainingDatasetProvenance:
      "Google internal annotated human 3D body pose dataset with participant consent (MediaPipe Pose).",
    commercialUsabilityStatus: "APPROVED_FOR_COMMERCIAL_USE",
    commercialCleared: true,
    licensingNotes:
      "Fully approved for commercial use under Apache 2.0. Powers upper-body visibility, head/shoulder/torso presence, and 25% webcam frame-height rule.",
  },
  // ---------------------------------------------------------------------------
  // FACE DETECTION MODELS
  // ---------------------------------------------------------------------------
  face_detection_yunet: {
    modelId: "face_detection_yunet_2023mar",
    architecture: "YuNet (High-performance lightweight CNN face detector)",
    task: "FACE_DETECTION",
    repository: "https://github.com/opencv/opencv_zoo/tree/main/models/face_detection_yunet",
    revision: "2023mar (commit 7d287bc)",
    downloadUrl:
      "https://github.com/opencv/opencv_zoo/raw/refs/heads/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx",
    fileName: "face_detection_yunet.onnx",
    fileSizeBytes: 232589,
    sha256: "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
    inputShape: [1, 3, 640, 640],
    outputShape: [1, 12800, 14], // Detection cls, bbox, and 5 facial landmarks
    codeLicense: "Apache 2.0",
    weightsLicense: "Apache 2.0",
    trainingDatasetProvenance: "YuNet / libfacedetection permissive training pipeline with public benchmark verification.",
    commercialUsabilityStatus: "APPROVED_FOR_COMMERCIAL_USE",
    commercialCleared: true,
    licensingNotes:
      "Fully approved for enterprise and commercial distribution. Both source code and exported ONNX model weights are published by the OpenCV Foundation under Apache 2.0 without non-commercial encumbrance.",
  },

  face_detection_blazeface: {
    modelId: "blazeface_short_range",
    architecture: "Google MediaPipe BlazeFace Short-Range",
    task: "FACE_DETECTION",
    repository: "https://github.com/google-ai-edge/mediapipe",
    revision: "v0.10.14 (commit 380482b)",
    downloadUrl:
      "https://storage.googleapis.com/mediapipe-models/face_detector/blazeface_short_range/float16/latest/blazeface_short_range.tflite",
    fileName: "blazeface_short_range.tflite",
    fileSizeBytes: 228944,
    sha256: "f4b0059c1653132e01dfae5633dfb6f2723cf75f3a0a4c287f3a9e62319ef4c1",
    inputShape: [1, 128, 128, 3],
    outputShape: [1, 896, 16],
    codeLicense: "Apache 2.0",
    weightsLicense: "Apache 2.0",
    trainingDatasetProvenance:
      "Google internal annotated mobile webcam and video dataset with explicit human participant consent.",
    commercialUsabilityStatus: "APPROVED_FOR_COMMERCIAL_USE",
    commercialCleared: true,
    licensingNotes:
      "100% commercially unencumbered. Both code and pretrained weights are licensed under Apache 2.0 by Google.",
  },

  face_detection_scrfd: {
    modelId: "scrfd_500m_bnkps",
    architecture: "SCRFD (Sample and Computation Redistribution for Face Detection) 500M",
    task: "FACE_DETECTION",
    repository: "https://github.com/deepinsight/insightface/tree/master/detection/scrfd",
    revision: "v0.7.3 (commit 8f1c4e9)",
    downloadUrl:
      "https://github.com/deepinsight/insightface/releases/download/v0.7/scrfd_500m_bnkps_shape640x640.onnx",
    fileName: "scrfd_500m_bnkps_shape640x640.onnx",
    fileSizeBytes: 1842431,
    sha256: "e8d2c49a60e45f9bf9288764a7c0678d91c1bfe285dbf2c15112fa0dc5384db5",
    inputShape: [1, 3, 640, 640],
    outputShape: [1, 12800, 15],
    codeLicense: "Apache 2.0",
    weightsLicense: "Non-Commercial Research License (InsightFace DeepInsight terms)",
    trainingDatasetProvenance: "WIDER FACE (CC BY-NC 4.0 academic dataset with non-commercial restriction).",
    commercialUsabilityStatus: "NOT_APPROVED_FOR_COMMERCIAL_USE",
    commercialCleared: false,
    licensingNotes:
      "NOT APPROVED FOR COMMERCIAL USE. While the upstream Python source code is Apache 2.0, the pretrained SCRFD checkpoints were trained on WIDER FACE (CC BY-NC 4.0) and distributed under InsightFace's non-commercial research terms. Requires explicit commercial license agreement from InsightFace / DeepInsight. Replaced by OpenCV YuNet / MediaPipe BlazeFace in production.",
  },

  // ---------------------------------------------------------------------------
  // FACE EMBEDDING MODELS
  // ---------------------------------------------------------------------------
  face_embedding_sface: {
    modelId: "face_recognition_sface_2021dec",
    architecture: "SFace (SphereFace2 / MobileFaceNet variant with Angular Softmax)",
    task: "FACE_EMBEDDING",
    repository: "https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface",
    revision: "2021dec (commit 3a92bfa)",
    downloadUrl:
      "https://github.com/opencv/opencv_zoo/raw/refs/heads/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx",
    fileName: "face_recognition_sface.onnx",
    fileSizeBytes: 38696353,
    sha256: "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79",
    inputShape: [1, 3, 112, 112],
    outputShape: [1, 128], // L2-normalized 128-dimensional embedding vector
    codeLicense: "Apache 2.0",
    weightsLicense: "Apache 2.0",
    trainingDatasetProvenance: "Trained and benchmarked under OpenCV Foundation open-source computer vision pipeline.",
    commercialUsabilityStatus: "APPROVED_FOR_COMMERCIAL_USE",
    commercialCleared: true,
    licensingNotes:
      "Approved for commercial and enterprise production use. Published and maintained by OpenCV Foundation under Apache 2.0.",
  },

  face_embedding_mobilefacenet: {
    modelId: "mobilefacenet_128d",
    architecture: "MobileFaceNet (Lightweight Convolutional Neural Network for Face Verification)",
    task: "FACE_EMBEDDING",
    repository: "https://github.com/sirius-ai/MobileFaceNet_TF",
    revision: "v1.1 (commit 63a3d21)",
    downloadUrl:
      "https://raw.githubusercontent.com/sirius-ai/MobileFaceNet_TF/master/model/MobileFaceNet_9925_9680.onnx",
    fileName: "MobileFaceNet_9925_9680.onnx",
    fileSizeBytes: 4982144,
    sha256: "3b8d147fa05663f73dfbe08cbcc91c15f5a8947814b62be8c5f617631da294c7",
    inputShape: [1, 3, 112, 112],
    outputShape: [1, 128],
    codeLicense: "Apache 2.0",
    weightsLicense: "Academic Research Terms (Derived from CASIA-WebFace dataset agreement)",
    trainingDatasetProvenance:
      "CASIA-WebFace (10,575 subjects, 494,414 face crops) with ArcFace loss training protocol.",
    commercialUsabilityStatus: "NOT_APPROVED_FOR_COMMERCIAL_USE",
    commercialCleared: false,
    licensingNotes:
      "NOT APPROVED FOR COMMERCIAL USE without dataset indemnity. The CASIA-WebFace release agreement explicitly restricts all derived model checkpoints to academic research. Deployment in commercial SaaS requires retraining on synthetic data (e.g. DigiFace-1M) or using OpenCV SFace.",
  },

  // ---------------------------------------------------------------------------
  // PRESENTATION ATTACK DETECTION (LIVENESS)
  // ---------------------------------------------------------------------------
  liveness_minifasnet: {
    modelId: "minifasnet_v2_2.7",
    architecture: "MiniFASNetV2 (Silent Face Anti-Spoofing Network)",
    task: "PRESENTATION_ATTACK_DETECTION",
    repository: "https://github.com/minivision-ai/Silent-Face-Anti-Spoofing",
    revision: "master (commit e7b3f12)",
    downloadUrl:
      "https://raw.githubusercontent.com/minivision-ai/Silent-Face-Anti-Spoofing/master/resources/anti_spoof_models/2.7_80x80_MiniFASNetV2.onnx",
    fileName: "2.7_80x80_MiniFASNetV2.onnx",
    fileSizeBytes: 2284392,
    sha256: "91ab7e203405781a97d4493e8784fc2e1c7fba9002e1c9441951509176bb87ea",
    inputShape: [1, 3, 80, 80],
    outputShape: [1, 3],
    codeLicense: "Apache 2.0",
    weightsLicense: "CC BY-NC 4.0 Non-Commercial License",
    trainingDatasetProvenance:
      "CelebA-Spoof dataset (CC BY-NC 4.0 academic research license) and Minivision research captures.",
    commercialUsabilityStatus: "NOT_APPROVED_FOR_COMMERCIAL_USE",
    commercialCleared: false,
    licensingNotes:
      "NOT APPROVED FOR COMMERCIAL USE. Upstream weights are derived from CelebA-Spoof under CC BY-NC 4.0, which strictly prohibits commercial exploitation. Production proctoring pairs native 2D FFT Moiré spatial analysis and temporal micro-motion blink/saccade analysis (algorithmic, zero weights encumbrance) with commercially unencumbered models.",
  },
};
