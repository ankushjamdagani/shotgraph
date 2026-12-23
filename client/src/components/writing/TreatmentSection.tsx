import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Pipette, Plus, X } from 'lucide-react';
import { LOOK_PRESETS, lookPreset, type LookPreset } from '../../../../server/src/domain/lookPresets';
import { effectiveBrief } from '../../../../server/src/domain/creativeBrief';
import { BLACK_AND_WHITE, type LookFields } from '../../../../server/src/domain/treatment';
import type { FilmProject, VersionNode } from '../../types';
import { resolveMediaPreviewSrc } from '../../utils/storyboardPreview';
import type { ProjectJob } from '../activity/projectJobs';
import { LIGHTING_SUGGESTIONS, NEGATIVE_GUARD_SUGGESTIONS } from '../canvas/hud/directionSuggestions';
import { avoidText, parseAvoid, toggleAvoid } from '../treatment/avoidText';
import { guideName, guideOrder } from '../treatment/guideOrder';
import { paletteFromPixels } from '../treatment/imagePalette';
import { GrainSelect, HazeSelect } from '../treatment/TreatmentFieldInputs';
import { TreatmentImageWall } from '../treatment/TreatmentImageWall';
import { useTreatmentEditor } from '../treatment/useTreatmentEditor';
import { cn } from '../ui/cn';
import { lookImage } from '../ui/mood-visuals';
import { FocusSuggestions } from './FocusSuggestions';
import { AutoGrowTextarea } from './IdeaEditor';
import { TreatmentPicture } from './TreatmentPicture';

const MAX_COLOURS = 3;
const FIELD =
  'block w-full resize-none bg-transparent py-2 text-[13px] font-medium leading-5 text-text-primary placeholder:font-normal placeholder:text-text-muted focus:outline-none';
const SELECT = 'h-9 w-full min-w-0 border-0 bg-transparent px-0 text-[13px] font-medium';
const SMALL_BUTTON =
  'grid h-7 shrink-0 place-items-center rounded border border-control text-xs font-medium transition hover:bg-hover disabled:opacity-50';

const formatLevel = (value: string) => value[0].toUpperCase() + value.slice(1).replaceAll('_', ' ');
const sameColours = (a: LookFields['palette'], b: LookFields['palette']) => JSON.stringify(a) === JSON.stringify(b);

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

function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  const Label = htmlFor ? 'label' : 'span';
  return (
    <div className="relative grid min-h-9 grid-cols-[56px_minmax(0,1fr)] items-center gap-2.5 border-t border-subtle px-3">
      <Label {...(htmlFor ? { htmlFor } : {})} className="text-xs text-text-muted">
        {label}
      </Label>
      {children}
    </div>
  );
}

/** Suggestions float over the rows below, so opening them moves nothing. */
function Floating({ children }: { children: ReactNode }) {
  return (
    <div className="absolute inset-x-2 top-full z-20 mt-1 rounded-lg border border-subtle bg-surface px-2 pb-2 shadow-lg">
      {children}
    </div>
  );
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

  const [focused, setFocused] = useState<'light' | 'avoid' | null>(null);
  const [typedAvoid, setTypedAvoid] = useState('');
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [sampling, setSampling] = useState(false);
  const [showImages, setShowImages] = useState(false);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const nodeIdRef = useRef(treatmentNode.id);
  nodeIdRef.current = treatmentNode.id;

  const id = (field: string) => `treatment-section-${field}-${treatmentNode.id}`;
  const change = (fields: Partial<LookFields>) => setDraft((prev) => ({ ...prev, ...fields }));

  const { genre } = effectiveBrief(project, storyNode);
  const exampleSrc = (lookId: string) => `/look-previews/${lookImage(lookId, genre)}`;
  const preset = lookPreset(draft.lookPresetId);
  const images = treatmentNode.images ?? [];
  const guides = guideOrder(images);
  // The look is what this section chooses, so its example leads; without one, the film's own guide does.
  const pictureSrc = preset
    ? exampleSrc(preset.id)
    : guides[0]
      ? resolveMediaPreviewSrc(project.id, guides[0].path)
      : undefined;
  const isBw = draft.palette === BLACK_AND_WHITE;
  const colours = Array.isArray(draft.palette) ? draft.palette : [];
  const fromLook = (level: string | undefined) => (level ? `${formatLevel(level)}, from the look` : 'Not set');

  useLayoutEffect(() => {
    const strip = stripRef.current;
    const chosen = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (strip && chosen) strip.scrollLeft = chosen.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2;
  }, [draft.lookPresetId]);

  /** A look brings its colours along, unless the palette was chosen by hand. */
  const pickLook = async (next: LookPreset | undefined) => {
    const { palette, lookPresetId } = draft;
    const nodeId = treatmentNode.id;
    setSampleError(null);
    change({ lookPresetId: next?.id });
    if (palette === BLACK_AND_WHITE || next?.id === lookPresetId) return;
    try {
      if (palette && !(lookPresetId && sameColours(palette, await sampleImagePalette(exampleSrc(lookPresetId))))) return;
      const sampled = next && !next.fields?.palette ? await sampleImagePalette(exampleSrc(next.id)) : [];
      if (nodeIdRef.current !== nodeId) return;
      setDraft((prev) =>
        prev.lookPresetId === next?.id && sameColours(prev.palette, palette)
          ? { ...prev, palette: sampled.length ? sampled : undefined }
          : prev,
      );
    } catch {
      // The look itself is chosen; its colours can still be taken from the picture.
    }
  };

  const takeColours = async () => {
    if (!pictureSrc) return;
    const nodeId = treatmentNode.id;
    setSampling(true);
    setSampleError(null);
    try {
      const sampled = await sampleImagePalette(pictureSrc);
      if (nodeIdRef.current !== nodeId) return;
      if (sampled.length) change({ palette: sampled });
      else setSampleError('Could not read the picture.');
    } catch {
      setSampleError('Could not read the picture.');
    } finally {
      setSampling(false);
    }
  };

  const setColours = (next: string[]) => {
    setSampleError(null);
    change({ palette: next.length ? next : undefined });
  };

  return (
    <div className="w-full px-3 pb-12 pt-5 sm:px-6 [@container_(min-width:620px)]:px-0">
      <div
        data-art-exclusion
        data-writing-editor="treatment"
        data-no-selection-toolbar="true"
        className={cn('w-full', isBw && '[&_img]:grayscale')}
      >
        <div className="on-cover relative flex min-h-[352px] flex-wrap rounded-lg text-text-primary">
          <TreatmentPicture
            src={pictureSrc}
            alt={preset?.name ?? guides[0]?.name ?? 'Treatment look'}
            isExample={Boolean(preset)}
            grain={draft.grain}
            haze={draft.haze}
          />

          <div className="relative z-10 m-3 w-full self-center rounded-md bg-surface [@container_(min-width:620px)]:w-[348px]">
            <div className="flex min-h-11 items-center justify-between gap-3 px-3">
              <h3 className="truncate text-lg font-semibold tracking-tight">{preset?.name ?? 'No preset'}</h3>
              {saveFailed && (
                <div role="alert" className="flex shrink-0 items-center gap-2 text-xs text-warning">
                  <span>Not saved</span>
                  <button type="button" onClick={() => void retry()} className="underline hover:text-text-primary">
                    Retry
                  </button>
                </div>
              )}
            </div>

            <Row label="Words" htmlFor={id('look-words')}>
              <AutoGrowTextarea
                id={id('look-words')}
                aria-label="Look in your words"
                rows={1}
                maxLength={500}
                value={draft.lookWords ?? ''}
                onChange={(e) => change({ lookWords: e.target.value })}
                placeholder="Such as sun-bleached, hand-held"
                className={FIELD}
              />
            </Row>

            <Row label="Light" htmlFor={id('light')}>
              <AutoGrowTextarea
                id={id('light')}
                rows={1}
                maxLength={500}
                value={draft.lighting ?? ''}
                onFocus={() => setFocused('light')}
                onBlur={() => setFocused(null)}
                onChange={(e) => change({ lighting: e.target.value })}
                placeholder="Such as warm tungsten"
                className={FIELD}
              />
              {focused === 'light' && (
                <Floating>
                  <FocusSuggestions
                    items={LIGHTING_SUGGESTIONS}
                    activeValue={draft.lighting}
                    onPick={(lighting) => change({ lighting })}
                  />
                </Floating>
              )}
            </Row>

            <Row label="Grain" htmlFor={id('grain')}>
              <GrainSelect
                id={id('grain')}
                className={SELECT}
                value={draft.grain}
                unsetLabel={fromLook(preset?.fields?.grain)}
                onChange={(grain) => change({ grain })}
              />
            </Row>

            <Row label="Haze" htmlFor={id('haze')}>
              <HazeSelect
                id={id('haze')}
                className={SELECT}
                value={draft.haze}
                unsetLabel={fromLook(preset?.fields?.haze)}
                onChange={(haze) => change({ haze })}
              />
            </Row>

            <Row label="Avoid" htmlFor={id('avoid')}>
              <AutoGrowTextarea
                id={id('avoid')}
                rows={1}
                value={avoidText(typedAvoid, draft.avoid)}
                onFocus={() => setFocused('avoid')}
                onBlur={() => setFocused(null)}
                onChange={(e) => {
                  setTypedAvoid(e.target.value);
                  const avoid = parseAvoid(e.target.value);
                  change({ avoid: avoid.length ? avoid : undefined });
                }}
                placeholder="Separate with commas"
                className={FIELD}
              />
              {focused === 'avoid' && (
                <Floating>
                  <FocusSuggestions
                    items={NEGATIVE_GUARD_SUGGESTIONS}
                    activeValues={draft.avoid}
                    onPick={(item) => {
                      const avoid = toggleAvoid(draft.avoid, item);
                      change({ avoid: avoid.length ? avoid : undefined });
                    }}
                  />
                </Floating>
              )}
            </Row>

            <Row label="Palette">
              <div role="group" aria-label="Palette" className="flex flex-wrap items-center gap-1.5 py-1">
                {colours.map((colour, index) => (
                  <span key={index} className="group relative">
                    <input
                      type="color"
                      aria-label={`Colour ${index + 1}`}
                      value={colour}
                      onChange={(e) => setColours(colours.map((old, i) => (i === index ? e.target.value : old)))}
                      className="block size-7 cursor-pointer rounded border border-subtle bg-transparent p-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-[3px] [&::-webkit-color-swatch]:border-0"
                    />
                    <button
                      type="button"
                      aria-label={`Remove colour ${index + 1}`}
                      onClick={() => setColours(colours.filter((_, i) => i !== index))}
                      className="absolute -right-1.5 -top-1.5 grid size-4 place-items-center rounded-full border border-control bg-surface opacity-0 transition focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                    >
                      <X className="size-2.5" aria-hidden="true" />
                    </button>
                  </span>
                ))}
                {!isBw && colours.length < MAX_COLOURS && (
                  <button
                    type="button"
                    aria-label="Add colour"
                    title="Add colour"
                    onClick={() => setColours([...colours, '#888888'])}
                    className={cn(SMALL_BUTTON, 'w-7 border-dashed')}
                  >
                    <Plus className="size-3" aria-hidden="true" />
                  </button>
                )}
                {!isBw && pictureSrc && (
                  <button
                    type="button"
                    aria-label="Take from image"
                    title="Take colours from the picture"
                    disabled={sampling}
                    onClick={() => void takeColours()}
                    className={cn(SMALL_BUTTON, 'w-7')}
                  >
                    <Pipette className="size-3" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  aria-pressed={isBw}
                  onClick={() => {
                    setSampleError(null);
                    change({ palette: isBw ? undefined : BLACK_AND_WHITE });
                  }}
                  className={cn(SMALL_BUTTON, 'px-2', isBw && 'bg-text-primary text-surface hover:bg-text-primary')}
                >
                  Black and white
                </button>
                {sampleError && (
                  <p role="alert" className="w-full text-xs text-warning">
                    {sampleError}
                  </p>
                )}
              </div>
            </Row>

            <Row label="Guides">
              <div className="flex items-center gap-1.5 py-1">
                {guides.map((image) => (
                  <img
                    key={image.id}
                    src={resolveMediaPreviewSrc(project.id, image.path)}
                    alt={guideName(images, image.id) ?? ''}
                    title={guideName(images, image.id)}
                    className="h-7 w-12 rounded object-cover"
                  />
                ))}
                <button
                  type="button"
                  aria-expanded={showImages}
                  aria-controls={id('images')}
                  onClick={() => setShowImages((open) => !open)}
                  className={cn(SMALL_BUTTON, 'px-2')}
                >
                  {showImages ? 'Hide images' : images.length ? `Images (${images.length})` : 'Add images'}
                </button>
              </div>
            </Row>
          </div>

          {preset ? (
            <span className="absolute right-3 top-3 rounded bg-black/75 px-2 py-0.5 text-[11px] font-medium text-white">
              Example
            </span>
          ) : null}

          <div
            ref={stripRef}
            role="group"
            aria-label="Look"
            className="relative flex min-w-0 flex-1 basis-[260px] gap-1 self-end overflow-x-auto p-3 [scrollbar-width:none]"
          >
            {LOOK_PRESETS.map((item) => {
              const chosen = draft.lookPresetId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={item.name}
                  aria-pressed={chosen}
                  title={item.name}
                  onClick={() => void pickLook(item)}
                  className={cn(
                    'h-[42px] w-[68px] shrink-0 overflow-hidden rounded border-2 bg-black transition focus-visible:outline-offset-0',
                    chosen ? 'border-white' : 'border-black/70 hover:border-white/60',
                  )}
                >
                  <img src={exampleSrc(item.id)} alt="" loading="lazy" className="h-full w-full object-cover" />
                </button>
              );
            })}
            <button
              type="button"
              aria-label="No preset"
              aria-pressed={!draft.lookPresetId}
              title="No preset"
              onClick={() => void pickLook(undefined)}
              className={cn(
                'h-[42px] w-[68px] shrink-0 rounded border-2 bg-black/75 text-xs font-medium text-white transition focus-visible:outline-offset-0',
                draft.lookPresetId ? 'border-black/70 hover:border-white/60' : 'border-white',
              )}
            >
              None
            </button>
          </div>
        </div>

        {/* Stays mounted while hidden, so an upload or a generation in progress keeps its state. */}
        <div id={id('images')} hidden={!showImages} className="mt-4">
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
    </div>
  );
}
