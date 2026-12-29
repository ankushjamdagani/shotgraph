import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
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

/** Everything on a line but the heading leaves as the frames set off for Edit. */
export const STAYS = 'transition-[opacity,visibility] duration-fast group-data-[flying]/stage:invisible group-data-[flying]/stage:opacity-0';

/** A scene's line over its shots: where it plays, what it is for, who is in it, and what it needs now. */
export function SceneLine({ project, scene, actions, primary, narrow, onOpenScript, onToggleSettings, onUpdateProject }: {
  project: FilmProject;
  scene: SceneFlowEntry;
  actions: StageActions;
  /** The film goes on here. */
  primary: boolean;
  narrow: boolean;
  onOpenScript: () => void;
  onToggleSettings: () => void;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const [reading, setReading] = useState(false);
  const [asked, setAsked] = useState<string>();
  const { slugline, objective, elements, id, locationId } = scene.scriptScene;
  const n = scene.index + 1;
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
      <div data-scene-card={scene.index} className="relative flex min-h-10 items-center gap-3 border-t border-subtle py-1">
        <button
          type="button"
          aria-expanded={reading}
          aria-label={`Scene ${n}: ${slugline || 'Untitled'}`}
          title={reading ? 'Hide its script' : 'Read its script'}
          onClick={() => setReading(!reading)}
          style={{ fontFamily: SCREENPLAY_FONT }}
          className="group/heading flex min-h-8 max-sm:min-h-11 min-w-0 shrink items-center gap-3 rounded text-left text-writing font-bold uppercase text-text-primary focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <span className={cn('tabular-nums', STAYS)}>{n}</span>
          <span data-scene-heading className="relative block min-w-0">
            <span className={cn('block', narrow ? 'line-clamp-2' : 'truncate')}>{slugline || 'Untitled'}</span>
          </span>
          <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-text-muted', STAYS, reading && 'rotate-180')} />
        </button>
        {!narrow && <span className={cn('min-w-0 shrink-[4] truncate text-sm text-text-muted', STAYS)} title={objective}>{objective}</span>}
        <div className={cn('ml-auto flex shrink-0 items-center gap-2 font-sans max-sm:[&_button]:min-h-11 max-sm:[&_button]:min-w-11', STAYS)}>
          {pills.map((node) => (
            <BranchPill key={node.id} project={project} node={node} of={`scene ${n}`} startOpen={asked === node.stage} onClosed={() => setAsked(undefined)}
              onUpdateProject={onUpdateProject} className="max-w-40" />
          ))}
          {!narrow && <SceneFaces sceneId={id} placeId={locationId} />}
          {!narrow && <SceneButton scene={scene} actions={actions} primary={primary} />}
          <SceneMenu scene={scene} actions={actions} tools={tools} />
        </div>
      </div>
      {reading && (
        <div
          role="region"
          aria-label={`Script of scene ${n}`}
          tabIndex={0}
          style={{ fontFamily: SCREENPLAY_FONT }}
          className={cn('mb-3 max-h-80 max-w-2xl space-y-3 overflow-y-auto rounded-md border border-subtle bg-surface px-4 py-3 text-sm leading-[1.5] text-text-primary [scrollbar-width:thin] focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus', STAYS)}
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
