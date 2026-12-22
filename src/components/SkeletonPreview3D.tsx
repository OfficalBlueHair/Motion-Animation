/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useEffect, MouseEvent, WheelEvent } from "react";
import { LandmarkWithName, SKELETON_CONNECTIONS } from "../types";
import { Rotate3d, RefreshCw, ZoomIn, ZoomOut, Crosshair } from "lucide-react";

interface SkeletonPreview3DProps {
  landmarks: LandmarkWithName[];
  height?: number;
  showLabels?: boolean;
  rigType?: "points" | "full_bones" | "R15" | "R6" | "standard";
  onResetOrigin?: () => void;
}

export default function SkeletonPreview3D({
  landmarks,
  height = 360,
  showLabels = false,
  rigType = "full_bones",
  onResetOrigin,
}: SkeletonPreview3DProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  // Viewport states
  const [rotationX, setRotationX] = useState<number>(-0.1); // Elevation
  const [rotationY, setRotationY] = useState<number>(0.4); // Azimuth
  const [zoom, setZoom] = useState<number>(180); // Pixels per meter scale
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const dragStartPos = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const resetView = () => {
    setRotationX(-0.1);
    setRotationY(0.4);
    setZoom(180);
  };

  const handleMouseDown = (e: MouseEvent<HTMLCanvasElement>) => {
    setIsDragging(true);
    dragStartPos.current = { x: e.clientX, y: e.clientY };
  };

  const handleMouseMove = (e: MouseEvent<HTMLCanvasElement>) => {
    if (!isDragging) return;
    const deltaX = e.clientX - dragStartPos.current.x;
    const deltaY = e.clientY - dragStartPos.current.y;
    
    setRotationX((prev) => Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, prev + deltaY * 0.01)));
    setRotationY((prev) => prev - deltaX * 0.01);
    
    dragStartPos.current = { x: e.clientX, y: e.clientY };
  };

  const handleMouseUpOrLeave = () => {
    setIsDragging(false);
  };

  const handleWheel = (e: WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    setZoom((prev) => Math.max(50, Math.min(500, prev - e.deltaY * 0.2)));
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    
    const width = canvas.width;
    const canvasHeight = canvas.height;
    const centerX = width / 2;
    const centerY = canvasHeight / 2 + 40;

    // Clear Canvas
    ctx.clearRect(0, 0, width, canvasHeight);
    
    // Draw 3D floor grid
    drawGridFloor(ctx, centerX, centerY);

    if (!landmarks || landmarks.length === 0) {
      ctx.fillStyle = "#64748b";
      ctx.font = "12px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("İskelet Verisi Bekleniyor...", centerX, centerY);
      return;
    }

    interface ProjectedPoint {
      id: number;
      name: string;
      raw: { x: number; y: number; z: number };
      projX: number;
      projY: number;
      projZ: number;
      screenX: number;
      screenY: number;
      visibility: number;
    }

    const projectedPoints: { [key: number]: ProjectedPoint } = {};

    landmarks.forEach((p) => {
      const xInput = -p.x;
      const yInput = -p.y;
      const zInput = -p.z;

      const cosY = Math.cos(rotationY);
      const sinY = Math.sin(rotationY);
      const rX = xInput * cosY - zInput * sinY;
      const rZ1 = xInput * sinY + zInput * cosY;

      const cosX = Math.cos(rotationX);
      const sinX = Math.sin(rotationX);
      const rY = yInput * cosX - rZ1 * sinX;
      const rZ = yInput * sinX + rZ1 * cosX;

      const screenX = centerX + rX * zoom;
      const screenY = centerY - rY * zoom;

      projectedPoints[p.id] = {
        id: p.id,
        name: p.name,
        raw: { x: p.x, y: p.y, z: p.z },
        projX: rX,
        projY: rY,
        projZ: rZ,
        screenX,
        screenY,
        visibility: p.visibility ?? 1.0,
      };
    });

    // Helper: Draw an Octahedral 3D-styled Bone (Armature style, no block meshes)
    const drawArmatureBone = (
      p1: { screenX: number; screenY: number; projZ?: number },
      p2: { screenX: number; screenY: number; projZ?: number },
      name?: string,
      color: string = "#60a5fa",
      thicknessFactor: number = 0.08
    ) => {
      const dx = p2.screenX - p1.screenX;
      const dy = p2.screenY - p1.screenY;
      const len = Math.sqrt(dx * dx + dy * dy);
      if (len < 2) return;

      const angle = Math.atan2(dy, dx);
      const w = Math.max(3, Math.min(14, len * thicknessFactor));

      ctx.save();
      ctx.translate(p1.screenX, p1.screenY);
      ctx.rotate(angle);

      // Blender-style Octahedral bone diamond shape
      const bellyX = len * 0.25;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(bellyX, -w);
      ctx.lineTo(len, 0);
      ctx.lineTo(bellyX, w);
      ctx.closePath();

      // Bone body gradient
      const grad = ctx.createLinearGradient(0, -w, bellyX, w);
      grad.addColorStop(0, color);
      grad.addColorStop(1, "#1e293b");

      ctx.fillStyle = grad;
      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 1;
      ctx.fill();
      ctx.stroke();

      // Joint Sphere at head
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2.5, w * 0.6), 0, Math.PI * 2);
      ctx.fillStyle = "#f8fafc";
      ctx.fill();
      ctx.stroke();

      ctx.restore();

      if (showLabels && name) {
        const midX = (p1.screenX + p2.screenX) / 2;
        const midY = (p1.screenY + p2.screenY) / 2;
        ctx.fillStyle = "#cbd5e1";
        ctx.font = "8px monospace";
        ctx.textAlign = "center";
        ctx.fillText(name, midX, midY - 6);
      }
    };

    // Render Mode Logic
    if (rigType === "R6") {
      // 6 BONES ONLY: Torso, Head, Left Arm, Right Arm, Left Leg, Right Leg
      const lSh = projectedPoints[11];
      const rSh = projectedPoints[12];
      const lHp = projectedPoints[23];
      const rHp = projectedPoints[24];
      const lWr = projectedPoints[15];
      const rWr = projectedPoints[16];
      const lAn = projectedPoints[27];
      const rAn = projectedPoints[28];
      const nose = projectedPoints[0];

      if (lSh && rSh && lHp && rHp) {
        const midHip = {
          screenX: (lHp.screenX + rHp.screenX) / 2,
          screenY: (lHp.screenY + rHp.screenY) / 2,
        };
        const midSh = {
          screenX: (lSh.screenX + rSh.screenX) / 2,
          screenY: (lSh.screenY + rSh.screenY) / 2,
        };

        // 1. Torso Bone
        drawArmatureBone(midHip, midSh, "Torso", "#38bdf8", 0.12);

        // 2. Head Bone
        if (nose) {
          drawArmatureBone(midSh, nose, "Head", "#fef08a", 0.14);
        } else {
          drawArmatureBone(midSh, { screenX: midSh.screenX, screenY: midSh.screenY - 35 }, "Head", "#fef08a", 0.14);
        }

        // 3. Left Arm Bone (Direct Shoulder to Wrist)
        if (lWr) {
          drawArmatureBone(lSh, lWr, "Left Arm", "#60a5fa", 0.09);
        }

        // 4. Right Arm Bone (Direct Shoulder to Wrist)
        if (rWr) {
          drawArmatureBone(rSh, rWr, "Right Arm", "#f87171", 0.09);
        }

        // 5. Left Leg Bone (Direct Hip to Ankle)
        if (lAn) {
          drawArmatureBone(lHp, lAn, "Left Leg", "#3b82f6", 0.09);
        }

        // 6. Right Leg Bone (Direct Hip to Ankle)
        if (rAn) {
          drawArmatureBone(rHp, rAn, "Right Leg", "#ef4444", 0.09);
        }
      }
    } else if (rigType === "R15") {
      // 15 BONES: LowerTorso, UpperTorso, Head, Left/Right UpperArm, LowerArm, Hand, UpperLeg, LowerLeg, Foot
      const lSh = projectedPoints[11];
      const rSh = projectedPoints[12];
      const lEl = projectedPoints[13];
      const rEl = projectedPoints[14];
      const lWr = projectedPoints[15];
      const rWr = projectedPoints[16];
      const lHp = projectedPoints[23];
      const rHp = projectedPoints[24];
      const lKn = projectedPoints[25];
      const rKn = projectedPoints[26];
      const lAn = projectedPoints[27];
      const rAn = projectedPoints[28];
      const lFt = projectedPoints[31];
      const rFt = projectedPoints[32];
      const nose = projectedPoints[0];

      if (lSh && rSh && lHp && rHp) {
        const midHip = {
          screenX: (lHp.screenX + rHp.screenX) / 2,
          screenY: (lHp.screenY + rHp.screenY) / 2,
        };
        const midSh = {
          screenX: (lSh.screenX + rSh.screenX) / 2,
          screenY: (lSh.screenY + rSh.screenY) / 2,
        };
        const midSpine = {
          screenX: (midHip.screenX + midSh.screenX) / 2,
          screenY: (midHip.screenY + midSh.screenY) / 2,
        };

        // Torso bones
        drawArmatureBone(midHip, midSpine, "LowerTorso", "#0284c7", 0.1);
        drawArmatureBone(midSpine, midSh, "UpperTorso", "#38bdf8", 0.1);

        // Head
        if (nose) {
          drawArmatureBone(midSh, nose, "Head", "#fef08a", 0.12);
        }

        // Left Arm
        if (lEl) drawArmatureBone(lSh, lEl, "LeftUpperArm", "#60a5fa", 0.08);
        if (lEl && lWr) drawArmatureBone(lEl, lWr, "LeftLowerArm", "#93c5fd", 0.07);
        if (lWr) {
          const lHandEnd = { screenX: lWr.screenX + (lWr.screenX - (lEl ? lEl.screenX : lSh.screenX)) * 0.3, screenY: lWr.screenY + (lWr.screenY - (lEl ? lEl.screenY : lSh.screenY)) * 0.3 };
          drawArmatureBone(lWr, lHandEnd, "LeftHand", "#bfdbfe", 0.06);
        }

        // Right Arm
        if (rEl) drawArmatureBone(rSh, rEl, "RightUpperArm", "#f87171", 0.08);
        if (rEl && rWr) drawArmatureBone(rEl, rWr, "RightLowerArm", "#fca5a5", 0.07);
        if (rWr) {
          const rHandEnd = { screenX: rWr.screenX + (rWr.screenX - (rEl ? rEl.screenX : rSh.screenX)) * 0.3, screenY: rWr.screenY + (rWr.screenY - (rEl ? rEl.screenY : rSh.screenY)) * 0.3 };
          drawArmatureBone(rWr, rHandEnd, "RightHand", "#fecaca", 0.06);
        }

        // Left Leg
        if (lKn) drawArmatureBone(lHp, lKn, "LeftUpperLeg", "#3b82f6", 0.09);
        if (lKn && lAn) drawArmatureBone(lKn, lAn, "LeftLowerLeg", "#60a5fa", 0.08);
        if (lAn) {
          const lTarget = lFt ? lFt : { screenX: lAn.screenX - 8, screenY: lAn.screenY + 12 };
          drawArmatureBone(lAn, lTarget, "LeftFoot", "#93c5fd", 0.07);
        }

        // Right Leg
        if (rKn) drawArmatureBone(rHp, rKn, "RightUpperLeg", "#ef4444", 0.09);
        if (rKn && rAn) drawArmatureBone(rKn, rAn, "RightLowerLeg", "#f87171", 0.08);
        if (rAn) {
          const rTarget = rFt ? rFt : { screenX: rAn.screenX + 8, screenY: rAn.screenY + 12 };
          drawArmatureBone(rAn, rTarget, "RightFoot", "#fca5a5", 0.07);
        }
      }
    } else {
      // FULL SKELETON / POINTS (MediaPipe 33 All Landmarks)
      // Draw Connections as true Armature Bones
      SKELETON_CONNECTIONS.forEach(([p1_id, p2_id, type]) => {
        const p1 = projectedPoints[p1_id];
        const p2 = projectedPoints[p2_id];
        if (!p1 || !p2 || p1.visibility < 0.35 || p2.visibility < 0.35) return;

        let color = "#10b981"; // Torso
        if (type.startsWith("left_")) color = "#3b82f6";
        else if (type.startsWith("right_")) color = "#ef4444";
        else if (type.endsWith("hand")) color = type.startsWith("left") ? "#60a5fa" : "#f87171";
        else if (type.endsWith("foot")) color = type.startsWith("left") ? "#60a5fa" : "#f87171";
        else if (type === "face") color = "#f59e0b";

        drawArmatureBone(p1, p2, undefined, color, 0.06);
      });

      // Draw Joint Nodes / Points
      Object.values(projectedPoints).forEach((p) => {
        if (p.visibility < 0.35) return;

        const isPointsMode = rigType === "points";
        const radius = isPointsMode ? 4 : Math.max(2, 3.5 + p.projZ * 1.5);

        ctx.beginPath();
        ctx.arc(p.screenX, p.screenY, radius, 0, 2 * Math.PI);
        ctx.fillStyle = isPointsMode ? "#38bdf8" : "#ffffff";
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 1.5;
        ctx.fill();
        ctx.stroke();

        if (showLabels && p.visibility > 0.6) {
          ctx.fillStyle = "#94a3b8";
          ctx.font = "8px font-sans, sans-serif";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(` ${p.name}`, p.screenX + 5, p.screenY);
        }
      });
    }

    // Origin indicator
    ctx.beginPath();
    ctx.arc(centerX, centerY, 3, 0, 2 * Math.PI);
    ctx.fillStyle = "#6366f1";
    ctx.fill();

  }, [landmarks, rotationX, rotationY, zoom, showLabels, rigType]);

  const drawGridFloor = (
    ctx: CanvasRenderingContext2D,
    centerX: number,
    centerY: number
  ) => {
    ctx.beginPath();
    ctx.strokeStyle = "#334155";
    ctx.lineWidth = 1;

    const gridSize = 1.5;
    const gridCount = 5;
    const spacing = 0.3;

    for (let i = -gridCount; i <= gridCount; i++) {
      const linePos = i * spacing;
      const groundY = -0.95;

      const projP1 = project3DPoint(-gridSize, groundY, linePos);
      const projP2 = project3DPoint(gridSize, groundY, linePos);

      ctx.moveTo(centerX + projP1.x * zoom, centerY - projP1.y * zoom);
      ctx.lineTo(centerX + projP2.x * zoom, centerY - projP2.y * zoom);

      const projQ1 = project3DPoint(linePos, groundY, -gridSize);
      const projQ2 = project3DPoint(linePos, groundY, gridSize);

      ctx.moveTo(centerX + projQ1.x * zoom, centerY - projQ1.y * zoom);
      ctx.lineTo(centerX + projQ2.x * zoom, centerY - projQ2.y * zoom);
    }
    ctx.stroke();

    function project3DPoint(x: number, y: number, z: number) {
      const cosY = Math.cos(rotationY);
      const sinY = Math.sin(rotationY);
      const rX = x * cosY - z * sinY;
      const rZ = x * sinY + z * cosY;

      const cosX = Math.cos(rotationX);
      const sinX = Math.sin(rotationX);
      const rY = y * cosX - rZ * sinX;

      return { x: rX, y: rY };
    }
  };

  return (
    <div className="relative rounded-2xl overflow-hidden shadow-2xl border border-slate-800 bg-slate-900 group" id="skeleton-3d-preview">
      <canvas
        ref={canvasRef}
        width={480}
        height={height}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUpOrLeave}
        onMouseLeave={handleMouseUpOrLeave}
        onWheel={handleWheel}
        className="w-full h-auto block cursor-all-scroll select-none"
        style={{ height: `${height}px` }}
      />

      <div className="absolute top-3 left-3 flex items-center justify-between pointer-events-none w-[94%]" id="viewport-overlay-controls">
        <span className="bg-slate-950/80 backdrop-blur-md text-slate-400 font-mono text-[10px] px-2 py-1 rounded border border-slate-800 flex items-center gap-1">
          <Rotate3d className="w-3.5 h-3.5 text-indigo-400" />
          Döndürmek için Sürükle / Yakınlaştır
        </span>
        
        <div className="flex gap-1.5 pointer-events-auto">
          {onResetOrigin && (
            <button
              onClick={onResetOrigin}
              title="Karakter Konumunu Merkeze Sabitle (Sıfırla)"
              className="p-1.5 bg-slate-950/80 hover:bg-slate-900 duration-150 backdrop-blur-sm text-emerald-400 hover:text-emerald-300 rounded border border-emerald-900/50 cursor-pointer flex items-center gap-1 text-[10px] font-mono font-semibold"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Merkeze Al</span>
            </button>
          )}
          <button
            onClick={() => setZoom((z) => Math.min(500, z + 25))}
            title="Yakınlaştır"
            className="p-1.5 bg-slate-950/80 hover:bg-slate-900 duration-150 backdrop-blur-sm text-slate-400 hover:text-white rounded border border-slate-800 cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => setZoom((z) => Math.max(50, z - 25))}
            title="Uzaklaştır"
            className="p-1.5 bg-slate-950/80 hover:bg-slate-900 duration-150 backdrop-blur-sm text-slate-400 hover:text-white rounded border border-slate-800 cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={resetView}
            title="Görünümü Sıfırla"
            className="p-1.5 bg-slate-950/80 hover:bg-slate-900 duration-150 backdrop-blur-sm text-slate-400 hover:text-white rounded border border-slate-800 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="absolute bottom-3 left-3 font-mono text-[9px] text-slate-500 bg-slate-950/40 px-2 py-1 rounded border border-slate-800/40 flex items-center gap-2 select-none" id="mocap-axis-indicator">
        <span className="flex items-center gap-0.5"><span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block"></span>X (Sol/Sağ)</span>
        <span className="flex items-center gap-0.5"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block"></span>Z (Yükseklik)</span>
        <span className="flex items-center gap-0.5"><span className="w-1.5 h-1.5 rounded-full bg-blue-500 inline-block"></span>Y (Derinlik)</span>
      </div>
    </div>
  );
}
