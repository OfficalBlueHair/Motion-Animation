/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useMemo, ChangeEvent, DragEvent } from "react";
import { PoseLandmarker, FilesetResolver } from "@mediapipe/tasks-vision";
import { LandmarkWithName, MoCapFrame, MoCapSession, TrackerConfig, LANDMARK_NAMES } from "./types";
import { OneEuroFilter } from "./utils/filter";
import { 
  generateBlenderPointsScript, 
  generateBlenderFullBonesScript, 
  generateBlenderR15BonesScript, 
  generateBlenderR6BonesScript, 
  generateCSVExport 
} from "./utils/blenderScriptGenerator";
import { applyReferencePoseToSession } from "./utils/referencePoses";
import SkeletonPreview3D from "./components/SkeletonPreview3D";
import {
  Camera,
  CameraOff,
  Play,
  Pause,
  Square,
  Download,
  Copy,
  Settings,
  Video,
  VideoOff,
  RotateCw,
  FileText,
  Trash2,
  Check,
  Clock,
  Sparkles,
  Zap,
  Info,
  Calendar,
  Layers2,
  Workflow,
  Upload,
  FileVideo,
  RotateCcw,
  Film,
  PlayCircle,
  Footprints,
  Sliders,
  XCircle,
  ShieldCheck,
  Crosshair,
} from "lucide-react";

export default function App() {
  // Config state
  const [config, setConfig] = useState<TrackerConfig>({
    modelType: "lite", // default: Lite (recommended for maximum speed & FPS)
    minPoseDetectionConfidence: 0.5,
    minPoseTrackingConfidence: 0.5,
    resolution: "vga",
    targetFps: 30,
    mirrorMode: true,
    rootMotion: true,
    rootMotionScale: 1.0,
    filterResponsiveness: "balanced", // default: Balanced (smooth & zero lag)
    antiJitterStrength: "normal", // default: Anti-jitter active (prevents trembling when stationary)
    videoExtractFps: 30,
    leadPose: "t_pose", // 1. karede T-Pose referansı ekleme (model bağlama için)
  });

  // Source selection: Webcam vs Video File
  const [inputSource, setInputSource] = useState<"webcam" | "video_file">("webcam");
  const [uploadedVideoFile, setUploadedVideoFile] = useState<File | null>(null);
  const [uploadedVideoUrl, setUploadedVideoUrl] = useState<string | null>(null);
  const [isVideoPlaying, setIsVideoPlaying] = useState<boolean>(false);
  const [videoCurrentTime, setVideoCurrentTime] = useState<number>(0);
  const [videoDuration, setVideoDuration] = useState<number>(0);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [isAutoProcessingVideo, setIsAutoProcessingVideo] = useState<boolean>(false);
  const [autoProcessProgress, setAutoProcessProgress] = useState<number>(0);
  const [autoProcessStats, setAutoProcessStats] = useState<{ current: number; total: number; fps: number }>({ current: 0, total: 0, fps: 30 });
  const cancelAutoProcessRef = useRef<boolean>(false);
  const rootBaseRef = useRef<{ hipX: number; hipY: number; torsoDist: number } | null>(null);
  const rootFiltersRef = useRef<{ x: OneEuroFilter; y: OneEuroFilter; z: OneEuroFilter } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Reset origin / center root position
  const resetRootOrigin = () => {
    rootBaseRef.current = null;
    rootFiltersRef.current = null;
  };

  // Core MediaPipe states
  const [isModelLoading, setIsModelLoading] = useState<boolean>(true);
  const [loadingStep, setLoadingStep] = useState<string>("Yapay zeka modelleri yükleniyor...");
  const [loadingError, setLoadingError] = useState<string | null>(null);
  const [landmarker, setLandmarker] = useState<PoseLandmarker | null>(null);

  // Dynamic tracking & recording states
  const [isTrackingActive, setIsTrackingActive] = useState<boolean>(false);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [activeTrackingFps, setActiveTrackingFps] = useState<number>(0);
  const [showWebcamVideo, setShowWebcamVideo] = useState<boolean>(true);
  const [liveLandmarks, setLiveLandmarks] = useState<LandmarkWithName[]>([]);
  const [live2DLandmarks, setLive2DLandmarks] = useState<LandmarkWithName[]>([]);
  const [uiRecordCount, setUiRecordCount] = useState<number>(0);

  // References for continuous loop & performance
  const recordedFramesRef = useRef<MoCapFrame[]>([]);
  const recordingStartTimeRef = useRef<number>(0);
  const recordingFramesCountRef = useRef<number>(0);
  const lastFrameTimeRef = useRef<number>(0);
  const isAutoProcessingRef = useRef<boolean>(false);

  // OneEuro Filter maps to keep track of filters per joint coordinate
  const filters2DRef = useRef<Map<string, OneEuroFilter>>(new Map());
  const filtersWorldRef = useRef<Map<string, OneEuroFilter>>(new Map());

  // Saved recordings in active local session
  const [savedClips, setSavedClips] = useState<MoCapSession[]>([]);
  const [selectedClip, setSelectedClip] = useState<MoCapSession | null>(null);

  // Playback engine states for saved clips
  const [isPlayingback, setIsPlayingback] = useState<boolean>(false);
  const [playbackFrameIndex, setPlaybackFrameIndex] = useState<number>(0);
  const playbackTimerRef = useRef<number | null>(null);

  // DOM Elements refs
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number | null>(null);

  // Configuration refs for access inside the fast frame loop
  const configRef = useRef<TrackerConfig>(config);
  const isRecordingRef = useRef<boolean>(isRecording);
  const isTrackingActiveRef = useRef<boolean>(isTrackingActive);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const inputSourceRef = useRef<"webcam" | "video_file">(inputSource);
  const visionRef = useRef<any>(null);
  const lastMediaPipeTimestampRef = useRef<number>(0);
  const isRecreatingLandmarkerRef = useRef<boolean>(false);

  // Copy success animation states
  const [scriptCopied, setScriptCopied] = useState<boolean>(false);
  const [csvCopied, setCsvCopied] = useState<boolean>(false);

  // Blender Export and preview rig states
  const [exportTab, setExportTab] = useState<"blender_full_bones" | "blender_r15" | "blender_r6" | "blender_points">("blender_full_bones");
  const [rigType, setRigType] = useState<"full_bones" | "R15" | "R6" | "points">("full_bones");

  // Sync rigType with exportTab
  useEffect(() => {
    if (exportTab === "blender_full_bones") {
      setRigType("full_bones");
    } else if (exportTab === "blender_r15") {
      setRigType("R15");
    } else if (exportTab === "blender_r6") {
      setRigType("R6");
    } else if (exportTab === "blender_points") {
      setRigType("points");
    }
  }, [exportTab]);

  // Update or swap 1st frame reference pose (T-Pose / A-Pose / None) for any clip
  const changeClipLeadPose = (targetClip: MoCapSession, pose: "t_pose" | "a_pose" | "none") => {
    const updated = applyReferencePoseToSession(targetClip, pose);
    setSavedClips((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setSelectedClip(updated);
    setPlaybackFrameIndex(0);
  };

  // FPS tracking
  const fpsIntervalRef = useRef<number>(0);
  const fpsFrameCountRef = useRef<number>(0);

  // Update refs on state changes
  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    inputSourceRef.current = inputSource;
  }, [inputSource]);

  useEffect(() => {
    isAutoProcessingRef.current = isAutoProcessingVideo;
  }, [isAutoProcessingVideo]);

  useEffect(() => {
    isRecordingRef.current = isRecording;
    if (isRecording) {
      recordedFramesRef.current = [];
      recordingFramesCountRef.current = 0;
      recordingStartTimeRef.current = performance.now();
      setUiRecordCount(0);
      filters2DRef.current.clear();
      filtersWorldRef.current.clear();
    }
  }, [isRecording]);

  useEffect(() => {
    isTrackingActiveRef.current = isTrackingActive;
    if (!isTrackingActive) {
      filters2DRef.current.clear();
      filtersWorldRef.current.clear();
    }
  }, [isTrackingActive]);

  useEffect(() => {
    landmarkerRef.current = landmarker;
  }, [landmarker]);

  // Recreate PoseLandmarker instance if graph failure or timestamp mismatch occurs
  const recreateLandmarker = async () => {
    if (isRecreatingLandmarkerRef.current) return;
    isRecreatingLandmarkerRef.current = true;
    console.warn("PoseLandmarker CalculatorGraph yeniden oluşturuluyor...");
    try {
      if (!visionRef.current) {
        visionRef.current = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.15/wasm"
        );
      }
      const vision = visionRef.current;
      let path = "";
      const mType = configRef.current.modelType;
      if (mType === "lite") {
        path = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
      } else if (mType === "heavy") {
        path = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task";
      } else {
        path = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";
      }

      const newInstance = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: path,
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numPoses: 1,
        minPoseDetectionConfidence: configRef.current.minPoseDetectionConfidence,
        minPoseTrackingConfidence: configRef.current.minPoseTrackingConfidence,
      } as any);

      lastMediaPipeTimestampRef.current = 0;
      setLandmarker(newInstance);
      landmarkerRef.current = newInstance;
    } catch (e) {
      console.error("PoseLandmarker yeniden oluşturulamadı:", e);
    } finally {
      isRecreatingLandmarkerRef.current = false;
    }
  };

  // Initialize MediaPipe PoseLandmarker
  useEffect(() => {
    let active = true;
    
    async function initMediaPipe() {
      setIsModelLoading(true);
      setLoadingError(null);
      
      try {
        setLoadingStep("1/3 MediaPipe WebAssembly motoru indiriliyor...");
        if (!visionRef.current) {
          visionRef.current = await FilesetResolver.forVisionTasks(
            "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.15/wasm"
          );
        }
        const vision = visionRef.current;
        
        if (!active) return;
        
        setLoadingStep(`2/3 AI İskelet modeli yükleniyor (Seçilen: ${config.modelType.toUpperCase()})...`);
        
        let path = "";
        if (config.modelType === "lite") {
          path = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";
        } else if (config.modelType === "heavy") {
          path = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task";
        } else {
          path = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";
        }

        const poseLandmarkerInstance = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: path,
            delegate: "GPU",
          },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: config.minPoseDetectionConfidence,
          minPoseTrackingConfidence: config.minPoseTrackingConfidence,
        } as any);

        if (!active) return;

        lastMediaPipeTimestampRef.current = 0;
        setLandmarker(poseLandmarkerInstance);
        landmarkerRef.current = poseLandmarkerInstance;
        setIsModelLoading(false);
      } catch (err: any) {
        if (!active) return;
        console.error("MediaPipe başlatma hatası:", err);
        setLoadingError(`MediaPipe başlatılamadı: ${err?.message || "Bilinmeyen ağ hatası"}`);
        setIsModelLoading(false);
      }
    }

    initMediaPipe();
    return () => {
      active = false;
    };
  }, [config.modelType]);

  // Main Tracking Frame Loop
  const predictLoop = () => {
    if (!isTrackingActiveRef.current) return;

    const video = videoRef.current;
    const activeLandmarker = landmarkerRef.current;

    if (!video || !activeLandmarker) {
      requestRef.current = requestAnimationFrame(predictLoop);
      return;
    }

    // If source is video file, monitor progress and auto-process completion
    if (inputSourceRef.current === "video_file") {
      setVideoCurrentTime(video.currentTime);
      if (video.duration > 0) {
        setVideoDuration(video.duration);
        if (isAutoProcessingRef.current) {
          const pct = Math.min(100, Math.round((video.currentTime / video.duration) * 100));
          setAutoProcessProgress(pct);

          // Check if video ended or reached the end
          if (video.ended || video.currentTime >= video.duration - 0.05) {
            finishAutoVideoAnalysis();
            return;
          }
        }
      }
    }

    const now = performance.now();
    
    // FPS Capping mechanism for CPU efficiency
    const targetFps = configRef.current.targetFps;
    if (targetFps > 0) {
      const elapsed = now - lastFrameTimeRef.current;
      const interval = 1000 / targetFps;
      if (elapsed < interval) {
        requestRef.current = requestAnimationFrame(predictLoop);
        return;
      }
      lastFrameTimeRef.current = now - (elapsed % interval);
    }

    // Active FPS calculation
    fpsFrameCountRef.current += 1;
    if (now - fpsIntervalRef.current >= 1000) {
      setActiveTrackingFps(fpsFrameCountRef.current);
      fpsFrameCountRef.current = 0;
      fpsIntervalRef.current = now;
    }

    try {
      if (video.readyState >= 2 && !video.paused) {
        // Enforce strictly monotonically increasing timestamp for MediaPipe's CalculatorGraph
        const safeTimestamp = Math.max(now, (lastMediaPipeTimestampRef.current || 0) + 1);
        lastMediaPipeTimestampRef.current = safeTimestamp;

        const results = activeLandmarker.detectForVideo(video, safeTimestamp);
        
        if (results && results.landmarks && results.landmarks.length > 0) {
          const rawLandmarks = results.landmarks[0];
          const rawWorldLandmarks = results.worldLandmarks[0];

          // 1. Map 2D screen coordinates
          const mapped2d = rawLandmarks.map((pt, idx) => ({
            id: idx,
            name: LANDMARK_NAMES[idx] || `POINT_${idx}`,
            x: pt.x,
            y: pt.y,
            z: pt.z,
            visibility: pt.visibility ?? 1.0,
            presence: pt.presence ?? 1.0,
          }));

          // 2. Map high-fidelity physical 3D world coordinates
          const mappedWorld = rawWorldLandmarks.map((pt, idx) => ({
            id: idx,
            name: LANDMARK_NAMES[idx] || `POINT_${idx}`,
            x: pt.x,
            y: pt.y,
            z: pt.z,
            visibility: pt.visibility ?? 1.0,
            presence: pt.presence ?? 1.0,
          }));

          // 2.5 Dynamic OneEuroFilter based on responsiveness & anti-jitter settings
          const targetFpsForFilter = configRef.current.targetFps || 30;
          const responsiveness = configRef.current.filterResponsiveness || "balanced";
          const antiJitter = configRef.current.antiJitterStrength || "normal";

          // Precision tuning: static cutoff controls stillness/anti-jitter when velocity is 0
          let baseCutoff = 0.20;
          let baseBeta = 0.06;

          if (responsiveness === "dance") {
            baseCutoff = 0.32;
            baseBeta = 0.12;
          } else if (responsiveness === "smooth") {
            baseCutoff = 0.10;
            baseBeta = 0.025;
          }

          // Anti-Jitter modifier: cuts micro-tremors when stationary
          if (antiJitter === "strong") {
            baseCutoff = Math.max(0.06, baseCutoff * 0.5);
          } else if (antiJitter === "off") {
            baseCutoff = baseCutoff * 2.0;
          }
          
          const filtered2d = mapped2d.map((pt, idx) => {
            const keyX = `${idx}_x`;
            const keyY = `${idx}_y`;
            const keyZ = `${idx}_z`;
            
            if (!filters2DRef.current.has(keyX)) {
              filters2DRef.current.set(keyX, new OneEuroFilter(targetFpsForFilter, baseCutoff, baseBeta, 1.0));
              filters2DRef.current.set(keyY, new OneEuroFilter(targetFpsForFilter, baseCutoff, baseBeta, 1.0));
              filters2DRef.current.set(keyZ, new OneEuroFilter(targetFpsForFilter, baseCutoff, baseBeta, 1.0));
            } else {
              filters2DRef.current.get(keyX)!.updateParams(baseCutoff, baseBeta);
              filters2DRef.current.get(keyY)!.updateParams(baseCutoff, baseBeta);
              filters2DRef.current.get(keyZ)!.updateParams(baseCutoff, baseBeta);
            }
            
            return {
              ...pt,
              x: filters2DRef.current.get(keyX)!.filter(pt.x, now),
              y: filters2DRef.current.get(keyY)!.filter(pt.y, now),
              z: filters2DRef.current.get(keyZ)!.filter(pt.z, now),
            };
          });

          const filteredWorld = mappedWorld.map((pt, idx) => {
            const keyX = `${idx}_x`;
            const keyY = `${idx}_y`;
            const keyZ = `${idx}_z`;
            
            if (!filtersWorldRef.current.has(keyX)) {
              filtersWorldRef.current.set(keyX, new OneEuroFilter(targetFpsForFilter, baseCutoff, baseBeta, 1.0));
              filtersWorldRef.current.set(keyY, new OneEuroFilter(targetFpsForFilter, baseCutoff, baseBeta, 1.0));
              filtersWorldRef.current.set(keyZ, new OneEuroFilter(targetFpsForFilter, baseCutoff, baseBeta, 1.0));
            } else {
              filtersWorldRef.current.get(keyX)!.updateParams(baseCutoff, baseBeta);
              filtersWorldRef.current.get(keyY)!.updateParams(baseCutoff, baseBeta);
              filtersWorldRef.current.get(keyZ)!.updateParams(baseCutoff, baseBeta);
            }
            
            return {
              ...pt,
              x: filtersWorldRef.current.get(keyX)!.filter(pt.x, now),
              y: filtersWorldRef.current.get(keyY)!.filter(pt.y, now),
              z: filtersWorldRef.current.get(keyZ)!.filter(pt.z, now),
            };
          });

          // 2.6 Calculate Root Motion (Global translation in room / stage)
          let rootOffsetX = 0;
          let rootOffsetY = 0;
          let rootOffsetZ = 0;

          if (configRef.current.rootMotion && filtered2d.length >= 25) {
            // Use smoothed 2D landmarks to prevent raw camera sensor jitter
            const hip2dX = (filtered2d[23].x + filtered2d[24].x) / 2;
            const hip2dY = (filtered2d[23].y + filtered2d[24].y) / 2;
            const sh2dX = (filtered2d[11].x + filtered2d[12].x) / 2;
            const sh2dY = (filtered2d[11].y + filtered2d[12].y) / 2;
            const torsoDist = Math.hypot(sh2dX - hip2dX, sh2dY - hip2dY);

            if (!rootBaseRef.current) {
              rootBaseRef.current = { hipX: hip2dX, hipY: hip2dY, torsoDist: Math.max(0.08, torsoDist) };
            }

            const base = rootBaseRef.current;
            const motionScale = configRef.current.rootMotionScale || 1.0;
            const metersPerUnit = (0.55 / Math.max(0.05, base.torsoDist)) * motionScale;

            // MediaPipe 3D World coordinates:
            // Y is negative for UP (head: -0.75m), positive for DOWN (feet: +0.85m).
            // In 2D camera coordinates:
            // Y is 0.0 at top, 1.0 at bottom.
            // When user stands up or climbs higher, hip2dY decreases (moves towards 0).
            // (hip2dY - base.hipY) is NEGATIVE.
            // Therefore, (hip2dY - base.hipY) * 2.0 correctly produces a NEGATIVE Y offset (UP in 3D world)!
            // NO minus sign, so standing up makes the skeleton rise UP instead of falling down!
            const rawDeltaX = (hip2dX - base.hipX) * (configRef.current.mirrorMode ? -2.0 : 2.0);
            const rawDeltaY = (hip2dY - base.hipY) * 2.0;

            // Depth Z: Damped perspective translation to prevent forward/backward spasms
            const depthRatio = torsoDist / Math.max(0.05, base.torsoDist) - 1.0;
            const rawDeltaZ = Math.max(-0.6, Math.min(0.6, depthRatio)) * 1.0;

            // Deadband threshold: Filter out micro-movements when user is standing/sitting still
            const deadband = antiJitter === "strong" ? 0.012 : antiJitter === "normal" ? 0.006 : 0.001;
            const cleanDeltaX = Math.abs(rawDeltaX) < deadband ? 0 : rawDeltaX;
            const cleanDeltaY = Math.abs(rawDeltaY) < deadband ? 0 : rawDeltaY;
            const cleanDeltaZ = Math.abs(rawDeltaZ) < deadband ? 0 : rawDeltaZ;

            const targetRootX = cleanDeltaX * metersPerUnit;
            const targetRootY = cleanDeltaY * metersPerUnit;
            const targetRootZ = cleanDeltaZ * motionScale;

            // Dedicated OneEuroFilters for Root Motion to guarantee rock-solid stability
            if (!rootFiltersRef.current) {
              rootFiltersRef.current = {
                x: new OneEuroFilter(targetFpsForFilter, 0.12, 0.04, 1.0),
                y: new OneEuroFilter(targetFpsForFilter, 0.12, 0.04, 1.0),
                z: new OneEuroFilter(targetFpsForFilter, 0.10, 0.02, 1.0),
              };
            }

            rootOffsetX = rootFiltersRef.current.x.filter(targetRootX, now);
            rootOffsetY = rootFiltersRef.current.y.filter(targetRootY, now);
            rootOffsetZ = rootFiltersRef.current.z.filter(targetRootZ, now);
          } else {
            rootFiltersRef.current = null;
          }

          const worldWithRoot = filteredWorld.map((pt) => ({
            ...pt,
            x: pt.x + rootOffsetX,
            y: pt.y + rootOffsetY,
            z: pt.z + rootOffsetZ,
          }));

          // Update active live landmarks with Root Motion
          setLiveLandmarks(worldWithRoot);
          setLive2DLandmarks(filtered2d);

          // Realtime 2D canvas drawing
          drawRealtime2DOverlay(filtered2d);

          // 3. Keep records of coordinates if recording is enabled
          if (isRecordingRef.current) {
            const timestampMs = now - recordingStartTimeRef.current;
            const currentFrameIndex = recordingFramesCountRef.current;

            const frameObject: MoCapFrame = {
              frameIndex: currentFrameIndex,
              timestamp: timestampMs / 1000,
              landmarks: filtered2d,
              worldLandmarks: worldWithRoot,
              rootOffset: { x: rootOffsetX, y: rootOffsetY, z: rootOffsetZ },
            };

            recordedFramesRef.current.push(frameObject);
            recordingFramesCountRef.current += 1;

            if (currentFrameIndex % 4 === 0) {
              setUiRecordCount(recordingFramesCountRef.current);
            }
          }
        } else {
          clearOverlayCanvas();
        }
      }
    } catch (err: any) {
      console.error("Skeletal detection issue:", err);
      const errMsg = String(err?.message || err);
      if (errMsg.includes("timestamp mismatch") || errMsg.includes("CalculatorGraph") || errMsg.includes("norm_rect")) {
        recreateLandmarker();
      }
    }

    requestRef.current = requestAnimationFrame(predictLoop);
  };

  // Complete automatic full-video analysis
  const finishAutoVideoAnalysis = () => {
    const video = videoRef.current;
    if (video) {
      video.pause();
      setIsVideoPlaying(false);
    }

    setIsAutoProcessingVideo(false);
    setIsRecording(false);

    const finalCount = recordingFramesCountRef.current;
    const finalDuration = video?.duration || (performance.now() - recordingStartTimeRef.current) / 1000;

    if (finalCount === 0) {
      alert("Videoda insan iskeleti hareketi yakalanamadı. Lütfen kişinin net göründüğü bir video deneyin.");
      return;
    }

    const cleanBaseName = uploadedVideoFile?.name ? uploadedVideoFile.name.replace(/\.[^/.]+$/, "") : "Video";
    const rawSession: MoCapSession = {
      id: `mocap_video_${Date.now()}`,
      name: `[Video] ${cleanBaseName}`,
      date: new Date().toLocaleDateString("tr-TR"),
      fps: Math.round(finalCount / finalDuration) || 30,
      duration: finalDuration,
      totalFrames: finalCount,
      modelType: config.modelType,
      frames: [...recordedFramesRef.current]
    };
    const newSession = applyReferencePoseToSession(rawSession, config.leadPose || "t_pose");

    setSavedClips((prev) => [newSession, ...prev]);
    setSelectedClip(newSession);
    setPlaybackFrameIndex(0);
    setIsPlayingback(true);
  };

  // Live Canvas 2D overlay plotter
  const drawRealtime2DOverlay = (landmarks: LandmarkWithName[]) => {
    const canvas = overlayCanvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;

    if (video.videoWidth > 0 && video.videoHeight > 0 && (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight)) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // If camera visualization background is hidden, draw room grid
    if (!showWebcamVideo && inputSource === "webcam") {
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 1;
      for (let i = 40; i < canvas.width; i += 40) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, canvas.height);
        ctx.stroke();
      }
      for (let j = 40; j < canvas.height; j += 40) {
        ctx.beginPath();
        ctx.moveTo(0, j);
        ctx.lineTo(canvas.width, j);
        ctx.stroke();
      }
    }

    // Anatomical connections
    const connections = [
      [11, 12], [11, 23], [12, 24], [23, 24],
      [11, 13], [13, 15],
      [12, 14], [14, 16],
      [23, 25], [25, 27], [27, 31],
      [24, 26], [26, 28], [28, 32]
    ];

    ctx.beginPath();
    connections.forEach(([p1_idx, p2_idx]) => {
      const p1 = landmarks[p1_idx];
      const p2 = landmarks[p2_idx];
      if (p1 && p2 && p1.visibility! > 0.45 && p2.visibility! > 0.45) {
        ctx.moveTo(p1.x * canvas.width, p1.y * canvas.height);
        ctx.lineTo(p2.x * canvas.width, p2.y * canvas.height);
      }
    });
    ctx.strokeStyle = "rgba(52, 211, 153, 0.9)"; // Vibrant Emerald
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke();

    // Joint markers
    landmarks.forEach((pt) => {
      if (pt.visibility! < 0.45) return;
      ctx.beginPath();
      ctx.arc(pt.x * canvas.width, pt.y * canvas.height, 4.5, 0, 2 * Math.PI);
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#047857";
      ctx.lineWidth = 2;
      ctx.fill();
      ctx.stroke();
    });
  };

  const clearOverlayCanvas = () => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!showWebcamVideo && inputSource === "webcam") {
        ctx.fillStyle = "#1e293b";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
    }
  };

  // Start webcam feed streaming
  const startTracking = async () => {
    if (!landmarker) return;
    try {
      setLoadingError(null);
      const resVal = config.resolution;
      
      const widthVal = resVal === "qvga" ? 320 : resVal === "vga" ? 640 : 1280;
      const heightVal = resVal === "qvga" ? 240 : resVal === "vga" ? 480 : 720;
      
      // Stop any existing video playback
      if (videoRef.current) {
        videoRef.current.pause();
        videoRef.current.src = "";
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: widthVal },
          height: { ideal: heightVal },
          frameRate: { ideal: 30 }
        }
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.onloadedmetadata = () => {
          videoRef.current?.play();
          setIsTrackingActive(true);
          fpsIntervalRef.current = performance.now();
        };
      }
    } catch (err: any) {
      console.error("Kamera bağlantısı sağlanamadı:", err);
      setLoadingError("Kameraya erişilemedi. Lütfen kamera cihazının takılı olduğundan ve tarayıcı izinlerinin verildiğinden emin olun.");
    }
  };

  // Stop tracking feed
  const stopTracking = () => {
    isTrackingActiveRef.current = false;
    setIsTrackingActive(false);
    setIsRecording(false);
    setIsVideoPlaying(false);
    setIsAutoProcessingVideo(false);

    if (videoRef.current) {
      if (videoRef.current.srcObject) {
        const stream = videoRef.current.srcObject as MediaStream;
        stream.getTracks().forEach((track) => track.stop());
        videoRef.current.srcObject = null;
      } else {
        videoRef.current.pause();
      }
    }

    if (requestRef.current) {
      cancelAnimationFrame(requestRef.current);
      requestRef.current = null;
    }

    clearOverlayCanvas();
    setLiveLandmarks([]);
    setLive2DLandmarks([]);
  };

  // Switch to video file input and load file
  const handleVideoUpload = (file: File) => {
    if (!file) return;

    // Immediately stop active loop and webcam
    if (requestRef.current) {
      cancelAnimationFrame(requestRef.current);
      requestRef.current = null;
    }
    isTrackingActiveRef.current = false;

    // Stop webcam if active
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((track) => track.stop());
      videoRef.current.srcObject = null;
    }

    if (uploadedVideoUrl) {
      URL.revokeObjectURL(uploadedVideoUrl);
    }

    const newUrl = URL.createObjectURL(file);
    setUploadedVideoFile(file);
    setUploadedVideoUrl(newUrl);
    setInputSource("video_file");
    setSelectedClip(null);
    setIsPlayingback(false);
    setIsRecording(false);
    setIsAutoProcessingVideo(false);

    // Disable mirror mode automatically for uploaded video files so text/motions aren't reversed
    setConfig((prev) => ({ ...prev, mirrorMode: false }));

    if (videoRef.current) {
      videoRef.current.srcObject = null;
      videoRef.current.src = newUrl;
      videoRef.current.loop = false;
      videoRef.current.muted = true;
      videoRef.current.playsInline = true;
      videoRef.current.onloadedmetadata = () => {
        setVideoDuration(videoRef.current?.duration || 0);
        setVideoCurrentTime(0);
        videoRef.current?.play().then(() => {
          setIsVideoPlaying(true);
          setIsTrackingActive(true);
        }).catch(() => {
          setIsVideoPlaying(false);
          setIsTrackingActive(true);
        });
      };
    }
  };

  // Drag & drop handlers for video upload
  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleVideoUpload(e.dataTransfer.files[0]);
    }
  };

  // Switch back to webcam input
  const switchToWebcam = () => {
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.src = "";
    }
    setInputSource("webcam");
    setConfig((prev) => ({ ...prev, mirrorMode: true }));
    startTracking();
  };

  // Cancel auto-processing
  const cancelAutoProcessVideo = () => {
    cancelAutoProcessRef.current = true;
    setIsAutoProcessingVideo(false);
  };

  // Trigger high-FPS deterministic frame-by-frame analysis for entire video
  const startAutoProcessVideo = async () => {
    if (!videoRef.current || !landmarker) return;
    const video = videoRef.current;
    
    // Stop live tracking immediately & cancel pending rAF
    if (requestRef.current) {
      cancelAnimationFrame(requestRef.current);
      requestRef.current = null;
    }
    isTrackingActiveRef.current = false;
    setIsTrackingActive(false);

    setSelectedClip(null);
    setIsPlayingback(false);
    setIsRecording(false);
    video.pause();
    setIsVideoPlaying(false);

    setIsAutoProcessingVideo(true);
    cancelAutoProcessRef.current = false;
    setAutoProcessProgress(0);

    const targetFps = config.videoExtractFps || 30;
    const duration = video.duration || 10;
    const totalFrames = Math.max(1, Math.floor(duration * targetFps));
    
    setAutoProcessStats({ current: 0, total: totalFrames, fps: targetFps });
    
    const extractedFrames: MoCapFrame[] = [];
    filters2DRef.current.clear();
    filtersWorldRef.current.clear();
    rootBaseRef.current = null;
    
    // Ensure video analysis timestamps are strictly monotonically increasing,
    // starting well beyond any timestamp previously passed to this landmarker.
    let simTimestamp = Math.max(performance.now(), (lastMediaPipeTimestampRef.current || 0) + 50);
    const frameIntervalMs = 1000 / targetFps;

    for (let i = 0; i < totalFrames; i++) {
      if (cancelAutoProcessRef.current) {
        break;
      }
      
      const targetTime = i / targetFps;
      video.currentTime = targetTime;
      setVideoCurrentTime(targetTime);

      // Wait for seeked event
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener("seeked", onSeeked);
          resolve();
        };
        video.addEventListener("seeked", onSeeked);
        setTimeout(resolve, 200);
      });

      simTimestamp += frameIntervalMs;
      lastMediaPipeTimestampRef.current = simTimestamp;

      try {
        const activeLandmarker = landmarkerRef.current || landmarker;
        const results = activeLandmarker.detectForVideo(video, simTimestamp);
        if (results && results.landmarks && results.landmarks.length > 0) {
          const rawLandmarks = results.landmarks[0];
          const rawWorldLandmarks = results.worldLandmarks[0];

          const mapped2d = rawLandmarks.map((pt, idx) => ({
            id: idx,
            name: LANDMARK_NAMES[idx] || `POINT_${idx}`,
            x: pt.x,
            y: pt.y,
            z: pt.z,
            visibility: pt.visibility ?? 1.0,
            presence: pt.presence ?? 1.0,
          }));

          const mappedWorld = rawWorldLandmarks.map((pt, idx) => ({
            id: idx,
            name: LANDMARK_NAMES[idx] || `POINT_${idx}`,
            x: pt.x,
            y: pt.y,
            z: pt.z,
            visibility: pt.visibility ?? 1.0,
            presence: pt.presence ?? 1.0,
          }));

          // Calculate Root Motion for video frame
          let rX = 0, rY = 0, rZ = 0;
          if (config.rootMotion && mapped2d.length >= 25) {
            const hip2dX = (mapped2d[23].x + mapped2d[24].x) / 2;
            const hip2dY = (mapped2d[23].y + mapped2d[24].y) / 2;
            const sh2dX = (mapped2d[11].x + mapped2d[12].x) / 2;
            const sh2dY = (mapped2d[11].y + mapped2d[12].y) / 2;
            const torsoDist = Math.hypot(sh2dX - hip2dX, sh2dY - hip2dY);

            if (!rootBaseRef.current) {
              rootBaseRef.current = { hipX: hip2dX, hipY: hip2dY, torsoDist: Math.max(0.08, torsoDist) };
            }

            const base = rootBaseRef.current;
            const motionScale = config.rootMotionScale || 1.0;
            const metersPerUnit = (0.55 / Math.max(0.05, base.torsoDist)) * motionScale;
            // Upward motion in MediaPipe 3D is negative Y, so NO minus sign
            const rawDeltaX = (hip2dX - base.hipX) * 2.0;
            const rawDeltaY = (hip2dY - base.hipY) * 2.0;
            const depthRatio = Math.max(-0.6, Math.min(0.6, torsoDist / Math.max(0.05, base.torsoDist) - 1.0));

            rX = rawDeltaX * metersPerUnit;
            rY = rawDeltaY * metersPerUnit;
            rZ = depthRatio * motionScale;
          }

          const worldWithRoot = mappedWorld.map((pt) => ({
            ...pt,
            x: pt.x + rX,
            y: pt.y + rY,
            z: pt.z + rZ,
          }));

          extractedFrames.push({
            frameIndex: i,
            timestamp: targetTime,
            landmarks: mapped2d,
            worldLandmarks: worldWithRoot,
            rootOffset: { x: rX, y: rY, z: rZ },
          });

          // Draw progress visually
          drawRealtime2DOverlay(mapped2d);
          setLiveLandmarks(worldWithRoot);
        }
      } catch (err: any) {
        console.warn("Frame extraction error at index", i, err);
        const errMsg = String(err?.message || err);
        if (errMsg.includes("timestamp mismatch") || errMsg.includes("CalculatorGraph") || errMsg.includes("norm_rect")) {
          await recreateLandmarker();
        }
      }

      const pct = Math.min(100, Math.round(((i + 1) / totalFrames) * 100));
      setAutoProcessProgress(pct);
      setAutoProcessStats({ current: i + 1, total: totalFrames, fps: targetFps });
    }

    setIsAutoProcessingVideo(false);

    if (extractedFrames.length === 0) {
      alert("Videoda insan iskeleti hareketi yakalanamadı. Lütfen kişinin kamerada tam göründüğü bir video deneyin.");
      return;
    }

    const cleanBaseName = uploadedVideoFile?.name ? uploadedVideoFile.name.replace(/\.[^/.]+$/, "") : "Video";
    const rawSession: MoCapSession = {
      id: `mocap_video_${Date.now()}`,
      name: `[Video] ${cleanBaseName} (${targetFps} FPS)`,
      date: new Date().toLocaleDateString("tr-TR"),
      fps: targetFps,
      duration: duration,
      totalFrames: extractedFrames.length,
      modelType: config.modelType,
      frames: extractedFrames,
    };
    const newSession = applyReferencePoseToSession(rawSession, config.leadPose || "t_pose");

    setSavedClips((prev) => [newSession, ...prev]);
    setSelectedClip(newSession);
    setPlaybackFrameIndex(0);
    setIsPlayingback(true);
  };

  // Video playback toggler
  const toggleVideoPlayback = () => {
    if (!videoRef.current) return;
    if (videoRef.current.paused) {
      videoRef.current.play();
      setIsVideoPlaying(true);
      setIsTrackingActive(true);
    } else {
      videoRef.current.pause();
      setIsVideoPlaying(false);
    }
  };

  // Rewind video
  const rewindVideo = () => {
    if (!videoRef.current) return;
    videoRef.current.currentTime = 0;
    setVideoCurrentTime(0);
  };

  // Seek video
  const handleVideoSeek = (e: ChangeEvent<HTMLInputElement>) => {
    if (!videoRef.current) return;
    const newTime = parseFloat(e.target.value);
    videoRef.current.currentTime = newTime;
    setVideoCurrentTime(newTime);
  };

  // Trigger loop on active tracking
  useEffect(() => {
    if (isTrackingActive) {
      requestRef.current = requestAnimationFrame(predictLoop);
    } else {
      if (requestRef.current) {
        cancelAnimationFrame(requestRef.current);
        requestRef.current = null;
      }
    }
    return () => {
      if (requestRef.current) {
        cancelAnimationFrame(requestRef.current);
      }
    };
  }, [isTrackingActive]);

  // Recording toggler for webcam and manual video recording
  const toggleRecording = () => {
    if (!isTrackingActive) {
      setLoadingError("Kayıt yapabilmek için kameranın veya videonun aktif olması gerekir!");
      return;
    }

    if (isRecording) {
      // STOP RECORDING
      setIsRecording(false);
      setIsAutoProcessingVideo(false);
      const finalCount = recordingFramesCountRef.current;
      const finalDuration = (performance.now() - recordingStartTimeRef.current) / 1000;
      
      if (finalCount === 0) {
        alert("Hiçbir iskelet hareketi yakalanamadı. Kayıt yapılmadı.");
        return;
      }

      const prefix = inputSource === "video_file" ? `[Video] ${uploadedVideoFile?.name || "Klip"}` : "Mocap Kaydı";
      const rawSession: MoCapSession = {
        id: `mocap_${Date.now()}`,
        name: `${prefix} - ${new Date().toLocaleTimeString("tr-TR")}`,
        date: new Date().toLocaleDateString("tr-TR"),
        fps: Math.round(finalCount / finalDuration) || 30,
        duration: finalDuration,
        totalFrames: finalCount,
        modelType: config.modelType,
        frames: [...recordedFramesRef.current]
      };
      const newSession = applyReferencePoseToSession(rawSession, config.leadPose || "t_pose");

      setSavedClips((prev) => [newSession, ...prev]);
      setSelectedClip(newSession);
      setPlaybackFrameIndex(0);
    } else {
      // START RECORDING
      setIsRecording(true);
      setSelectedClip(null);
    }
  };

  // Format seconds into MM:SS
  const formatSeconds = (sec: number) => {
    if (isNaN(sec)) return "00:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  // Watch keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === "INPUT" || document.activeElement?.tagName === "TEXTAREA") {
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        if (inputSource === "video_file" && !isRecording) {
          toggleVideoPlayback();
        } else {
          toggleRecording();
        }
      } else if (e.code === "KeyT") {
        e.preventDefault();
        setShowWebcamVideo((v) => !v);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isTrackingActive, isRecording, landmarker, inputSource]);

  // Handle Playback Loop for selected saved clip
  useEffect(() => {
    if (isPlayingback && selectedClip) {
      const intervalMs = 1000 / selectedClip.fps;
      
      playbackTimerRef.current = window.setInterval(() => {
        setPlaybackFrameIndex((prevIdx) => {
          const nextIdx = prevIdx + 1;
          if (nextIdx >= selectedClip.totalFrames) {
            return 0;
          }
          return nextIdx;
        });
      }, intervalMs);
    } else {
      if (playbackTimerRef.current) {
        clearInterval(playbackTimerRef.current);
        playbackTimerRef.current = null;
      }
    }

    return () => {
      if (playbackTimerRef.current) {
        clearInterval(playbackTimerRef.current);
      }
    };
  }, [isPlayingback, selectedClip]);

  // Feed frame data from active clip into 3D preview
  const activeClipLandmarks = useMemo<LandmarkWithName[]>(() => {
    if (!selectedClip || selectedClip.frames.length === 0) return [];
    const frame = selectedClip.frames[playbackFrameIndex] || selectedClip.frames[0];
    return frame.worldLandmarks;
  }, [selectedClip, playbackFrameIndex]);

  // Delete clip from list
  const deleteClip = (id: string) => {
    setSavedClips((prev) => prev.filter((c) => c.id !== id));
    if (selectedClip?.id === id) {
      setSelectedClip(null);
      setIsPlayingback(false);
      setPlaybackFrameIndex(0);
    }
  };

  // Rename a clip
  const renameClip = (id: string, newName: string) => {
    setSavedClips((prev) =>
      prev.map((c) => (c.id === id ? { ...c, name: newName } : c))
    );
    if (selectedClip?.id === id) {
      setSelectedClip((prev) => (prev ? { ...prev, name: newName } : null));
    }
  };

  // Direct file downloads
  const triggerJSONDownload = (session: MoCapSession) => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(session, null, 2));
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", dataStr);
    const cleanSessionName = session.name.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    downloadAnchor.setAttribute("download", `${cleanSessionName}_skeletal_mocap.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const triggerCSVDownload = (session: MoCapSession) => {
    const csvContent = generateCSVExport(session);
    const dataStr = "data:text/csv;charset=utf-8," + encodeURIComponent(csvContent);
    const downloadAnchor = document.createElement("a");
    downloadAnchor.setAttribute("href", dataStr);
    const cleanSessionName = session.name.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    downloadAnchor.setAttribute("download", `${cleanSessionName}_world_landmarks.csv`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    setCsvCopied(true);
    setTimeout(() => setCsvCopied(false), 2000);
  };

  // Copy code helpers
  const copyBlenderScript = () => {
    if (!selectedClip) return;
    let codeStr = "";
    const mockFileName = `${selectedClip.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_skeletal_mocap.json`;
    if (exportTab === "blender_full_bones") {
      codeStr = generateBlenderFullBonesScript(selectedClip, mockFileName);
    } else if (exportTab === "blender_r15") {
      codeStr = generateBlenderR15BonesScript(selectedClip, mockFileName);
    } else if (exportTab === "blender_r6") {
      codeStr = generateBlenderR6BonesScript(selectedClip, mockFileName);
    } else if (exportTab === "blender_points") {
      codeStr = generateBlenderPointsScript(selectedClip, mockFileName);
    }

    navigator.clipboard.writeText(codeStr).then(() => {
      setScriptCopied(true);
      setTimeout(() => setScriptCopied(false), 2000);
    });
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-indigo-500 selection:text-white" id="main-mocap-layout">
      {/* 🚀 Header */}
      <header className="border-b border-slate-900 bg-slate-950/90 backdrop-blur-md sticky top-0 z-50 px-6 py-3.5" id="app-header">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-600 rounded-xl text-white shadow-lg shadow-indigo-500/20 flex-shrink-0">
              <Workflow className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight bg-gradient-to-r from-white via-indigo-100 to-indigo-300 bg-clip-text text-transparent">
                  MediaPipe Iskelet Takipçi & Blender Exporter
                </h1>
                <span className="hidden sm:inline-block px-2 py-0.5 bg-indigo-950 border border-indigo-800 text-indigo-300 font-mono text-[10px] rounded-full uppercase">
                  MP4 + Webcam
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Kamera veya MP4 video dosyasından yapay zeka ile 3D kemik iskeleti yakalama ve Blender'a fırınlama
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Input Source Toggle Tabs */}
            <div className="flex items-center bg-slate-900 p-1 rounded-xl border border-slate-800">
              <button
                onClick={switchToWebcam}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                  inputSource === "webcam"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Camera className="w-3.5 h-3.5" /> Canlı Kamera
              </button>
              <button
                onClick={() => {
                  if (videoRef.current && videoRef.current.srcObject) {
                    const stream = videoRef.current.srcObject as MediaStream;
                    stream.getTracks().forEach((track) => track.stop());
                    videoRef.current.srcObject = null;
                  }
                  setInputSource("video_file");
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-all cursor-pointer ${
                  inputSource === "video_file"
                    ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/30"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <FileVideo className="w-3.5 h-3.5" /> Video Yükle (MP4)
              </button>
            </div>

            {/* Status indicator badge */}
            <div className="hidden sm:flex items-center gap-2 bg-slate-900/60 px-3 py-1.5 rounded-lg border border-slate-800">
              <span className={`w-2 h-2 rounded-full ${isRecording ? "bg-red-500 animate-ping" : isTrackingActive ? "bg-emerald-500" : "bg-slate-700"}`}></span>
              <span className="font-mono text-xs text-slate-400 uppercase tracking-wider">
                {isRecording ? "KAYDEDİLİYOR" : isTrackingActive ? `${activeTrackingFps} FPS` : "HAZIR"}
              </span>
            </div>
          </div>
        </div>
      </header>

      {/* ⚠️ Error Alert Banner */}
      {loadingError && (
        <div className="bg-red-950/90 border-b border-red-900 text-red-200 px-6 py-3 text-xs flex items-center justify-between gap-4 animate-fadeIn" id="tracker-error-alert">
          <div className="flex items-center gap-2 max-w-5xl">
            <span className="font-bold flex-shrink-0 px-2 py-0.5 bg-red-800 text-white rounded text-[11px]">Hata:</span>
            <span>{loadingError}</span>
          </div>
          <button
            onClick={() => setLoadingError(null)}
            className="text-red-400 hover:text-white font-bold px-2 py-1 rounded hover:bg-red-900/30 cursor-pointer"
          >
            Kapat
          </button>
        </div>
      )}

      {/* 🔮 MAIN WORKSPACE */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6" id="mocap-workstation">
        
        {/* LEFT COLUMN: VIEWPORTS & TIMELINE (lg:col-span-7) */}
        <div className="lg:col-span-7 flex flex-col gap-5" id="left-workspace-viewport-column">
          
          {/* Active Viewport Header */}
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
              <Layers2 className="w-4 h-4 text-indigo-400" />
              {selectedClip ? "Klip İzleme & Playback" : inputSource === "video_file" ? "Video Takip Görünümü (MP4)" : "Canlı Kamera Takip Görünümü"}
            </h2>
            {selectedClip && (
              <button
                onClick={() => {
                  setSelectedClip(null);
                  setIsPlayingback(false);
                  setPlaybackFrameIndex(0);
                  if (inputSource === "video_file" && videoRef.current) {
                    videoRef.current.play();
                    setIsVideoPlaying(true);
                    setIsTrackingActive(true);
                  }
                }}
                className="text-xs bg-slate-900 border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white px-3 py-1.5 rounded-lg flex items-center gap-1.5 cursor-pointer duration-150 shadow-sm"
              >
                <RotateCcw className="w-3.5 h-3.5 text-indigo-400" />
                {inputSource === "video_file" ? "Videoya Geri Dön" : "Canlı Kameraya Dön"}
              </button>
            )}
          </div>

          {/* VIEWPORTS BENTO GRID */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4" id="viewports-bento-grid">
            
            {/* VIEWPORT 1: Input feed (Webcam OR Video File OR Dropzone) */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden relative shadow-lg flex flex-col h-[360px]" id="camera-viewport-card">
              <div className="bg-slate-950/80 px-4 py-2 border-b border-slate-800 flex items-center justify-between text-xs z-20">
                <span className="font-mono text-slate-300 flex items-center gap-1.5 truncate max-w-[200px]">
                  {inputSource === "video_file" ? (
                    <>
                      <Film className="w-3.5 h-3.5 text-indigo-400 flex-shrink-0" />
                      <span className="truncate">{uploadedVideoFile ? uploadedVideoFile.name : "Video Seçilmedi"}</span>
                    </>
                  ) : (
                    <>
                      <Video className="w-3.5 h-3.5 text-indigo-400 flex-shrink-0" />
                      <span>Web Kamerası</span>
                    </>
                  )}
                </span>
                
                <div className="flex items-center gap-1.5">
                  {inputSource === "video_file" && (
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="px-2 py-1 rounded bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 border border-indigo-500/40 text-[10px] font-medium duration-150 cursor-pointer flex items-center gap-1"
                    >
                      <Upload className="w-3 h-3" /> Yeni Video
                    </button>
                  )}
                  
                  {isTrackingActive && (
                    <button
                      onClick={() => setShowWebcamVideo(!showWebcamVideo)}
                      title={showWebcamVideo ? "Görüntüyü Gizle (Yalnızca İskelet)" : "Görüntüyü Aç"}
                      className="p-1 rounded bg-slate-900 text-slate-300 hover:text-white border border-slate-700 hover:bg-slate-800 duration-150 cursor-pointer"
                    >
                      {showWebcamVideo ? <VideoOff className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>
              </div>

              {/* Viewport Screen Content */}
              <div className="flex-1 bg-slate-950 relative flex items-center justify-center overflow-hidden h-full">
                
                {/* Loader Overlay */}
                {isModelLoading && (
                  <div className="absolute inset-x-0 inset-y-0 bg-slate-950/95 backdrop-blur-sm flex flex-col items-center justify-center text-center p-6 z-30">
                    <div className="relative mb-3 flex items-center justify-center">
                      <div className="absolute w-12 h-12 border-4 border-indigo-500/20 rounded-full animate-pulse"></div>
                      <RotateCw className="w-8 h-8 text-indigo-500 animate-spin" />
                    </div>
                    <span className="text-sm font-semibold mb-1 text-slate-200">MediaPipe AI Modelleri Yükleniyor</span>
                    <span className="text-xs text-slate-500 font-mono progress-text max-w-sm">{loadingStep}</span>
                  </div>
                )}

                {/* Video Dropzone / Empty State when in video_file mode and no video loaded */}
                {inputSource === "video_file" && !uploadedVideoUrl && !selectedClip && (
                  <div
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className={`absolute inset-0 flex flex-col items-center justify-center p-6 text-center cursor-pointer transition-all z-10 select-none ${
                      isDraggingOver
                        ? "bg-indigo-950/50 border-2 border-dashed border-indigo-400"
                        : "bg-slate-950 hover:bg-slate-900/50"
                    }`}
                  >
                    <div className="w-16 h-16 bg-slate-900 rounded-2xl border border-slate-800 flex items-center justify-center text-indigo-400 mb-3 shadow-inner">
                      <Upload className="w-7 h-7" />
                    </div>
                    <p className="text-xs text-slate-200 font-semibold mb-1">
                      MP4 veya WebM Videonuzu Buraya Sürükleyin
                    </p>
                    <p className="text-[11px] text-slate-500 max-w-xs mb-3">
                      veya bilgisayarınızdan bir video dosyası seçmek için tıklayın
                    </p>
                    <span className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 duration-150 font-medium text-xs text-white rounded-xl shadow-lg shadow-indigo-600/20 flex items-center gap-1.5">
                      <FileVideo className="w-3.5 h-3.5" /> Video Dosyası Seç
                    </span>
                  </div>
                )}

                {/* Webcam Offline Banner */}
                {inputSource === "webcam" && !isTrackingActive && !selectedClip && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-950 z-10 select-none">
                    <div className="w-16 h-16 bg-slate-900 rounded-2xl border border-slate-800 flex items-center justify-center text-indigo-400/60 mb-3">
                      <Camera className="w-8 h-8" />
                    </div>
                    <p className="text-xs text-slate-300 font-medium max-w-xs mb-4">
                      Vücut hareketlerini canlı yakalamak için kameranızı başlatın
                    </p>
                    <button
                      onClick={startTracking}
                      disabled={isModelLoading}
                      className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 duration-150 font-medium text-xs text-white rounded-xl shadow-lg shadow-indigo-600/20 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Kamerayı Başlat
                    </button>
                  </div>
                )}

                {/* Selected Clip Playback Splash Banner */}
                {selectedClip && !isTrackingActive && (
                  <div className="absolute inset-0 bg-slate-900/60 flex flex-col items-center justify-center text-center p-4 select-none z-10 border border-dashed border-indigo-500/20">
                    <Workflow className="w-10 h-10 text-indigo-400/50 mb-2 animate-pulse" />
                    <span className="text-xs font-semibold text-indigo-300 uppercase tracking-widest">{selectedClip.name}</span>
                    <span className="text-[10px] font-mono text-slate-400 mt-1">
                      Kare: {playbackFrameIndex + 1} / {selectedClip.totalFrames} • Model: {selectedClip.modelType.toUpperCase()}
                    </span>
                    <p className="text-[10px] text-slate-400 max-w-[220px] mt-2 italic leading-relaxed">
                      İskelet hareketi sağdaki 3D Mocap sahnesinde simüle ediliyor.
                    </p>
                  </div>
                )}

                {/* Auto-Processing Progress Overlay */}
                {isAutoProcessingVideo && (
                  <div className="absolute inset-0 bg-slate-950/90 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center z-20">
                    <div className="relative mb-3 flex items-center justify-center">
                      <RotateCw className="w-8 h-8 text-indigo-400 animate-spin" />
                    </div>
                    <span className="text-sm font-bold text-white mb-1">
                      Video Yapay Zeka ile Analiz Ediliyor
                    </span>
                    <span className="text-xs font-mono text-indigo-300 mb-1">
                      %{autoProcessProgress} Tamamlandı
                    </span>
                    <span className="text-[11px] font-mono text-emerald-400 mb-3">
                      Kare: {autoProcessStats.current} / {autoProcessStats.total} • Hedef Hız: {autoProcessStats.fps} FPS
                    </span>
                    <div className="w-56 bg-slate-800 rounded-full h-2 overflow-hidden mb-3 shadow-inner">
                      <div 
                        className="bg-gradient-to-r from-indigo-500 via-sky-400 to-emerald-400 h-full transition-all duration-150"
                        style={{ width: `${autoProcessProgress}%` }}
                      ></div>
                    </div>
                    <button
                      onClick={cancelAutoProcessVideo}
                      className="px-3 py-1 bg-red-950/70 hover:bg-red-900 border border-red-800 text-red-300 hover:text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer duration-150"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Analizi İptal Et
                    </button>
                  </div>
                )}

                {/* Real HTML5 Video element */}
                <video
                  ref={videoRef}
                  id="main-video-element"
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-contain select-none pointer-events-none transition-opacity duration-300 ${
                    showWebcamVideo && (isTrackingActive || uploadedVideoUrl) ? "opacity-100" : "opacity-0 absolute max-h-0"
                  } ${config.mirrorMode && inputSource === "webcam" ? "scale-x-[-1]" : ""}`}
                />

                {/* Overlaid 2D Drawing Canvas */}
                <canvas
                  ref={overlayCanvasRef}
                  className={`w-full h-full object-contain select-none pointer-events-none transition-transform z-10 absolute inset-0 ${
                    config.mirrorMode && inputSource === "webcam" ? "scale-x-[-1]" : ""
                  }`}
                />
              </div>
            </div>

            {/* VIEWPORT 2: Realtime 3D Orbit Armature Skeleton */}
            <div className="h-[360px]" id="mocap-stage-3d-card">
              <SkeletonPreview3D
                landmarks={selectedClip ? activeClipLandmarks : liveLandmarks}
                height={360}
                showLabels={false}
                rigType={rigType}
                onResetOrigin={resetRootOrigin}
              />
            </div>

          </div>

          {/* HIDDEN FILE INPUT */}
          <input
            type="file"
            ref={fileInputRef}
            accept="video/mp4,video/webm,video/quicktime,video/*"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files[0]) {
                handleVideoUpload(e.target.files[0]);
              }
            }}
          />

          {/* TIMELINE / CONTROLS PANEL */}
          <div className="bg-slate-900 rounded-2xl border border-slate-800 p-4 shadow-lg flex flex-col gap-3" id="timeline-controls-panel">
            
            {selectedClip ? (
              // CLIP PLAYBACK TIMELINE
              <div className="flex flex-col gap-2.5 animate-fadeIn" id="clip-playback-controls">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium text-slate-300 flex items-center gap-1.5">
                      <Workflow className="w-3.5 h-3.5 text-indigo-400" />
                      Aktif Klip Zaman Çizelgesi
                    </span>
                    {playbackFrameIndex === 0 && selectedClip.frames[0]?.isReferencePose && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 flex items-center gap-1 animate-pulse">
                        <Sparkles className="w-2.5 h-2.5" />
                        1. Kare: {selectedClip.leadPose === "a_pose" ? "A-Pose (45°)" : "T-Pose (Yatay)"} (Model Bağlama Duruşu)
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-indigo-400">
                    {playbackFrameIndex + 1} / {selectedClip.totalFrames} Kare ({((playbackFrameIndex) / selectedClip.fps).toFixed(2)}s / {selectedClip.duration.toFixed(2)}s)
                  </span>
                </div>
                
                {/* Scrubbing slider */}
                <input
                  type="range"
                  min={0}
                  max={selectedClip.totalFrames - 1}
                  value={playbackFrameIndex}
                  onChange={(e) => {
                    setIsPlayingback(false);
                    setPlaybackFrameIndex(parseInt(e.target.value));
                  }}
                  className="w-full accent-indigo-500 cursor-pointer h-1.5 bg-slate-950 rounded-lg appearance-none"
                />

                {/* Playback action controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 mt-1">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setIsPlayingback(!isPlayingback)}
                      className={`px-3 py-1.5 rounded-lg border flex items-center gap-1.5 text-xs cursor-pointer duration-150 ${
                        isPlayingback
                          ? "bg-slate-950 border-slate-700 text-indigo-400 hover:text-white"
                          : "bg-indigo-600 border-indigo-500 text-white hover:bg-indigo-500"
                      }`}
                    >
                      {isPlayingback ? (
                        <>
                          <Pause className="w-3.5 h-3.5 fill-indigo-400" /> Duraklat
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 fill-white" /> Oynat
                        </>
                      )}
                    </button>
                    
                    <button
                      onClick={() => {
                        setIsPlayingback(false);
                        setPlaybackFrameIndex(0);
                      }}
                      className="px-2.5 py-1.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-lg text-xs text-slate-400 hover:text-white cursor-pointer duration-150 flex items-center gap-1"
                      title="1. kareye git (T-Pose / A-Pose başlangıcı)"
                    >
                      <RotateCcw className="w-3 h-3" /> 1. Kare
                    </button>

                    {/* Quick 1st Frame Pose selector for this clip */}
                    <div className="flex items-center gap-1 bg-slate-950 px-2 py-1 rounded-lg border border-slate-800 text-[11px]">
                      <span className="text-[10px] text-slate-400 flex items-center gap-1">
                        <Sparkles className="w-2.5 h-2.5 text-amber-400" /> 1. Kare:
                      </span>
                      <button
                        type="button"
                        onClick={() => changeClipLeadPose(selectedClip, "t_pose")}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                          (selectedClip.leadPose === "t_pose" || (!selectedClip.leadPose && selectedClip.frames[0]?.isReferencePose))
                            ? "bg-amber-500/30 text-amber-200 border border-amber-500/40"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                        title="1. kareyi T-Pose yap"
                      >
                        T-Pose
                      </button>
                      <button
                        type="button"
                        onClick={() => changeClipLeadPose(selectedClip, "a_pose")}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                          selectedClip.leadPose === "a_pose"
                            ? "bg-amber-500/30 text-amber-200 border border-amber-500/40"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                        title="1. kareyi A-Pose yap"
                      >
                        A-Pose
                      </button>
                      <button
                        type="button"
                        onClick={() => changeClipLeadPose(selectedClip, "none")}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer transition-colors ${
                          (selectedClip.leadPose === "none" || (!selectedClip.leadPose && !selectedClip.frames[0]?.isReferencePose))
                            ? "bg-slate-800 text-slate-300"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                        title="1. karedeki referansı kaldır, direkt hareketi başlat"
                      >
                        Yok
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => triggerCSVDownload(selectedClip)}
                      className="px-2.5 py-1.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 rounded-lg text-xs font-mono text-slate-300 hover:text-white flex items-center gap-1.5 cursor-pointer duration-150"
                    >
                      <Download className="w-3.5 h-3.5 text-emerald-400" />
                      CSV İndir
                    </button>
                    <button
                      onClick={() => triggerJSONDownload(selectedClip)}
                      className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 border border-indigo-500 rounded-lg text-xs font-mono text-white flex items-center gap-1.5 cursor-pointer duration-150 shadow-md shadow-indigo-600/20"
                    >
                      <Download className="w-3.5 h-3.5 text-indigo-200" />
                      JSON İndir
                    </button>
                  </div>
                </div>
              </div>
            ) : inputSource === "video_file" && uploadedVideoUrl ? (
              // VIDEO FILE CONTROLS
              <div className="flex flex-col gap-2.5 animate-fadeIn" id="video-file-controls">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-slate-300 flex items-center gap-1.5">
                    <FileVideo className="w-3.5 h-3.5 text-indigo-400" />
                    Video Oynatma & Hareket Analizi
                  </span>
                  <span className="font-mono text-indigo-400">
                    {formatSeconds(videoCurrentTime)} / {formatSeconds(videoDuration)}
                  </span>
                </div>

                {/* Video Scrubber */}
                <input
                  type="range"
                  min={0}
                  max={videoDuration || 1}
                  step={0.05}
                  value={videoCurrentTime}
                  onChange={handleVideoSeek}
                  className="w-full accent-indigo-500 cursor-pointer h-1.5 bg-slate-950 rounded-lg appearance-none"
                />

                {/* Video Controls Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 mt-1">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={toggleVideoPlayback}
                      className={`px-3 py-1.5 rounded-lg border flex items-center gap-1.5 text-xs font-medium cursor-pointer duration-150 ${
                        isVideoPlaying
                          ? "bg-slate-950 border-slate-700 text-indigo-400 hover:text-white"
                          : "bg-indigo-600 border-indigo-500 text-white hover:bg-indigo-500"
                      }`}
                    >
                      {isVideoPlaying ? (
                        <>
                          <Pause className="w-3.5 h-3.5 fill-indigo-400" /> Duraklat
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 fill-white" /> Oynat
                        </>
                      )}
                    </button>

                    <button
                      onClick={rewindVideo}
                      className="px-2.5 py-1.5 bg-slate-950 hover:bg-slate-800 border border-slate-800 rounded-lg text-xs text-slate-400 hover:text-white cursor-pointer duration-150 flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" /> Başa Al
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* AUTO-ANALYZE WHOLE VIDEO BUTTON */}
                    <button
                      onClick={startAutoProcessVideo}
                      disabled={isAutoProcessingVideo}
                      className="px-3.5 py-1.5 bg-gradient-to-r from-indigo-600 to-emerald-600 hover:from-indigo-500 hover:to-emerald-500 text-white font-semibold text-xs rounded-lg shadow-md shadow-indigo-600/20 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      title="Videoyu baştan sona otomatik oynatarak tüm hareketleri bir kerede yakalar ve Blender scriptini oluşturur"
                    >
                      <Sparkles className="w-3.5 h-3.5 animate-pulse" />
                      Tüm Videoyu Analiz Et ve Kaydet
                    </button>

                    {/* MANUAL RECORD BUTTON */}
                    <button
                      onClick={toggleRecording}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer duration-150 ${
                        isRecording
                          ? "bg-red-600 hover:bg-red-500 text-white animate-pulse"
                          : "bg-slate-950 hover:bg-slate-800 text-red-400 border border-red-900/40"
                      }`}
                    >
                      {isRecording ? (
                        <>
                          <Square className="w-3 h-3 fill-white" /> Kaydı Durdur ({uiRecordCount})
                        </>
                      ) : (
                        <>
                          <div className="w-2 h-2 rounded-full bg-red-500 animate-ping"></div> Manuel Kayıt
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              // LIVE CAMERA RECORDING BAR
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 py-1" id="mocap-live-recording-summary">
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-xl border flex items-center justify-center ${isRecording ? "bg-red-950/40 border-red-800 text-red-500 animate-pulse" : "bg-slate-950 border-slate-800 text-slate-400"}`}>
                    <Clock className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-medium text-slate-400">Canlı MoCap Verisi</div>
                    <div className="text-sm font-mono font-bold mt-0.5">
                      {isRecording ? (
                        <span className="text-red-500">
                          {uiRecordCount} Kare ({((uiRecordCount) / (config.targetFps || 30)).toFixed(2)}s) kaydediliyor...
                        </span>
                      ) : (
                        <span className="text-slate-300">
                          {isTrackingActive ? "Kamera açık, kayıt bekleniyor" : "Kamera kapalı"}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {isTrackingActive ? (
                  <button
                    onClick={toggleRecording}
                    className={`px-5 py-2.5 rounded-xl font-semibold text-xs transition-all duration-200 shadow-lg flex items-center justify-center gap-2 cursor-pointer ${
                      isRecording
                        ? "bg-red-600 hover:bg-red-500 text-white shadow-red-600/25 animate-pulse"
                        : "bg-indigo-600 hover:bg-indigo-500 text-white shadow-indigo-600/35"
                    }`}
                  >
                    {isRecording ? (
                      <>
                        <Square className="w-4 h-4 fill-white" /> Kaydı Durdur (Space)
                      </>
                    ) : (
                      <>
                        <div className="w-2.5 h-2.5 rounded-full bg-white animate-ping"></div> Kaydı Başlat (Space)
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    onClick={startTracking}
                    className="px-5 py-2.5 bg-slate-950 hover:bg-slate-800 text-indigo-400 border border-slate-800 hover:border-slate-700 duration-150 font-semibold text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" /> Kamerayı Başlat
                  </button>
                )}
              </div>
            )}
          </div>

          {/* HARDWARE OPTIMIZATION NOTE */}
          <div className="bg-slate-900/40 rounded-xl border border-slate-800/60 p-4 text-xs font-mono text-slate-400 leading-relaxed flex items-start gap-2.5" id="low-spec-note">
            <Zap className="w-5 h-5 text-indigo-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-slate-300 font-semibold mb-1">
                İşlemci ve Donanım Optimizasyonları (Performans & Doğruluk)
              </p>
              <ul className="list-disc list-inside mt-1 space-y-1 text-[11px] text-slate-400">
                <li>
                  <b className="text-slate-300">MP4 Video Desteği:</b> Web kamerası açmadan, bilgisayarınızdan doğrudan dans/spor/hareket videosu yükleyerek tüm kareleri otomatik fırınlayabilirsiniz.
                </li>
                <li>
                  <b className="text-slate-300">OneEuro Filtresi:</b> Titremeler (shaking) ve ani sıçramalar kaydedilmeden önce filtrelenerek pürüzsüzleştirilir.
                </li>
                <li>
                  <b className="text-slate-300">Kopmayan Kemikler:</b> Blender'a aktarılan iskeletlerde tüm eklemler birbirine bağlıdır, arkanızı döndüğünüzde gövde 360 derece döner.
                </li>
              </ul>
            </div>
          </div>

        </div>

        {/* RIGHT COLUMN: CONTROL PANEL & EXPORTS (lg:col-span-5) */}
        <div className="lg:col-span-5 flex flex-col gap-6" id="right-workspace-control-column">
          
          {/* CONFIGURATION CARD */}
          <div className="bg-slate-900 rounded-2xl border border-slate-800 p-5 shadow-lg flex flex-col gap-4" id="tracking-settings-card">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-semibold tracking-wide uppercase flex items-center gap-1.5">
                <Settings className="w-4 h-4 text-indigo-400" />
                Takip & Model Ayarları
              </h3>
              
              {inputSource === "webcam" && (
                !isTrackingActive ? (
                  <button
                    onClick={startTracking}
                    className="text-xs text-indigo-400 hover:text-white font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" /> Kamerayı Aç
                  </button>
                ) : (
                  <button
                    onClick={stopTracking}
                    className="text-xs text-red-400 hover:text-white font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <CameraOff className="w-3.5 h-3.5" /> Kamerayı Kapat
                  </button>
                )
              )}
            </div>

            <div className="flex flex-col gap-4" id="config-form">
              {/* Row 1: Model version selection */}
              <div>
                <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
                  MediaPipe Model Karmaşıklığı
                </label>
                <div className="grid grid-cols-3 gap-1.5" id="model-density-picker">
                  {(["lite", "full", "heavy"] as const).map((type) => (
                    <button
                      key={type}
                      onClick={() => setConfig({ ...config, modelType: type })}
                      className={`py-2 text-xs font-semibold rounded-lg capitalize border cursor-pointer duration-150 ${
                        config.modelType === type
                          ? "bg-indigo-600/40 border-indigo-500 text-white shadow-md font-bold"
                          : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {type === "lite" ? "Lite ⚡" : type === "heavy" ? "Heavy 🔍" : "Full ⚖️"}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-slate-500 mt-1 italic">
                  * Lite: En hızlı modeldir. Heavy: Derinlik hassasiyeti en yüksek modeldir.
                </p>
              </div>

              {/* Row 2: Resolution & FPS */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
                    Kamera Çözünürlüğü
                  </label>
                  <select
                    value={config.resolution}
                    onChange={(e) => {
                      const res = e.target.value as "qvga" | "vga" | "hd";
                      setConfig({ ...config, resolution: res });
                      if (isTrackingActive && inputSource === "webcam") {
                        setTimeout(() => {
                          stopTracking();
                          setTimeout(startTracking, 300);
                        }, 50);
                      }
                    }}
                    className="w-full bg-slate-950 border border-slate-800 text-slate-300 font-semibold text-xs py-2 px-3 rounded-lg focus:outline-none focus:border-indigo-500 cursor-pointer"
                  >
                    <option value="qvga">320x240 (Hızlı)</option>
                    <option value="vga">640x480 (Dengeli)</option>
                    <option value="hd">1280x720 (Net/Yüksek)</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
                    FPS Yakalama Sınırı
                  </label>
                  <select
                    value={config.targetFps}
                    onChange={(e) => setConfig({ ...config, targetFps: parseInt(e.target.value) })}
                    className="w-full bg-slate-950 border border-slate-800 text-slate-300 font-semibold text-xs py-2 px-3 rounded-lg focus:outline-none focus:border-indigo-500 cursor-pointer"
                  >
                    <option value={15}>15 FPS (Hafif)</option>
                    <option value={24}>24 FPS (Sinematik)</option>
                    <option value={30}>30 FPS (Standart)</option>
                    <option value={0}>Sınırsız (Maksimum)</option>
                  </select>
                </div>
              </div>

              {/* Row 3: Filter Responsiveness (Latency / Dance mode) */}
              <div>
                <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-1.5 flex items-center justify-between">
                  <span>Tepki Hızı & Gecikme Filtresi</span>
                  <span className="text-emerald-400 text-[10px] font-mono">
                    {config.filterResponsiveness === "dance" ? "Sıfır Gecikme ⚡" : config.filterResponsiveness === "balanced" ? "Dengeli ⚖️" : "Pürüzsüz 🛡️"}
                  </span>
                </label>
                <div className="grid grid-cols-3 gap-1.5" id="responsiveness-picker">
                  {(["dance", "balanced", "smooth"] as const).map((mode) => (
                    <button
                      key={mode}
                      onClick={() => setConfig({ ...config, filterResponsiveness: mode })}
                      className={`py-2 text-[11px] font-semibold rounded-lg border cursor-pointer duration-150 text-center ${
                        config.filterResponsiveness === mode
                          ? "bg-indigo-600/40 border-indigo-500 text-white shadow-md font-bold"
                          : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {mode === "dance" ? "Dans (Hızlı) ⚡" : mode === "balanced" ? "Dengeli ⚖️" : "Pürüzsüz 🛡️"}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-slate-500 mt-1 italic">
                  * Hızlı dans için 'Dans' veya 'Dengeli' modunu seçin.
                </p>
              </div>

              {/* Row 3.5: Anti-Jitter / Sabit Dururken Titremeyi Önleme */}
              <div>
                <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
                    Titreme Önleme (Anti-Jitter)
                  </span>
                  <span className="text-indigo-400 text-[10px] font-mono">
                    {config.antiJitterStrength === "strong" ? "Kaya Gibi Sabit 🗿" : config.antiJitterStrength === "off" ? "Kapalı ❌" : "Normal 🛡️"}
                  </span>
                </label>
                <div className="grid grid-cols-3 gap-1.5" id="antijitter-picker">
                  {(["off", "normal", "strong"] as const).map((level) => (
                    <button
                      key={level}
                      onClick={() => setConfig({ ...config, antiJitterStrength: level })}
                      className={`py-2 text-[11px] font-semibold rounded-lg border cursor-pointer duration-150 text-center ${
                        (config.antiJitterStrength || "normal") === level
                          ? "bg-indigo-600/40 border-indigo-500 text-white shadow-md font-bold"
                          : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {level === "off" ? "Kapalı" : level === "normal" ? "Normal 🛡️" : "Güçlü 🗿"}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-slate-500 mt-1 italic">
                  * Sabit dururken kemiklerin titremesini ve kamera gürültüsünü tamamen yok eder.
                </p>
              </div>

              {/* Row 4: Video Extraction FPS */}
              <div>
                <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
                  MP4 Video Analiz Hızı (Kare Sayısı)
                </label>
                <select
                  value={config.videoExtractFps || 30}
                  onChange={(e) => setConfig({ ...config, videoExtractFps: parseInt(e.target.value) })}
                  className="w-full bg-slate-950 border border-slate-800 text-slate-300 font-semibold text-xs py-2 px-3 rounded-lg focus:outline-none focus:border-indigo-500 cursor-pointer"
                >
                  <option value={24}>24 FPS (Hafif & Sinematik)</option>
                  <option value={30}>30 FPS (Akıcı & Önerilen)</option>
                  <option value={60}>60 FPS (Ultra Akıcı Dans & Spor)</option>
                </select>
                <p className="text-[10px] text-slate-500 mt-1 italic">
                  * Yüklenen videolar otomatik analiz edilirken saniyede tam olarak bu kadar kare çıkarılır.
                </p>
              </div>

              {/* Row 4.5: 1. Kare Referans Duruşu (Model Bağlama / Rigging) */}
              <div>
                <label className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block mb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    1. Kare Referans Duruşu (Rig / Model Bağlama)
                  </span>
                  <span className="text-amber-300 text-[10px] font-mono">
                    {config.leadPose === "a_pose" ? "A-Pose (45°) 🧍‍♂️" : config.leadPose === "none" ? "Kapalı ❌" : "T-Pose (Klasik) 🧍"}
                  </span>
                </label>
                <div className="grid grid-cols-3 gap-1.5" id="leadpose-picker">
                  {(["t_pose", "a_pose", "none"] as const).map((mode) => (
                    <button
                      key={mode}
                      onClick={() => setConfig({ ...config, leadPose: mode })}
                      className={`py-2 text-[11px] font-semibold rounded-lg border cursor-pointer duration-150 text-center ${
                        (config.leadPose || "t_pose") === mode
                          ? "bg-amber-500/20 border-amber-500 text-amber-200 shadow-md font-bold"
                          : "bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {mode === "t_pose" ? "T-Pose 🧍" : mode === "a_pose" ? "A-Pose 🧍‍♂️" : "Kapalı ❌"}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-slate-500 mt-1 italic">
                  * Animasyonun 1. karesine T-Pose veya A-Pose ekler; Blender'da 3D modelinizi kemiğe tek tıkla bağlamayı sağlar.
                </p>
              </div>

              {/* Row 5: Root Motion switch & scale */}
              <div className="bg-slate-950/50 p-3 rounded-lg border border-slate-800/60 flex flex-col gap-2 mt-0.5">
                <div className="flex items-center justify-between">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                      <Footprints className="w-3.5 h-3.5 text-indigo-400" />
                      Karakter Yerinde Durmasın (Root Motion)
                    </span>
                    <span className="text-[9px] text-slate-500">
                      Karakter sandalyeden kalkar, zıplar ve sahnede gezer
                    </span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={config.rootMotion}
                      onChange={(e) => setConfig({ ...config, rootMotion: e.target.checked })}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-300 after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600 peer-checked:after:bg-white"></div>
                  </label>
                </div>

                {config.rootMotion && (
                  <div className="pt-2 border-t border-slate-800/60 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[10px] text-slate-400">Yürüme/Mesafe Çarpanı:</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0.5}
                          max={2.0}
                          step={0.1}
                          value={config.rootMotionScale || 1.0}
                          onChange={(e) => setConfig({ ...config, rootMotionScale: parseFloat(e.target.value) })}
                          className="w-24 accent-indigo-500 cursor-pointer h-1 bg-slate-800 rounded appearance-none"
                        />
                        <span className="text-[10px] font-mono text-indigo-400 w-8 text-right">
                          {(config.rootMotionScale || 1.0).toFixed(1)}x
                        </span>
                      </div>
                    </div>
                    
                    {/* Calibrate / Re-zero Root Center Button */}
                    <button
                      type="button"
                      onClick={resetRootOrigin}
                      className="w-full flex items-center justify-center gap-1.5 py-1.5 px-3 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-lg text-xs font-semibold text-slate-200 transition-colors cursor-pointer shadow-sm active:scale-[0.98]"
                      title="Şu anki duruşunu merkez kabul eder"
                    >
                      <Crosshair className="w-3.5 h-3.5 text-emerald-400" />
                      Şu Anki Konumu Merkeze Sabitle (Sıfırla)
                    </button>
                  </div>
                )}
              </div>

              {/* Row 6: Mirror mode switch */}
              <div className="flex items-center justify-between bg-slate-950/50 p-3 rounded-lg border border-slate-800/60 mt-0.5">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs font-semibold text-slate-300">Ayna Modu (Mirror Video)</span>
                  <span className="text-[9px] text-slate-500">Görüntüyü yatay olarak aynalar</span>
                </div>
                <label className="relative inline-flex items-center cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={config.mirrorMode}
                    onChange={(e) => setConfig({ ...config, mirrorMode: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-300 after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-indigo-600 peer-checked:after:bg-white"></div>
                </label>
              </div>
            </div>
          </div>

          {/* SAVED CLIPS SESSION STORAGE */}
          <div className="bg-slate-900 rounded-2xl border border-slate-800 p-5 shadow-lg flex flex-col gap-4" id="mocap-history-card">
            <h3 className="text-sm font-semibold tracking-wide uppercase flex items-center gap-1.5 border-b border-slate-800 pb-3">
              <FileText className="w-4 h-4 text-indigo-400" />
              Kayıtlı MoCap Klipleri ({savedClips.length})
            </h3>

            {savedClips.length === 0 ? (
              <div className="text-center py-6 px-4 bg-slate-950 rounded-xl border border-dashed border-slate-800 select-none">
                <Workflow className="w-8 h-8 text-slate-700 mx-auto mb-2" />
                <p className="text-xs text-slate-400 font-medium">Henüz kayıtlı klip bulunmuyor.</p>
                <p className="text-[10px] text-slate-600 mt-1">
                  Kameradan kayıt alın veya bir MP4 video yükleyerek otomatik analiz ettirin.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 max-h-[190px] overflow-y-auto pr-1" id="saved-clips-container">
                {savedClips.map((clip) => {
                  const isSelected = selectedClip?.id === clip.id;
                  return (
                    <div
                      key={clip.id}
                      className={`p-3 rounded-xl border transition-all duration-150 flex items-center justify-between text-xs gap-3 ${
                        isSelected
                          ? "bg-slate-950 border-indigo-500/80 shadow-md shadow-indigo-600/10"
                          : "bg-slate-950 border-slate-800 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <input
                          type="text"
                          value={clip.name}
                          onChange={(e) => renameClip(clip.id, e.target.value)}
                          className="bg-transparent font-medium text-slate-200 border-none hover:bg-slate-900/60 p-0.5 rounded focus:bg-slate-900 focus:outline-none w-full border-b border-transparent focus:border-indigo-600"
                          title="Klibi yeniden adlandırmak için tıklayın"
                          placeholder="Klip Adı"
                        />
                        <div className="flex items-center gap-2 mt-1.5 text-[9px] font-mono text-slate-500">
                          <span className="flex items-center gap-0.5"><Calendar className="w-2.5 h-2.5" />{clip.date}</span>
                          <span className="text-slate-700">•</span>
                          <span>{clip.totalFrames} Kare</span>
                          <span className="text-slate-700">•</span>
                          <span>{clip.duration.toFixed(1)}sn ({clip.fps} FPS)</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          onClick={() => {
                            setSelectedClip(clip);
                            setPlaybackFrameIndex(0);
                            setIsPlayingback(true);
                          }}
                          title="Klibi Oynat / 3D Göster"
                          className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                            isSelected
                              ? "bg-indigo-600 text-white border-indigo-500"
                              : "bg-slate-900 text-slate-400 border-slate-800 hover:text-white"
                          }`}
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                        </button>
                        <button
                          onClick={() => triggerJSONDownload(clip)}
                          title="JSON Olarak İndir"
                          className="p-1.5 bg-slate-900 text-slate-400 border border-slate-800 hover:text-white rounded-lg cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => deleteClip(clip.id)}
                          title="Klibi Sil"
                          className="p-1.5 bg-slate-950 text-slate-500 hover:text-red-400 border border-slate-800 hover:border-red-900/40 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* BLENDER EXPORT SCRIPT PANEL */}
          <div className="bg-slate-900 rounded-2xl border border-slate-800 p-5 shadow-lg flex flex-col gap-4" id="export-pipeline-instructions-card">
            <h3 className="text-sm font-semibold tracking-wide uppercase flex items-center gap-1.5 border-b border-slate-800 pb-3">
              <Sparkles className="w-4 h-4 text-indigo-400" />
              Blender İskelet (Armature) & MoCap Aktarıcı
            </h3>

            {/* TAB SELECTOR */}
            <div className="grid grid-cols-2 md:grid-cols-4 bg-slate-950 p-1.5 rounded-xl border border-slate-800 gap-1" id="export-platform-tabs">
              <button
                type="button"
                onClick={() => setExportTab("blender_full_bones")}
                className={`py-2 px-1 text-[10px] md:text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer text-center ${
                  exportTab === "blender_full_bones"
                    ? "bg-indigo-600 text-white shadow"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                }`}
              >
                Tam İskelet (33 Kemik)
              </button>
              <button
                type="button"
                onClick={() => setExportTab("blender_r15")}
                className={`py-2 px-1 text-[10px] md:text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer text-center ${
                  exportTab === "blender_r15"
                    ? "bg-indigo-600 text-white shadow"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                }`}
              >
                R15 Kemik (15 Kemik)
              </button>
              <button
                type="button"
                onClick={() => setExportTab("blender_r6")}
                className={`py-2 px-1 text-[10px] md:text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer text-center ${
                  exportTab === "blender_r6"
                    ? "bg-indigo-600 text-white shadow"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                }`}
              >
                R6 Kemik (6 Kemik)
              </button>
              <button
                type="button"
                onClick={() => setExportTab("blender_points")}
                className={`py-2 px-1 text-[10px] md:text-xs font-semibold rounded-lg transition-all duration-150 cursor-pointer text-center ${
                  exportTab === "blender_points"
                    ? "bg-indigo-600 text-white shadow"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-900/60"
                }`}
              >
                Noktalar (Empty)
              </button>
            </div>
            
            {selectedClip ? (
              <div className="flex flex-col gap-3 animate-fadeIn" id="pipeline-active-clip-details">
                <div className="bg-slate-950 p-3 rounded-xl border border-slate-800 text-xs text-slate-300 leading-relaxed">
                  <div className="font-semibold text-slate-200 mb-1 flex items-center gap-1">
                    <Check className="w-4 h-4 text-emerald-400" />
                    Seçilen Klip: <span className="text-indigo-400 font-mono font-medium">{selectedClip.name}</span>
                  </div>
                  {exportTab === "blender_full_bones" ? (
                    <span>Tüm 33 eklemi (kafa, yüz, kollar, parmaklar, omurga, kalça, bacaklar, topuklar) birbirine bağlı gerçek bir <b>Armature İskeleti</b> olarak Blender'a aktarır. Kemikler kopmaz ve 360 derece dönme korumalıdır.</span>
                  ) : exportTab === "blender_r15" ? (
                    <span>15 parçalı anatomik insan iskeleti standardında birbirine bağlı <b>saf kemikler</b> oluşturur. Arkanızı döndüğünüzde gövde ve uzuvlar 360 derece döner.</span>
                  ) : exportTab === "blender_r6" ? (
                    <span>Sadece <b>6 temel kemikten</b> oluşan (Gövde, Kafa, Sol/Sağ Kol, Sol/Sağ Bacak) sade insan iskeleti oluşturur. Takla atma ve titremeler engellenmiştir.</span>
                  ) : (
                    <span>Tüm 33 eklem noktasını Blender'da animasyonlu <b>Empty (Nokta)</b> nesneleri olarak oluşturur.</span>
                  )}
                </div>

                {/* 1st Frame Reference Pose status & toggle */}
                <div className="bg-slate-950 p-2.5 rounded-xl border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-amber-500/10 text-amber-400 rounded-lg border border-amber-500/20">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                        1. Kare: {selectedClip.leadPose === "a_pose" ? "A-Pose (45° Kollu)" : selectedClip.leadPose === "none" ? "Referans Yok (Doğrudan Hareket)" : "T-Pose (Yatay Kollu)"}
                        {selectedClip.frames[0]?.isReferencePose && (
                          <span className="text-[10px] text-amber-300 font-normal">(Model Bağlamaya Hazır)</span>
                        )}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Blender'da Frame 1'de 3D karakterinizi kemiğe bağlayabilir, Frame 2'den itibaren animasyon başlar.
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => changeClipLeadPose(selectedClip, "t_pose")}
                      className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                        selectedClip.leadPose === "t_pose" || (!selectedClip.leadPose && selectedClip.frames[0]?.isReferencePose)
                          ? "bg-amber-500/30 text-amber-200 border border-amber-500/40 font-bold"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      T-Pose 🧍
                    </button>
                    <button
                      type="button"
                      onClick={() => changeClipLeadPose(selectedClip, "a_pose")}
                      className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                        selectedClip.leadPose === "a_pose"
                          ? "bg-amber-500/30 text-amber-200 border border-amber-500/40 font-bold"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      A-Pose 🧍‍♂️
                    </button>
                    <button
                      type="button"
                      onClick={() => changeClipLeadPose(selectedClip, "none")}
                      className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
                        selectedClip.leadPose === "none" || (!selectedClip.leadPose && !selectedClip.frames[0]?.isReferencePose)
                          ? "bg-slate-800 text-slate-200 font-bold"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      Kapalı ❌
                    </button>
                  </div>
                </div>

                {/* Script Code Block */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[10px] font-mono font-semibold uppercase text-slate-500 tracking-wider">
                      Blender 3.6 / 4.x Uyumlu Python Script
                    </span>
                    <button
                      onClick={copyBlenderScript}
                      className="text-[10px] font-semibold bg-indigo-600 hover:bg-indigo-500 duration-150 text-white py-1 px-2.5 rounded-lg flex items-center gap-1 cursor-pointer shadow-sm"
                    >
                      {scriptCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      {scriptCopied ? "Kopyalandı!" : "Kodu Kopyala"}
                    </button>
                  </div>
                  
                  <div className="bg-slate-950 rounded-xl border border-slate-800 p-3 font-mono text-[10px] max-h-[170px] overflow-y-auto relative text-slate-400 leading-normal scrollbar-thin">
                    <pre>
                      {exportTab === "blender_full_bones"
                        ? generateBlenderFullBonesScript(selectedClip, `${selectedClip.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_skeletal_mocap.json`)
                        : exportTab === "blender_r15"
                        ? generateBlenderR15BonesScript(selectedClip, `${selectedClip.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_skeletal_mocap.json`)
                        : exportTab === "blender_r6"
                        ? generateBlenderR6BonesScript(selectedClip, `${selectedClip.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_skeletal_mocap.json`)
                        : generateBlenderPointsScript(selectedClip, `${selectedClip.name.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_skeletal_mocap.json`)
                      }
                    </pre>
                  </div>
                </div>

                {/* Quick tutorial instructions */}
                <div className="flex flex-col gap-2 bg-slate-950/50 p-3 rounded-xl border border-slate-800 text-xs leading-relaxed text-slate-400" id="blender-guides">
                  <span className="font-semibold text-slate-300 flex items-center gap-1"><Info className="w-3.5 h-3.5 text-indigo-400" /> Blender 3.6+ Çalıştırma Adımları</span>
                  <ol className="list-decimal list-inside text-[11px] space-y-1 text-slate-400 pl-1">
                    <li>
                      <b>"Kodu Kopyala"</b> butonuna basarak Python kodunu kopyalayın.
                    </li>
                    <li>
                      Blender'ı açın ve üst menüden <span className="text-indigo-300 font-semibold">Scripting</span> sekmesine geçin.
                    </li>
                    <li>
                      <b>"New"</b> butonuna basıp yeni bir metin dosyası açın ve kodu yapıştırın.
                    </li>
                    <li>
                      Üstteki <b>"Run Script"</b> (Oynat) butonuna basın.
                    </li>
                    <li>
                      <b>Sonuç:</b> Blender 3.6 / 4.x'te hiçbir hata almadan kemik iskeleti oluşur ve animasyon doğrudan kemiklere fırınlanır (Bake). Bu kemikleri istediğiniz 3D modele doğrudan bağlayabilirsiniz!
                    </li>
                  </ol>
                </div>
              </div>
            ) : (
              <div className="text-center py-8 px-4 bg-slate-950 rounded-xl border border-dashed border-slate-800 select-none text-slate-500 leading-relaxed text-xs">
                <Sparkles className="w-8 h-8 text-slate-700 mx-auto mb-2" />
                Blender kodunu üretmek için bir MP4 video analiz ettirin veya canlı kameradan kayıt alın!
              </div>
            )}
          </div>

        </div>

      </main>

      {/* FOOTER */}
      <footer className="border-t border-slate-900 bg-slate-950/80 px-6 py-3.5 mt-auto text-slate-500 text-xs" id="app-footer-grid">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-center md:justify-between gap-3 text-center md:text-left">
          <p>
            MediaPipe Pose Landmarker • MP4 Video Yükleme & Canlı Web Kamerası • Blender 3.6+ Uyumlu Kemik Hiyerarşisi
          </p>
          <div className="flex justify-center md:justify-end gap-4 text-[10px] font-mono text-indigo-400 uppercase">
            <span>3D BONE ARMATURE SYSTEM</span>
            <span>•</span>
            <span>BLENDER COMPATIBLE</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
