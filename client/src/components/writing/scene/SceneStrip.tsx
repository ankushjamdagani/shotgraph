import { useState } from 'react';
import { ChevronDown, MapPin, SunMedium } from 'lucide-react';
import type { ScreenplayScene } from '../../../../../server/src/domain/screenplay';
import type { FilmProject, VersionNode } from '../../../types';
import { ChipListEditor } from '../../canvas/hud/ChipListEditor';
import { LookShiftSection } from '../../canvas/hud/LookShiftSection';
import { SceneSoundSection } from '../../canvas/hud/SceneSoundSection';
import { BranchPill } from '../../variants/BranchPill';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import type { SceneFlowEntry } from '../pipelineFlowModel';
import { approvedShotCount, previousSceneNode, soundSummary } from './sceneFields';
import { useSceneFields } from './useSceneFields';

const labelClass = 'block text-sm font-medium text-text-muted';
const inputClass =
  'w-full rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-sm text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition';
const textareaClass =
  'w-full [field-sizing:content] min-h-16 resize-y rounded-lg border border-subtle bg-card px-2.5 py-1.5 text-sm leading-relaxed text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none transition';

function BoundSceneStrip({
  project,
  scriptNode,
  scriptScenes,
  scene,
  node,
  onUpdateProject,
  onEditInScript,
  onOpenAsset,
}: {
  project: FilmProject;
  scriptNode?: VersionNode;
  scriptScenes: ScreenplayScene[];
  scene: SceneFlowEntry;
  node: VersionNode;
  onUpdateProject: (project: FilmProject) => void;
  onEditInScript: (index: number) => void;
  onOpenAsset?: (assetId: string) => void;
}) {
  const {
    draft,
    durationText,
    setDurationText,
    patchDraft,
    patchContinuity,
    isSaving,
    saveError,
    save,
  } = useSceneFields({
    projectId: project.id,
    node,
    onUpdateProject,
  });

  const [soundOpen, setSoundOpen] = useState(false);

  const location = scene.scriptScene.locationId
    ? project.assets?.[scene.scriptScene.locationId]
    : undefined;
  const previousScene = previousSceneNode(project, scriptNode, scriptScenes, scene.index);
  const carriedIn = previousScene?.artifacts?.continuity?.exitingState?.trim() ?? '';
  const approvedCount = approvedShotCount(scene);
  const summary = soundSummary(node.soundItems);

  return (
    <div className="space-y-4">
      {/* Only these fields are part of what a camera approval was given for. */}
      {approvedCount > 0 && (
        <p className="text-xs text-text-muted">
          {approvedCount === 1
            ? 'Changing the weather, lamps, start or end marks 1 approved shot for review.'
            : `Changing the weather, lamps, start or end marks ${approvedCount} approved shots for review.`}
        </p>
      )}
      <div className="grid grid-cols-1 gap-4 min-[700px]:grid-cols-2 min-[1100px]:grid-cols-3">
        {/* Place and time */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className={labelClass}>Place and time</span>
            <button
              type="button"
              onClick={() => onEditInScript(scene.index)}
              className="text-sm font-medium text-text-secondary transition hover:text-text-primary"
            >
              Edit in script
            </button>
          </div>
          <div className="rounded-lg border border-subtle bg-card/50 px-3 py-2 text-sm text-text-primary">
            <p className="font-medium">{scene.scriptScene.slugline || `Scene ${scene.index + 1}`}</p>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-text-muted">
              {location && (
                <button
                  type="button"
                  onClick={() => onOpenAsset?.(location.id)}
                  disabled={!onOpenAsset}
                  className="inline-flex items-center gap-1 text-text-secondary transition hover:text-text-primary disabled:hover:text-text-secondary"
                >
                  <MapPin className="size-3.5" aria-hidden="true" />
                  <span>{location.name}</span>
                </button>
              )}
              {scene.scriptScene.timeOfDay && (
                <span className="inline-flex items-center gap-1">
                  <SunMedium className="size-3.5" aria-hidden="true" />
                  <span>{scene.scriptScene.timeOfDay}</span>
                </span>
              )}
            </div>
            {location?.coreDescription && (
              <p className="mt-1.5 text-xs leading-relaxed text-text-muted">
                {location.coreDescription}
              </p>
            )}
          </div>
        </div>

        {/* Starts with */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor={`scene-starts-${node.id}`} className={labelClass}>
              Starts with
            </label>
            {carriedIn && draft.continuity.enteringState.trim() !== carriedIn && (
              <button
                type="button"
                onClick={() => patchContinuity({ enteringState: carriedIn })}
                className="text-sm font-medium text-text-primary hover:underline"
              >
                Use from previous scene
              </button>
            )}
          </div>
          <textarea
            id={`scene-starts-${node.id}`}
            rows={2}
            value={draft.continuity.enteringState}
            onChange={(e) => patchContinuity({ enteringState: e.target.value })}
            placeholder={carriedIn || 'Wardrobe, props carried in, physical state…'}
            className={textareaClass}
          />
          {carriedIn && draft.continuity.enteringState.trim() !== carriedIn && (
            <p className="text-xs text-text-muted">
              Previous scene ends with: <span className="text-text-secondary">{carriedIn}</span>
            </p>
          )}
        </div>

        {/* Ends with */}
        <div className="space-y-1.5">
          <label htmlFor={`scene-ends-${node.id}`} className={labelClass}>
            Ends with
          </label>
          <textarea
            id={`scene-ends-${node.id}`}
            rows={2}
            value={draft.continuity.exitingState}
            onChange={(e) => patchContinuity({ exitingState: e.target.value })}
            placeholder="What changed by the end of the scene…"
            className={textareaClass}
          />
        </div>

        {/* Weather and lamps */}
        <div className="space-y-2">
          <label htmlFor={`scene-weather-${node.id}`} className={labelClass}>
            Weather and lamps
          </label>
          <input
            id={`scene-weather-${node.id}`}
            type="text"
            value={draft.weather}
            onChange={(e) => patchDraft({ weather: e.target.value })}
            placeholder="Steady drizzle, wet asphalt…"
            className={inputClass}
          />
          <ChipListEditor
            value={draft.practicals}
            onChange={(practicals) => patchDraft({ practicals })}
            placeholder="Desk lamp, neon sign…"
            inputLabel="Add lamp"
          />
        </div>

        {/* Sound summary */}
        <div className="space-y-1.5">
          <span className={labelClass}>Sound</span>
          <button
            type="button"
            aria-expanded={soundOpen}
            onClick={() => setSoundOpen((open) => !open)}
            className="flex w-full items-center justify-between gap-2 rounded-lg border border-subtle bg-card px-3 py-2 text-left text-sm text-text-primary transition hover:border-control"
          >
            <span className="min-w-0 flex-1 truncate">{summary}</span>
            <ChevronDown
              className={cn('size-4 shrink-0 text-text-muted transition-transform', soundOpen && 'rotate-180')}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Target length */}
        <div className="space-y-1.5">
          <label htmlFor={`scene-length-${node.id}`} className={labelClass}>
            Target length
          </label>
          <div className="flex items-center gap-2 rounded-lg border border-subtle bg-card px-3 py-1.5 text-sm">
            <input
              id={`scene-length-${node.id}`}
              type="number"
              min={1}
              max={600}
              step={0.5}
              value={durationText}
              onChange={(e) => {
                const raw = e.target.value;
                setDurationText(raw);
                const val = Number(raw);
                if (raw.trim() !== '' && Number.isFinite(val) && val > 0) {
                  patchDraft({ targetDurationSec: val });
                }
              }}
              onBlur={() => {
                const val = Number(durationText);
                if (!Number.isFinite(val) || val <= 0) {
                  setDurationText(String(draft.targetDurationSec));
                }
              }}
              className="w-16 bg-transparent font-mono text-sm text-text-primary focus:outline-none"
            />
            <span className="text-xs text-text-muted">s</span>
          </div>
        </div>

        {/* Sound unfolded full width */}
        {soundOpen && (
          <div className="col-span-full rounded-lg border border-subtle bg-card/40 p-3">
            <SceneSoundSection node={node} project={project} onUpdateProject={onUpdateProject} />
          </div>
        )}

        {/* Look changes */}
        <div className="min-[700px]:col-span-2">
          <LookShiftSection
            project={project}
            sceneNode={node}
            lookShift={draft.lookShift}
            onChangeLookShift={(lookShift) => patchDraft({ lookShift })}
            onUpdateProject={onUpdateProject}
          />
        </div>

        {/* Notes */}
        <div className="space-y-1.5">
          <label htmlFor={`scene-notes-${node.id}`} className={labelClass}>
            Notes
          </label>
          <textarea
            id={`scene-notes-${node.id}`}
            rows={3}
            value={draft.sceneNotes}
            onChange={(e) => patchDraft({ sceneNotes: e.target.value })}
            placeholder="What this scene must feel like, what to protect, what to avoid…"
            className={textareaClass}
          />
        </div>

        {/* Versions of the scene */}
        <div className="space-y-1.5">
          <span className={labelClass}>Versions of the scene</span>
          <div className="flex flex-wrap items-center gap-2">
            <BranchPill
              project={project}
              node={node}
              of={`scene ${scene.index + 1}`}
              onUpdateProject={onUpdateProject}
            />
            {scene.previsNode && (
              <BranchPill
                project={project}
                node={scene.previsNode}
                of={`scene ${scene.index + 1}`}
                onUpdateProject={onUpdateProject}
              />
            )}
          </div>
        </div>
      </div>

      {saveError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-lg border border-subtle bg-card px-3 py-2 text-sm text-text-primary">
          <span>{saveError}</span>
          <Button size="sm" variant="secondary" disabled={isSaving} onClick={() => void save()}>
            Retry
          </Button>
        </div>
      )}

    </div>
  );
}

export function SceneStrip({
  project,
  scriptNode,
  scriptScenes,
  scene,
  onUpdateProject,
  onEditInScript,
  onOpenAsset,
}: {
  project: FilmProject;
  scriptNode?: VersionNode;
  scriptScenes: ScreenplayScene[];
  scene: SceneFlowEntry;
  onUpdateProject: (project: FilmProject) => void;
  onEditInScript: (index: number) => void;
  onOpenAsset?: (assetId: string) => void;
}) {
  return (
    <section role="region" aria-label="Scene settings" className="space-y-4">
      {scene.sceneNode ? (
        <BoundSceneStrip
          key={scene.sceneNode.id}
          project={project}
          scriptNode={scriptNode}
          scriptScenes={scriptScenes}
          scene={scene}
          node={scene.sceneNode}
          onUpdateProject={onUpdateProject}
          onEditInScript={onEditInScript}
          onOpenAsset={onOpenAsset}
        />
      ) : (
        <p className="text-sm text-text-muted">Save the screenplay to set up this scene.</p>
      )}
    </section>
  );
}
