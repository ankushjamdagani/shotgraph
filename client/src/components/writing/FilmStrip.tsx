import React, { useEffect, useRef } from 'react';
import { MapPin, Play } from 'lucide-react';
import type { FilmProject } from '../../types';
import { planKey } from '../cast/castModel';
import { Button } from '../ui/button';
import { cn } from '../ui/cn';
import type { PipelineFlowModel } from './pipelineFlowModel';
import { shotStatus } from './shotStatus';
import { ShotPicture, ShotTicks } from './ShotFrame';
import type { RoomTarget } from './FilmStage';

/** The whole film along the bottom edge. Widths follow duration; the lit scene is where you are. */
export const FilmStrip: React.FC<{
  project: FilmProject;
  flowModel: PipelineFlowModel;
  sceneIndex: number | null;
  planId: string | null;
  hidden: boolean;
  /** `planKey`s of the shots without the selected person, place or prop. */
  dimmed?: ReadonlySet<string>;
  onOpenRoom: (target: RoomTarget, from?: HTMLElement | null) => void;
  onPlanScene?: (index: number) => void;
  onSelectScene: (index: number) => void;
  /** Plays the whole film in Edit. Absent until a scene is planned. */
  onWatch?: () => void;
}> = ({ project, flowModel, sceneIndex, planId, hidden, dimmed, onOpenRoom, onPlanScene, onSelectScene, onWatch }) => {
  const trackRef = useRef<HTMLDivElement>(null);

  // Keep the current scene in view inside the strip without moving the page.
  useEffect(() => {
    const track = trackRef.current;
    const scene = track?.querySelector<HTMLElement>(`[data-strip-scene="${sceneIndex}"]`);
    if (!track || !scene) return;
    const left = scene.offsetLeft - track.offsetLeft;
    if (left < track.scrollLeft || left + scene.offsetWidth > track.scrollLeft + track.clientWidth) {
      track.scrollTo({ left: left - 24 });
    }
  }, [sceneIndex, planId]);

  return (
    <nav
      aria-label="Film strip"
      data-art-exclusion
      inert={hidden || undefined}
      className={cn(
        'absolute inset-x-0 bottom-0 z-20 flex h-[76px] items-start gap-3 border-t border-subtle bg-app px-4 pt-2 transition-transform duration-300 ease-studio motion-reduce:transition-none sm:px-6',
        hidden && 'translate-y-full',
      )}
    >
      {onWatch && (
        <Button variant="secondary" size="lg" className="mt-3" onClick={onWatch}>
          <Play aria-hidden="true" />
          Watch the film
        </Button>
      )}
      <div ref={trackRef} className="flex min-w-0 flex-1 gap-2 overflow-x-auto [scrollbar-width:none]">
        {flowModel.scenes.map((scene) => {
          const here = scene.index === sceneIndex;
          const title = scene.scriptScene.slugline || `Scene ${scene.index + 1}`;
          return (
            <div
              key={scene.scriptScene.id}
              data-strip-scene={scene.index}
              style={{ flexGrow: Math.max(1, scene.plannedDurationSec), flexBasis: 0 }}
              className={cn('min-w-max transition-opacity duration-normal', !here && 'opacity-75 hover:opacity-100')}
            >
              <button
                type="button"
                aria-current={here ? 'location' : undefined}
                aria-label={`Go to scene ${scene.index + 1}, ${title}`}
                onClick={() => onSelectScene(scene.index)}
                className={cn(
                  'mb-1 flex w-0 min-w-full items-center gap-1.5 rounded text-left text-xs focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus',
                  here ? 'text-text-primary' : 'text-text-muted',
                )}
              >
                <span className="font-mono tabular-nums">{scene.index + 1}</span>
                <span className="truncate">{title}</span>
              </button>
              <div className="flex h-9 gap-0.5">
                {scene.shots.length === 0 && (
                  <button
                    type="button"
                    aria-label={`Plan shots for scene ${scene.index + 1}`}
                    onClick={(e) => {
                      if (onPlanScene) {
                        onPlanScene(scene.index);
                      } else {
                        onOpenRoom({ sceneIndex: scene.index, planId: null, step: 'plan' }, e.currentTarget);
                      }
                    }}
                    className="min-w-14 flex-1 rounded border border-dashed border-control hover:bg-white/[0.04] focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
                  />
                )}
                {scene.shots.map((shot, i) => {
                  const id = shot.plan?.id ?? null;
                  const place = project.assets?.[shot.plan?.locationId ?? '']?.name;
                  const current = here && planId !== null && id === planId;
                  return (
                    <button
                      key={shot.id}
                      type="button"
                      aria-label={`Scene ${scene.index + 1}, shot ${i + 1}, ${shot.label}${place ? `, at ${place}` : ''}`}
                      aria-current={current ? 'true' : undefined}
                      title={`${shot.label}${place ? ` · At ${place}` : ''} · ${shot.durationSec.toFixed(1)}s · ${shotStatus(shot).label}`}
                      onClick={(e) =>
                        onOpenRoom({ sceneIndex: scene.index, planId: id, step: shotStatus(shot).step }, e.currentTarget)
                      }
                      style={{ flexGrow: Math.max(0.5, shot.durationSec), flexBasis: 0 }}
                      className={cn(
                        'relative min-w-7 overflow-hidden rounded bg-card transition-opacity duration-normal focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus',
                        current && 'ring-2 ring-inset ring-text-primary',
                        dimmed?.has(planKey(scene.sceneNode?.id ?? '', id ?? '')) && 'opacity-25',
                      )}
                    >
                      <ShotPicture
                        project={project}
                        shot={shot}
                        className={cn('size-full object-cover', current ? 'opacity-100' : 'opacity-80')}
                      />
                      {place && (
                        <span className="absolute left-0.5 top-0.5 rounded-sm bg-black/70 p-0.5 text-white">
                          <MapPin className="size-3" aria-hidden="true" />
                        </span>
                      )}
                      <ShotTicks dots={shot.dots} className="absolute inset-x-1 bottom-1" />
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </nav>
  );
};
