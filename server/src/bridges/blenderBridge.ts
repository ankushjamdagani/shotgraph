import * as path from 'path';
import * as fs from 'fs/promises';
import { rationalFrameRate } from '../domain/timebase.js';
import type { AspectRatio } from '../domain/aspectRatio.js';

export interface BlenderCameraKeyframe {
  timeSec: number;
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export interface BlenderLightSpec {
  name: string;
  type: 'AREA' | 'POINT' | 'SUN' | 'SPOT';
  energy: number;
  location: [number, number, number];
  color: [number, number, number];
}

export interface BlenderBlockingProxy {
  name: string;
  kind: 'actor' | 'prop';
  position: [number, number, number];
  endPosition?: [number, number, number];
  dimensions?: [number, number, number];
}

export interface BlenderExportOptions {
  fps?: number;
  durationSec?: number;
  aspectRatio?: AspectRatio;
  resolutionWidth?: number;
  resolutionHeight?: number;
  sensorWidthMm?: number;
  sensorHeightMm?: number;
  cameraKeyframes?: BlenderCameraKeyframe[];
  lights?: BlenderLightSpec[];
  blockingProxies?: BlenderBlockingProxy[];
}

/**
 * Exact focal length (mm) from vertical FOV (Three.js convention) and sensor height (mm).
 * f = (sensorHeight / 2) / tan(fovRad / 2)
 */
export function verticalFovToFocalLengthMm(fovDeg: number, sensorHeightMm = 24): number {
  const clamped = Math.max(5, Math.min(160, fovDeg));
  const rad = (clamped * Math.PI) / 180;
  return Number(((sensorHeightMm / 2) / Math.tan(rad / 2)).toFixed(2));
}

export class BlenderBridge {
  /**
   * Generates a self-contained scene_assembly.py script for Blender.
   */
  static generateAssemblyScript(options: BlenderExportOptions = {}): string {
    const rate = rationalFrameRate(options.fps || 30);
    const dimensions = (
      {
        '9:16': [1080, 1920],
        '16:9': [1920, 1080],
        '1:1': [1080, 1080],
        '2.39:1': [1920, 804],
        '4:3': [1440, 1080],
      } as const
    )[options.aspectRatio || '9:16'];
    const width = options.resolutionWidth || dimensions[0];
    const height = options.resolutionHeight || dimensions[1];

    const sensorWidthMm = options.sensorWidthMm ?? 36;
    const sensorHeightMm =
      options.sensorHeightMm ?? Number(((sensorWidthMm * height) / width).toFixed(3));

    const keyframes = options.cameraKeyframes?.length
      ? options.cameraKeyframes
      : [
          { timeSec: 0, position: [0, 1.4, 3.2] as [number, number, number], target: [0, 1.2, 0] as [number, number, number], fov: 42.5 },
          { timeSec: options.durationSec ?? 3.0, position: [0, 1.3, 1.6] as [number, number, number], target: [0, 1.2, 0] as [number, number, number], fov: 42.5 },
        ];

    const maxKfTime = Math.max(...keyframes.map((kf) => kf.timeSec));
    const totalDurationSec = Math.max(options.durationSec ?? 0, maxKfTime, 1 / rate.exactFps);
    const frameEnd = Math.max(1, Math.round(totalDurationSec * rate.exactFps));

    const kfBlocks = keyframes
      .map((kf) => {
        const frame = Math.round(kf.timeSec * rate.exactFps) + 1;
        // Transform Three.js Right-Handed Y-Up to Blender Right-Handed Z-Up: [x, -z, y]
        const bx = kf.position[0];
        const by = -kf.position[2];
        const bz = kf.position[1];
        const tx = kf.target[0];
        const ty = -kf.target[2];
        const tz = kf.target[1];
        const lensMm = verticalFovToFocalLengthMm(kf.fov, sensorHeightMm);

        return `    # Time ${kf.timeSec.toFixed(3)}s -> Frame ${frame} (vertical FOV ${kf.fov}° -> ${lensMm}mm on ${sensorWidthMm}x${sensorHeightMm}mm)
    cam.location = (${bx.toFixed(4)}, ${by.toFixed(4)}, ${bz.toFixed(4)})
    cam.keyframe_insert(data_path="location", frame=${frame})
    target.location = (${tx.toFixed(4)}, ${ty.toFixed(4)}, ${tz.toFixed(4)})
    target.keyframe_insert(data_path="location", frame=${frame})
    cam_data.lens = ${lensMm.toFixed(2)}
    cam_data.keyframe_insert(data_path="lens", frame=${frame})`;
      })
      .join('\n\n');

    const lights: BlenderLightSpec[] = options.lights?.length
      ? options.lights
      : [
          { name: 'Default_Key_Light', type: 'AREA', energy: 800, location: [3.0, -3.0, 4.0], color: [1.0, 0.95, 0.9] },
          { name: 'Default_Fill_Light', type: 'AREA', energy: 300, location: [-3.0, -2.0, 2.5], color: [0.7, 0.85, 1.0] },
          { name: 'Default_Rim_Light', type: 'POINT', energy: 500, location: [0.0, 3.0, 3.0], color: [0.2, 0.7, 1.0] },
        ];

    const lightLines = lights
      .map(
        (l) =>
          `    add_light(${JSON.stringify(l.name)}, ${JSON.stringify(l.type)}, ${l.energy.toFixed(1)}, (${l.location[0].toFixed(3)}, ${(-l.location[2]).toFixed(3)}, ${l.location[1].toFixed(3)}), (${l.color[0].toFixed(3)}, ${l.color[1].toFixed(3)}, ${l.color[2].toFixed(3)}))`
      )
      .join('\n');

    const proxyLines = (options.blockingProxies ?? [])
      .map((p) => {
        const bx = p.position[0];
        const by = -p.position[2];
        const bz = p.position[1];
        const dims = p.dimensions ?? (p.kind === 'actor' ? [0.5, 0.3, 1.75] : [0.6, 0.6, 0.6]);
        const create = `add_proxy(${JSON.stringify(p.name)}, (${bx.toFixed(3)}, ${by.toFixed(3)}, ${bz.toFixed(3)}), (${dims[0].toFixed(3)}, ${dims[2].toFixed(3)}, ${dims[1].toFixed(3)}))`;
        if (!p.endPosition || frameEnd <= 1) return `    ${create}`;
        const [endX, endY, endZ] = p.endPosition;
        return [
          `    proxy = ${create}`,
          '    proxy.keyframe_insert(data_path="location", frame=1)',
          `    proxy.location = (${endX.toFixed(3)}, ${(-endZ).toFixed(3)}, ${endY.toFixed(3)})`,
          `    proxy.keyframe_insert(data_path="location", frame=${frameEnd})`,
        ].join('\n');
      })
      .join('\n');

    return `"""
Shotgraph Blender Scene Assembly Script
Generated automatically by Shotgraph Blender Bridge
Note: Generated coordinates are Three.js Y-up converted to Blender Z-up [x, -z, y].
Verify visually inside native Blender before final look-dev/rendering.
"""

import bpy
import mathutils

def build_scene():
    scene = bpy.context.scene
    scene.render.fps = ${rate.blenderFps}
    scene.render.fps_base = ${rate.blenderFpsBase}
    scene.render.resolution_x = ${width}
    scene.render.resolution_y = ${height}
    scene.frame_start = 1
    scene.frame_end = ${frameEnd}

    # Configure Eevee Engine
    scene.render.engine = 'BLENDER_EEVEE_NEXT' if hasattr(bpy.types, 'RenderEngine') else 'BLENDER_EEVEE'

    # Clear default cube
    if "Cube" in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects["Cube"], do_unlink=True)

    # 1. Target Tracking Empty
    if "VS_Target" in bpy.data.objects:
        target = bpy.data.objects["VS_Target"]
    else:
        target = bpy.data.objects.new("VS_Target", None)
        target.empty_display_type = 'SPHERE'
        target.empty_display_size = 0.2
        bpy.context.collection.objects.link(target)

    # 2. Sensor-Aware Main Cinema Camera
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

    # Add Track-To constraint
    if not any(c.type == 'TRACK_TO' for c in cam.constraints):
        tt = cam.constraints.new(type='TRACK_TO')
        tt.target = target
        tt.track_axis = 'TRACK_NEGATIVE_Z'
        tt.up_axis = 'UP_Y'

    # 3. Lighting Rig (${options.lights?.length ? 'Project Lights' : 'Default 3-Point Demo Rig'})
    def add_light(name, light_type, energy, location, color):
        if name in bpy.data.objects:
            return bpy.data.objects[name]
        l_data = bpy.data.lights.new(name=name, type=light_type)
        l_data.energy = energy
        l_data.color = color
        l_obj = bpy.data.objects.new(name=name, object_data=l_data)
        l_obj.location = location
        bpy.context.collection.objects.link(l_obj)
        return l_obj

${lightLines}

    # 4. Blocking Proxies
    def add_proxy(name, location, scale):
        if name in bpy.data.objects:
            return bpy.data.objects[name]
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=location)
        obj = bpy.context.active_object
        obj.name = name
        obj.scale = scale
        return obj

${proxyLines || '    pass'}

    # 5. Animated Camera Keyframes (${totalDurationSec.toFixed(3)}s @ ${rate.label})
${kfBlocks}

    print("Shotgraph: Blender Scene successfully configured.")

if __name__ == "__main__":
    build_scene()
`;
  }

  /**
   * Bundles the script and returns instructions.
   */
  static async exportBlenderBundle(
    projectRoot: string,
    options: BlenderExportOptions = {}
  ): Promise<{ bundleDir: string; scriptPath: string; scriptContent: string; cliCommand: string }> {
    const bundleDir = path.join(projectRoot, 'exports', 'blender_bundle');
    await fs.mkdir(bundleDir, { recursive: true });

    const script = this.generateAssemblyScript(options);
    const scriptPath = path.join(bundleDir, 'scene_assembly.py');
    await fs.writeFile(scriptPath, script, 'utf-8');

    const shellPath = "'" + scriptPath.replace(/'/g, "'\\''") + "'";
    const cliCommand = `blender -b -P ${shellPath}`;

    return {
      bundleDir,
      scriptPath,
      scriptContent: script,
      cliCommand,
    };
  }
}
