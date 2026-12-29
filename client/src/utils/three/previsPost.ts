import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { Pass } from 'three/addons/postprocessing/Pass.js';
import { effectiveOptics, verticalFovToFocalLengthMm, type CameraOptics } from '../../../../server/src/domain/previs/camera';

export function barrelShader({ gate }: CameraOptics) {
  return {
    uniforms: { tDiffuse: { value: null }, strength: { value: 0.45 }, aspect: { value: gate.widthMm / gate.heightMm } },
    vertexShader: `varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse;
      uniform float strength, aspect;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        vec2 r = p * vec2(aspect, 1.0);
        float radius2 = dot(r,r) / (aspect * aspect + 1.0);
        gl_FragColor = texture2D(tDiffuse, 0.5 + 0.5 * p * (1.0 + strength * radius2) / (1.0 + strength));
      }`,
  };
}

import { Vector3, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

export function createPrevisPost(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: PerspectiveCamera,
  lensLabel = '35mm Prime',
  apertureLabel = 'f/2.8',
  optics = effectiveOptics(undefined, undefined, camera.aspect, lensLabel),
  depthOfField = true,
) {
  if (scene.userData.previsStagedInPlace) return;
  const look = depthOfField && scene.userData.previsDetailLevel === 'look';
  const fisheye = optics.projection === 'fisheye';
  if (!look && !fisheye) return;
  const focalLength = Number(lensLabel.match(/(\d+(?:\.\d+)?)\s*mm/i)?.[1]) || 35;
  const fNumber = Number(apertureLabel.match(/f\s*\/\s*(\d+(?:\.\d+)?)/i)?.[1]) || 2.8;
  // BokehPass uses a screen-space blur factor, so scale it by entrance pupil diameter.
  const bokeh = look ? new BokehPass(scene, camera, { aperture: 0.001 * focalLength / fNumber, maxblur: 0.025 }) : undefined;
  const composer = new EffectComposer(renderer);
  const passes: Pass[] = [new RenderPass(scene, camera)];
  if (bokeh) passes.push(bokeh);
  if (fisheye) passes.push(new ShaderPass(barrelShader(optics)));
  passes.push(new OutputPass());
  for (const pass of passes) composer.addPass(pass);

  const subject = scene.children.find(object => object.name === scene.userData.previsFocusSubject);
  const subjectOffset = new Vector3();
  const forward = new Vector3();
  return {
    setSize: (width: number, height: number) => composer.setSize(width, height),
    render(targetDistance: number) {
      const depth = subject
        ? subjectOffset.copy(subject.position).sub(camera.position).dot(camera.getWorldDirection(forward))
        : targetDistance;
      if (bokeh) {
        const mm = verticalFovToFocalLengthMm(camera.fov, optics.gate.heightMm, optics.projection);
        bokeh.materialBokeh.uniforms.aperture.value = 0.001 * mm / fNumber;
        bokeh.materialBokeh.uniforms.focus.value = Math.max(camera.near, depth);
      }
      composer.render(0);
    },
    dispose() {
      for (const pass of passes) pass.dispose();
      composer.dispose();
    },
  };
}
