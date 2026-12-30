import { useState } from 'react';
import { ChevronDown, Play, Square } from 'lucide-react';
import type { ScriptBeat } from '../../../../../server/src/domain/screenplay';
import type { FilmProject } from '../../../types';
import { customLabel, variantsOf } from '../../../services/variants';
import { MentionText, NameLink, SceneFaces } from '../../cast/castLinks';
import { cn } from '../../ui/cn';
import { BranchPill } from '../../variants/BranchPill';
import type { SceneFlowEntry } from '../pipelineFlowModel';
import { SCREENPLAY_FONT } from '../sceneCard';
import type { StageActions } from '../useStageActions';
import { SceneButton, SceneMenu } from './SceneActions';

/** A scene's line over its shots: where it plays, what it is for, who is in it, and what it needs now. */
export function SceneLine({ project, scene, actions, primary, narrow, phone, shown, playing, onPlay, onOpenScript, onToggleSettings, onUpdateProject }: {
  project: FilmProject;
  scene: SceneFlowEntry;
  actions: StageActions;
  /** The film goes on here. */
  primary: boolean;
  narrow: boolean;
  phone: boolean;
  /** How many of its shots the filter leaves on the board. */
  shown: number;
  playing: boolean;
  /** Plays its shots one after another, or stops them. */
  onPlay: () => void;
  onOpenScript: () => void;
  onToggleSettings: () => void;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [reading, setReading] = useState(false);
  const [asked, setAsked] = useState<string>();
  const { slugline, objective, elements, id, locationId } = scene.scriptScene;
  const n = scene.index + 1;
  const seconds = scene.shots.reduce((sum, shot) => sum + shot.durationSec, 0);
  const nodes = [scene.sceneNode, scene.previsNode].flatMap((node) => (node ? [node] : []));
  const named = (node: (typeof nodes)[number]) => variantsOf(project, node).length > 1 || Boolean(customLabel(node));
  const pills = nodes.filter((node) => named(node) || asked === node.stage);
  const tools = [
    { label: scene.shots.length ? 'Refine the shot list' : 'Direct the shots', run: () => actions.openShots(scene) },
    { label: 'Add a shot', run: () => void actions.addShot(scene) },
    { label: 'Scene settings', run: onToggleSettings },
    { label: 'Edit in the script', run: onOpenScript },
    ...nodes.filter((node) => !named(node)).map((node) => ({ label: `Variants of the ${node.stage}`, run: () => setAsked(node.stage) })),
  ];
  return (
    <>
      <div data-scene-card={scene.index} className={cn('relative flex items-center', narrow ? 'mb-2 gap-2' : 'mb-3.5 gap-3.5')}>
        {scene.shots.length > 0 && (
          <button
            type="button"
            aria-label={`${playing ? 'Stop' : 'Play'} scene ${n}`}
            onClick={onPlay}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-text-primary/15 text-text-primary hover:bg-text-primary/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
          >
            {playing ? <Square aria-hidden="true" className="size-3.5 fill-current" /> : <Play aria-hidden="true" className="ml-0.5 size-4 fill-current" />}
          </button>
        )}
        <div className="min-w-0">
          <button
            type="button"
            aria-expanded={reading}
            aria-label={`Scene ${n}: ${slugline || 'Untitled'}`}
            title={reading ? 'Hide its script' : 'Read its script'}
            onClick={() => setReading(!reading)}
            style={{ fontFamily: SCREENPLAY_FONT }}
            className="flex max-w-full items-center gap-3 rounded text-left text-heading font-bold uppercase leading-6 text-text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            <span className="tabular-nums">{n}</span>
            <span data-scene-heading className={cn('min-w-0', narrow ? 'line-clamp-2' : 'truncate')}>{slugline || 'Untitled'}</span>
            <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-text-muted', reading && 'rotate-180')} />
          </button>
          <p className="mt-0.5 flex min-w-0 gap-2 text-sm text-text-primary">
            {scene.shots.length > 0 && <>
              <span className="shrink-0">{Number(seconds.toFixed(1))}s</span>
              <span aria-hidden="true" className="opacity-60">|</span>
              <span className="shrink-0">{shown < scene.shots.length ? `${shown} of ` : ''}{scene.shots.length} {scene.shots.length === 1 ? 'shot' : 'shots'}</span>
            </>}
            {!narrow && objective && <>
              {scene.shots.length > 0 && <span aria-hidden="true" className="opacity-60">|</span>}
              <span className="min-w-0 truncate opacity-80" title={objective}>{objective}</span>
            </>}
          </p>
        </div>
        <div className={cn('ml-auto flex shrink-0 items-center gap-2 font-sans max-sm:[&_button]:min-h-11 max-sm:[&_button]:min-w-11')}>
          {pills.map((node) => (
            <BranchPill key={node.id} project={project} node={node} of={`scene ${n}`} startOpen={asked === node.stage} onClosed={() => setAsked(undefined)}
              onUpdateProject={onUpdateProject} className="max-w-40" />
          ))}
          {!narrow && <SceneFaces sceneId={id} placeId={locationId} />}
          {!narrow && <SceneButton scene={scene} actions={actions} primary={primary} />}
          <SceneMenu scene={scene} actions={actions} tools={tools} all={phone} />
        </div>
      </div>
      {reading && (
        <div
          role="region"
          aria-label={`Script of scene ${n}`}
          tabIndex={0}
          style={{ fontFamily: SCREENPLAY_FONT }}
          className="mb-3 max-h-80 max-w-2xl space-y-3 overflow-y-auto rounded-md border border-subtle bg-surface px-4 py-3 text-sm leading-[1.5] text-text-primary [scrollbar-width:thin] focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
        >
          {(elements ?? []).map((beat) => <Beat key={beat.id} beat={beat} sceneIndex={scene.index} />)}
        </div>
      )}
    </>
  );
}

/** One line of the script, laid out as on the page. */
function Beat({ beat, sceneIndex }: { beat: ScriptBeat; sceneIndex: number }) {
  if (beat.kind === 'dialogue') {
    return (
      <div className="px-3">
        <p className="text-center font-bold uppercase"><NameLink assetId={beat.speakerId} sceneIndex={sceneIndex}>{beat.speaker}</NameLink></p>
        {beat.delivery && <p className="text-center italic text-text-muted">{beat.delivery}</p>}
        <p>{beat.line}</p>
      </div>
    );
  }
  if (beat.kind === 'cue') return <p className="text-right font-bold uppercase text-text-secondary">{beat.description}</p>;
  if (beat.kind === 'silence') return <p className="text-center italic text-text-muted">{beat.beatNote}</p>;
  return <p><MentionText text={beat.description} sceneIndex={sceneIndex} elementId={beat.id} /></p>;
}
