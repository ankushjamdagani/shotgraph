import { renderAsciiPanelFrame } from './ascii-panel-frames';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
export type AsciiStyle = CSSProperties & {
  '--welcome-ascii-kind'?: string;
  '--welcome-ascii-depth'?: number;
  '--welcome-motion'?: string;
  '--welcome-color-speed'?: number;
};

/** Frame-by-frame ASCII video; no movement of the artwork container. */
export function AsciiArt({ appearance, exclusionStyle = 'hard', className }: { appearance?: AsciiStyle; exclusionStyle?: 'hard' | 'soft'; className?: string }) {
  const style = appearance as AsciiStyle | undefined;
  const kind = style?.['--welcome-ascii-kind'];
  const softExclusions = exclusionStyle === 'soft';
  const animated = style?.['--welcome-motion'] === 'running';
  const layer = useRef<HTMLCanvasElement>(null);
  const [bounds, setBounds] = useState({ width: 400, height: 600, exclusions: [] as {x:number;y:number;width:number;height:number}[] });
  useLayoutEffect(() => {
    const panel = layer.current?.parentElement;
    if (!panel) return;
    const measure = () => {
      const rect = panel.getBoundingClientRect();
      const exclusions = Array.from(panel.querySelectorAll('[data-art-exclusion]')).map(element => {
        const box = element.getBoundingClientRect();
        return { x: box.left - rect.left - 20, y: box.top - rect.top - 20, width: box.width + 40, height: box.height + 40 };
      });
      setBounds({ width: rect.width, height: rect.height, exclusions });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    const observeContent = () => {
      panel.querySelectorAll('[data-art-exclusion]').forEach(element => observer.observe(element));
      measure();
    };
    observeContent();
    const mutations = new MutationObserver(records => {
      if (records.some(record => !layer.current?.contains(record.target))) observeContent();
    });
    mutations.observe(panel, {childList:true, subtree:true});
    panel.addEventListener('scroll', measure, true);
    measure();
    return () => { observer.disconnect(); mutations.disconnect(); panel.removeEventListener('scroll', measure, true); };
  }, [kind]);
  const [time, setTime] = useState(0);
  useEffect(() => {
    setTime(0);
    if (!kind || !animated) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let request = 0, last = 0, elapsed = 0;
    const tick = (now: number) => {
      if (!document.hidden && !reduced.matches && now - last >= 1000 / 12) {
        elapsed += Math.min((now - last) / 1000, .1);
        setTime(elapsed);
        last = now;
      } else if (document.hidden || reduced.matches) last = now;
      request = requestAnimationFrame(tick);
    };
    request = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(request);
  }, [kind, animated]);
  const columns = Math.max(30, Math.floor((bounds.width || 320) / 7));
  const rowCount = Math.max(4, Math.floor((bounds.height || 60) / 11));
  const cellWidth = bounds.width / columns, cellHeight = bounds.height / rowCount;
  const source = kind ? renderAsciiPanelFrame(kind, time, columns, rowCount) : [];
  const rows = Array.from({length:rowCount}, (_, rowIndex) => Array.from({length:columns}, (_, col) => {
    const excluded = bounds.exclusions.some(box =>
      col * cellWidth + cellWidth > box.x && col * cellWidth < box.x + box.width &&
      rowIndex * cellHeight + cellHeight > box.y && rowIndex * cellHeight < box.y + box.height);
    return excluded && !softExclusions ? ' ' : source[rowIndex]?.[col] ?? ' ';
  }).join(''));
  const phase = Math.sin(time * (style?.['--welcome-color-speed'] ?? 3) / 20) * 36;
  const cellsKey = rows.join('\n');
  // Glyphs are painted to the canvas, so no glyph text nodes exist in the DOM.
  useLayoutEffect(() => {
    const canvas = layer.current;
    const context = canvas?.getContext('2d');
    if (!kind || !canvas || !context || !(bounds.width > 0 && bounds.height > 0)) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.ceil(bounds.width * ratio);
    canvas.height = Math.ceil(bounds.height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, bounds.width, bounds.height);
    const computed = getComputedStyle(canvas);
    const hue = Number.parseFloat(computed.getPropertyValue('--collection-art-hue')) || 215;
    const saturation = computed.getPropertyValue('--collection-art-saturation').trim() || '76%';
    const lightness = computed.getPropertyValue('--collection-art-lightness').trim() || '46%';
    const gradient = context.createLinearGradient(0, bounds.height, bounds.width, 0);
    for (const [stop, offset] of [[0, 0], [.5, 35], [1, 70]] as const) {
      gradient.addColorStop(stop, `hsl(${(hue + phase + offset).toFixed(2)} ${saturation} ${lightness})`);
    }
    context.fillStyle = gradient;
    context.font = `${cellWidth / .6}px ${computed.fontFamily}`;
    context.textAlign = 'center';
    context.textBaseline = 'alphabetic';
    rows.forEach((row, index) => {
      for (let col = 0; col < row.length; col++) {
        if (row[col] !== ' ') context.fillText(row[col], (col + .5) * cellWidth, (index + .8) * cellHeight);
      }
    });
    if (softExclusions && bounds.exclusions.length) {
      context.globalCompositeOperation = 'destination-out';
      context.filter = 'blur(28px)';
      context.fillStyle = '#000';
      for (const box of bounds.exclusions) {
        context.beginPath();
        context.roundRect(box.x - 12, box.y - 12, box.width + 24, box.height + 24, 48);
        context.fill();
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cellsKey, bounds, phase, softExclusions, cellWidth, cellHeight, kind]);
  if (!kind) return null;
  return <canvas ref={layer} aria-hidden="true" data-ascii-layer data-placement="panel" data-frame={time.toFixed(2)} className={`pointer-events-none absolute inset-0 -z-10 size-full font-mono ${className ?? ''}`} style={{ opacity: style?.['--welcome-ascii-depth'] ?? .85 }} />;
}
