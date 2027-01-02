import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Columns2, Film, Maximize, Pause, Play, StepBack, StepForward, Volume2, VolumeX } from 'lucide-react';
import { alignedSourceStart, type ActionAlignment } from '../../../../../../server/src/domain/generationTiming';
import { apiJson } from '../../../../services/api';
import { rebasedWrite } from '../../../../services/rebasedWrite';
import { useSoleSound } from '../../../../services/soleSound';
import { toast } from '../../../../services/toastService';
import type { TakeNote } from '../../../../../../server/src/services/projectService';
import type { FilmProject, VersionNode } from '../../../../types';
import { Button, IconButton } from '../../../ui/button';
import { OutputRating } from '../../../ui/generation-feedback';
import type { coveredLines } from '../../shotRoomModel';
import { ApprovedCamera } from '../frame/ApprovedCamera';
import { CompareLine } from '../layout/CompareLine';
import { FromTheScript } from '../layout/FromTheScript';
import { MakingPicture } from '../layout/MakingPicture';
import { aroundShot, type AroundPiece } from './aroundShot';
import { inSentence } from './takeState';
import { axisTicks, clampSec, clientXToSec, layoutFlags, secToPercent, stepFrameSec } from './takeTrack';

const mediaKeyCache = new Map<string, Promise<string>>();

function useMediaKey(projectId: string): string | undefined {
  const [key, setKey] = useState<string>();
  useEffect(() => {
    let active = true;
    let pending = mediaKeyCache.get(projectId);
    if (!pending) {
      pending = apiJson<{ key: string }>(`/api/projects/${encodeURIComponent(projectId)}/media-key`, { errorToast: false })
        .then((res) => res.key)
        .catch(() => { mediaKeyCache.delete(projectId); return ''; });
      mediaKeyCache.set(projectId, pending);
    }
    void pending.then((value) => {
      if (active && value) setKey(value);
    });
    return () => { active = false; };
  }, [projectId]);
  return key;
}

const secs = (s: number) => `${s.toFixed(1)} s`;

export interface CompareChoice {
  id: string;
  name: string;
  shortName: string;
  src: string;
  video: boolean;
}

export interface TakePlayerHandle {
  getTime: () => number;
  seekTo: (sec: number) => void;
  step: (frames: number) => void;
  togglePlay: () => void;
  pause: () => void;
}

export function useTakePlayer({
  project,
  sceneNode,
  plan,
  node,
  shown,
  name,
  src,
  code,
  approvedStartUrl,
  cameraPicture,
  clipOfCamera,
  choices,
  lines,
  fps,
  shotDurationSec,
  frameApproved,
  hasWorkingFrame,
  makingHere,
  makingTitle,
  makingSince,
  stopping,
  canCancelMaking,
  onCancelMaking,
  onOpenFrame,
  onFocusNote,
  onUpdateProject,
  media,
  playerRef,
  onTimeSync,
  notes,
}: {
  project: FilmProject;
  sceneNode: VersionNode;
  plan: import('../../../../../../server/src/domain/storyboard').ShotPlan;
  node: VersionNode;
  shown?: VersionNode;
  name: string;
  src?: string;
  code: boolean;
  approvedStartUrl?: string;
  cameraPicture?: string;
  clipOfCamera?: string;
  choices: readonly CompareChoice[];
  lines: ReturnType<typeof coveredLines>;
  fps: number;
  shotDurationSec?: number;
  frameApproved: boolean;
  hasWorkingFrame: boolean;
  makingHere: boolean;
  makingTitle: string;
  makingSince: number;
  stopping: boolean;
  canCancelMaking: boolean;
  onCancelMaking: () => void;
  onOpenFrame: () => void;
  onFocusNote: (noteId: string) => void;
  onUpdateProject: (project: FilmProject) => void;
  media: (path?: string) => string | undefined;
  playerRef: React.MutableRefObject<TakePlayerHandle | null>;
  onTimeSync: (sec: number) => void;
  /** Those on the take, with what is typed and not saved yet. */
  notes: readonly TakeNote[];
}) {
  const [comparing, setComparing] = useState(false);
  const [against, setAgainst] = useState('');
  const [heard, setHeard] = useState<'right' | 'left'>('right');
  const [aroundActive, setAroundActive] = useState(false);
  const [aroundIndex, setAroundIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [stripError, setStripError] = useState(false);
  const [flagOverride, setFlagOverride] = useState<{ id: string; sec: number }>();

  const pictureBoxRef = useRef<HTMLDivElement>(null);
  const mainVideoRef = useRef<HTMLVideoElement | null>(null);
  const leftVideoRef = useRef<HTMLVideoElement | null>(null);
  const beforeVideoRef = useRef<HTMLVideoElement | null>(null);
  const afterVideoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [trackPx, setTrackPx] = useState(0);
  const measureTrack = useCallback((track: HTMLDivElement | null) => {
    trackRef.current = track;
    if (!track) return;
    const watch = new ResizeObserver(([entry]) => setTrackPx(Math.round(entry!.contentRect.width)));
    watch.observe(track);
    return () => { trackRef.current = null; watch.disconnect(); };
  }, []);
  const headRef = useRef<HTMLElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef(0);
  const flagTimerRef = useRef<number | undefined>(undefined);
  const dragFlagRef = useRef<{ id: string; moved: boolean } | undefined>(undefined);

  const mediaKey = useMediaKey(project.id);
  const activeVideoSrc = src ?? (!shown ? clipOfCamera : undefined);
  const stripNodeId = shown ? (src ? shown.id : undefined) : clipOfCamera ? node.id : undefined;
  const stripUrl = stripNodeId && mediaKey
    ? `/api/projects/${encodeURIComponent(project.id)}/nodes/${encodeURIComponent(stripNodeId)}/strip?key=${encodeURIComponent(mediaKey)}`
    : undefined;

  useEffect(() => {
    setStripError(false);
  }, [stripUrl]);

  const beside = choices.find(({ id }) => id === against) ?? choices[0];

  const around = useMemo(
    () => (shown && src ? aroundShot(project, sceneNode, plan) : {}),
    [project, sceneNode, plan, shown, src],
  );

  const aroundPieces = useMemo(() => {
    if (!aroundActive || !src) return [];
    const list: Array<
      | { role: 'before' | 'after'; piece: AroundPiece }
      | { role: 'main'; shotLabel: string; durationSec: number }
    > = [];
    if (around.before) list.push({ role: 'before', piece: around.before });
    list.push({ role: 'main', shotLabel: name, durationSec: durationSec || shotDurationSec || 3 });
    if (around.after) list.push({ role: 'after', piece: around.after });
    return list;
  }, [aroundActive, around.before, around.after, src, name, durationSec, shotDurationSec]);

  useEffect(() => {
    setComparing(false);
    setAgainst('');
    setHeard('right');
    setAroundActive(false);
    setAroundIndex(0);
    setPlaying(false);
    setFlagOverride(undefined);
    timeRef.current = 0;
    onTimeSync(0);
  }, [shown?.id, onTimeSync]);

  const updatePlayheadDom = useCallback((sec: number, dur: number) => {
    timeRef.current = sec;
    if (headRef.current) {
      headRef.current.style.left = `${secToPercent(sec, dur)}%`;
    }
    if (clockRef.current) {
      clockRef.current.textContent = `${secs(sec)} of ${secs(dur)}`;
    }
    if (sliderRef.current) {
      sliderRef.current.setAttribute('aria-valuenow', sec.toFixed(2));
      sliderRef.current.setAttribute('aria-valuetext', `${sec.toFixed(1)} of ${dur.toFixed(1)} seconds`);
    }
  }, []);

  const pauseAll = useCallback(() => {
    setPlaying(false);
    mainVideoRef.current?.pause();
    leftVideoRef.current?.pause();
    beforeVideoRef.current?.pause();
    afterVideoRef.current?.pause();
  }, []);

  useSoleSound(playing, pauseAll);

  // Sync main video metadata and events
  useEffect(() => {
    const video = mainVideoRef.current;
    if (!video) {
      const fallback = shown ? Number(shown.artifacts.metadata?.durationSec) : (node.sourceRehearsal?.durationSec ?? shotDurationSec);
      const dur = Number.isFinite(fallback) && (fallback ?? 0) > 0 ? fallback! : 0;
      setDurationSec(dur);
      updatePlayheadDom(0, dur);
      return;
    }
    // Comparing and the shots around it put another player on the page, which goes on where the last one was.
    if (video.readyState === 0 && timeRef.current > 0 && !aroundActive) video.currentTime = timeRef.current;
    const readDuration = () => {
      const d = Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : (Number(shown?.artifacts.metadata?.durationSec) || node.sourceRehearsal?.durationSec || shotDurationSec || 0);
      setDurationSec(d);
      updatePlayheadDom(video.currentTime || 0, d);
    };
    const onPlay = () => {
      setPlaying(true);
      const left = leftVideoRef.current;
      if (comparing && left && !aroundActive) {
        const target = Math.min(left.duration || 0, video.currentTime);
        if (Math.abs(left.currentTime - target) > 0.05) left.currentTime = target;
        if (video.currentTime < (left.duration || Infinity)) void left.play().catch(() => {});
      }
    };
    const onPause = () => {
      if (!aroundActive) {
        setPlaying(false);
        onTimeSync(video.currentTime || 0);
      }
      leftVideoRef.current?.pause();
    };
    const onSeeked = () => {
      const t = video.currentTime || 0;
      updatePlayheadDom(t, Number.isFinite(video.duration) ? video.duration : durationSec);
      if (!playing) onTimeSync(t);
      const left = leftVideoRef.current;
      if (comparing && left) {
        left.currentTime = Math.min(left.duration || 0, t);
      }
    };
    const onTime = () => { if (!aroundActive) onTimeSync(video.currentTime || 0); };
    readDuration();
    video.addEventListener('timeupdate', onTime);
    video.addEventListener('loadedmetadata', readDuration);
    video.addEventListener('durationchange', readDuration);
    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('seeked', onSeeked);
    return () => {
      video.removeEventListener('timeupdate', onTime);
      video.removeEventListener('loadedmetadata', readDuration);
      video.removeEventListener('durationchange', readDuration);
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('seeked', onSeeked);
    };
  }, [activeVideoSrc, comparing, aroundActive, durationSec, node.sourceRehearsal?.durationSec, onTimeSync, playing, shotDurationSec, shown, updatePlayheadDom]);

  // Animation loop: move playhead without React state on each frame, keep compare in step within 0.1s, advance around pieces
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let stillStart = performance.now();
    const tick = (now: number) => {
      const main = mainVideoRef.current;
      if (aroundActive && aroundPieces.length > 0) {
        const entry = aroundPieces[aroundIndex];
        if (!entry) return;
        const advance = () => {
          const nextIdx = (aroundIndex + 1) % aroundPieces.length;
          const nextEntry = aroundPieces[nextIdx];
          mainVideoRef.current?.pause();
          beforeVideoRef.current?.pause();
          afterVideoRef.current?.pause();
          if (nextEntry?.role === 'main' && mainVideoRef.current) {
            mainVideoRef.current.currentTime = 0;
            void mainVideoRef.current.play().catch(() => {});
          } else if (nextEntry && nextEntry.role !== 'main' && nextEntry.piece.kind === 'video') {
            const el = nextEntry.role === 'before' ? beforeVideoRef.current : afterVideoRef.current;
            if (el) {
              el.currentTime = nextEntry.piece.startSec;
              void el.play().catch(() => {});
            }
          }
          setAroundIndex(nextIdx);
        };

        if (entry.role === 'main') {
          if (main) {
            updatePlayheadDom(main.currentTime, durationSec || main.duration || 1);
            if (main.ended || (durationSec > 0 && main.currentTime >= durationSec - 0.03)) {
              advance();
              return;
            }
          }
        } else if (entry.piece.kind === 'video') {
          const el = entry.role === 'before' ? beforeVideoRef.current : afterVideoRef.current;
          if (el && (el.ended || el.currentTime >= entry.piece.endSec - 0.03)) {
            advance();
            return;
          }
        } else {
          if ((now - stillStart) / 1000 >= entry.piece.durationSec) {
            advance();
            return;
          }
        }
      } else if (main) {
        const dur = Number.isFinite(main.duration) && main.duration > 0 ? main.duration : durationSec;
        updatePlayheadDom(main.currentTime, dur);
        const left = leftVideoRef.current;
        if (comparing && left && main.currentTime < (left.duration || Infinity)) {
          if (Math.abs(left.currentTime - main.currentTime) > 0.08) {
            left.currentTime = main.currentTime;
          }
        }
        if (main.ended) {
          setPlaying(false);
          onTimeSync(main.currentTime);
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, aroundActive, aroundIndex, aroundPieces, comparing, durationSec, onTimeSync, updatePlayheadDom]);

  const seekTo = useCallback((sec: number) => {
    const dur = durationSec || mainVideoRef.current?.duration || 0;
    const clamped = clampSec(sec, dur);
    if (mainVideoRef.current) {
      mainVideoRef.current.currentTime = clamped;
    }
    if (leftVideoRef.current && comparing) {
      leftVideoRef.current.currentTime = Math.min(leftVideoRef.current.duration || 0, clamped);
    }
    updatePlayheadDom(clamped, dur);
    onTimeSync(clamped);
  }, [comparing, durationSec, onTimeSync, updatePlayheadDom]);

  const step = useCallback((frames: number) => {
    pauseAll();
    const next = stepFrameSec(timeRef.current, frames, fps, durationSec || mainVideoRef.current?.duration || 0);
    seekTo(next);
  }, [durationSec, fps, pauseAll, seekTo]);

  const togglePlay = useCallback(() => {
    if (aroundActive) {
      if (playing) {
        pauseAll();
      } else {
        const entry = aroundPieces[aroundIndex];
        setPlaying(true);
        if (entry?.role === 'main') void mainVideoRef.current?.play().catch(() => {});
        else if (entry && entry.piece.kind === 'video') {
          const el = entry.role === 'before' ? beforeVideoRef.current : afterVideoRef.current;
          if (el) void el.play().catch(() => {});
        }
      }
      return;
    }
    const video = mainVideoRef.current;
    if (!video) return;
    if (video.paused) {
      if (video.ended || (durationSec > 0 && video.currentTime >= durationSec - 0.02)) {
        video.currentTime = 0;
      }
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, [aroundActive, aroundIndex, aroundPieces, durationSec, pauseAll, playing]);

  const toggleAround = useCallback(() => {
    if (!aroundPieces.length && aroundActive) {
      pauseAll();
      setAroundActive(false);
      return;
    }
    if (aroundActive) {
      pauseAll();
      setAroundActive(false);
      setAroundIndex(0);
      return;
    }
    setComparing(false);
    pauseAll();
    setAroundActive(true);
    setAroundIndex(0);
    setPlaying(true);
    requestAnimationFrame(() => {
      const first = around.before ? 'before' : 'main';
      if (first === 'before' && around.before?.kind === 'video' && beforeVideoRef.current) {
        beforeVideoRef.current.currentTime = around.before.startSec;
        void beforeVideoRef.current.play().catch(() => {});
      } else if (first === 'main' && mainVideoRef.current) {
        mainVideoRef.current.currentTime = 0;
        void mainVideoRef.current.play().catch(() => {});
      }
    });
  }, [around.before, aroundActive, aroundPieces.length, pauseAll]);

  useEffect(() => {
    playerRef.current = {
      getTime: () => timeRef.current,
      seekTo,
      step,
      togglePlay,
      pause: pauseAll,
    };
  }, [playerRef, seekTo, step, togglePlay, pauseAll]);

  // Pre-seek inactive around videos so there is no black between transitions
  useEffect(() => {
    if (!aroundActive) return;
    const entry = aroundPieces[aroundIndex];
    if (beforeVideoRef.current && around.before?.kind === 'video' && entry?.role !== 'before') {
      beforeVideoRef.current.pause();
      beforeVideoRef.current.currentTime = around.before.startSec;
    }
    if (afterVideoRef.current && around.after?.kind === 'video' && entry?.role !== 'after') {
      afterVideoRef.current.pause();
      afterVideoRef.current.currentTime = around.after.startSec;
    }
    if (mainVideoRef.current && entry?.role !== 'main') {
      mainVideoRef.current.pause();
      mainVideoRef.current.currentTime = 0;
    }
  }, [aroundActive, aroundIndex, aroundPieces, around.before, around.after]);

  const saveAlignment = useCallback(async (markId: string, takeSec: number) => {
    if (!shown) return;
    const alignment: ActionAlignment = { markId, takeSec: Number(takeSec.toFixed(3)) };
    try {
      const res = await rebasedWrite(project.id, (_revision, rebases) =>
        apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/nodes/${shown.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ actionAlignment: alignment }),
          errorToast: false,
          rebases,
        }),
      );
      onUpdateProject(res.project);
      const updatedTake = res.project.nodes[shown.id];
      const cut = res.project.timelines?.[res.project.activeWorkingCutId ?? ''];
      const clip = cut?.sequence.find((c) => c.shotId === node.id);
      const mediaSec = durationSec || Number(updatedTake?.artifacts.metadata?.durationSec) || 3;
      const cutFps = cut?.fps ?? fps;
      const fit = clip && alignedSourceStart(updatedTake, clip.frames, cutFps, mediaSec);
      // A take that is hardly longer than its place in the cut cannot be moved far enough.
      if (fit?.aligned && Math.abs(fit.residualSec) >= 1 / cutFps) {
        const label = shown.actionMarks?.find(({ id }) => id === markId)?.label ?? 'It';
        toast.show(`The take is too short to move that far. In the cut, “${label}” comes ${Math.abs(fit.residualSec).toFixed(1)} s ${fit.residualSec > 0 ? 'late' : 'early'}.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save moment.');
    } finally {
      setFlagOverride(undefined);
    }
  }, [durationSec, fps, node.id, onUpdateProject, project.id, shown]);

  const rawMarks = shown
    ? (shown.actionMarks ?? []).flatMap(({ id, label, atSec, atGeneratedSec }) => {
        const storedSec = shown.actionAlignment?.markId === id ? shown.actionAlignment.takeSec : (atGeneratedSec ?? atSec);
        const sec = flagOverride?.id === id ? flagOverride.sec : storedSec;
        return sec === undefined ? [] : [{ id, label, sec }];
      })
    : (node.sourceRehearsal?.actionMarks ?? []).map(({ id, label, atSec }) => ({ id, label, sec: atSec }));

  const flags = useMemo(() => layoutFlags(rawMarks, durationSec || shotDurationSec || 1, 18, trackPx), [rawMarks, durationSec, shotDurationSec, trackPx]);
  const flagRows = flags.reduce((max, f) => Math.max(max, f.row + 1), 0);

  const onTrackPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-flag], [data-pin]')) return;
    const track = trackRef.current;
    if (!track || !durationSec) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pauseAll();
    const rect = track.getBoundingClientRect();
    seekTo(clientXToSec(e.clientX, rect.left, rect.width, durationSec));
  };

  const onTrackPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const track = trackRef.current;
    if (!track || !durationSec) return;
    const rect = track.getBoundingClientRect();
    seekTo(clientXToSec(e.clientX, rect.left, rect.width, durationSec));
  };

  const onFlagPointerDown = (e: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    if (e.button !== 0 || !shown || shown.videoTakeArchived) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    pauseAll();
    dragFlagRef.current = { id, moved: false };
  };

  const onFlagPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragFlagRef.current;
    const track = trackRef.current;
    if (!drag || !track || !durationSec || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    drag.moved = true;
    const rect = track.getBoundingClientRect();
    const sec = clientXToSec(e.clientX, rect.left, rect.width, durationSec);
    setFlagOverride({ id: drag.id, sec });
    seekTo(sec);
  };

  const onFlagPointerUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragFlagRef.current;
    dragFlagRef.current = undefined;
    if (!drag || !drag.moved || !trackRef.current || !durationSec) return;
    const rect = trackRef.current.getBoundingClientRect();
    const sec = clientXToSec(e.clientX, rect.left, rect.width, durationSec);
    void saveAlignment(drag.id, sec);
  };

  const onFlagKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, id: string, currentSec: number) => {
    if (!shown || shown.videoTakeArchived || !durationSec) return;
    const delta = e.shiftKey ? 0.5 : 1 / fps;
    let next: number | undefined;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = clampSec(currentSec - delta, durationSec);
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = clampSec(currentSec + delta, durationSec);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = durationSec;
    if (next === undefined) return;
    e.stopPropagation();
    e.preventDefault();
    pauseAll();
    setFlagOverride({ id, sec: next });
    seekTo(next);
    window.clearTimeout(flagTimerRef.current);
    flagTimerRef.current = window.setTimeout(() => {
      void saveAlignment(id, next!);
    }, 600);
  };

  const onSliderKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!durationSec) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.stopPropagation();
      e.preventDefault();
      step(-1);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.stopPropagation();
      e.preventDefault();
      step(1);
    } else if (e.key === 'Home') {
      e.stopPropagation();
      e.preventDefault();
      pauseAll();
      seekTo(0);
    } else if (e.key === 'End') {
      e.stopPropagation();
      e.preventDefault();
      pauseAll();
      seekTo(durationSec);
    }
  };

  const activeAroundEntry = aroundActive ? aroundPieces[aroundIndex] : undefined;
  const activePieceLabel = activeAroundEntry
    ? (activeAroundEntry.role === 'main' ? name : `Shot ${activeAroundEntry.piece.shotLabel}`)
    : !shown && clipOfCamera
      ? (!playing && timeRef.current < 0.01 ? 'The take starts here' : 'What the camera does')
      : !shown && approvedStartUrl
        ? 'The take starts here'
        : undefined;

  const traceId = shown?.artifacts.metadata?.lastTraceId;
  const hasPlayer = Boolean(activeVideoSrc);
  const ticks = useMemo(() => axisTicks(durationSec), [durationSec]);

  const picture: ReactNode = (
    <div ref={pictureBoxRef} data-sound-part className="absolute inset-0">
      {aroundActive && src ? (
        <>
          {around.before?.kind === 'video' && (
            <video
              ref={beforeVideoRef}
              src={media(around.before.mediaUrl)}
              preload="auto"
              playsInline
              muted={muted || activeAroundEntry?.role !== 'before'}
              aria-label={`Shot ${around.before.shotLabel}`}
              className={`absolute inset-0 size-full bg-black object-contain ${activeAroundEntry?.role === 'before' ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
            />
          )}
          {around.before?.kind === 'still' && (
            <img
              src={media(around.before.mediaUrl)}
              alt={`Shot ${around.before.shotLabel}`}
              className={`absolute inset-0 size-full bg-black object-contain ${activeAroundEntry?.role === 'before' ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
            />
          )}
          <video
            ref={mainVideoRef}
            key={shown!.id}
            src={src}
            preload="auto"
            playsInline
            muted={muted || activeAroundEntry?.role !== 'main'}
            aria-label={name}
            className={`absolute inset-0 size-full bg-black object-contain ${activeAroundEntry?.role === 'main' ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
          />
          {around.after?.kind === 'video' && (
            <video
              ref={afterVideoRef}
              src={media(around.after.mediaUrl)}
              preload="auto"
              playsInline
              muted={muted || activeAroundEntry?.role !== 'after'}
              aria-label={`Shot ${around.after.shotLabel}`}
              className={`absolute inset-0 size-full bg-black object-contain ${activeAroundEntry?.role === 'after' ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
            />
          )}
          {around.after?.kind === 'still' && (
            <img
              src={media(around.after.mediaUrl)}
              alt={`Shot ${around.after.shotLabel}`}
              className={`absolute inset-0 size-full bg-black object-contain ${activeAroundEntry?.role === 'after' ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
            />
          )}
        </>
      ) : comparing && src && beside ? (
        <CompareLine
          leftName={beside.name}
          rightName={name}
          left={beside.video
            ? <video ref={leftVideoRef} key={beside.id} src={beside.src} muted={muted || heard !== 'left'} playsInline aria-label={beside.name} className="size-full object-contain" />
            : <img src={beside.src} alt={beside.name} className="size-full object-contain" />}
          right={<video ref={mainVideoRef} key={shown!.id} src={src} muted={muted || heard !== 'right'} playsInline aria-label={name} className="size-full object-contain" />}
        />
      ) : src ? (
        <video ref={mainVideoRef} key={shown!.id} src={src} muted={muted} playsInline aria-label={name} className="absolute inset-0 size-full bg-black object-contain" />
      ) : shown ? (
        <div className="absolute inset-0 grid place-content-center justify-items-center gap-2 text-xs text-text-secondary">
          <Film aria-hidden className="size-6" />
          {code ? 'This code animation is not drawn yet.' : 'This take has no video.'}
        </div>
      ) : clipOfCamera ? (
        <>
          <video ref={mainVideoRef} key="camera-clip" src={clipOfCamera} muted playsInline aria-label="What the camera does" className="absolute inset-0 size-full bg-black object-contain" />
          {!playing && timeRef.current < 0.01 && approvedStartUrl && (
            <img src={approvedStartUrl} alt="The approved frame" className="pointer-events-none absolute inset-0 size-full bg-black object-contain" />
          )}
        </>
      ) : approvedStartUrl ? (
        <img src={approvedStartUrl} alt="The approved frame" className="absolute inset-0 size-full bg-black object-contain" />
      ) : (
        <ApprovedCamera project={project} node={node} still={media(cameraPicture)} />
      )}

      {activePieceLabel && !comparing && (
        <span className="pointer-events-none absolute bottom-2 left-2 z-10 rounded bg-black/70 px-2 py-1 text-xs text-white">
          {activePieceLabel}
        </span>
      )}

      {!frameApproved && !shown && !makingHere && (
        <div className="absolute inset-0 z-10 grid place-items-center bg-canvas/60">
          <div className="space-y-3 rounded-xl bg-surface px-8 py-6 text-center">
            <p className="text-heading font-semibold">{hasWorkingFrame ? 'Approve the frame first' : 'Make the frame first'}</p>
            <p className="text-xs text-text-secondary">A take starts from an approved frame.</p>
            <Button onClick={onOpenFrame}>Go to the frame</Button>
          </div>
        </div>
      )}

      {makingHere && (
        <MakingPicture
          title={makingTitle}
          since={makingSince}
          note="You can leave. They wait here when they are done."
          onCancel={stopping || !canCancelMaking ? undefined : onCancelMaking}
        />
      )}
    </div>
  );

  const playExtras = shown && (
    <>
      {typeof traceId === 'string' && <OutputRating projectId={project.id} output={{ kind: 'take', id: shown.id, traceId }} />}
      {src && beside && (comparing ? (
        <>
          Compare with{' '}
          <select aria-label="Compare with" className="min-w-0 rounded bg-card p-2 phone:h-11 phone:text-writing" value={beside.id} onChange={(e) => { setAgainst(e.target.value); setHeard('right'); }}>
            {choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.name}</option>)}
          </select>
          {beside.video && (
            <Button size="sm" variant="quiet" onClick={() => setHeard((h) => (h === 'right' ? 'left' : 'right'))}>
              Hear {heard === 'right' ? beside.shortName : inSentence(name)}
            </Button>
          )}
          <Button data-room-cancel size="sm" variant="quiet" onClick={() => setComparing(false)}>Done</Button>
        </>
      ) : (
        <Button size="sm" variant="quiet" disabled={makingHere || aroundActive} onClick={() => setComparing(true)}>
          <Columns2 />Compare
        </Button>
      ))}
      {src && around.buttonLabel && (
        <Button
          size="sm"
          variant="quiet"
          aria-pressed={aroundActive}
          disabled={makingHere}
          title="Plays the end of the shot before, this take, and the start of the next shot"
          onClick={toggleAround}
          className="aria-pressed:text-text-primary aria-pressed:underline aria-pressed:underline-offset-4"
        >
          {around.buttonLabel}
        </Button>
      )}
    </>
  );

  const playBar: ReactNode = hasPlayer ? (
    <div className="space-y-1.5">
      <div role="group" aria-label={`Player of ${shown ? name : 'camera'}`} className="flex flex-wrap items-center gap-1 text-xs">
        <div className="mr-auto flex items-center gap-0.5">
          <IconButton size="icon-sm" variant="quiet" label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>
            {playing ? <Pause /> : <Play />}
          </IconButton>
          <IconButton size="icon-sm" variant="quiet" label="One frame back" onClick={() => step(-1)}>
            <StepBack />
          </IconButton>
          <IconButton size="icon-sm" variant="quiet" label="One frame on" onClick={() => step(1)}>
            <StepForward />
          </IconButton>
          <span ref={clockRef} className="shrink-0 px-1.5 tabular-nums text-text-secondary">
            0.0 s of {secs(durationSec)}
          </span>
          {Boolean(src) && (
            <IconButton size="icon-sm" variant="quiet" label={muted ? 'Sound on' : 'Sound off'} onClick={() => setMuted((m) => !m)}>
              {muted ? <VolumeX /> : <Volume2 />}
            </IconButton>
          )}
          <IconButton size="icon-sm" variant="quiet" label="Full screen" onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
            else void (mainVideoRef.current ?? pictureBoxRef.current)?.requestFullscreen?.().catch(() => {});
          }}>
            <Maximize />
          </IconButton>
        </div>
        <div className="flex flex-wrap items-center gap-1">{playExtras}</div>
      </div>

      {durationSec > 0 && (
        <div
          ref={measureTrack}
          data-track={shown?.id ?? 'camera'}
          onPointerDown={onTrackPointerDown}
          onPointerMove={onTrackPointerMove}
          className="relative cursor-pointer touch-none select-none"
        >
          {/* Time axis */}
          <div aria-hidden="true" className="relative mb-1 h-5 border-b border-subtle text-xs text-text-secondary">
            {ticks.map((tick) => (
              <span
                key={tick.sec}
                style={{ left: `${tick.pct}%` }}
                className={`absolute bottom-0 pb-1 pl-1 leading-none before:absolute before:bottom-0 before:left-0 before:border-l ${tick.half ? 'text-text-muted before:h-1.5 before:border-subtle' : 'before:h-2.5 before:border-control'}`}
              >
                {tick.label}
              </span>
            ))}
          </div>

          {/* Moments (flags) */}
          {flags.length > 0 && (
            <div style={{ height: `${flagRows * 24}px` }} className="relative mb-1">
              {flags.map((flag) => (
                <button
                  key={flag.id}
                  type="button"
                  role="slider"
                  data-flag={flag.id}
                  data-on-track
                  disabled={!shown || shown.videoTakeArchived}
                  aria-label={flag.label}
                  aria-valuemin={0}
                  aria-valuemax={Number(durationSec.toFixed(2))}
                  aria-valuenow={Number(flag.sec.toFixed(2))}
                  aria-valuetext={`${flag.sec.toFixed(1)} seconds`}
                  title={shown ? 'Drag it to where it happens in this take. Edit lines the take up by it.' : 'Set in Camera, and sent along.'}
                  style={{
                    left: `${flag.pct}%`,
                    top: `${flag.row * 24}px`,
                    transform: flag.flip ? 'translateX(calc(-100% + 5px))' : 'translateX(-5px)',
                  }}
                  onPointerDown={(e) => onFlagPointerDown(e, flag.id)}
                  onPointerMove={onFlagPointerMove}
                  onPointerUp={onFlagPointerUp}
                  onKeyDown={(e) => onFlagKeyDown(e, flag.id, flag.sec)}
                  className={`absolute z-10 flex h-6 items-center gap-1.5 whitespace-nowrap text-xs text-text-primary disabled:cursor-default disabled:opacity-70 focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus ${flag.flip ? 'flex-row-reverse' : ''}`}
                >
                  <i aria-hidden className="size-2.5 shrink-0 rotate-45 rounded-[2px] bg-text-primary" />
                  <span>{flag.label}</span>
                </button>
              ))}
            </div>
          )}

          {/* Film strip + keyboard time slider + note pins */}
          <div
            ref={sliderRef}
            role="slider"
            tabIndex={0}
            aria-label="Time"
            aria-valuemin={0}
            aria-valuemax={Number(durationSec.toFixed(2))}
            aria-valuenow={0}
            aria-valuetext={`0.0 of ${durationSec.toFixed(1)} seconds`}
            onKeyDown={onSliderKeyDown}
            className="relative h-11 overflow-visible rounded-md bg-card focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
          >
            {stripUrl && !stripError && (
              <img
                src={stripUrl}
                alt=""
                draggable={false}
                onLoad={() => setStripError(false)}
                onError={() => setStripError(true)}
                className="pointer-events-none size-full rounded-md object-fill"
              />
            )}
            {notes.map((n) => (
              <button
                key={n.id}
                type="button"
                data-pin
                data-on-track
                title={n.text || `Note at ${secs(n.atSec)}`}
                aria-label={`Note at ${secs(n.atSec)}`}
                style={{ left: `${secToPercent(n.atSec, durationSec)}%` }}
                onClick={(e) => {
                  e.stopPropagation();
                  pauseAll();
                  seekTo(n.atSec);
                  onFocusNote(n.id);
                }}
                className="absolute -bottom-1.5 z-20 -ml-2 size-4 rounded-full border-2 border-app bg-white after:absolute after:-inset-1 hover:bg-text-primary phone:after:-inset-3.5"
              />
            ))}
          </div>

          {/* Playhead */}
          <i
            ref={headRef}
            aria-hidden="true"
            style={{ left: '0%' }}
            className="pointer-events-none absolute bottom-0 top-1 z-30 -ml-px w-0.5 bg-white"
          />
        </div>
      )}

      {lines.length > 0 && (
        <div className="pt-1">
          <FromTheScript lines={lines} />
        </div>
      )}
    </div>
  ) : (
    <FromTheScript lines={lines}>{playExtras}</FromTheScript>
  );

  return { picture, playBar };
}
