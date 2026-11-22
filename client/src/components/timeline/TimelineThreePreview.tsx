import { useEffect, useRef, useState } from 'react';
import {
  AnimationMixer, ObjectLoader, PerspectiveCamera, WebGLRenderer, type Object3D, type Scene,
} from 'three';

type Point = [number, number, number];
interface CameraFrame { timeSec: number; position: Point; target: Point; fov: number }
interface ThreeTake { scene: object; camera: CameraFrame[] }

export default function TimelineThreePreview({ take, time }: { take: ThreeTake; time: number }) {
  const stage = useRef<HTMLDivElement>(null);
  const draw = useRef<((time: number) => void) | undefined>(undefined);
  const latestTime = useRef(time);
  latestTime.current = time;
  const [error, setError] = useState('');

  useEffect(() => {
    const parent = stage.current;
    if (!parent) return;
    let renderer: WebGLRenderer;
    setError('');
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setError('This device could not start the 3D preview.');
      return;
    }
    parent.appendChild(renderer.domElement);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const camera = new PerspectiveCamera(45, 1, 0.01, 1000);
    let cancelled = false;
    let scene: Scene | undefined;
    let mixer: AnimationMixer | undefined;
    const frames = [...take.camera].sort((a, b) => a.timeSec - b.timeSec);
    const resize = () => {
      const width = Math.max(1, parent.clientWidth), height = Math.max(1, parent.clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      draw.current?.(latestTime.current);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(parent);
    resize();

    const disposeScene = (root: Object3D) => {
      root.traverse((object) => {
        const drawable = object as Object3D & { geometry?: { dispose: () => void }; material?: { dispose: () => void } | { dispose: () => void }[] };
        drawable.geometry?.dispose();
        if (Array.isArray(drawable.material)) drawable.material.forEach(material => material.dispose());
        else drawable.material?.dispose();
      });
    };

    void new ObjectLoader().parseAsync(take.scene).then((loaded) => {
      if (cancelled) { disposeScene(loaded); return; }
      if (loaded.type !== 'Scene' || !frames.length) throw new Error('The take has no playable scene or camera.');
      scene = loaded as Scene;
      mixer = new AnimationMixer(scene);
      for (const clip of scene.animations) mixer.clipAction(clip).play();
      draw.current = (offset) => {
        if (!scene) return;
        const at = Math.max(0, offset);
        const index = frames.findIndex(frame => frame.timeSec >= at);
        const right = index < 0 ? frames[frames.length - 1] : frames[index];
        const left = index > 0 ? frames[index - 1] : right;
        const t = left === right ? 0 : (at - left.timeSec) / (right.timeSec - left.timeSec);
        const mix = (first: number, next: number) => first + (next - first) * t;
        const point = (first: Point, next: Point): Point => [mix(first[0], next[0]), mix(first[1], next[1]), mix(first[2], next[2])];
        camera.position.set(...point(left.position, right.position));
        camera.lookAt(...point(left.target, right.target));
        camera.fov = mix(left.fov, right.fov);
        camera.updateProjectionMatrix();
        mixer?.setTime(at);
        renderer.render(scene, camera);
      };
      draw.current(latestTime.current);
    }).catch(() => { if (!cancelled) setError('This 3D Take could not be previewed.'); });

    return () => {
      cancelled = true;
      draw.current = undefined;
      observer.disconnect();
      mixer?.stopAllAction();
      if (scene) disposeScene(scene);
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [take]);

  useEffect(() => { draw.current?.(time); }, [time]);

  return <div className="relative size-full overflow-hidden" aria-label="Editable 3D preview">
    <div className="absolute inset-0" ref={stage} />
    {error && <p role="alert" className="absolute inset-0 grid place-content-center p-2 text-center text-xs">{error}</p>}
  </div>;
}
