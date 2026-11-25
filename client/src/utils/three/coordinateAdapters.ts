/**
 * Mathematical Coordinate System Adapters for Shotgraph.
 * Canonical Source: Three.js (Right-Handed, Y-Up).
 */

export interface CameraKeyframe {
  timeSec: number;
  position: [number, number, number]; // [x, y, z] in Three.js coordinates
  target: [number, number, number];   // [tx, ty, tz] look-at target
  fov: number;                       // Vertical Field of View in degrees
}

/**
 * Transforms Three.js (Right-Handed, Y-Up) coordinates to Blender (Right-Handed, Z-Up).
 * Three.js: +X = Right, +Y = Up, +Z = Out/Back
 * Blender:  +X = Right, +Y = Forward, +Z = Up
 */
export function threeToBlenderVector(x: number, y: number, z: number): [number, number, number] {
  return [x, -z, y];
}

/**
 * Exact focal length (mm) from vertical FOV (Three.js convention) and sensor height (mm).
 */
export function verticalFovToFocalLengthMm(fovDeg: number, sensorHeightMm = 24): number {
  const clamped = Math.max(5, Math.min(160, fovDeg));
  const rad = (clamped * Math.PI) / 180;
  return Number(((sensorHeightMm / 2) / Math.tan(rad / 2)).toFixed(2));
}

/**
 * Generates an executable Blender Python script to set up this exact camera trajectory.
 */
export function generateBlenderCameraScript(
  keyframes: CameraKeyframe[],
  fps = 30,
  options: { durationSec?: number; sensorWidthMm?: number; sensorHeightMm?: number } = {}
): string {
  const sensorWidthMm = options.sensorWidthMm ?? 36;
  const sensorHeightMm = options.sensorHeightMm ?? 24;
  const exactFps =
    Math.abs(fps - 24000 / 1001) < 0.01 || fps === 23.976
      ? 24000 / 1001
      : fps === 29.97
      ? 30000 / 1001
      : fps === 59.94
      ? 60000 / 1001
      : fps;
  const blenderFps = Math.round(exactFps);
  const blenderFpsBase = Math.abs(exactFps - blenderFps) > 0.001 ? 1.001 : 1.0;

  const maxKfTime = keyframes.length ? Math.max(...keyframes.map((k) => k.timeSec)) : 0;
  const durationSec = Math.max(options.durationSec ?? 0, maxKfTime, 1 / exactFps);
  const frameEnd = Math.max(1, Math.round(durationSec * exactFps));

  const kfLines = keyframes
    .map((kf) => {
      const frameNum = Math.round(kf.timeSec * exactFps) + 1;
      const [bx, by, bz] = threeToBlenderVector(...kf.position);
      const [tx, ty, tz] = threeToBlenderVector(...kf.target);
      const lensMm = verticalFovToFocalLengthMm(kf.fov, sensorHeightMm);
      return `    # Time ${kf.timeSec.toFixed(3)}s -> Frame ${frameNum}
    cam.location = (${bx.toFixed(4)}, ${by.toFixed(4)}, ${bz.toFixed(4)})
    cam.keyframe_insert(data_path="location", frame=${frameNum})
    target_obj.location = (${tx.toFixed(4)}, ${ty.toFixed(4)}, ${tz.toFixed(4)})
    target_obj.keyframe_insert(data_path="location", frame=${frameNum})
    cam_data.lens = ${lensMm.toFixed(2)}
    cam_data.keyframe_insert(data_path="lens", frame=${frameNum})`;
    })
    .join('\n\n');

  return `import bpy
import mathutils

def setup_camera():
    scene = bpy.context.scene
    scene.render.fps = ${blenderFps}
    scene.render.fps_base = ${blenderFpsBase}
    scene.frame_start = 1
    scene.frame_end = ${frameEnd}
    
    # Target empty for look-at tracking
    if "VS_Target" in bpy.data.objects:
        target_obj = bpy.data.objects["VS_Target"]
    else:
        target_obj = bpy.data.objects.new("VS_Target", None)
        bpy.context.collection.objects.link(target_obj)

    # Camera setup
    if "VS_Camera" in bpy.data.objects:
        cam = bpy.data.objects["VS_Camera"]
    else:
        cam_data = bpy.data.cameras.new(name="VS_Camera")
        cam = bpy.data.objects.new("VS_Camera", cam_data)
        bpy.context.collection.objects.link(cam)
    
    cam_data = cam.data
    cam_data.sensor_fit = 'VERTICAL'
    cam_data.sensor_width = ${sensorWidthMm.toFixed(3)}
    cam_data.sensor_height = ${sensorHeightMm.toFixed(3)}
    scene.camera = cam

    # Add Track-To constraint if not present
    if not any(c.type == 'TRACK_TO' for c in cam.constraints):
        tt = cam.constraints.new(type='TRACK_TO')
        tt.target = target_obj
        tt.track_axis = 'TRACK_NEGATIVE_Z'
        tt.up_axis = 'UP_Y'

    # Set animated keyframes
${kfLines}

setup_camera()
`;
}

/**
 * Converts Three.js absolute keyframes into normalized delta camera movements
 * expected by generative video models like Kling 1.5 and Runway Gen-3.
 * Returns [dx, dy, dz, dPitch, dYaw, dRoll].
 */
export function threeToKlingDelta(
  current: CameraKeyframe,
  previous: CameraKeyframe
): {
  dx: number;
  dy: number;
  dz: number;
  dPitch: number;
  dYaw: number;
  dRoll: number;
} {
  const dt = Math.max(0.001, current.timeSec - previous.timeSec);
  const dx = (current.position[0] - previous.position[0]) / dt;
  const dy = (current.position[1] - previous.position[1]) / dt;
  const dz = (current.position[2] - previous.position[2]) / dt;

  // Normalized relative camera deltas (-10 to +10 range)
  return {
    dx: Number(Math.max(-10, Math.min(10, dx * 2)).toFixed(2)),
    dy: Number(Math.max(-10, Math.min(10, dy * 2)).toFixed(2)),
    dz: Number(Math.max(-10, Math.min(10, dz * 2)).toFixed(2)),
    dPitch: 0,
    dYaw: 0,
    dRoll: 0,
  };
}
