import { useEffect, useRef } from 'react';
import type { FilmProject } from '../../../types';
import { cn } from '../../ui/cn';
import type { PipelineFlowModel, SceneFlowEntry } from '../pipelineFlowModel';
import { ShotPicture } from '../ShotFrame';
import { shotStages, stageInHand, STAGE_NAME } from '../shotStages';
import { StageBars } from '../StageBars';

/** The shots around the open one: its scene, and the start of the next. */
export function Filmstrip({ project, flow, sceneIndex, planId, onOpen }: {
  project: FilmProject;
  flow: PipelineFlowModel;
  sceneIndex: number;
  /** The lead of the open shot, whichever angle is shown. */
  planId?: string | null;
  onOpen: (sceneIndex: number, planId: string) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const next = flow.scenes.slice(sceneIndex + 1).find((scene) => scene.shots.length);
  useEffect(() => {
    const box = strip.current;
    const open = box?.querySelector<HTMLElement>('[aria-current]');
    if (!box || !open) return;
    const left = open.offsetLeft - 16;
    if (left < box.scrollLeft || open.offsetLeft + open.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = left;
  }, [sceneIndex, planId]);

  const shots = (scene: SceneFlowEntry, small: boolean) => scene.shots.map((shot, i) => {
    const plan = shot.plan;
    if (!plan) return null;
    const here = scene.index === sceneIndex && plan.id === planId;
    const stage = stageInHand(shot);
    const name = plan.label || 'Untitled shot';
    return (
      <button
        key={plan.id}
        type="button"
        aria-current={here ? 'true' : undefined}
        aria-label={`Shot ${i + 1}${small ? ` of scene ${scene.index + 1}` : ''}, ${name}. ${stage ? `${STAGE_NAME[stage]} is next` : 'Done'}`}
        onClick={() => { if (!here) onOpen(scene.index, plan.id); }}
        className={cn("group shrink-0 text-left outline-none", !small && "min-w-24")}
      >
        <span className={cn('block overflow-hidden rounded-md bg-black group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-focus', small ? 'h-14' : 'h-[76px]', here && 'outline outline-2 outline-offset-2 outline-text-primary')}
          style={{ aspectRatio: project.aspectRatio.replace(':', ' / ') }}>
          <ShotPicture project={project} shot={shot} className="size-full object-cover" />
        </span>
        {!small && <>
          <span className="mt-1.5 flex w-0 min-w-full gap-1.5 text-xs">
            <span className="text-text-muted">{i + 1}</span><span className="truncate">{name}</span>
          </span>
          <StageBars stages={shotStages(shot)} className="mt-1.5" />
        </>}
      </button>
    );
  });
  const scene = flow.scenes[sceneIndex];
  if (!scene?.shots.length) return null;
  return (
    <nav ref={strip} aria-label="Shots of the scene" className="relative flex shrink-0 gap-4 overflow-x-auto border-t border-subtle bg-surface px-4 pb-3 pt-3">
      {shots(scene, false)}
      {next && (
        <div className="shrink-0 border-l border-subtle pl-4">
          <p className="mb-1.5 font-screenplay text-xs font-semibold uppercase text-text-muted">{next.index + 1} {next.scriptScene.slugline}</p>
          <div className="flex gap-2">{shots(next, true)}</div>
        </div>
      )}
    </nav>
  );
}
