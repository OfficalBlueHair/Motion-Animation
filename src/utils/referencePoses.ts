/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { LandmarkWithName, MoCapFrame, MoCapSession, LANDMARK_NAMES } from "../types";

/**
 * Generate standard 3D metric world landmarks for Humanoid T-Pose & A-Pose.
 * These are mathematically aligned to standard Blender / Maya / Unreal Engine humanoid rest poses.
 * 
 * MediaPipe World Coordinates:
 * - Origin (0,0,0) is at Mid-Hips.
 * - Y axis: negative is UP towards head (-0.7m), positive is DOWN towards feet (+0.85m).
 * - X axis: positive is character's LEFT, negative is character's RIGHT.
 * - Z axis: negative is FORWARD, positive is BACKWARD.
 */
export function generateReferencePoseLandmarks(poseType: "t_pose" | "a_pose"): {
  landmarks: LandmarkWithName[];
  worldLandmarks: LandmarkWithName[];
} {
  const isA = poseType === "a_pose";

  // Raw world landmarks definition for all 33 MediaPipe joints
  // [x, y, z] in meters relative to mid-hip (0,0,0)
  const coords: { [id: number]: [number, number, number] } = {
    // Face & Head
    0: [0.0, -0.68, -0.06], // NOSE
    1: [0.025, -0.71, -0.05], // LEFT_EYE_INNER
    2: [0.045, -0.71, -0.05], // LEFT_EYE
    3: [0.065, -0.71, -0.05], // LEFT_EYE_OUTER
    4: [-0.025, -0.71, -0.05], // RIGHT_EYE_INNER
    5: [-0.045, -0.71, -0.05], // RIGHT_EYE
    6: [-0.065, -0.71, -0.05], // RIGHT_EYE_OUTER
    7: [0.11, -0.69, 0.02], // LEFT_EAR
    8: [-0.11, -0.69, 0.02], // RIGHT_EAR
    9: [0.035, -0.64, -0.05], // MOUTH_LEFT
    10: [-0.035, -0.64, -0.05], // MOUTH_RIGHT

    // Shoulders
    11: [0.22, -0.48, 0.0], // LEFT_SHOULDER
    12: [-0.22, -0.48, 0.0], // RIGHT_SHOULDER

    // Arms: In T-Pose arms are horizontal (y = -0.48), in A-Pose arms are tilted 45° down
    13: isA ? [0.39, -0.31, 0.0] : [0.46, -0.48, 0.0], // LEFT_ELBOW
    14: isA ? [-0.39, -0.31, 0.0] : [-0.46, -0.48, 0.0], // RIGHT_ELBOW
    15: isA ? [0.56, -0.14, 0.0] : [0.70, -0.48, 0.0], // LEFT_WRIST
    16: isA ? [-0.56, -0.14, 0.0] : [-0.70, -0.48, 0.0], // RIGHT_WRIST

    // Hands & Fingers
    17: isA ? [0.61, -0.09, 0.01] : [0.76, -0.48, 0.01], // LEFT_PINKY
    18: isA ? [-0.61, -0.09, 0.01] : [-0.76, -0.48, 0.01], // RIGHT_PINKY
    19: isA ? [0.63, -0.07, -0.01] : [0.78, -0.48, -0.01], // LEFT_INDEX
    20: isA ? [-0.63, -0.07, -0.01] : [-0.78, -0.48, -0.01], // RIGHT_INDEX
    21: isA ? [0.59, -0.11, -0.03] : [0.74, -0.50, -0.03], // LEFT_THUMB
    22: isA ? [-0.59, -0.11, -0.03] : [-0.74, -0.50, -0.03], // RIGHT_THUMB

    // Pelvis / Hips
    23: [0.10, 0.0, 0.0], // LEFT_HIP
    24: [-0.10, 0.0, 0.0], // RIGHT_HIP

    // Legs & Knees (T-pose: parallel, A-pose: slight natural shoulder-width stance)
    25: isA ? [0.13, 0.42, 0.0] : [0.10, 0.42, 0.0], // LEFT_KNEE
    26: isA ? [-0.13, 0.42, 0.0] : [-0.10, 0.42, 0.0], // RIGHT_KNEE
    27: isA ? [0.16, 0.82, 0.0] : [0.10, 0.82, 0.0], // LEFT_ANKLE
    28: isA ? [-0.16, 0.82, 0.0] : [-0.10, 0.82, 0.0], // RIGHT_ANKLE

    // Feet
    29: isA ? [0.16, 0.84, 0.04] : [0.10, 0.84, 0.04], // LEFT_HEEL
    30: isA ? [-0.16, 0.84, 0.04] : [-0.10, 0.84, 0.04], // RIGHT_HEEL
    31: isA ? [0.17, 0.87, -0.10] : [0.10, 0.87, -0.10], // LEFT_FOOT_INDEX
    32: isA ? [-0.17, 0.87, -0.10] : [-0.10, 0.87, -0.10], // RIGHT_FOOT_INDEX
  };

  const worldLandmarks: LandmarkWithName[] = [];
  const landmarks: LandmarkWithName[] = [];

  for (let id = 0; id <= 32; id++) {
    const name = LANDMARK_NAMES[id] || `JOINT_${id}`;
    const [wx, wy, wz] = coords[id] || [0, 0, 0];

    worldLandmarks.push({
      id,
      name,
      x: wx,
      y: wy,
      z: wz,
      visibility: 1.0,
      presence: 1.0,
    });

    // Normalized 2D projection [0, 1] for canvas display (centered at 0.5, 0.5)
    // Scale factor chosen so full body fits comfortably in view
    landmarks.push({
      id,
      name,
      x: 0.5 - wx * 0.42,
      y: 0.45 + wy * 0.45,
      z: wz,
      visibility: 1.0,
      presence: 1.0,
    });
  }

  return { landmarks, worldLandmarks };
}

/**
 * Creates a dedicated MoCapFrame representing the reference rest pose.
 */
export function createReferencePoseFrame(
  poseType: "t_pose" | "a_pose",
  frameIndex: number = 0,
  timestamp: number = 0
): MoCapFrame {
  const { landmarks, worldLandmarks } = generateReferencePoseLandmarks(poseType);
  return {
    frameIndex,
    timestamp,
    landmarks,
    worldLandmarks,
    rootOffset: { x: 0, y: 0, z: 0 },
    isReferencePose: true,
  };
}

/**
 * Checks if a session already starts with a prepended reference pose frame.
 */
export function getSessionReferencePoseType(session: MoCapSession): "t_pose" | "a_pose" | null {
  if (session.frames.length > 0 && session.frames[0].isReferencePose) {
    return session.leadPose === "a_pose" ? "a_pose" : "t_pose";
  }
  return null;
}

/**
 * Prepends a T-Pose or A-Pose reference frame at Frame 0 (or Frame 1 in Blender timeline).
 * If the session already has a reference frame, it swaps it or leaves it as requested.
 * All subsequent motion frames have their frameIndex shifted cleanly.
 */
export function applyReferencePoseToSession(
  session: MoCapSession,
  poseType: "t_pose" | "a_pose" | "none"
): MoCapSession {
  // 1. First strip any existing reference pose frame to avoid stacking
  let motionFrames = session.frames.filter((f) => !f.isReferencePose);
  if (motionFrames.length === 0) {
    motionFrames = [...session.frames];
  }

  if (poseType === "none") {
    // Re-index cleanly from 0
    const cleanFrames = motionFrames.map((f, idx) => ({
      ...f,
      frameIndex: idx,
    }));
    return {
      ...session,
      frames: cleanFrames,
      totalFrames: cleanFrames.length,
      leadPose: "none",
    };
  }

  // 2. Create the reference frame at index 0
  const refFrame = createReferencePoseFrame(poseType, 0, 0);

  // 3. Shift all motion frames by 1 index and 1 frame delta time
  const frameDuration = 1 / (session.fps || 30);
  const shiftedFrames: MoCapFrame[] = motionFrames.map((f, idx) => ({
    ...f,
    frameIndex: idx + 1,
    timestamp: (idx + 1) * frameDuration,
  }));

  const allFrames = [refFrame, ...shiftedFrames];

  return {
    ...session,
    frames: allFrames,
    totalFrames: allFrames.length,
    duration: allFrames.length * frameDuration,
    leadPose: poseType,
  };
}
