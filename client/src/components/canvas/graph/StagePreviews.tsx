import { useCallback, useEffect, useRef, useState } from "react";
import {
  Clapperboard,
  FileText,
  Film,
  Layers,
  Play,
  User,
  Volume2,
} from "lucide-react";
import type { ScreenplayScene } from "../../../../../server/src/domain/screenplay";

export function AssetMonitorPreview({
  projectId,
  mediaUrl,
  styleReferenceAssetUrl,
  title,
  fps = 30,
}: {
  projectId?: string;
  mediaUrl?: string;
  styleReferenceAssetUrl?: string;
  title: string;
  fps?: number;
}) {
  const url = mediaUrl || styleReferenceAssetUrl;
  const imageSrc =
    url && projectId
      ? `/api/projects/${projectId}/media/${url.replace(/^\//, "")}`
      : null;

  return (
    <div className="group/monitor relative flex h-32 items-center justify-center overflow-hidden rounded-lg border border-subtle bg-card">
      {/* Corner Reticles */}
      <div className="pointer-events-none absolute inset-0 z-10">
        <div className="absolute top-1 left-1 size-2 border-t border-l border-subtle" />
        <div className="absolute top-1 right-1 size-2 border-t border-r border-subtle" />
        <div className="absolute bottom-1 left-1 size-2 border-b border-l border-subtle" />
        <div className="absolute bottom-1 right-1 size-2 border-b border-r border-subtle" />
      </div>

      {imageSrc ? (
        <img
          src={imageSrc}
          alt={title}
          className="size-full object-cover"
          onError={(e) => {
            (e.target as HTMLElement).style.display = "none";
          }}
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-1.5 font-mono text-[9px] uppercase tracking-widest text-text-muted">
          <div className="flex size-7 items-center justify-center rounded border border-subtle bg-white/[0.03]">
            <User className="size-3.5 stroke-[1.5] text-text-muted" />
          </div>
          <span className="text-[9px] font-medium text-text-muted">
            Style Anchor
          </span>
        </div>
      )}

      <div className="absolute top-1.5 right-1.5 z-10 rounded border border-subtle bg-black/80 px-1.5 py-0.5 font-mono text-[8px] tabular-nums text-text-muted backdrop-blur-sm">
        {fps} FPS
      </div>

      {mediaUrl && (
        <div className="absolute right-1.5 bottom-1.5 z-10 flex items-center gap-1 rounded border border-subtle bg-black/80 px-1.5 py-0.5 font-mono text-[8px] text-text-muted opacity-0 backdrop-blur-sm transition-opacity duration-150 group-hover/monitor:opacity-100">
          <Play className="size-2 fill-zinc-400 text-text-muted" />
          <span>PLAY</span>
        </div>
      )}
    </div>
  );
}

export function ScriptBeatPreview({
  text,
  hasAudio = false,
}: {
  text?: string;
  hasAudio?: boolean;
}) {
  return (
    <div className="space-y-1.5 rounded-lg border border-subtle bg-card p-2.5 text-xs">
      <div className="flex items-center justify-between font-mono text-[9px] font-medium tracking-[0.12em] uppercase text-text-muted">
        <span className="flex items-center gap-1.5">
          <FileText className="size-3 text-text-muted" />
          <span>Dialogue Beat</span>
        </span>
        {hasAudio && (
          <span className="flex items-center gap-1 rounded border border-subtle bg-white/[0.05] px-1 py-0.5 text-[8px] text-text-muted">
            <Volume2 className="size-2.5 text-text-muted" />
            <span>STEM</span>
          </span>
        )}
      </div>
      <div className="line-clamp-2 border-l-2 border-zinc-700/80 pl-2 text-[11px] leading-relaxed italic text-text-primary">
        "{text || "Dialogue text line..."}"
      </div>
    </div>
  );
}

export function ShotOpticsPreview({
  lens = "35mm Prime",
  motion = "Slow Push-In",
}: {
  lens?: string;
  motion?: string;
}) {
  return (
    <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
      <div className="rounded-lg border border-subtle bg-card p-2">
        <span className="block font-mono text-[8px] uppercase tracking-widest text-text-muted">
          Lens
        </span>
        <span className="mt-0.5 block truncate font-semibold text-text-primary">
          {lens}
        </span>
      </div>
      <div className="rounded-lg border border-subtle bg-card p-2">
        <span className="block font-mono text-[8px] uppercase tracking-widest text-text-muted">
          Motion
        </span>
        <span className="mt-0.5 block truncate font-semibold text-text-primary">
          {motion}
        </span>
      </div>
    </div>
  );
}

export function SceneShotsPreview({
  shots,
  onFocusShot,
}: {
  shots: readonly {
    id: string;
    placementId?: string;
    title: string;
    duration: number;
    covered: boolean;
    outdated: boolean;
  }[];
  onFocusShot?: (id: string) => void;
}) {
  if (!shots || shots.length === 0) return null;
  return (
    <div className="space-y-1 text-[10px]">
      {shots.map((shot) => (
        <button
          type="button"
          key={shot.placementId ?? shot.id}
          className="nodrag flex w-full gap-2 rounded px-1.5 py-1 text-left hover:bg-hover"
          onClick={(event) => {
            event.stopPropagation();
            onFocusShot?.(shot.id);
          }}
        >
          <span className="min-w-0 flex-1 truncate">{shot.title}</span>
          <span
            className="shrink-0 text-text-muted"
            title={
              shot.outdated
                ? "Out of date"
                : shot.covered
                  ? "Take selected"
                  : "Needs take"
            }
          >
            {Number(shot.duration.toFixed(2))}s
          </span>
        </button>
      ))}
    </div>
  );
}

export function StoryboardPanelPreview({
  beat,
  notes,
}: {
  beat?: string;
  notes?: string;
}) {
  return (
    <div className="space-y-1 text-[10px]">
      <p className="font-medium text-text-primary">
        {beat || "Untitled panel"}
      </p>
      {notes && <p className="text-text-muted">{notes}</p>}
    </div>
  );
}

export function VideoTakePreview({
  mediaUrl,
  durationSec,
  prompt,
}: {
  mediaUrl?: string;
  durationSec?: number;
  prompt?: string;
}) {
  return (
    <div className="space-y-1.5 rounded-lg border border-subtle bg-card p-2 text-xs">
      <div className="flex items-center justify-between font-mono text-[9px] uppercase tracking-wider text-text-muted">
        <span className="flex items-center gap-1">
          <Film className="size-3 text-text-muted" />
          <span>{mediaUrl ? "Rendered Take" : "Video Take"}</span>
        </span>
        {durationSec !== undefined && durationSec > 0 && (
          <span className="font-mono text-[8px] tabular-nums text-text-muted">
            {Number(durationSec).toFixed(1)}s
          </span>
        )}
      </div>
      <p className="line-clamp-2 text-[10px] leading-relaxed text-text-primary">
        {prompt ||
          (mediaUrl
            ? "Rendered video take ready"
            : "Awaiting video take generation...")}
      </p>
    </div>
  );
}

export function MotionPreview({
  isComposition,
  runtime,
  durationSec,
  prompt,
}: {
  isComposition?: boolean;
  runtime?: string;
  durationSec?: number;
  prompt?: string;
}) {
  return (
    <div className="space-y-1.5 rounded-lg border border-subtle bg-card p-2 text-xs">
      <div className="flex items-center justify-between font-mono text-[9px] uppercase tracking-wider text-text-muted">
        <span className="flex items-center gap-1.5">
          {isComposition ? (
            <Layers className="size-3 text-text-muted" />
          ) : (
            <Clapperboard className="size-3 text-text-muted" />
          )}
          <span>
            {isComposition ? "Composition" : `${runtime ?? "Motion"} Take`}
          </span>
        </span>
        {durationSec !== undefined && durationSec > 0 && (
          <span className="font-mono text-[8px] tabular-nums text-text-muted">
            {Number(durationSec).toFixed(1)}s
          </span>
        )}
      </div>
      <p className="line-clamp-2 text-[10px] leading-relaxed text-text-primary">
        {prompt ||
          (isComposition
            ? "Editable composition timeline"
            : "Interactive kinetic motion source")}
      </p>
    </div>
  );
}

export function PromptTextPreview({
  text,
  icon: Icon = FileText,
  label,
  placeholder = "Awaiting generation prompt...",
}: {
  text?: string;
  icon?: typeof FileText;
  label?: string;
  placeholder?: string;
}) {
  return (
    <div className="space-y-1 rounded-lg border border-subtle bg-card p-2.5 text-xs">
      {label && (
        <div className="flex items-center gap-1 font-mono text-[8px] uppercase tracking-wider text-text-muted">
          <Icon className="size-2.5 text-text-muted" />
          <span>{label}</span>
        </div>
      )}
      <p className="line-clamp-2 text-[10px] leading-relaxed text-text-primary">
        {text || placeholder}
      </p>
    </div>
  );
}

/** Displays up to five lines of node body text with vertical scrolling and directional fade masks. */
export function ScrollableNodeText({
  text,
  placeholder,
  bare = false,
}: {
  text?: string;
  placeholder: string;
  bare?: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ up: false, down: false });
  const content = text || placeholder;

  const updateFade = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const up = el.scrollTop > 1;
    const down = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setFade((prev) =>
      prev.up === up && prev.down === down ? prev : { up, down },
    );
  }, []);

  useEffect(() => {
    updateFade();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateFade);
    observer.observe(el);
    return () => observer.disconnect();
  }, [content, updateFade]);

  const maskImage =
    fade.up && fade.down
      ? "linear-gradient(to bottom, transparent 0%, black 18px, black calc(100% - 18px), transparent 100%)"
      : fade.down
        ? "linear-gradient(to bottom, black 0%, black calc(100% - 18px), transparent 100%)"
        : fade.up
          ? "linear-gradient(to bottom, transparent 0%, black 18px, black 100%)"
          : undefined;

  return (
    <div className={bare ? "min-w-0" : "rounded-lg border border-white/[0.08] bg-black/65 backdrop-blur-xs p-3"}>
      <div
        ref={scrollRef}
        onScroll={updateFade}
        style={
          maskImage
            ? { maskImage, WebkitMaskImage: maskImage }
            : undefined
        }
        className="nowheel max-h-[calc(5*1.625em)] overflow-y-auto pr-1 text-[11.5px] leading-relaxed text-zinc-300 font-sans"
      >
        <p className="whitespace-pre-wrap break-words">{content}</p>
      </div>
    </div>
  );
}

export function StoryCardPreview({ synopsis, premise, payoff, cast, structure, pacing }: {
  synopsis?: string;
  premise?: string;
  payoff?: string;
  cast: string[];
  structure?: string;
  pacing?: string;
}) {
  const text = synopsis?.trim() || premise?.trim();
  const ending = payoff?.trim();
  const rhythm = [structure, pacing].filter(Boolean).join(' · ');

  return (
    <div className="space-y-2.5 border-l border-sky-300/45 pl-3">
      <div>
        {text && <h4 className="mb-1 text-[11px] font-semibold text-sky-200">{synopsis?.trim() ? 'Synopsis' : 'Premise'}</h4>}
        <ScrollableNodeText bare text={text} placeholder="Open Story to write a synopsis." />
      </div>
      {ending && ending !== text && (
        <div className="border-t border-white/10 pt-2">
          <h4 className="mb-0.5 text-[11px] font-semibold text-sky-200">Ending payoff</h4>
          <p className="line-clamp-2 break-words text-[11.5px] leading-relaxed text-zinc-300">{ending}</p>
        </div>
      )}
      {(cast.length > 0 || rhythm) && (
        <div className="space-y-1 border-t border-white/10 pt-2 text-[11px] text-zinc-300">
          {cast.length > 0 && <p className="truncate" title={cast.join(', ')}><span className="mr-1.5 font-medium text-sky-200">Cast</span>{cast.join(', ')}</p>}
          {rhythm && <p>{rhythm}</p>}
        </div>
      )}
    </div>
  );
}

export function ScriptNodePreview({
  scenes,
  offset = 0,
}: {
  scenes: ScreenplayScene[];
  offset?: number;
}) {
  const maxOffset = Math.max(0, scenes.length - 3);
  const safeOffset = Math.min(offset, maxOffset);
  const visible = scenes.slice(safeOffset, safeOffset + 3);

  return (
    <div className="rounded-lg border border-white/[0.08] bg-black/65 backdrop-blur-xs p-2.5 space-y-2">
      {visible.map((scene, idx) => {
        const sceneNumber = safeOffset + idx + 1;
        return (
          <div
            key={scene.id}
            className="space-y-0.5 pb-2 border-b border-white/[0.06] last:border-b-0 last:pb-0"
          >
            <p className="text-[9.5px] font-mono uppercase tracking-wider text-zinc-400 truncate">
              <span className="mr-1.5">
                {sceneNumber}/{scenes.length} ·
              </span>
              {scene.slugline}
            </p>
            {scene.objective && (
              <p className="text-[11px] font-medium text-zinc-100 font-sans leading-snug line-clamp-2">
                {scene.objective}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function SceneNodePreview({
  slugline,
  sceneIndexLabel,
  objective,
  locationLook,
  lightingSetup,
  durationSec,
  shots = [],
  onFocusShot,
}: {
  slugline: string;
  sceneIndexLabel?: string;
  objective?: string;
  locationLook?: string;
  lightingSetup?: string;
  durationSec?: number;
  shots?: readonly {
    id: string;
    placementId?: string;
    title: string;
    duration: number;
    covered?: boolean;
    outdated?: boolean;
  }[];
  onFocusShot?: (id: string) => void;
}) {
  const summary = locationLook?.trim() || objective?.trim();
  const visibleShots = shots.slice(0, 4);
  const extraCount = Math.max(0, shots.length - visibleShots.length);

  return (
    <div className="rounded-lg border border-white/[0.08] bg-black/65 backdrop-blur-xs p-2.5 space-y-2">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 font-mono text-[9.5px] uppercase tracking-wider text-zinc-400">
          <span className="truncate">
            {sceneIndexLabel && <span className="mr-1.5">{sceneIndexLabel} ·</span>}
            {slugline}
          </span>
          {durationSec !== undefined && durationSec > 0 && (
            <span className="shrink-0 tabular-nums text-zinc-500">
              {Number(durationSec).toFixed(0)}s
            </span>
          )}
        </div>
        {summary ? (
          <p className="text-[11px] font-medium text-zinc-100 font-sans leading-snug line-clamp-2">
            {summary}
          </p>
        ) : (
          <p className="text-[10.5px] text-zinc-500 font-sans italic">
            Stage world, lighting &amp; blocking…
          </p>
        )}
        {lightingSetup?.trim() && (
          <p className="text-[10px] text-zinc-400 font-sans truncate">
            {lightingSetup.trim()}
          </p>
        )}
      </div>

      {visibleShots.length > 0 ? (
        <div className="space-y-1 pt-1.5 border-t border-white/[0.06]">
          {visibleShots.map((shot) => (
            <button
              key={shot.placementId ?? shot.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onFocusShot?.(shot.id);
              }}
              className="nodrag flex w-full items-center justify-between gap-2 rounded px-1.5 py-1 text-left hover:bg-white/[0.06] transition"
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`size-1.5 rounded-full shrink-0 ${
                    shot.outdated
                      ? "bg-amber-400"
                      : shot.covered
                        ? "bg-emerald-400"
                        : "bg-zinc-500"
                  }`}
                />
                <span className="truncate text-[10.5px] text-zinc-200 font-sans">
                  {shot.title}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[9px] tabular-nums text-zinc-500">
                {shot.duration.toFixed(1)}s
              </span>
            </button>
          ))}
          {extraCount > 0 && (
            <p className="px-1.5 text-[9.5px] font-mono text-zinc-500">
              +{extraCount} more {extraCount === 1 ? "shot" : "shots"}
            </p>
          )}
        </div>
      ) : (
        <div className="pt-1.5 border-t border-white/[0.06]">
          <p className="text-[10px] font-mono text-zinc-500">
            No shots yet — add a Storyboard or Shot
          </p>
        </div>
      )}
    </div>
  );
}
