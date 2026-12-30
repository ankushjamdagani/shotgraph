import { useEffect, useRef } from 'react';
import type { FilmProject } from '../../../types';
import { cn } from '../../ui/cn';
import type { PipelineFlowModel } from '../pipelineFlowModel';
import { ShotPicture } from '../ShotFrame';
import { stageInHand, STAGE_NAME } from '../shotStages';
import { STAGE_BAR, shotTone } from '../StageBars';

/** The shots of the open one's scene. The map of the film over the room leads to the others. */
export function Filmstrip({ project, flow, sceneIndex, planId, onOpen }: {
  project: FilmProject;
  flow: PipelineFlowModel;
  sceneIndex: number;
  /** The lead of the open shot, whichever angle is shown. */
  planId?: string | null;
  onOpen: (sceneIndex: number, planId: string) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = strip.current;
    const open = box?.querySelector<HTMLElement>('[aria-current]');
    if (!box || !open) return;
    const left = open.offsetLeft - 16;
    if (left < box.scrollLeft || open.offsetLeft + open.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollLeft = left;
  }, [sceneIndex, planId]);

  const scene = flow.scenes[sceneIndex];
  if (!scene?.shots.length) return null;
  return (
    <nav ref={strip} aria-label="Shots of the scene" className="relative flex shrink-0 gap-2.5 overflow-x-auto px-4 pb-4 pt-1.5 [scrollbar-width:none] sm:px-7">
      {scene.shots.map((shot, i) => {
        const plan = shot.plan;
        if (!plan) return null;
        const here = plan.id === planId;
        const stage = stageInHand(shot);
        const name = plan.label || 'Untitled shot';
        return (
          <button
            key={plan.id}
            type="button"
            aria-current={here ? 'true' : undefined}
            aria-label={`Shot ${i + 1}, ${name}. ${stage ? `${STAGE_NAME[stage]} is next` : 'Done'}`}
            title={`${i + 1}  ${name}`}
            onClick={() => { if (!here) onOpen(scene.index, plan.id); }}
            className="group shrink-0 rounded text-left outline-none"
          >
            <span className={cn('block h-[50px] overflow-hidden rounded bg-black group-hover:outline group-hover:outline-1 group-hover:outline-text-muted group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:outline-focus', here && 'outline outline-2 outline-offset-1 outline-text-primary')}
              style={{ aspectRatio: project.aspectRatio.replace(':', ' / ') }}>
              <ShotPicture project={project} shot={shot} className="size-full object-cover" />
            </span>
            <span className={cn('mt-1 block h-[3px] rounded-[1px]', STAGE_BAR[shotTone(shot)])} />
          </button>
        );
      })}
    </nav>
  );
}
