import { useState } from 'react';
import { LOOK_PRESETS, lookPreset } from '../../../../server/src/domain/lookPresets';
import { effectiveBrief } from '../../../../server/src/domain/creativeBrief';
import { BLACK_AND_WHITE } from '../../../../server/src/domain/treatment';
import type { FilmProject, VersionNode } from '../../types';
import { resolveMediaPreviewSrc } from '../../utils/storyboardPreview';
import type { ProjectJob } from '../activity/projectJobs';
import { ChipListEditor } from '../canvas/hud/ChipListEditor';
import {
  LIGHTING_SUGGESTIONS,
  NEGATIVE_GUARD_SUGGESTIONS,
  PACING_SUGGESTIONS,
  TONE_SUGGESTIONS,
} from '../canvas/hud/directionSuggestions';
import { guideOrder } from '../treatment/guideOrder';
import { paletteFromPixels } from '../treatment/imagePalette';
import { GrainSelect, HazeSelect, PaletteInput } from '../treatment/TreatmentFieldInputs';
import { TreatmentImageWall } from '../treatment/TreatmentImageWall';
import { useTreatmentEditor } from '../treatment/useTreatmentEditor';
import { cn } from '../ui/cn';
import { lookImage } from '../ui/mood-visuals';
import { AutoGrowTextarea } from './IdeaEditor';

const TREATMENT_COLUMN =
  'mx-auto w-full max-w-[940px] px-3 sm:px-6 [@container_(min-width:620px)]:mx-0';

const formatLevel = (value: string) => value[0].toUpperCase() + value.slice(1).replaceAll('_', ' ');

function FocusSuggestions({
  items,
  activeValue,
  onPick,
}: {
  items: readonly string[];
  activeValue?: string;
  onPick: (item: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5 pt-2">
      {items.map((item) => {
        const active = activeValue?.toLowerCase() === item.toLowerCase();
        return (
          <button
            key={item}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(item)}
            className={cn(
              'rounded-full border px-2.5 py-1 text-xs transition',
              active
                ? 'border-text-primary bg-card text-text-primary'
                : 'border-subtle text-text-muted hover:border-text-muted hover:text-text-primary',
            )}
          >
            {item}
          </button>
        );
      })}
    </div>
  );
}

async function sampleImagePalette(src: string): Promise<string[]> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = src;
  });
  const canvas = document.createElement('canvas');
  canvas.width = 48;
  canvas.height = 27;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  ctx.drawImage(img, 0, 0, 48, 27);
  const { data } = ctx.getImageData(0, 0, 48, 27);
  return paletteFromPixels(data);
}

export function TreatmentSection({
  project,
  storyNode,
  treatmentNode,
  projectJobs = [],
  onUpdateProject,
  onEnsureLinked,
}: {
  project: FilmProject;
  storyNode?: VersionNode;
  treatmentNode: VersionNode;
  projectJobs?: readonly ProjectJob[];
  onUpdateProject: (updated: FilmProject) => void;
  onEnsureLinked?: () => Promise<boolean>;
}) {
  const { draft, setDraft, flushDraft, saveFailed, retry, projectRef } = useTreatmentEditor({
    node: treatmentNode,
    project,
    onUpdateProject,
    onBeforeSave: onEnsureLinked,
  });

  const [feelFocused, setFeelFocused] = useState(false);
  const [lightFocused, setLightFocused] = useState(false);
  const [paceFocused, setPaceFocused] = useState(false);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [sampling, setSampling] = useState(false);

  const brief = effectiveBrief(project, storyNode);
  const preset = lookPreset(draft.lookPresetId);
  const mainGuide = guideOrder(treatmentNode.images ?? [])[0];
  const heroImageSrc = mainGuide
    ? resolveMediaPreviewSrc(project.id, mainGuide.path)
    : preset
      ? `/look-previews/${lookImage(preset.id, brief.genre)}`
      : undefined;
  const isExample = !mainGuide && Boolean(preset && heroImageSrc);
  const isBw = draft.palette === BLACK_AND_WHITE;

  const grainUnsetLabel = preset?.fields?.grain
    ? `${formatLevel(preset.fields.grain)}, from the look`
    : 'Not set';
  const hazeUnsetLabel = preset?.fields?.haze
    ? `${formatLevel(preset.fields.haze)}, from the look`
    : 'Not set';

  const handleSamplePalette = async () => {
    if (!heroImageSrc) return;
    setSampling(true);
    setSampleError(null);
    try {
      const colors = await sampleImagePalette(heroImageSrc);
      if (colors.length === 0) {
        setSampleError('Could not read the picture.');
        return;
      }
      setDraft((prev) => ({ ...prev, palette: colors }));
    } catch {
      setSampleError('Could not read the picture.');
    } finally {
      setSampling(false);
    }
  };

  return (
    <div className={`${TREATMENT_COLUMN} pt-5 pb-12`}>
      <div
        data-art-exclusion
        data-writing-editor="treatment"
        data-no-selection-toolbar="true"
        className={cn('w-full space-y-7', isBw && '[&_img]:grayscale')}
      >
        {saveFailed && (
          <div role="alert" className="flex items-center gap-2 text-xs text-warning">
            <span>Not saved</span>
            <button
              type="button"
              onClick={() => void retry()}
              className="underline hover:text-text-primary"
            >
              Retry
            </button>
          </div>
        )}

        {/* 1. Large picture & Feel */}
        <div>
          {/* One field with or without a picture, so it keeps focus when the picture changes. */}
          <div
            className={cn(
              'relative w-full overflow-hidden rounded-lg',
              heroImageSrc ? 'flex aspect-[21/9] items-end bg-card' : 'border border-subtle bg-card/50',
            )}
          >
            {heroImageSrc && (
              <>
                <img
                  src={heroImageSrc}
                  alt={mainGuide?.name || preset?.name || 'Treatment look'}
                  className="absolute inset-0 h-full w-full object-cover object-[50%_20%]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5 bg-gradient-to-t from-black/85 via-black/45 to-transparent"
                />
              </>
            )}
            {isExample && (
              <span className="absolute right-3 top-3 rounded-full bg-black/65 px-2.5 py-0.5 text-[11px] font-medium text-white/90">
                Example
              </span>
            )}
            <div key="feel" className="relative w-full px-5 py-5 sm:px-7">
              <label htmlFor={`treatment-section-feel-${treatmentNode.id}`} className="sr-only">
                Feel
              </label>
              <AutoGrowTextarea
                id={`treatment-section-feel-${treatmentNode.id}`}
                rows={1}
                maxLength={500}
                value={draft.feel ?? ''}
                onFocus={() => setFeelFocused(true)}
                onBlur={() => setFeelFocused(false)}
                onChange={(e) => setDraft((prev) => ({ ...prev, feel: e.target.value }))}
                placeholder="How should the film feel?"
                className={cn(
                  'w-full bg-transparent text-2xl font-semibold tracking-tight focus:outline-none sm:text-4xl',
                  heroImageSrc
                    ? 'text-white placeholder:text-white/60'
                    : 'text-text-primary placeholder:text-text-muted/50',
                )}
              />
            </div>
          </div>

          {feelFocused && (
            <FocusSuggestions
              items={TONE_SUGGESTIONS}
              activeValue={draft.feel}
              onPick={(feel) => setDraft((prev) => ({ ...prev, feel }))}
            />
          )}
        </div>

        {/* 2. Look thumbnails */}
        <div role="group" aria-label="Look" className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
          {LOOK_PRESETS.map((item) => {
            const chosen = draft.lookPresetId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={chosen}
                onClick={() => setDraft((prev) => ({ ...prev, lookPresetId: item.id }))}
                className={cn(
                  'group text-left text-xs transition focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus',
                  chosen ? 'text-text-primary' : 'text-text-muted hover:text-text-primary',
                )}
              >
                <div
                  className={cn(
                    'mb-1.5 aspect-video w-full overflow-hidden rounded-md border transition',
                    chosen
                      ? 'border-text-primary ring-1 ring-text-primary'
                      : 'border-subtle opacity-70 group-hover:opacity-100',
                  )}
                >
                  <img
                    src={`/look-previews/${lookImage(item.id, brief.genre)}`}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </div>
                <span className="block truncate">{item.name}</span>
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={!draft.lookPresetId}
            onClick={() => setDraft((prev) => ({ ...prev, lookPresetId: undefined }))}
            className={cn(
              'group text-left text-xs transition focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus',
              !draft.lookPresetId ? 'text-text-primary' : 'text-text-muted hover:text-text-primary',
            )}
          >
            <div
              className={cn(
                'mb-1.5 flex aspect-video w-full items-center justify-center rounded-md border border-dashed text-[11px] transition',
                !draft.lookPresetId
                  ? 'border-text-primary bg-card text-text-primary'
                  : 'border-subtle text-text-muted group-hover:border-text-muted group-hover:text-text-primary',
              )}
            >
              None
            </div>
            <span className="block truncate">No preset</span>
          </button>
        </div>

        {/* 3. Look in your words, Grain, Haze */}
        <div className="grid grid-cols-1 gap-4 border-t border-subtle pt-5 md:grid-cols-[minmax(0,1fr)_190px_190px]">
          <div className="space-y-1.5">
            <label
              htmlFor={`treatment-section-look-words-${treatmentNode.id}`}
              className="block text-xs text-text-muted"
            >
              Look in your words
            </label>
            <AutoGrowTextarea
              id={`treatment-section-look-words-${treatmentNode.id}`}
              rows={1}
              maxLength={500}
              value={draft.lookWords ?? ''}
              onChange={(e) => setDraft((prev) => ({ ...prev, lookWords: e.target.value }))}
              placeholder="Add your own words, such as sun-bleached or hand-held"
              className="w-full bg-transparent text-[17px] leading-[1.6] text-text-primary placeholder:text-text-muted/50 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`treatment-section-grain-${treatmentNode.id}`}
              className="block text-xs text-text-muted"
            >
              Grain
            </label>
            <GrainSelect
              id={`treatment-section-grain-${treatmentNode.id}`}
              value={draft.grain}
              unsetLabel={grainUnsetLabel}
              onChange={(grain) => setDraft((prev) => ({ ...prev, grain }))}
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`treatment-section-haze-${treatmentNode.id}`}
              className="block text-xs text-text-muted"
            >
              Haze
            </label>
            <HazeSelect
              id={`treatment-section-haze-${treatmentNode.id}`}
              value={draft.haze}
              unsetLabel={hazeUnsetLabel}
              onChange={(haze) => setDraft((prev) => ({ ...prev, haze }))}
            />
          </div>
        </div>

        {/* 4. Light, Palette, Pace, Avoid */}
        <div className="grid grid-cols-1 gap-x-10 gap-y-6 border-t border-subtle pt-5 md:grid-cols-2">
          <div className="space-y-1.5">
            <label
              htmlFor={`treatment-section-light-${treatmentNode.id}`}
              className="block text-xs text-text-muted"
            >
              Light
            </label>
            <AutoGrowTextarea
              id={`treatment-section-light-${treatmentNode.id}`}
              rows={1}
              maxLength={500}
              value={draft.lighting ?? ''}
              onFocus={() => setLightFocused(true)}
              onBlur={() => setLightFocused(false)}
              onChange={(e) => setDraft((prev) => ({ ...prev, lighting: e.target.value }))}
              placeholder="e.g. Motivated warm tungsten, overcast daylight"
              className="w-full bg-transparent text-[17px] leading-[1.6] text-text-primary placeholder:text-text-muted/50 focus:outline-none"
            />
            {lightFocused && (
              <FocusSuggestions
                items={LIGHTING_SUGGESTIONS}
                activeValue={draft.lighting}
                onPick={(lighting) => setDraft((prev) => ({ ...prev, lighting }))}
              />
            )}
          </div>

          <div className="space-y-2">
            <span className="block text-xs text-text-muted">Palette</span>
            <div className="flex flex-wrap items-center gap-2">
              <PaletteInput
                id={`treatment-section-palette-${treatmentNode.id}`}
                value={draft.palette}
                onChange={(palette) => {
                  setSampleError(null);
                  setDraft((prev) => ({ ...prev, palette }));
                }}
              />
              {heroImageSrc && !isBw && (
                <button
                  type="button"
                  disabled={sampling}
                  onClick={() => void handleSamplePalette()}
                  className="text-xs text-text-muted underline hover:text-text-primary disabled:opacity-50"
                >
                  Take from image
                </button>
              )}
            </div>
            {sampleError && (
              <p role="alert" className="text-xs text-warning">
                {sampleError}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={`treatment-section-pace-${treatmentNode.id}`}
              className="block text-xs text-text-muted"
            >
              Pace
            </label>
            <AutoGrowTextarea
              id={`treatment-section-pace-${treatmentNode.id}`}
              rows={1}
              maxLength={500}
              value={draft.pace ?? ''}
              onFocus={() => setPaceFocused(true)}
              onBlur={() => setPaceFocused(false)}
              onChange={(e) => setDraft((prev) => ({ ...prev, pace: e.target.value }))}
              placeholder="e.g. Unhurried, 4–8s shots with 1.5s holds"
              className="w-full bg-transparent text-[17px] leading-[1.6] text-text-primary placeholder:text-text-muted/50 focus:outline-none"
            />
            {paceFocused && (
              <FocusSuggestions
                items={PACING_SUGGESTIONS}
                activeValue={draft.pace}
                onPick={(pace) => setDraft((prev) => ({ ...prev, pace }))}
              />
            )}
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs text-text-muted">Avoid</span>
            <ChipListEditor
              value={draft.avoid ?? []}
              onChange={(next) =>
                setDraft((prev) => ({
                  ...prev,
                  avoid: next.length ? next : undefined,
                }))
              }
              suggestions={NEGATIVE_GUARD_SUGGESTIONS}
            />
          </div>
        </div>

        {/* 5. Images */}
        <TreatmentImageWall
          node={treatmentNode}
          project={project}
          projectJobs={projectJobs}
          onUpdateProject={onUpdateProject}
          flushDraft={flushDraft}
          projectRef={projectRef}
          columns="page"
        />
      </div>
    </div>
  );
}
