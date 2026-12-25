import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { StepTitle } from '../../variants/VariantPill';
import { ChevronRight, Minus, MoreHorizontal, Pause, Play, Plus, Redo2, SkipBack, SkipForward, StepBack, StepForward, Undo2 } from 'lucide-react';
import { targetRuntimeSec } from '../../../../../server/src/domain/creativeBrief';
import { hasVideoMedia, videoSourceDuration } from '../../../../../server/src/domain/videoSources';
import type { PictureLayer } from '../../../../../server/src/domain/planPicture';
import type { FilmProject } from '../../../types';
import { Button, IconButton } from '../../ui/button';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '../../ui/dropdown-menu';
import type { PipelineFlowModel } from '../../writing/pipelineFlowModel';
import type { ToolPlay } from '../../writing/FloatingTools';
import type { StageActions } from '../../writing/useStageActions';
import { assemblyDuration, insideShot, patchItems, sampleItems, shotAt, shotStart, trimShortcut, trimShots, type AssemblyShot } from '../assemblyModel';
import { useAssemblyHistory, usePlayback, usePlaybackClock } from '../assemblyState';
import { ItemFields } from '../ItemFields';
import { mediaUrl, removeAssemblyShot, splitAssembly, type AssemblyDocument } from '../productionAssembly';
import { frameClock } from './cutGeometry';
import { EditTracks, type TrimmedEdge } from './EditTracks';
import { PanelHeading, ShotLevels, Still } from './ShotLevels';
import { levelPicture, openingLevel, playsTake, shotOfClip, standIn, type ShotLevel } from './levels';

/** What the page around the editor gives it. */
export interface EditStepHost {
  flowModel: PipelineFlowModel;
  actions: StageActions;
  onOpenRoom: (target: { sceneIndex: number; planId: string | null; step: 'previs' | 'shots' }) => void;
  onOpenScript: (sceneIndex: number) => void;
  onPlayChange?: (play: ToolPlay | undefined) => void;
}

export interface EditStepProps extends EditStepHost {
  project: FilmProject;
  timelineId?: string;
  document: AssemblyDocument;
  documentScope: string;
  canEdit: boolean;
  playbackReady: boolean;
  fps: number;
  /** Width over height of the film. */
  aspect: number;
  defaultTitleSize: number;
  onChange: (doc: AssemblyDocument) => void;
  onEditing: (editing: boolean) => void;
  onImport: (file: File) => Promise<void>;
  onPickSource: (kind: 'audio' | 'overlay') => void;
  onAngle: (clipId: string, planId: string) => void;
  audioOptions: { id: string; title: string; duration?: number }[];
  onReplaceAudio: (layerId: string, nodeId: string) => void;
  /** The cut on screen. `only` shows one clip by an earlier picture of it. */
  renderPreview: (doc: AssemblyDocument, time: number, playing: boolean, pause: () => void, options: { muted: boolean; guides: boolean; only?: { clipId: string; layer: PictureLayer } }) => ReactNode;
  /** Something newer is there for a placed sound. */
  itemUpdate: (itemId: string) => ReactNode;
  cutMenu: ReactNode;
  addOptions: ReactNode;
  moreOptions: ReactNode;
}

const LENGTH_STEP = 0.1;

export function EditStep({
  project, timelineId, document: view, documentScope, canEdit, playbackReady, fps, aspect, defaultTitleSize,
  onChange, onEditing, onImport, onPickSource, onAngle, audioOptions, onReplaceAudio, renderPreview, itemUpdate, cutMenu, addOptions, moreOptions,
  flowModel, actions, onOpenRoom, onOpenScript, onPlayChange,
}: EditStepProps) {
  const { doc, setDoc, beginGesture, endGesture, cancelGesture, undo, canUndo, canRedo } = useAssemblyHistory({
    initial: view, document: view, scope: documentScope, canEdit, onChange, onEditing,
  });
  const { time, setTime, playing, setPlaying } = usePlayback();
  const [loop, setLoop] = useState(false);
  const [guides, setGuides] = useState(false);
  const [muted, setMuted] = useState(false);
  const [snapping, setSnapping] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [itemId, setItemId] = useState<string>();
  const [trimmed, setTrimmed] = useState<TrimmedEdge>();
  const [notice, setNotice] = useState('');
  const picture = useRef<HTMLDivElement>(null);
  const importer = useRef<HTMLInputElement>(null);
  const notes = useRef(new Map<string, string>());
  const [, redraw] = useState(0);

  const { shots } = doc;
  const total = assemblyDuration(shots, []);
  const item = doc.items.find((entry) => entry.id === itemId);

  // The shot in hand is the one on screen. An edit that moves the film under the playhead takes it along.
  const held = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const kept = shots.find((shot) => shot.id === held.current);
    if (kept) setTime((now) => insideShot(shots, kept.id, now, fps));
    else {
      setTime((now) => Math.min(now, total));
      held.current = shotAt(shots, time)?.id;
    }
  }, [shots]);
  useLayoutEffect(() => { held.current = shotAt(shots, time)?.id; }, [time]);
  const current = shots.find((shot) => shot.id === trimmed?.id) ?? shotAt(shots, time);
  const index = current ? shots.indexOf(current) : -1;
  const found = shotOfClip(flowModel, current);

  usePlaybackClock({ playing, buffering: false, total, setTime, setPlaying,
    loop: loop && current ? { start: shotStart(shots, current.id), end: shotStart(shots, current.id) + current.duration } : undefined });

  // A look at another level or take lasts as long as the shot is in hand.
  const key = `${current?.id}:${found?.shot.plan?.id}`;
  const [look, setLook] = useState<{ key: string; level?: ShotLevel; trying?: string }>({ key });
  const looking = look.key === key ? look : { key };
  const level = looking.level ?? (found ? openingLevel(found.shot) : 'take');
  const takeNodes = project.nodes;
  const trying = level === 'take' && looking.trying && looking.trying !== current?.takeId && takeNodes[looking.trying] ? looking.trying : undefined;
  const early = found && (level === 'camera' || level === 'frame') && levelPicture(project, found, level) ? level : undefined;

  const seek = (to: number) => setTime(Math.max(0, Math.min(total, Math.round(to * fps) / fps)));
  const goTo = (to: number) => {
    setPlaying(false);
    seek(to);
  };
  const choose = (id: string | undefined) => {
    setItemId(id);
    if (id) setPlaying(false);
  };
  const toggle = () => {
    if (!playbackReady || !total) return;
    if (!playing && time >= total - 0.5 / fps) setTime(0);
    setPlaying(!playing);
  };
  // The page's side tools press the same button.
  const press = useRef(toggle);
  press.current = toggle;
  const canPlay = playbackReady && total > 0;
  useEffect(() => {
    onPlayChange?.(canPlay ? { label: playing ? 'Pause the cut' : 'Play the cut', playing, run: () => press.current() } : undefined);
  }, [canPlay, playing, onPlayChange]);
  useEffect(() => () => onPlayChange?.(undefined), [onPlayChange]);
  const setCurrent = (change: (shot: AssemblyShot) => AssemblyShot) =>
    current && setDoc((old) => ({ ...old, shots: old.shots.map((shot) => (shot.id === current.id ? change(shot) : shot)) }));
  const trim = (edge: 'start' | 'end', delta: number) =>
    current && !current.placeholder && setDoc((old) => ({ ...old, shots: trimShots(old.shots, current.id, edge, delta, { fps }) }));
  const local = current ? time - shotStart(shots, current.id) : 0;
  const split = current ? splitAssembly(doc, current.id, local, fps) : doc;

  const addTitle = () => {
    const lane = doc.lanes.find((id) => doc.laneKinds[id] === 'text') ?? 'Text';
    const id = crypto.randomUUID();
    setDoc((old) => ({
      ...old,
      lanes: old.lanes.includes(lane) ? old.lanes : [...old.lanes, lane],
      laneKinds: { ...old.laneKinds, [lane]: 'text' },
      items: [...old.items, {
        ...sampleItems[0], kind: 'text', id, nodeId: id, lane, name: 'New title', text: 'Your title', size: defaultTitleSize,
        shotId: current?.nodeId ? current.id : undefined, start: 0, duration: Math.min(3, current?.duration ?? 3),
      }],
    }));
    choose(id);
  };

  const waiting = shots.filter((shot) => !playsTake(project, shot));
  const nextWaiting = waiting.find((shot) => shots.indexOf(shot) > index) ?? waiting[0];

  const shortcuts = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (event.defaultPrevented || target.closest('input:not([type=range]),textarea,[role=menu],[role=dialog],[contenteditable=true]')) return;
    const command = event.metaKey || event.ctrlKey;
    if (command && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      event.stopPropagation();
      if (event.shiftKey ? canRedo : canUndo) undo(event.shiftKey);
      return;
    }
    if (command || event.altKey) return;
    if (event.key === ' ' && (!target.closest('button') || target.closest('[data-clip]'))) {
      event.preventDefault();
      event.stopPropagation();
      toggle();
      return;
    }
    if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !target.closest('input,[role=slider],[role=radio]')) {
      event.preventDefault();
      goTo(time + (event.key === 'ArrowLeft' ? -1 : 1) / fps);
      return;
    }
    const nudge = trimShortcut(event, fps);
    if (!nudge || !canEdit) return;
    event.preventDefault();
    event.stopPropagation();
    trim(nudge.edge, nudge.delta);
  };

  const source = (shot: AssemblyShot) => {
    const node = project.nodes[shot.takeId ?? ''];
    const file = node?.artifacts.mediaUrl;
    return { src: shot.thumbnail ?? (file ? mediaUrl(project.id, file) : undefined), video: !shot.thumbnail && Boolean(node && hasVideoMedia(node)) };
  };
  const shown: AssemblyDocument = trying
    ? { ...doc, shots: shots.map((shot) => {
      if (shot.id !== current?.id) return shot;
      const duration = videoSourceDuration(project.nodes[trying]);
      return { ...shot, takeId: trying, thumbnail: undefined, trimStart: duration === undefined ? shot.trimStart : Math.max(0, Math.min(shot.trimStart ?? 0, duration - shot.duration)) };
    }) }
    : doc;
  const takes = found?.shot.shotNode ? Object.values(project.nodes).filter((node) => node.parentId === found.shot.shotNode!.id && node.stage === 'footage' && !node.videoTakeArchived && node.artifacts.mediaUrl) : [];
  const tag = trying ? `Trying take ${takes.findIndex((take) => take.id === trying) + 1}` : early === 'camera' ? 'Camera' : early === 'frame' ? 'Frame' : undefined;

  return (
    <div className="flex size-full min-h-0 flex-col px-6 text-text-primary" onKeyDown={shortcuts}
      onDragOver={(event) => { if (canEdit && event.dataTransfer.types.includes('Files')) event.preventDefault(); }}
      onDrop={(event) => {
        const file = event.dataTransfer.files[0];
        if (!file || !canEdit) return;
        event.preventDefault();
        void onImport(file);
      }}>
      <p className="sr-only" aria-live="polite">{notice}</p>
      <header data-arrive="rest" className="flex h-10 shrink-0 items-center justify-between gap-2 text-sm sm:gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <StepTitle pill={cutMenu}>Edit</StepTitle>
        </div>
        <div className="flex min-w-0 items-center gap-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="sm" variant="quiet" disabled={!canEdit}><Plus /><span className="max-sm:sr-only">Add</span></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-96 overflow-y-auto">
              <DropdownMenuItem onSelect={addTitle}>Title</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onPickSource('audio')}>Dialogue or sound…</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => onPickSource('overlay')}>Picture over the film…</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => importer.current?.click()}>Import a file…</DropdownMenuItem>
              <DropdownMenuSeparator />
              {addOptions}
            </DropdownMenuContent>
          </DropdownMenu>
          <input ref={importer} type="file" hidden accept="video/*,audio/*,image/*" aria-label="Import media" onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void onImport(file);
          }} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild><IconButton size="icon-sm" variant="quiet" label="More for the cut"><MoreHorizontal /></IconButton></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setLoop(!loop)}>{loop ? 'Stop repeating this shot' : 'Repeat this shot'}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setMuted(!muted)}>{muted ? 'Play with sound' : 'Play without sound'}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setGuides(!guides)}>{guides ? 'Hide guides' : 'Show guides'}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setSnapping(!snapping)}>{snapping ? 'Stop snapping to cuts' : 'Snap to cuts'}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void picture.current?.requestFullscreen?.().catch(() => {})}>Full screen</DropdownMenuItem>
              {moreOptions}
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!canEdit || !current || current.placeholder} onSelect={() => current && setDoc((old) => removeAssemblyShot(old, current.id))}>
                Remove shot {index + 1} from the cut
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="quiet" size="sm" className="-mr-2 min-w-0 max-w-16 text-sm tabular-nums sm:max-w-none" disabled={!nextWaiting}
            title={nextWaiting ? 'Go to the next shot without a take' : undefined}
            onClick={() => {
              if (!nextWaiting) return;
              choose(undefined);
              goTo(shotStart(shots, nextWaiting.id));
            }}>
            <span className="truncate"><span className="text-text-primary">{total.toFixed(1)} s</span> of {targetRuntimeSec(project)} s,{' '}
              {waiting.length ? `${shots.length - waiting.length} of ${shots.length} shots have takes` : 'every shot has a take'}</span>
            {nextWaiting && <ChevronRight />}
          </Button>
        </div>
      </header>

      <div className="flex min-h-[220px] flex-1 gap-6">
        <div ref={picture} data-arrive="preview" className="relative h-full max-w-[56%] shrink-0 overflow-hidden rounded-md bg-black" style={{ aspectRatio: aspect }}>
          {renderPreview(shown, Math.min(time, Math.max(0, total - 1 / fps)), playing, () => setPlaying(false), {
            muted, guides, only: early && current ? { clipId: current.id, layer: early === 'camera' ? 'previs' : 'keyframe' } : undefined,
          })}
          {tag && <span className="pointer-events-none absolute left-3 top-3 rounded bg-black/75 px-2 py-1 text-sm text-white">{tag}</span>}
          {trimmed && current && <CutSides shots={shots} edge={trimmed} fps={fps} source={source} />}
        </div>
        <section data-arrive="rest" aria-label={item ? item.name : current ? `Shot ${index + 1}, ${current.name}` : 'Shot'} className="flex min-w-0 flex-1 flex-col">
          {item ? (
            <div className="min-h-0 overflow-y-auto pr-1 [scrollbar-width:thin]">
              <PanelHeading onClose={() => choose(undefined)}>{item.name}</PanelHeading>
              {itemUpdate(item.id)}
              <ItemFields item={item} doc={doc} time={time} total={total} fps={fps} audioOptions={audioOptions} onReplaceAudio={onReplaceAudio}
                onLaneVolume={(lane, value) => setDoc((old) => ({ ...old, laneVolumes: { ...old.laneVolumes, [lane]: value } }))}
                onPatch={(patch) => setDoc((old) => ({ ...old, items: patchItems(old.items, item, patch) }))}
                onRemove={() => {
                  setDoc((old) => ({ ...old, items: old.items.filter((entry) => entry.id !== item.id) }));
                  choose(undefined);
                }} />
            </div>
          ) : current && found ? (
            <ShotLevels key={key} project={project} found={found} clip={current} aspect={aspect} level={level} actions={actions} disabled={!canEdit}
              onLevel={(next) => setLook({ key, level: next })}
              trying={trying} onTry={(takeId) => setLook({ key, level: 'take', trying: takeId })}
              onUse={async (takeId) => {
                if (timelineId && await actions.pickTake(found.shot, takeId, { timelineId, clipId: current.id })) setLook({ key, level: 'take' });
              }}
              note={notes.current.get(key) ?? ''} onNote={(note) => { notes.current.set(key, note); redraw((count) => count + 1); }}
              onAngle={(planId) => onAngle(current.id, planId)}
              onOpenRoom={(step) => { setPlaying(false); onOpenRoom({ sceneIndex: found.scene.index, planId: found.shot.plan?.id ?? null, step }); }}
              onOpenScript={() => { setPlaying(false); onOpenScript(found.scene.index); }} />
          ) : current && (
            <p className="pt-2 text-sm text-text-muted">{current.placeholder ? 'This scene has no shots yet.' : 'This clip was added by hand, so it has no shot behind it.'}</p>
          )}
        </section>
      </div>

      <div data-arrive="rest" role="toolbar" aria-label="Edit the shot and play the film" className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 py-2 text-sm">
        <div className="flex min-w-0 items-center gap-3">
          {current && <>
            <h3 className="min-w-0 truncate font-semibold" title={current.name}><span className="mr-0.5 tabular-nums">{index + 1}</span> {current.name}</h3>
            <div role="group" aria-label="Length of the shot" className="flex h-8 shrink-0 items-center rounded-md border border-control">
              <IconButton size="icon-sm" variant="quiet" label="Shorter" disabled={!canEdit || current.placeholder} onClick={() => trim('end', -LENGTH_STEP)}><Minus /></IconButton>
              <span className="w-14 text-center tabular-nums">{current.duration.toFixed(2)} s</span>
              <IconButton size="icon-sm" variant="quiet" label="Longer" disabled={!canEdit || current.placeholder} onClick={() => trim('end', LENGTH_STEP)}><Plus /></IconButton>
            </div>
            <label className="flex shrink-0 items-center gap-2 text-text-muted">Sound
              <input type="range" min={0} max={100} value={Math.min(100, current.volume ?? 100)} disabled={!canEdit} aria-label="Sound of the shot" className="w-16 accent-text-primary"
                onPointerDown={beginGesture} onPointerUp={endGesture} onPointerCancel={cancelGesture}
                onChange={(event) => { const volume = event.currentTarget.valueAsNumber; setCurrent((shot) => ({ ...shot, volume })); }} />
            </label>
          </>}
        </div>
        <div className="flex items-center gap-1">
          <IconButton size="icon-sm" label="Previous shot" disabled={index < 0} onClick={() => current && goTo(local > 0.5 / fps ? shotStart(shots, current.id) : shotStart(shots, shots[Math.max(0, index - 1)].id))}><SkipBack /></IconButton>
          <IconButton size="icon-sm" label="Previous frame" onClick={() => goTo(time - 1 / fps)}><StepBack /></IconButton>
          <IconButton variant="primary" label={playing ? 'Pause' : 'Play'} disabled={!playbackReady || !total} className="mx-1 size-9 rounded-full" onClick={toggle}>{playing ? <Pause /> : <Play />}</IconButton>
          <IconButton size="icon-sm" label="Next frame" onClick={() => goTo(time + 1 / fps)}><StepForward /></IconButton>
          <IconButton size="icon-sm" label="Next shot" disabled={index < 0 || index === shots.length - 1} onClick={() => goTo(shotStart(shots, shots[index + 1].id))}><SkipForward /></IconButton>
        </div>
        <div className="flex min-w-0 items-center justify-end gap-3">
          <span role="group" className="shrink-0 tabular-nums" aria-label="Time">{frameClock(time, fps)}<span className="text-text-muted"> / {frameClock(total, fps)}</span></span>
          <Button variant="ghost" size="sm" className="text-sm" disabled={!canEdit || split === doc} title={split === doc ? 'Move inside the shot to split it' : undefined}
            onClick={() => { setPlaying(false); held.current = undefined; setDoc(() => split); }}>Split</Button>
          <div className="flex">
            <IconButton size="icon-sm" variant="quiet" label="Undo timeline edit" disabled={!canEdit || !canUndo} onClick={() => undo()}><Undo2 /></IconButton>
            <IconButton size="icon-sm" variant="quiet" label="Redo timeline edit" disabled={!canEdit || !canRedo} onClick={() => undo(true)}><Redo2 /></IconButton>
          </div>
          <label className="flex items-center gap-2 text-text-muted">Zoom
            <input type="range" min={0} max={3} step={0.1} value={Math.log2(zoom)} aria-label="Zoom" className="w-20 accent-text-primary" onChange={(event) => setZoom(2 ** event.currentTarget.valueAsNumber)} />
          </label>
        </div>
      </div>

      <div data-arrive="tracks" className="isolate -mx-6 flex max-h-[52%] shrink-0 flex-col border-t border-subtle pl-6">
        <EditTracks doc={doc} setDoc={setDoc} beginGesture={beginGesture} endGesture={endGesture} cancelGesture={cancelGesture}
          canEdit={canEdit} fps={fps} total={total} time={time} playing={playing} zoom={zoom} snapping={snapping} current={current} selectedItem={item?.id}
          look={(shot) => ({ picture: source(shot).src, video: source(shot).video, tag: standIn(project, shot, shotOfClip(flowModel, shot)) })}
          planOf={(shot) => shotOfClip(flowModel, shot)?.shot.plan?.id}
          sceneName={(shot) => shotOfClip(flowModel, shot)?.scene.scriptScene.slugline ?? shot.scene}
          onSeek={goTo} onSelectItem={choose} onTrim={(edge) => { setPlaying(false); setTrimmed(edge); }} onNotice={setNotice} />
      </div>
    </div>
  );
}

/** Both sides of the cut that is being moved: the last picture before it and the first after it. */
function CutSides({ shots, edge, fps, source }: { shots: AssemblyShot[]; edge: TrimmedEdge; fps: number; source: (shot: AssemblyShot) => { src?: string; video?: boolean } }) {
  const at = shots.findIndex((shot) => shot.id === edge.id) + (edge.edge === 'end' ? 1 : 0);
  const sides = [
    { shot: shots[at - 1], number: at, word: 'ends', time: (shot: AssemblyShot) => (shot.trimStart ?? 0) + shot.duration - 1 / fps },
    { shot: shots[at], number: at + 1, word: 'starts', time: (shot: AssemblyShot) => shot.trimStart ?? 0 },
  ].filter((side) => side.shot);
  return (
    <div className="absolute inset-0 flex gap-0.5 bg-black">
      {sides.map(({ shot, number, word, time }) => (
        <div key={word} className="relative min-w-0 flex-1">
          <Still {...source(shot)} at={Math.max(0, time(shot))} className="size-full" />
          <span className="absolute left-3 top-3 rounded bg-black/75 px-2 py-1 text-sm text-white">{number} {word} here</span>
        </div>
      ))}
    </div>
  );
}
