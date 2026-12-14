import { useLayoutEffect, useRef, useState, type RefObject } from 'react';

/** Render at composition pixels; only the containing surface scales with the dock. */
export function FixedCompositionPreview({ src, width, height, frame }: {
  src: string; width: number; height: number; frame: RefObject<HTMLIFrameElement | null>;
}) {
  const surface = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = surface.current;
    if (!element) return;
    const update = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    update();
    const observer = new ResizeObserver(update); observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const scale = Math.min(size.width / width, size.height / height);
  return <div ref={surface} className="absolute inset-0 overflow-hidden">
    <iframe ref={frame} src={src} title="Motion composition preview" sandbox="allow-scripts allow-same-origin" allow="autoplay"
      width={width} height={height} className="absolute border-0" style={{ width, height, maxWidth: 'none', transformOrigin: 'top left',
        transform: `scale(${scale})`, left: (size.width - width * scale) / 2, top: (size.height - height * scale) / 2 }} />
  </div>;
}
