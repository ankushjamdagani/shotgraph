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
) {
  if (scene.userData.previsDetailLevel !== 'look') return;
  const focalLength = Number(lensLabel.match(/(\d+(?:\.\d+)?)\s*mm/i)?.[1]) || 35;
  const fNumber = Number(apertureLabel.match(/f\s*\/\s*(\d+(?:\.\d+)?)/i)?.[1]) || 2.8;
  // BokehPass uses a screen-space blur factor, so scale it by entrance pupil diameter.
  const bokeh = new BokehPass(scene, camera, { aperture: 0.001 * focalLength / fNumber, maxblur: 0.025 });
  const composer = new EffectComposer(renderer);
  const passes = [new RenderPass(scene, camera), bokeh, new OutputPass()];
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
      bokeh.materialBokeh.uniforms.focus.value = Math.max(camera.near, depth);
      composer.render(0);
    },
    dispose() {
      for (const pass of passes) pass.dispose();
      composer.dispose();
    },
  };
}
