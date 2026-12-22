/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MoCapSession } from "../types";

/**
 * Compact all 33 landmark points of the session into a concise Python list of dicts.
 * Coordinates are formatted to 4 decimal places to optimize script size while maintaining millimeter precision.
 */
function getFullFrameDataPython(session: MoCapSession): string {
  const pyFrames: string[] = [];
  session.frames.forEach((frame) => {
    const fIdx = frame.frameIndex;
    const jointsDict: string[] = [];
    frame.worldLandmarks.forEach((lw) => {
      // 0 through 32: All 33 MediaPipe pose landmarks
      jointsDict.push(`"${lw.id}": (${lw.x.toFixed(4)}, ${lw.y.toFixed(4)}, ${lw.z.toFixed(4)})`);
    });
    pyFrames.push(`    {"f": ${fIdx}, "p": {${jointsDict.join(", ")}}}`);
  });
  return `[\n${pyFrames.join(",\n")}\n]`;
}

/**
 * Compact selective joints for lightweight rigs (R15 / R6).
 */
function getSelectedFrameDataPython(session: MoCapSession, neededJoints: number[]): string {
  const pyFrames: string[] = [];
  session.frames.forEach((frame) => {
    const fIdx = frame.frameIndex;
    const jointsDict: string[] = [];
    frame.worldLandmarks.forEach((lw) => {
      if (neededJoints.includes(lw.id)) {
        jointsDict.push(`"${lw.id}": (${lw.x.toFixed(4)}, ${lw.y.toFixed(4)}, ${lw.z.toFixed(4)})`);
      }
    });
    pyFrames.push(`    {"f": ${fIdx}, "p": {${jointsDict.join(", ")}}}`);
  });
  return `[\n${pyFrames.join(",\n")}\n]`;
}

/**
 * OPTION 1: BLENDER (NOKTA / POINTS)
 * Creates 33 Empty objects in Blender and keys their movement.
 */
export function generateBlenderPointsScript(session: MoCapSession, jsonFilename: string = "recorded_landmarks.json"): string {
  const compactData = getFullFrameDataPython(session);
  return `import bpy
import json
import os

# =========================================================================
# BLENDER MOCAP - 33 NOKTA (EMPTIES) AKTARICI
# =========================================================================
# Bu betik, MediaPipe tarafından algılanan tüm 33 eklem noktasını Blender'da 
# animasyonlu 'Empty' (Nokta) nesneleri olarak oluşturur.
# 
# Talimatlar:
# 1. Blender'da üst menüden 'Scripting' sekmesine geçin.
# 2. 'New' (Yeni) butonuna basıp bu kodun tamamını yapıştırın.
# 3. 'Run Script' (Oynat / Üçgen) butonuna basın.
# =========================================================================

FILE_PATH = r"${jsonFilename}"
SCALE_FACTOR = 4.0
TARGET_FPS = ${session.fps}
SMOOTH_WINDOW = 1 # 1=Sıfır gecikme (Dans/Hızlı hareket), 3 veya 5=Hafif yumuşatma

# --- GÖMÜLÜ HAREKET VERİSİ ---
frames_data = ${compactData}

def smooth_landmarks(frames_list, window):
    if window <= 1 or not frames_list:
        return frames_list
    num_frames = len(frames_list)
    half = window // 2
    smoothed = []
    for i in range(num_frames):
        f_num = frames_list[i]["f"]
        orig_p = frames_list[i]["p"]
        smooth_p = {}
        for lid in orig_p.keys():
            sum_coord = [0.0, 0.0, 0.0]
            count = 0
            for w in range(max(0, i-half), min(num_frames, i+half+1)):
                w_p = frames_list[w]["p"]
                if lid in w_p:
                    sum_coord[0] += w_p[lid][0]
                    sum_coord[1] += w_p[lid][1]
                    sum_coord[2] += w_p[lid][2]
                    count += 1
            if count > 0:
                smooth_p[lid] = (sum_coord[0]/count, sum_coord[1]/count, sum_coord[2]/count)
            else:
                smooth_p[lid] = orig_p[lid]
        smoothed.append({"f": f_num, "p": smooth_p})
    return smoothed

def import_mocap_points():
    frames = []
    if FILE_PATH and os.path.exists(FILE_PATH):
        try:
            with open(FILE_PATH, 'r') as f:
                data = json.load(f)
            if "frames" in data:
                for frame in data["frames"]:
                    f_idx = frame.get("frameIndex", 0)
                    pt = {}
                    for lw in frame.get("worldLandmarks", []):
                        pt[str(lw["id"])] = (lw.get("x", 0), lw.get("y", 0), lw.get("z", 0))
                    frames.append({"f": f_idx, "p": pt})
        except Exception as e:
            print(f"Uyarı: Dosya okunamadı ({e}), gömülü veriler kullanılıyor.")
            frames = frames_data
    else:
        frames = frames_data

    if not frames:
        print("Hata: Animasyon karesi bulunamadı.")
        return False

    frames = smooth_landmarks(frames, SMOOTH_WINDOW)
    bpy.context.scene.render.fps = TARGET_FPS

    col_name = "MediaPipe_Points"
    if col_name in bpy.data.collections:
        mocap_col = bpy.data.collections[col_name]
    else:
        mocap_col = bpy.data.collections.new(col_name)
        bpy.context.scene.collection.children.link(mocap_col)

    bpy.ops.object.select_all(action='DESELECT')
    for obj in list(mocap_col.objects):
        bpy.data.objects.remove(obj, do_unlink=True)

    landmark_names = [
        "NOSE", "LEFT_EYE_INNER", "LEFT_EYE", "LEFT_EYE_OUTER",
        "RIGHT_EYE_INNER", "RIGHT_EYE", "RIGHT_EYE_OUTER",
        "LEFT_EAR", "RIGHT_EAR", "MOUTH_LEFT", "MOUTH_RIGHT",
        "LEFT_SHOULDER", "RIGHT_SHOULDER", "LEFT_ELBOW", "RIGHT_ELBOW",
        "LEFT_WRIST", "RIGHT_WRIST", "LEFT_PINKY", "RIGHT_PINKY",
        "LEFT_INDEX", "RIGHT_INDEX", "LEFT_THUMB", "RIGHT_THUMB",
        "LEFT_HIP", "RIGHT_HIP", "LEFT_KNEE", "RIGHT_KNEE",
        "LEFT_ANKLE", "RIGHT_ANKLE", "LEFT_HEEL", "RIGHT_HEEL",
        "LEFT_FOOT_INDEX", "RIGHT_FOOT_INDEX"
    ]

    empties = []
    for idx, name in enumerate(landmark_names):
        emp = bpy.data.objects.new(f"MP_{idx:02d}_{name}", None)
        emp.empty_display_type = 'SPHERE'
        emp.empty_display_size = 0.08
        mocap_col.objects.link(emp)
        empties.append(emp)

    original_frame = bpy.context.scene.frame_current

    for f_data in frames:
        b_frame = f_data["f"] + 1
        pt = f_data["p"]
        for idx in range(33):
            s_idx = str(idx)
            if s_idx in pt:
                coord = pt[s_idx]
                emp = empties[idx]
                bx = -coord[0] * SCALE_FACTOR
                by = -coord[2] * SCALE_FACTOR
                bz = -coord[1] * SCALE_FACTOR
                emp.location = (bx, by, bz)
                emp.keyframe_insert(data_path="location", frame=b_frame)

    bpy.context.scene.frame_current = original_frame
    print(f"Başarılı: 33 eklem noktası 'MediaPipe_Points' koleksiyonuna aktarıldı!")
    return True

import_mocap_points()
`;
}

/**
 * OPTION 2: BLENDER TAM İSKELET (FULL 33 BONES / KEMİKLER)
 * Connects all 33 joints into a continuous anatomical bone hierarchy.
 * Full 360 rotation support (LOCKED_TRACK along X) and zero disjointed limbs (STRETCH_TO + COPY_LOCATION).
 * Uses visual_keying=True for bake so Blender 3.6/4.x runs without any TypeError.
 */
export function generateBlenderFullBonesScript(session: MoCapSession, jsonFilename: string = "recorded_landmarks.json"): string {
  const compactData = getFullFrameDataPython(session);
  return `import bpy
import json
import os

# =========================================================================
# BLENDER TAM İNSAN İSKELETİ (33 NOKTA KEMİK ARMATURE) MOCAP AKTARICI
# =========================================================================
# - Tüm vücut kemikleri birbirine bağlıdır, parçalar kopmaz.
# - Root Motion (Dünya Konumu): Karakter sahnede yürür, zıplar ve gezer.
# - Sıfır Gecikme (Zero-Lag): Dans ve hızlı hareketlere anında tepki verir.
# - Arkanızı döndüğünüzde gövde ve tüm uzuvlar 360 derece döner (Yaw Korumalı).
# =========================================================================

FILE_PATH = r"${jsonFilename}"
SMOOTH_WINDOW = 1 # 1: Sıfır gecikme (Dans/Hızlı hareket), 2-3: Hafif yumuşatma
SCALE_FACTOR = 4.0
TARGET_FPS = ${session.fps}
ENABLE_ROOT_MOTION = True # True: Karakter odada serbestçe yürür/gezer
BAKE_TO_RIG = True # True: Kemiklere fırınlar, False: Canlı kısıtlamalarla tutar

frames_data = ${compactData}

def safe_set_mode(mode):
    if bpy.context.active_object:
        try:
            bpy.ops.object.mode_set(mode=mode)
        except Exception:
            pass

def smooth_landmarks(frames_list, window):
    if window <= 1 or not frames_list:
        return frames_list
    num_frames = len(frames_list)
    half = window // 2
    smoothed = []
    for i in range(num_frames):
        f_num = frames_list[i]["f"]
        orig_p = frames_list[i]["p"]
        smooth_p = {}
        for lid in orig_p.keys():
            sum_coord = [0.0, 0.0, 0.0]
            count = 0
            for w in range(max(0, i-half), min(num_frames, i+half+1)):
                w_p = frames_list[w]["p"]
                if lid in w_p:
                    sum_coord[0] += w_p[lid][0]
                    sum_coord[1] += w_p[lid][1]
                    sum_coord[2] += w_p[lid][2]
                    count += 1
            if count > 0:
                smooth_p[lid] = (sum_coord[0]/count, sum_coord[1]/count, sum_coord[2]/count)
            else:
                smooth_p[lid] = orig_p[lid]
        smoothed.append({"f": f_num, "p": smooth_p})
    return smoothed

def create_full_human_armature():
    safe_set_mode('OBJECT')
    rig_name = "Full_Human_Armature"
    
    if rig_name in bpy.data.objects:
        bpy.ops.object.select_all(action='DESELECT')
        bpy.data.objects[rig_name].select_set(True)
        for child in list(bpy.data.objects[rig_name].children):
            bpy.data.objects.remove(child, do_unlink=True)
        bpy.ops.object.delete()
        
    armature_data = bpy.data.armatures.new(name=rig_name)
    rig_obj = bpy.data.objects.new(name=rig_name, object_data=armature_data)
    bpy.context.scene.collection.objects.link(rig_obj)
    bpy.context.view_layer.objects.active = rig_obj
    rig_obj.select_set(True)
    
    safe_set_mode('EDIT')
    
    bones_def = {
        # Omurga ve Gövde
        "Hips": ((0, 0, 3.4), (0, 0, 4.0), None),
        "Spine": ((0, 0, 4.0), (0, 0, 4.7), "Hips"),
        "Chest": ((0, 0, 4.7), (0, 0, 5.1), "Spine"),
        "Neck": ((0, 0, 5.1), (0, 0, 5.4), "Chest"),
        "Head": ((0, 0, 5.4), (0, 0, 5.9), "Neck"),
        
        # Yüz
        "LeftEye": ((-0.2, -0.3, 5.6), (-0.3, -0.4, 5.6), "Head"),
        "RightEye": ((0.2, -0.3, 5.6), (0.3, -0.4, 5.6), "Head"),
        "LeftEar": ((-0.4, 0, 5.5), (-0.5, 0, 5.5), "Head"),
        "RightEar": ((0.4, 0, 5.5), (0.5, 0, 5.5), "Head"),
        
        # Sol Kol
        "LeftShoulder": ((0, 0, 5.0), (-0.8, 0, 4.9), "Chest"),
        "LeftUpperArm": ((-0.8, 0, 4.9), (-1.5, 0, 3.9), "LeftShoulder"),
        "LeftLowerArm": ((-1.5, 0, 3.9), (-2.1, 0, 2.9), "LeftUpperArm"),
        "LeftWrist": ((-2.1, 0, 2.9), (-2.3, 0, 2.6), "LeftLowerArm"),
        "LeftThumb": ((-2.3, 0, 2.6), (-2.4, -0.1, 2.4), "LeftWrist"),
        "LeftIndex": ((-2.3, 0, 2.6), (-2.4, 0, 2.3), "LeftWrist"),
        "LeftPinky": ((-2.3, 0, 2.6), (-2.4, 0.1, 2.35), "LeftWrist"),
        
        # Sağ Kol
        "RightShoulder": ((0, 0, 5.0), (0.8, 0, 4.9), "Chest"),
        "RightUpperArm": ((0.8, 0, 4.9), (1.5, 0, 3.9), "RightShoulder"),
        "RightLowerArm": ((1.5, 0, 3.9), (2.1, 0, 2.9), "RightUpperArm"),
        "RightWrist": ((2.1, 0, 2.9), (2.3, 0, 2.6), "RightLowerArm"),
        "RightThumb": ((2.3, 0, 2.6), (2.4, -0.1, 2.4), "RightWrist"),
        "RightIndex": ((2.3, 0, 2.6), (2.4, 0, 2.3), "RightWrist"),
        "RightPinky": ((2.3, 0, 2.6), (2.4, 0.1, 2.35), "RightWrist"),
        
        # Sol Bacak
        "LeftPelvis": ((0, 0, 3.4), (-0.5, 0, 3.4), "Hips"),
        "LeftUpperLeg": ((-0.5, 0, 3.4), (-0.5, 0, 1.9), "LeftPelvis"),
        "LeftLowerLeg": ((-0.5, 0, 1.9), (-0.5, 0, 0.5), "LeftUpperLeg"),
        "LeftFoot": ((-0.5, 0, 0.5), (-0.5, -0.3, 0.1), "LeftLowerLeg"),
        "LeftHeel": ((-0.5, 0, 0.5), (-0.5, 0.15, 0.1), "LeftFoot"),
        "LeftToe": ((-0.5, -0.3, 0.1), (-0.5, -0.5, 0.05), "LeftFoot"),
        
        # Sağ Bacak
        "RightPelvis": ((0, 0, 3.4), (0.5, 0, 3.4), "Hips"),
        "RightUpperLeg": ((0.5, 0, 3.4), (0.5, 0, 1.9), "RightPelvis"),
        "RightLowerLeg": ((0.5, 0, 1.9), (0.5, 0, 0.5), "RightUpperLeg"),
        "RightFoot": ((0.5, 0, 0.5), (0.5, -0.3, 0.1), "RightLowerLeg"),
        "RightHeel": ((0.5, 0, 0.5), (0.5, 0.15, 0.1), "RightFoot"),
        "RightToe": ((0.5, -0.3, 0.1), (0.5, -0.5, 0.05), "RightFoot"),
    }
    
    for b_name, (head, tail, parent_name) in bones_def.items():
        bone = armature_data.edit_bones.new(b_name)
        bone.head = head
        bone.tail = tail
        if parent_name and parent_name in armature_data.edit_bones:
            bone.parent = armature_data.edit_bones[parent_name]
            
    safe_set_mode('OBJECT')
    rig_obj.data.display_type = 'OCTAHEDRAL'
    rig_obj.show_in_front = True
    return rig_obj

def animate_full_human_skeleton():
    frames = []
    if FILE_PATH and os.path.exists(FILE_PATH):
        try:
            with open(FILE_PATH, 'r') as f:
                data = json.load(f)
            if "frames" in data:
                for frame in data["frames"]:
                    f_idx = frame.get("frameIndex", 0)
                    pt = {}
                    for lw in frame.get("worldLandmarks", []):
                        pt[str(lw["id"])] = (lw.get("x", 0), lw.get("y", 0), lw.get("z", 0))
                    frames.append({"f": f_idx, "p": pt})
        except Exception as e:
            print(f"Uyarı: Dosya okunamadı ({e}), gömülü veriler kullanılıyor...")
            frames = frames_data
    else:
        frames = frames_data

    if not frames:
        print("Hata: Animasyon verisi boş.")
        return False

    frames = smooth_landmarks(frames, SMOOTH_WINDOW)
    bpy.context.scene.render.fps = TARGET_FPS

    rig_obj = None
    if bpy.context.active_object and bpy.context.active_object.type == 'ARMATURE':
        rig_obj = bpy.context.active_object
    if not rig_obj:
        for obj in bpy.data.objects:
            if obj.type == 'ARMATURE' and "Full_Human_Armature" in obj.name:
                rig_obj = obj
                break
    if not rig_obj:
        rig_obj = create_full_human_armature()

    col_name = "MediaPipe_MoCap_Temp"
    if col_name in bpy.data.collections:
        mocap_col = bpy.data.collections[col_name]
    else:
        mocap_col = bpy.data.collections.new(col_name)
        bpy.context.scene.collection.children.link(mocap_col)

    bpy.ops.object.select_all(action='DESELECT')
    for obj in list(mocap_col.objects):
        bpy.data.objects.remove(obj, do_unlink=True)

    all_lids = [str(i) for i in range(33)]
    virtual_lids = ["MID_HIP", "MID_SHOULDER", "SPINE_MID"]
    
    empties = {}
    for lid in all_lids + virtual_lids:
        emp = bpy.data.objects.new(f"mp_{lid}", None)
        emp.empty_display_type = 'PLAIN_AXES'
        emp.empty_display_size = 0.1
        mocap_col.objects.link(emp)
        empties[lid] = emp

    original_frame = bpy.context.scene.frame_current

    for f_data in frames:
        b_frame = f_data["f"] + 1
        pt = f_data["p"]
        
        if "23" in pt and "24" in pt:
            h1, h2 = pt["23"], pt["24"]
            pt["MID_HIP"] = ((h1[0]+h2[0])/2, (h1[1]+h2[1])/2, (h1[2]+h2[2])/2)
        if "11" in pt and "12" in pt:
            s1, s2 = pt["11"], pt["12"]
            pt["MID_SHOULDER"] = ((s1[0]+s2[0])/2, (s1[1]+s2[1])/2, (s1[2]+s2[2])/2)
        if "MID_HIP" in pt and "MID_SHOULDER" in pt:
            mh, ms = pt["MID_HIP"], pt["MID_SHOULDER"]
            pt["SPINE_MID"] = ((mh[0]+ms[0])/2, (mh[1]+ms[1])/2, (mh[2]+ms[2])/2)

        for lid, coord in pt.items():
            if lid in empties:
                emp = empties[lid]
                bx = -coord[0] * SCALE_FACTOR
                by = -coord[2] * SCALE_FACTOR
                bz = -coord[1] * SCALE_FACTOR
                emp.location = (bx, by, bz)
                emp.keyframe_insert(data_path="location", frame=b_frame)

    # Pose Kısıtlamaları (Kopmayan Birleşik Kemikler + 360 Dönme Koruması)
    bpy.ops.object.select_all(action='DESELECT')
    rig_obj.select_set(True)
    bpy.context.view_layer.objects.active = rig_obj
    safe_set_mode('POSE')

    # 1. Hips (Kök Kemik) - Konum + 360 derece Yaw Dönüşü
    if "Hips" in rig_obj.pose.bones:
        p_bone = rig_obj.pose.bones["Hips"]
        for c in list(p_bone.constraints):
            p_bone.constraints.remove(c)
        if "mp_MID_HIP" in bpy.data.objects:
            c_loc = p_bone.constraints.new('COPY_LOCATION')
            c_loc.target = bpy.data.objects["mp_MID_HIP"]
        if "mp_SPINE_MID" in bpy.data.objects:
            c_rot = p_bone.constraints.new('DAMPED_TRACK')
            c_rot.target = bpy.data.objects["mp_SPINE_MID"]
            c_rot.track_axis = 'TRACK_Y'
        if "mp_23" in bpy.data.objects:
            c_lock = p_bone.constraints.new('LOCKED_TRACK')
            c_lock.target = bpy.data.objects["mp_23"]
            c_lock.track_axis = 'TRACK_X'
            c_lock.lock_axis = 'LOCK_Y'

    # 2. Spine & Chest & Head
    if "Spine" in rig_obj.pose.bones:
        p_bone = rig_obj.pose.bones["Spine"]
        for c in list(p_bone.constraints):
            p_bone.constraints.remove(c)
        if "mp_MID_SHOULDER" in bpy.data.objects:
            c_rot = p_bone.constraints.new('DAMPED_TRACK')
            c_rot.target = bpy.data.objects["mp_MID_SHOULDER"]
            c_rot.track_axis = 'TRACK_Y'
        if "mp_11" in bpy.data.objects:
            c_lock = p_bone.constraints.new('LOCKED_TRACK')
            c_lock.target = bpy.data.objects["mp_11"]
            c_lock.track_axis = 'TRACK_X'
            c_lock.lock_axis = 'LOCK_Y'

    if "Head" in rig_obj.pose.bones:
        p_bone = rig_obj.pose.bones["Head"]
        for c in list(p_bone.constraints):
            p_bone.constraints.remove(c)
        if "mp_0" in bpy.data.objects:
            c_rot = p_bone.constraints.new('DAMPED_TRACK')
            c_rot.target = bpy.data.objects["mp_0"]
            c_rot.track_axis = 'TRACK_Y'
        if "mp_7" in bpy.data.objects:
            c_lock = p_bone.constraints.new('LOCKED_TRACK')
            c_lock.target = bpy.data.objects["mp_7"]
            c_lock.track_axis = 'TRACK_X'
            c_lock.lock_axis = 'LOCK_Y'

    # 3. Uzuvlar - Kopmayan Bağlantı (Head -> COPY_LOCATION, Tail -> STRETCH_TO)
    limb_chains = [
        # (Kemik Adı, Başlangıç Noktası, Bitiş Noktası)
        ("LeftShoulder", "mp_MID_SHOULDER", "mp_11"),
        ("LeftUpperArm", "mp_11", "mp_13"),
        ("LeftLowerArm", "mp_13", "mp_15"),
        ("LeftWrist", "mp_15", "mp_19"),
        
        ("RightShoulder", "mp_MID_SHOULDER", "mp_12"),
        ("RightUpperArm", "mp_12", "mp_14"),
        ("RightLowerArm", "mp_14", "mp_16"),
        ("RightWrist", "mp_16", "mp_20"),
        
        ("LeftPelvis", "mp_MID_HIP", "mp_23"),
        ("LeftUpperLeg", "mp_23", "mp_25"),
        ("LeftLowerLeg", "mp_25", "mp_27"),
        ("LeftFoot", "mp_27", "mp_31"),
        
        ("RightPelvis", "mp_MID_HIP", "mp_24"),
        ("RightUpperLeg", "mp_24", "mp_26"),
        ("RightLowerLeg", "mp_26", "mp_28"),
        ("RightFoot", "mp_28", "mp_32"),
    ]

    for b_name, head_id, tail_id in limb_chains:
        if b_name in rig_obj.pose.bones:
            p_bone = rig_obj.pose.bones[b_name]
            for c in list(p_bone.constraints):
                p_bone.constraints.remove(c)
            if head_id in bpy.data.objects:
                c_loc = p_bone.constraints.new('COPY_LOCATION')
                c_loc.target = bpy.data.objects[head_id]
            if tail_id in bpy.data.objects:
                c_str = p_bone.constraints.new('STRETCH_TO')
                c_str.target = bpy.data.objects[tail_id]
                c_str.volume = 'NO_VOLUME'

    # Fırınlama (Bake - Kemiklere Güvenli İşleme)
    if BAKE_TO_RIG:
        safe_set_mode('POSE')
        for pb in rig_obj.pose.bones:
            pb.bone.select = True
        if rig_obj.pose.bones:
            rig_obj.data.bones.active = rig_obj.pose.bones[0].bone
            
        max_frame = len(frames)
        print(f"Animasyon kemiklere fırınlanıyor (Toplam {max_frame} kare)...")
        
        bake_success = False
        try:
            bpy.ops.nla.bake(
                frame_start=1,
                frame_end=max_frame,
                step=1,
                only_selected=True,
                visual_keying=True,
                clear_constraints=True,
                bake_types={'POSE'}
            )
            bake_success = True
        except Exception as e1:
            print(f"nla.bake uyarısı ({e1}), anim.bake deneniyor...")
            try:
                bpy.ops.anim.bake(
                    frame_start=1,
                    frame_end=max_frame,
                    step=1,
                    only_selected=True,
                    visual_keying=True,
                    clear_constraints=True,
                    bake_types={'POSE'}
                )
                bake_success = True
            except Exception as e2:
                print(f"Bake işlemi uyarısı: {e2}")

        # SADECE VE SADECE bake işlemi hatasız bittiyse geçici emptyleri temizle!
        # Eger bake basarısız olursa emptyler ve kısıtlamalar ASLA silinmez, animasyon %100 oynatılır!
        if bake_success:
            if col_name in bpy.data.collections:
                for obj in list(bpy.data.collections[col_name].objects):
                    bpy.data.objects.remove(obj, do_unlink=True)
                bpy.data.collections.remove(bpy.data.collections[col_name])
            print("Tamamlandı: Tam iskelet animasyonu başarıyla fırınlandı!")
        else:
            print("Bilgi: Kısıtlamalar korundu, animasyon canlı kısıtlama ile oynatılmaya hazır!")

    bpy.context.scene.frame_current = original_frame
    return True

animate_full_human_skeleton()
`;
}

/**
 * OPTION 3: BLENDER R15 KEMİK İSKELETİ (15 BONES)
 * 15 standard humanoid bones.
 * 100% connected joints, full 360 yaw rotation, visual_keying=True bake.
 */
export function generateBlenderR15BonesScript(session: MoCapSession, jsonFilename: string = "recorded_landmarks.json"): string {
  const neededJoints = [0, 7, 8, 11, 12, 13, 14, 15, 16, 19, 20, 23, 24, 25, 26, 27, 28, 31, 32];
  const compactData = getSelectedFrameDataPython(session, neededJoints);
  
  return `import bpy
import json
import os

# =========================================================================
# BLENDER R15 İNSAN KEMİK İSKELETİ (ARMATURE) AKTARICI
# =========================================================================
# - Birbirine bağlı 15 kemikli insan iskeleti standardı.
# - Root Motion (Dünya Konumu): Karakter sahnede yürür, zıplar ve gezer.
# - Sıfır Gecikme (Zero-Lag): Dans ve hızlı hareketlere anında tepki verir.
# - Arkanızı döndüğünüzde gövde ve uzuvlar 360 derece döner (Yaw Korumalı).
# - Uzuvlar birbirinden kopmaz (STRETCH_TO + COPY_LOCATION).
# =========================================================================

FILE_PATH = r"${jsonFilename}"
SMOOTH_WINDOW = 1 # 1: Sıfır gecikme (Dans/Hızlı hareket), 2-3: Hafif yumuşatma
SCALE_FACTOR = 4.0
TARGET_FPS = ${session.fps}
ENABLE_ROOT_MOTION = True # True: Karakter odada serbestçe yürür/gezer
BAKE_TO_RIG = True # True: Kemiklere fırınlar, False: Canlı kısıtlamalarla tutar

frames_data = ${compactData}

def safe_set_mode(mode):
    if bpy.context.active_object:
        try:
            bpy.ops.object.mode_set(mode=mode)
        except Exception:
            pass

def smooth_landmarks(frames_list, window):
    if window <= 1 or not frames_list:
        return frames_list
    num_frames = len(frames_list)
    half = window // 2
    smoothed = []
    for i in range(num_frames):
        f_num = frames_list[i]["f"]
        orig_p = frames_list[i]["p"]
        smooth_p = {}
        for lid in orig_p.keys():
            sum_coord = [0.0, 0.0, 0.0]
            count = 0
            for w in range(max(0, i-half), min(num_frames, i+half+1)):
                w_p = frames_list[w]["p"]
                if lid in w_p:
                    sum_coord[0] += w_p[lid][0]
                    sum_coord[1] += w_p[lid][1]
                    sum_coord[2] += w_p[lid][2]
                    count += 1
            if count > 0:
                smooth_p[lid] = (sum_coord[0]/count, sum_coord[1]/count, sum_coord[2]/count)
            else:
                smooth_p[lid] = orig_p[lid]
        smoothed.append({"f": f_num, "p": smooth_p})
    return smoothed

def create_r15_armature():
    safe_set_mode('OBJECT')
    rig_name = "Human_Skeleton_R15"
    
    if rig_name in bpy.data.objects:
        bpy.ops.object.select_all(action='DESELECT')
        bpy.data.objects[rig_name].select_set(True)
        for child in list(bpy.data.objects[rig_name].children):
            bpy.data.objects.remove(child, do_unlink=True)
        bpy.ops.object.delete()
        
    armature_data = bpy.data.armatures.new(name=rig_name)
    rig_obj = bpy.data.objects.new(name=rig_name, object_data=armature_data)
    bpy.context.scene.collection.objects.link(rig_obj)
    bpy.context.view_layer.objects.active = rig_obj
    rig_obj.select_set(True)
    
    safe_set_mode('EDIT')
    
    bones_def = {
        # Omurga & Kafa (Kesintisiz Bağlantı)
        "LowerTorso": ((0, 0, 3.4), (0, 0, 4.0), None),
        "UpperTorso": ((0, 0, 4.0), (0, 0, 4.9), "LowerTorso"),
        "Head": ((0, 0, 4.9), (0, 0, 5.7), "UpperTorso"),
        
        # Sol Kol (Gövdeden Ele Kesintisiz Bağlantı)
        "LeftUpperArm": ((-0.4, 0, 4.8), (-1.4, 0, 3.8), "UpperTorso"),
        "LeftLowerArm": ((-1.4, 0, 3.8), (-2.0, 0, 2.8), "LeftUpperArm"),
        "LeftHand": ((-2.0, 0, 2.8), (-2.3, 0, 2.3), "LeftLowerArm"),
        
        # Sağ Kol (Gövdeden Ele Kesintisiz Bağlantı)
        "RightUpperArm": ((0.4, 0, 4.8), (1.4, 0, 3.8), "UpperTorso"),
        "RightLowerArm": ((1.4, 0, 3.8), (2.0, 0, 2.8), "RightUpperArm"),
        "RightHand": ((2.0, 0, 2.8), (2.3, 0, 2.3), "RightLowerArm"),
        
        # Sol Bacak (Gövdeden Ayağa Kesintisiz Bağlantı)
        "LeftUpperLeg": ((-0.4, 0, 3.4), (-0.4, 0, 1.9), "LowerTorso"),
        "LeftLowerLeg": ((-0.4, 0, 1.9), (-0.4, 0, 0.5), "LeftUpperLeg"),
        "LeftFoot": ((-0.4, 0, 0.5), (-0.4, -0.4, 0.0), "LeftLowerLeg"),
        
        # Sağ Bacak (Gövdeden Ayağa Kesintisiz Bağlantı)
        "RightUpperLeg": ((0.4, 0, 3.4), (0.4, 0, 1.9), "LowerTorso"),
        "RightLowerLeg": ((0.4, 0, 1.9), (0.4, 0, 0.5), "RightUpperLeg"),
        "RightFoot": ((0.4, 0, 0.5), (0.4, -0.4, 0.0), "RightLowerLeg"),
    }
    
    for b_name, (head, tail, parent_name) in bones_def.items():
        bone = armature_data.edit_bones.new(b_name)
        bone.head = head
        bone.tail = tail
        if parent_name and parent_name in armature_data.edit_bones:
            bone.parent = armature_data.edit_bones[parent_name]
            
    safe_set_mode('OBJECT')
    rig_obj.data.display_type = 'OCTAHEDRAL'
    rig_obj.show_in_front = True
    return rig_obj

def animate_r15_skeleton():
    frames = []
    if FILE_PATH and os.path.exists(FILE_PATH):
        try:
            with open(FILE_PATH, 'r') as f:
                data = json.load(f)
            if "frames" in data:
                for frame in data["frames"]:
                    f_idx = frame.get("frameIndex", 0)
                    pt = {}
                    for lw in frame.get("worldLandmarks", []):
                        pt[str(lw["id"])] = (lw.get("x", 0), lw.get("y", 0), lw.get("z", 0))
                    frames.append({"f": f_idx, "p": pt})
        except Exception:
            frames = frames_data
    else:
        frames = frames_data

    frames = smooth_landmarks(frames, SMOOTH_WINDOW)
    bpy.context.scene.render.fps = TARGET_FPS

    rig_obj = None
    if bpy.context.active_object and bpy.context.active_object.type == 'ARMATURE':
        rig_obj = bpy.context.active_object
    if not rig_obj:
        for obj in bpy.data.objects:
            if obj.type == 'ARMATURE' and "Skeleton_R15" in obj.name:
                rig_obj = obj
                break
    if not rig_obj:
        rig_obj = create_r15_armature()

    col_name = "MediaPipe_R15_Temp"
    if col_name in bpy.data.collections:
        mocap_col = bpy.data.collections[col_name]
    else:
        mocap_col = bpy.data.collections.new(col_name)
        bpy.context.scene.collection.children.link(mocap_col)

    bpy.ops.object.select_all(action='DESELECT')
    for obj in list(mocap_col.objects):
        bpy.data.objects.remove(obj, do_unlink=True)

    landmark_ids = ["0", "7", "8", "11", "12", "13", "14", "15", "16", "19", "20", "23", "24", "25", "26", "27", "28", "31", "32"]
    virtual_ids = ["MID_HIP", "MID_SHOULDER", "SPINE_MID"]
    
    empties = {}
    for lid in landmark_ids + virtual_ids:
        emp = bpy.data.objects.new(f"mp_{lid}", None)
        emp.empty_display_type = 'PLAIN_AXES'
        emp.empty_display_size = 0.15
        mocap_col.objects.link(emp)
        empties[lid] = emp

    original_frame = bpy.context.scene.frame_current

    for f_data in frames:
        b_frame = f_data["f"] + 1
        pt = f_data["p"]
        
        if "23" in pt and "24" in pt:
            h1, h2 = pt["23"], pt["24"]
            pt["MID_HIP"] = ((h1[0]+h2[0])/2, (h1[1]+h2[1])/2, (h1[2]+h2[2])/2)
        if "11" in pt and "12" in pt:
            s1, s2 = pt["11"], pt["12"]
            pt["MID_SHOULDER"] = ((s1[0]+s2[0])/2, (s1[1]+s2[1])/2, (s1[2]+s2[2])/2)
        if "MID_HIP" in pt and "MID_SHOULDER" in pt:
            mh, ms = pt["MID_HIP"], pt["MID_SHOULDER"]
            pt["SPINE_MID"] = ((mh[0]+ms[0])/2, (mh[1]+ms[1])/2, (mh[2]+ms[2])/2)

        for lid, coord in pt.items():
            if lid in empties:
                emp = empties[lid]
                bx = -coord[0] * SCALE_FACTOR
                by = -coord[2] * SCALE_FACTOR
                bz = -coord[1] * SCALE_FACTOR
                emp.location = (bx, by, bz)
                emp.keyframe_insert(data_path="location", frame=b_frame)

    bpy.ops.object.select_all(action='DESELECT')
    rig_obj.select_set(True)
    bpy.context.view_layer.objects.active = rig_obj
    safe_set_mode('POSE')

    # 1. LowerTorso (Hips) - 360 Derece Yaw Dönüş Koruması
    if "LowerTorso" in rig_obj.pose.bones:
        p_bone = rig_obj.pose.bones["LowerTorso"]
        for c in list(p_bone.constraints):
            p_bone.constraints.remove(c)
        if "mp_MID_HIP" in bpy.data.objects:
            c_loc = p_bone.constraints.new('COPY_LOCATION')
            c_loc.target = bpy.data.objects["mp_MID_HIP"]
        if "mp_SPINE_MID" in bpy.data.objects:
            c_rot = p_bone.constraints.new('DAMPED_TRACK')
            c_rot.target = bpy.data.objects["mp_SPINE_MID"]
            c_rot.track_axis = 'TRACK_Y'
        if "mp_23" in bpy.data.objects:
            c_lock = p_bone.constraints.new('LOCKED_TRACK')
            c_lock.target = bpy.data.objects["mp_23"]
            c_lock.track_axis = 'TRACK_X'
            c_lock.lock_axis = 'LOCK_Y'

    # 2. UpperTorso - Omuzlarla Birlikte Dönüş
    if "UpperTorso" in rig_obj.pose.bones:
        p_bone = rig_obj.pose.bones["UpperTorso"]
        for c in list(p_bone.constraints):
            p_bone.constraints.remove(c)
        if "mp_MID_SHOULDER" in bpy.data.objects:
            c_rot = p_bone.constraints.new('DAMPED_TRACK')
            c_rot.target = bpy.data.objects["mp_MID_SHOULDER"]
            c_rot.track_axis = 'TRACK_Y'
        if "mp_11" in bpy.data.objects:
            c_lock = p_bone.constraints.new('LOCKED_TRACK')
            c_lock.target = bpy.data.objects["mp_11"]
            c_lock.track_axis = 'TRACK_X'
            c_lock.lock_axis = 'LOCK_Y'

    # 3. Head - Kafa Dönüşü
    if "Head" in rig_obj.pose.bones:
        p_bone = rig_obj.pose.bones["Head"]
        for c in list(p_bone.constraints):
            p_bone.constraints.remove(c)
        if "mp_0" in bpy.data.objects:
            c_rot = p_bone.constraints.new('DAMPED_TRACK')
            c_rot.target = bpy.data.objects["mp_0"]
            c_rot.track_axis = 'TRACK_Y'
        if "mp_7" in bpy.data.objects:
            c_lock = p_bone.constraints.new('LOCKED_TRACK')
            c_lock.target = bpy.data.objects["mp_7"]
            c_lock.track_axis = 'TRACK_X'
            c_lock.lock_axis = 'LOCK_Y'

    # 4. Kollar ve Bacaklar - Kopmayan Tam Bağlantı (COPY_LOCATION + STRETCH_TO)
    r15_chains = [
        ("LeftUpperArm", "mp_11", "mp_13"),
        ("LeftLowerArm", "mp_13", "mp_15"),
        ("LeftHand", "mp_15", "mp_19"),
        
        ("RightUpperArm", "mp_12", "mp_14"),
        ("RightLowerArm", "mp_14", "mp_16"),
        ("RightHand", "mp_16", "mp_20"),
        
        ("LeftUpperLeg", "mp_23", "mp_25"),
        ("LeftLowerLeg", "mp_25", "mp_27"),
        ("LeftFoot", "mp_27", "mp_31"),
        
        ("RightUpperLeg", "mp_24", "mp_26"),
        ("RightLowerLeg", "mp_26", "mp_28"),
        ("RightFoot", "mp_28", "mp_32"),
    ]

    for b_name, head_id, tail_id in r15_chains:
        if b_name in rig_obj.pose.bones:
            p_bone = rig_obj.pose.bones[b_name]
            for c in list(p_bone.constraints):
                p_bone.constraints.remove(c)
            if head_id in bpy.data.objects:
                c_loc = p_bone.constraints.new('COPY_LOCATION')
                c_loc.target = bpy.data.objects[head_id]
            if tail_id in bpy.data.objects:
                c_str = p_bone.constraints.new('STRETCH_TO')
                c_str.target = bpy.data.objects[tail_id]
                c_str.volume = 'NO_VOLUME'

    if BAKE_TO_RIG:
        safe_set_mode('POSE')
        for pb in rig_obj.pose.bones:
            pb.bone.select = True
        if rig_obj.pose.bones:
            rig_obj.data.bones.active = rig_obj.pose.bones[0].bone
            
        max_frame = len(frames)
        print(f"R15 İskelet animasyonu kemiklere fırınlanıyor (Toplam {max_frame} kare)...")
        
        bake_success = False
        try:
            bpy.ops.nla.bake(
                frame_start=1,
                frame_end=max_frame,
                step=1,
                only_selected=True,
                visual_keying=True,
                clear_constraints=True,
                bake_types={'POSE'}
            )
            bake_success = True
        except Exception as e1:
            print(f"nla.bake uyarısı ({e1}), anim.bake deneniyor...")
            try:
                bpy.ops.anim.bake(
                    frame_start=1,
                    frame_end=max_frame,
                    step=1,
                    only_selected=True,
                    visual_keying=True,
                    clear_constraints=True,
                    bake_types={'POSE'}
                )
                bake_success = True
            except Exception as e2:
                print(f"Bake işlemi uyarısı: {e2}")
        
        # SADECE VE SADECE bake başarılı olduysa emptyleri sil!
        if bake_success:
            if col_name in bpy.data.collections:
                for obj in list(bpy.data.collections[col_name].objects):
                    bpy.data.objects.remove(obj, do_unlink=True)
                bpy.data.collections.remove(bpy.data.collections[col_name])
            print("Tebrikler! R15 İskelet animasyonu başarıyla fırınlandı.")
        else:
            print("Bilgi: Kısıtlamalar korundu, animasyon canlı kısıtlama ile oynatılmaya hazır!")

    bpy.context.scene.frame_current = original_frame
    return True

animate_r15_skeleton()
`;
}

/**
 * OPTION 4: BLENDER R6 KEMİK İSKELETİ (6 BONES)
 * 6 bones: Torso, Head, Left Arm, Right Arm, Left Leg, Right Leg.
 * 100% connected, full 360 yaw rotation, visual_keying=True bake.
 */
export function generateBlenderR6BonesScript(session: MoCapSession, jsonFilename: string = "recorded_landmarks.json"): string {
  const neededJoints = [0, 7, 8, 11, 12, 15, 16, 23, 24, 27, 28];
  const compactData = getSelectedFrameDataPython(session, neededJoints);

  return `import bpy
import json
import os

# =========================================================================
# BLENDER R6 İNSAN KEMİK İSKELETİ (6 KEMİK) AKTARICI
# =========================================================================
# - 6 temel kemikten oluşan sade insan iskeleti.
# - Root Motion (Dünya Konumu): Karakter sahnede yürür, zıplar ve gezer.
# - Sıfır Gecikme (Zero-Lag): Dans ve hızlı hareketlere anında tepki verir.
# - Arkanızı döndüğünüzde gövde ve uzuvlar 360 derece döner (Yaw Korumalı).
# - Uzuvlar birbirinden kopmaz (STRETCH_TO + COPY_LOCATION).
# =========================================================================

FILE_PATH = r"${jsonFilename}"
SMOOTH_WINDOW = 1 # 1: Sıfır gecikme (Dans/Hızlı hareket), 2-3: Hafif yumuşatma
SCALE_FACTOR = 4.0
TARGET_FPS = ${session.fps}
ENABLE_ROOT_MOTION = True # True: Karakter odada serbestçe yürür/gezer
BAKE_TO_RIG = True # True: Kemiklere fırınlar, False: Canlı kısıtlamalarla tutar

frames_data = ${compactData}

def safe_set_mode(mode):
    if bpy.context.active_object:
        try:
            bpy.ops.object.mode_set(mode=mode)
        except Exception:
            pass

def smooth_landmarks(frames_list, window):
    if window <= 1 or not frames_list:
        return frames_list
    num_frames = len(frames_list)
    half = window // 2
    smoothed = []
    for i in range(num_frames):
        f_num = frames_list[i]["f"]
        orig_p = frames_list[i]["p"]
        smooth_p = {}
        for lid in orig_p.keys():
            sum_coord = [0.0, 0.0, 0.0]
            count = 0
            for w in range(max(0, i-half), min(num_frames, i+half+1)):
                w_p = frames_list[w]["p"]
                if lid in w_p:
                    sum_coord[0] += w_p[lid][0]
                    sum_coord[1] += w_p[lid][1]
                    sum_coord[2] += w_p[lid][2]
                    count += 1
            if count > 0:
                smooth_p[lid] = (sum_coord[0]/count, sum_coord[1]/count, sum_coord[2]/count)
            else:
                smooth_p[lid] = orig_p[lid]
        smoothed.append({"f": f_num, "p": smooth_p})
    return smoothed

def create_r6_armature():
    safe_set_mode('OBJECT')
    rig_name = "Human_Skeleton_R6"
    
    if rig_name in bpy.data.objects:
        bpy.ops.object.select_all(action='DESELECT')
        bpy.data.objects[rig_name].select_set(True)
        for child in list(bpy.data.objects[rig_name].children):
            bpy.data.objects.remove(child, do_unlink=True)
        bpy.ops.object.delete()
        
    armature_data = bpy.data.armatures.new(name=rig_name)
    rig_obj = bpy.data.objects.new(name=rig_name, object_data=armature_data)
    bpy.context.scene.collection.objects.link(rig_obj)
    bpy.context.view_layer.objects.active = rig_obj
    rig_obj.select_set(True)
    
    safe_set_mode('EDIT')
    
    bones_def = {
        "Torso": ((0, 0, 3.4), (0, 0, 5.0), None),
        "Head": ((0, 0, 5.0), (0, 0, 5.9), "Torso"),
        "Left Arm": ((0, 0, 4.9), (-1.8, 0, 2.9), "Torso"),
        "Right Arm": ((0, 0, 4.9), (1.8, 0, 2.9), "Torso"),
        "Left Leg": ((0, 0, 3.4), (-0.5, 0, 0.4), "Torso"),
        "Right Leg": ((0, 0, 3.4), (0.5, 0, 0.4), "Torso"),
    }
    
    for b_name, (head, tail, parent_name) in bones_def.items():
        bone = armature_data.edit_bones.new(b_name)
        bone.head = head
        bone.tail = tail
        if parent_name and parent_name in armature_data.edit_bones:
            bone.parent = armature_data.edit_bones[parent_name]
            
    safe_set_mode('OBJECT')
    rig_obj.data.display_type = 'OCTAHEDRAL'
    rig_obj.show_in_front = True
    return rig_obj

def animate_r6_skeleton():
    frames = []
    if FILE_PATH and os.path.exists(FILE_PATH):
        try:
            with open(FILE_PATH, 'r') as f:
                data = json.load(f)
            if "frames" in data:
                for frame in data["frames"]:
                    f_idx = frame.get("frameIndex", 0)
                    pt = {}
                    for lw in frame.get("worldLandmarks", []):
                        pt[str(lw["id"])] = (lw.get("x", 0), lw.get("y", 0), lw.get("z", 0))
                    frames.append({"f": f_idx, "p": pt})
        except Exception:
            frames = frames_data
    else:
        frames = frames_data

    frames = smooth_landmarks(frames, SMOOTH_WINDOW)
    bpy.context.scene.render.fps = TARGET_FPS

    rig_obj = None
    if bpy.context.active_object and bpy.context.active_object.type == 'ARMATURE':
        rig_obj = bpy.context.active_object
    if not rig_obj:
        for obj in bpy.data.objects:
            if obj.type == 'ARMATURE' and "Skeleton_R6" in obj.name:
                rig_obj = obj
                break
    if not rig_obj:
        rig_obj = create_r6_armature()

    col_name = "MediaPipe_R6_Temp"
    if col_name in bpy.data.collections:
        mocap_col = bpy.data.collections[col_name]
    else:
        mocap_col = bpy.data.collections.new(col_name)
        bpy.context.scene.collection.children.link(mocap_col)

    bpy.ops.object.select_all(action='DESELECT')
    for obj in list(mocap_col.objects):
        bpy.data.objects.remove(obj, do_unlink=True)

    landmark_ids = ["0", "7", "8", "11", "12", "15", "16", "23", "24", "27", "28"]
    virtual_ids = ["MID_HIP", "MID_SHOULDER"]
    
    empties = {}
    for lid in landmark_ids + virtual_ids:
        emp = bpy.data.objects.new(f"mp_{lid}", None)
        emp.empty_display_type = 'PLAIN_AXES'
        emp.empty_display_size = 0.2
        mocap_col.objects.link(emp)
        empties[lid] = emp

    original_frame = bpy.context.scene.frame_current

    for f_data in frames:
        b_frame = f_data["f"] + 1
        pt = f_data["p"]
        
        if "23" in pt and "24" in pt:
            h1, h2 = pt["23"], pt["24"]
            pt["MID_HIP"] = ((h1[0]+h2[0])/2, (h1[1]+h2[1])/2, (h1[2]+h2[2])/2)
        if "11" in pt and "12" in pt:
            s1, s2 = pt["11"], pt["12"]
            pt["MID_SHOULDER"] = ((s1[0]+s2[0])/2, (s1[1]+s2[1])/2, (s1[2]+s2[2])/2)

        for lid, coord in pt.items():
            if lid in empties:
                emp = empties[lid]
                bx = -coord[0] * SCALE_FACTOR
                by = -coord[2] * SCALE_FACTOR
                bz = -coord[1] * SCALE_FACTOR
                emp.location = (bx, by, bz)
                emp.keyframe_insert(data_path="location", frame=b_frame)

    bpy.ops.object.select_all(action='DESELECT')
    rig_obj.select_set(True)
    bpy.context.view_layer.objects.active = rig_obj
    safe_set_mode('POSE')

    # 1. Torso - Konum + 360 Derece Yaw Dönüş Koruması
    if "Torso" in rig_obj.pose.bones:
        p_bone = rig_obj.pose.bones["Torso"]
        for c in list(p_bone.constraints):
            p_bone.constraints.remove(c)
        if "mp_MID_HIP" in bpy.data.objects:
            c_loc = p_bone.constraints.new('COPY_LOCATION')
            c_loc.target = bpy.data.objects["mp_MID_HIP"]
        if "mp_MID_SHOULDER" in bpy.data.objects:
            c_rot = p_bone.constraints.new('DAMPED_TRACK')
            c_rot.target = bpy.data.objects["mp_MID_SHOULDER"]
            c_rot.track_axis = 'TRACK_Y'
        if "mp_23" in bpy.data.objects:
            c_lock = p_bone.constraints.new('LOCKED_TRACK')
            c_lock.target = bpy.data.objects["mp_23"]
            c_lock.track_axis = 'TRACK_X'
            c_lock.lock_axis = 'LOCK_Y'

    # 2. Head
    if "Head" in rig_obj.pose.bones:
        p_bone = rig_obj.pose.bones["Head"]
        for c in list(p_bone.constraints):
            p_bone.constraints.remove(c)
        if "mp_0" in bpy.data.objects:
            c_rot = p_bone.constraints.new('DAMPED_TRACK')
            c_rot.target = bpy.data.objects["mp_0"]
            c_rot.track_axis = 'TRACK_Y'
        if "mp_7" in bpy.data.objects:
            c_lock = p_bone.constraints.new('LOCKED_TRACK')
            c_lock.target = bpy.data.objects["mp_7"]
            c_lock.track_axis = 'TRACK_X'
            c_lock.lock_axis = 'LOCK_Y'

    # 3. Kollar ve Bacaklar - Kopmayan Bağlantı
    r6_chains = [
        ("Left Arm", "mp_11", "mp_15"),
        ("Right Arm", "mp_12", "mp_16"),
        ("Left Leg", "mp_23", "mp_27"),
        ("Right Leg", "mp_24", "mp_28"),
    ]

    for b_name, head_id, tail_id in r6_chains:
        if b_name in rig_obj.pose.bones:
            p_bone = rig_obj.pose.bones[b_name]
            for c in list(p_bone.constraints):
                p_bone.constraints.remove(c)
            if head_id in bpy.data.objects:
                c_loc = p_bone.constraints.new('COPY_LOCATION')
                c_loc.target = bpy.data.objects[head_id]
            if tail_id in bpy.data.objects:
                c_str = p_bone.constraints.new('STRETCH_TO')
                c_str.target = bpy.data.objects[tail_id]
                c_str.volume = 'NO_VOLUME'

    if BAKE_TO_RIG:
        safe_set_mode('POSE')
        for pb in rig_obj.pose.bones:
            pb.bone.select = True
        if rig_obj.pose.bones:
            rig_obj.data.bones.active = rig_obj.pose.bones[0].bone
            
        max_frame = len(frames)
        print(f"R6 İskelet animasyonu kemiklere fırınlanıyor (Toplam {max_frame} kare)...")
        
        bake_success = False
        try:
            bpy.ops.nla.bake(
                frame_start=1,
                frame_end=max_frame,
                step=1,
                only_selected=True,
                visual_keying=True,
                clear_constraints=True,
                bake_types={'POSE'}
            )
            bake_success = True
        except Exception as e1:
            print(f"nla.bake uyarısı ({e1}), anim.bake deneniyor...")
            try:
                bpy.ops.anim.bake(
                    frame_start=1,
                    frame_end=max_frame,
                    step=1,
                    only_selected=True,
                    visual_keying=True,
                    clear_constraints=True,
                    bake_types={'POSE'}
                )
                bake_success = True
            except Exception as e2:
                print(f"Bake işlemi uyarısı: {e2}")
        
        # SADECE VE SADECE bake başarılı olduysa emptyleri temizle!
        if bake_success:
            if col_name in bpy.data.collections:
                for obj in list(bpy.data.collections[col_name].objects):
                    bpy.data.objects.remove(obj, do_unlink=True)
                bpy.data.collections.remove(bpy.data.collections[col_name])
            print("Tebrikler! R6 İskelet animasyonu başarıyla fırınlandı.")
        else:
            print("Bilgi: Kısıtlamalar korundu, animasyon canlı kısıtlama ile oynatılmaya hazır!")

    bpy.context.scene.frame_current = original_frame
    return True

animate_r6_skeleton()
`;
}

/**
 * Backward compatibility aliases.
 */
export const generateBlenderImportScript = generateBlenderPointsScript;
export const generateBlenderRobloxR15Script = generateBlenderR15BonesScript;
export const generateBlenderRobloxR6Script = generateBlenderR6BonesScript;

/**
 * Generates formatted CSV content for recorded world landmarks.
 */
export function generateCSVExport(session: MoCapSession): string {
  const headers = ["frameIndex", "timestamp", "landmarkId", "landmarkName", "x", "y", "z", "visibility"];
  const rows = [headers.join(",")];

  for (const frame of session.frames) {
    for (const lw of frame.worldLandmarks) {
      const row = [
        frame.frameIndex,
        frame.timestamp.toFixed(4),
        lw.id,
        lw.name,
        lw.x.toFixed(6),
        lw.y.toFixed(6),
        lw.z.toFixed(6),
        (lw.visibility ?? 1.0).toFixed(6),
      ];
      rows.push(row.join(","));
    }
  }

  return rows.join("\n");
}
