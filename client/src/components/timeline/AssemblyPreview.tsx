import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { FilmProject } from '../../types';
import { itemStart, shotStart } from './assemblyModel';
import { mediaUrl, type AssemblyDocument } from './productionAssembly';
const ThreePreview = lazy(() => import('./TimelineThreePreview'));
function TimedMedia({
  src,
  time,
  playing,
  audio,
  volume = 1,
  style,
  onError,
}: {
  src: string;
  time: number;
  playing: boolean;
  audio?: boolean;
  volume?: number;
  style?: React.CSSProperties;
  onError: () => void;
}) {
  const ref = useRef<HTMLMediaElement | null>(null);
  const timeRef = useRef(time);
  timeRef.current = time;
  useEffect(() => {
    const media = ref.current;
    if (!media) return;
    const seek = () => {
      if (
        Number.isFinite(timeRef.current) &&
        Math.abs(media.currentTime - timeRef.current) > 0.08
      )
        media.currentTime = Math.max(0, timeRef.current);
    };
    seek();
    media.addEventListener('loadedmetadata', seek);
    media.volume = Math.max(0, Math.min(1, volume));
    if (playing)
      void media.play().catch((error) => {
        if (error.name !== 'AbortError') onError();
      });
    else media.pause();
    return () => media.removeEventListener('loadedmetadata', seek);
  }, [src, playing, time, volume]);
  useEffect(
    () => () => {
      ref.current?.pause();
    },
    [],
  );
  return audio ? (
    <audio
      ref={(node) => {
        ref.current = node;
      }}
      src={src}
      onError={onError}
    />
  ) : (
    <video
      ref={(node) => {
        ref.current = node;
      }}
      src={src}
      playsInline
      className="absolute inset-0 size-full object-contain"
      style={style}
      onError={onError}
    />
  );
}
export function AssemblyPreview({
  project,
  doc,
  time,
  playing,
  onPause,
  mode = 'video',
  safeAreas = false,
}: {
  project: FilmProject;
  doc: AssemblyDocument;
  time: number;
  playing: boolean;
  onPause: () => void;
  mode?: 'video' | 'three';
  safeAreas?: boolean;
}) {
  const [error, setError] = useState('');
  const active =
    doc.shots.find(
      (s) =>
        time >= shotStart(doc.shots, s.id) &&
        time < shotStart(doc.shots, s.id) + s.duration,
    ) ?? (time > 0 ? doc.shots.at(-1) : undefined);
  const take =
    project.nodes[
      (mode === 'three' ? active?.threeTakeId : active?.takeId) ?? ''
    ];
  const local = active
    ? Math.min(active.duration, time - shotStart(doc.shots, active.id)) +
      (active.trimStart ?? 0)
    : 0;
  useEffect(() => {
    setError('');
  }, [take?.id, mode]);
  const fail = () => {
    setError('Media could not play. Check or replace its source.');
    onPause();
  };
  const dimensions = project.aspectRatio.split(':').map(Number);
  const stage = useRef<HTMLDivElement>(null);
  const [frameSize, setFrameSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const resize = () => {
      const rect = element.getBoundingClientRect();
      const aspect = dimensions[0] / dimensions[1];
      const width = Math.min(
        rect.width,
        Math.max(0, rect.height - (error ? 32 : 0)) * aspect,
      );
      const next = { width, height: width / aspect };
      setFrameSize((previous) =>
        Math.abs(previous.width - next.width) < 0.1 &&
        Math.abs(previous.height - next.height) < 0.1
          ? previous
          : next,
      );
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    return () => observer.disconnect();
  }, [project.aspectRatio, error]);
  return (
    <div
      ref={stage}
      className="flex size-full min-h-0 flex-col items-center justify-center gap-2"
    >
      <div
        aria-label="Cut preview frame"
        className="relative max-h-full w-full overflow-hidden bg-black text-white"
        style={{
          aspectRatio: `${dimensions[0]} / ${dimensions[1]}`,
          width: frameSize.width || '100%',
          height: frameSize.height || undefined,
          flexShrink: 0,
          containerType: 'inline-size',
        }}
      >
        {mode === 'three' && take?.artifacts.metadata?.three ? (
          <Suspense fallback={<p>Loading 3D…</p>}>
            <ThreePreview take={take.artifacts.metadata.three} time={local} />
          </Suspense>
        ) : take?.artifacts.mediaUrl ? (
          <TimedMedia
            key={take.id}
            src={mediaUrl(project.id, take.artifacts.mediaUrl)}
            time={local}
            playing={
              playing &&
              time < doc.shots.reduce((sum, s) => sum + s.duration, 0)
            }
            volume={take.artifacts.audioUrl ? 0 : 1}
            onError={fail}
          />
        ) : (
          <p className="absolute inset-0 flex items-center justify-center px-4 text-center text-xs text-neutral-300">
            {active
              ? `Choose a ${mode === 'three' ? '3D' : 'video'} take for ${active.name}`
              : 'Add a scene and shot to this cut'}
          </p>
        )}
        {take?.artifacts.alphaOverlayUrl && (
          <TimedMedia
            key={'take-overlay:' + take.id}
            src={mediaUrl(project.id, take.artifacts.alphaOverlayUrl)}
            time={local}
            playing={playing}
            volume={0}
            onError={fail}
          />
        )}
        {take?.artifacts.audioUrl && (
          <TimedMedia
            key={'dialogue:' + take.id}
            src={mediaUrl(project.id, take.artifacts.audioUrl)}
            time={local}
            playing={playing}
            audio
            onError={fail}
          />
        )}
        {doc.lanes
          .flatMap((lane) => doc.items.filter((i) => i.lane === lane))
          .filter((item) => {
            if (doc.muted.includes(item.lane)) return false;
            const start = itemStart(doc.shots, item);
            const owner = doc.shots.find((s) => s.id === item.shotId);
            return (
              time >= start &&
              time < start + item.duration &&
              (!owner || time < shotStart(doc.shots, owner.id) + owner.duration)
            );
          })
          .map((item) => {
            const elapsed = time - itemStart(doc.shots, item);
            const fadeIn = item.fadeIn ?? item.fade,
              fadeOut = item.fadeOut ?? item.fade;
            const envelope = Math.min(
              1,
              fadeIn > 0 ? elapsed / fadeIn : 1,
              fadeOut > 0 ? (item.duration - elapsed) / fadeOut : 1,
            );
            const style: React.CSSProperties = {
              position: 'absolute',
              left: `${item.x}%`,
              top: `${item.y}%`,
              width: '100%',
              height: '100%',
              transform: `translate(-50%, -50%) scale(${item.scale / 100})`,
              opacity: item.opacity / 100,
            };
            if (item.kind === 'text')
              return (
                <div
                  key={item.id}
                  className="pointer-events-none absolute whitespace-pre-wrap"
                  style={{
                    left: `${item.x}%`,
                    top: `${item.y}%`,
                    width: '90%',
                    transform: `translate(-50%, -50%) scale(${item.scale / 100})`,
                    opacity: item.opacity / 100,
                    fontFamily: item.font,
                    fontSize: `${(item.size / (project.aspectRatio === '9:16' || project.aspectRatio === '1:1' ? 1080 : 1920)) * 100}cqw`,
                    color: item.color,
                    textAlign: item.align ?? 'center',
                  }}
                >
                  {item.text}
                </div>
              );
            if (!item.source)
              return (
                <span
                  key={item.id}
                  role="alert"
                  className="absolute left-2 top-2 text-xs text-red-300"
                >
                  Missing source: {item.name}
                </span>
              );
            if (item.mediaType?.startsWith('image'))
              return (
                <img
                  key={item.id}
                  src={item.source}
                  alt={item.name}
                  className="object-contain"
                  style={style}
                  onError={fail}
                />
              );
            return (
              <TimedMedia
                key={item.id}
                src={item.source}
                time={(item.sourceStart ?? 0) + elapsed}
                playing={playing}
                audio={item.kind === 'audio'}
                volume={
                  item.kind === 'audio'
                    ? (((item.volume / 100) *
                        (doc.laneVolumes[item.lane] ?? 100)) /
                        100) *
                      Math.max(0, envelope)
                    : 0
                }
                style={style}
                onError={fail}
              />
            );
          })}
        {safeAreas && (
          <div
            aria-label="Safe area overlay"
            className="pointer-events-none absolute inset-[10%] border border-white/50"
          />
        )}
      </div>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
