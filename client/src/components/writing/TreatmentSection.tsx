import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Pipette, Plus, X } from 'lucide-react';
import { LOOK_PRESETS, lookPreset, type LookPreset } from '../../../../server/src/domain/lookPresets';
import { effectiveBrief } from '../../../../server/src/domain/creativeBrief';
import { BLACK_AND_WHITE, MAX_STYLE_REFERENCES, type LookFields } from '../../../../server/src/domain/treatment';
import { toast } from '../../services/toastService.js';
import type { FilmProject, VersionNode } from '../../types';
import { resolveMediaPreviewSrc } from '../../utils/storyboardPreview';
import type { ProjectJob } from '../activity/projectJobs';
import { LIGHTING_SUGGESTIONS, NEGATIVE_GUARD_SUGGESTIONS } from '../canvas/hud/directionSuggestions';
import { sampleImagePalette } from '../treatment/imagePalette';
import { GrainSelect, HazeSelect } from '../treatment/TreatmentFieldInputs';
import { OptionMenu } from '../treatment/OptionMenu';
import { TreatmentImageWall } from '../treatment/TreatmentImageWall';
import { useTreatmentEditor } from '../treatment/useTreatmentEditor';
import { Button } from '../ui/button';
import { cn } from '../ui/cn';
import { lookExample } from '../ui/mood-visuals';
import { filmLookPictures, referenceFileName } from './filmLookPictures';
import { AutoGrowTextarea } from './IdeaEditor';
import { TreatmentPicture } from './TreatmentPicture';

const MAX_COLOURS = 3;
const MAX_AVOID = 30;
const MAX_FILM_PICTURES = 12;
const FIELD =
  'block w-full resize-none bg-transparent py-2 text-sm font-medium leading-5 text-text-primary placeholder:font-normal placeholder:text-text-muted focus:outline-none';
const SELECT = 'h-9 w-full min-w-0 border-0 bg-transparent px-0 text-sm font-medium';
const SMALL_BUTTON =
  'grid h-7 shrink-0 place-items-center rounded border border-control text-xs font-medium transition hover:bg-hover disabled:opacity-50';

const formatLevel = (value: string) => value[0].toUpperCase() + value.slice(1).replaceAll('_', ' ');
const sameColours = (a: LookFields['palette'], b: LookFields['palette']) => JSON.stringify(a) === JSON.stringify(b);

function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  const Label = htmlFor ? 'label' : 'span';
  return (
    <div className="relative grid min-h-[42px] grid-cols-[112px_minmax(0,1fr)] items-center gap-2.5 border-t border-subtle">
      <Label {...(htmlFor ? { htmlFor } : {})} className="text-sm text-text-muted">
        {label}
      </Label>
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

  const [sampleError, setSampleError] = useState<string | null>(null);
  const [sampling, setSampling] = useState(false);
  const [actingPicture, setActingPicture] = useState(false);
  const nodeIdRef = useRef(treatmentNode.id);
  nodeIdRef.current = treatmentNode.id;

  const id = (field: string) => `treatment-section-${field}-${treatmentNode.id}`;
  const change = (fields: Partial<LookFields>) => setDraft((prev) => ({ ...prev, ...fields }));

  const { genre } = effectiveBrief(project, storyNode);
  const exampleSrc = (lookId: string) => lookExample(lookId, genre);
  const preset = lookPreset(draft.lookPresetId);
  const filmPictures = useMemo(
    () => filmLookPictures(project, treatmentNode).slice(0, MAX_FILM_PICTURES),
    [project, treatmentNode],
  );
  const [rightView, setRightView] = useState<'presets' | 'pictures'>(() =>
    !treatmentNode.treatment?.lookPresetId && filmPictures.length > 0 ? 'pictures' : 'presets',
  );
  const [selectedPicturePath, setSelectedPicturePath] = useState<string | undefined>(
    () => filmPictures[0]?.path,
  );

  // Reset the right-column view when switching to a different Look variant.
  const prevNodeIdRef = useRef(treatmentNode.id);
  useEffect(() => {
    if (prevNodeIdRef.current === treatmentNode.id) return;
    prevNodeIdRef.current = treatmentNode.id;
    setRightView(!treatmentNode.treatment?.lookPresetId && filmPictures.length > 0 ? 'pictures' : 'presets');
    setSelectedPicturePath(filmPictures[0]?.path);
  }, [treatmentNode.id, treatmentNode.treatment?.lookPresetId, filmPictures]);

  // The look has its own copy of an added picture, at the end of its references. That one stays in view.
  const [justAdded, setJustAdded] = useState(false);
  useEffect(() => {
    if (!justAdded) return;
    setJustAdded(false);
    const added = treatmentNode.images?.at(-1);
    if (added) setSelectedPicturePath(added.path);
  }, [justAdded, treatmentNode.images]);

  const showPictures = rightView === 'pictures' && filmPictures.length > 0;
  const selectedPicture =
    filmPictures.find((picture) => picture.path === selectedPicturePath) ?? filmPictures[0];

  const pictureSrc = showPictures
    ? selectedPicture
      ? resolveMediaPreviewSrc(project.id, selectedPicture.path)
      : undefined
    : preset
      ? exampleSrc(preset.id)
      : undefined;

  const isBw = draft.palette === BLACK_AND_WHITE;
  const colours = Array.isArray(draft.palette) ? draft.palette : [];
  const fromLook = (level: string | undefined) => (level ? `${formatLevel(level)}, from the look` : 'Not set');

  /** A look brings its colours along, unless the palette was chosen by hand. */
  const pickLook = async (next: LookPreset | undefined) => {
    const { palette, lookPresetId } = draft;
    const nodeId = treatmentNode.id;
    setSampleError(null);
    if (next) setRightView('presets');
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

  const addAsReference = async (
    picture: Extract<(typeof filmPictures)[number], { kind: 'asset' }>,
    addFile: (file: File) => Promise<boolean>,
  ) => {
    setActingPicture(true);
    try {
      const src = resolveMediaPreviewSrc(project.id, picture.path);
      if (!src) throw new Error('Could not load the picture.');
      const response = await fetch(src);
      if (!response.ok) throw new Error('Could not load the picture.');
      const blob = await response.blob();
      const name = referenceFileName(picture.label, picture.path);
      const file = new File([blob], name, { type: blob.type || 'image/png' });
      if (await addFile(file)) setJustAdded(true);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not use picture as reference.');
    } finally {
      setActingPicture(false);
    }
  };

  const makeFirstReference = async (
    imageId: string,
    moveToFirst: (id: string) => Promise<void>,
  ) => {
    setActingPicture(true);
    try {
      await moveToFirst(imageId);
    } finally {
      setActingPicture(false);
    }
  };

  return (
    <div className="w-full px-3 pb-12 pt-5 sm:px-6 [@container_(min-width:620px)]:px-0">
      <TreatmentImageWall
        node={treatmentNode}
        project={project}
        projectJobs={projectJobs}
        onUpdateProject={onUpdateProject}
        flushDraft={flushDraft}
        projectRef={projectRef}
        page={({ field, row, addFile, moveToFirst, busy: wallBusy }) => (
          <div
            data-art-exclusion
            data-writing-editor="treatment"
            data-no-selection-toolbar="true"
            className="grid grid-cols-1 gap-8 [@container_(min-width:860px)]:grid-cols-[clamp(300px,30.4cqi,400px)_minmax(0,1fr)] [@container_(min-width:860px)]:items-start"
          >
            <div className="min-w-0">
              <div className="flex min-h-11 items-center justify-between gap-3 pb-2">
                <h3 className="truncate text-heading font-semibold tracking-tight text-text-primary">
                  {preset?.name ?? 'No preset'}
                </h3>
                {saveFailed && (
                  <div role="alert" className="flex shrink-0 items-center gap-2 text-xs text-warning">
                    <span>Not saved</span>
                    <button type="button" onClick={() => void retry()} className="underline hover:text-text-primary">
                      Retry
                    </button>
                  </div>
                )}
              </div>

              <Row label="Look details" htmlFor={id('look-words')}>
                <AutoGrowTextarea
                  id={id('look-words')}
                  rows={1}
                  maxLength={500}
                  value={draft.lookWords ?? ''}
                  onChange={(e) => change({ lookWords: e.target.value })}
                  placeholder="Such as sun-bleached, hand-held"
                  className={FIELD}
                />
              </Row>

              <Row label="Light" htmlFor={id('light')}>
                <OptionMenu
                  id={id('light')}
                  label="Light"
                  options={LIGHTING_SUGGESTIONS}
                  selected={draft.lighting ? [draft.lighting] : []}
                  maxLength={500}
                  onChange={([lighting]) => change({ lighting })}
                />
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
                <OptionMenu
                  id={id('avoid')}
                  label="Avoid"
                  multiple
                  options={NEGATIVE_GUARD_SUGGESTIONS}
                  selected={draft.avoid ?? []}
                  maxLength={300}
                  onChange={(avoid) => change({ avoid: avoid.length ? avoid.slice(0, MAX_AVOID) : undefined })}
                />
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

              <Row label="References">{field}</Row>
              {row}
            </div>

            <div className={cn('min-w-0 space-y-3', isBw && '[&_img]:grayscale')}>
              {filmPictures.length > 0 && (
                <div className="flex justify-end">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setRightView(showPictures ? 'presets' : 'pictures')}
                  >
                    {showPictures ? 'Choose a preset' : "Show the film's pictures"}
                  </Button>
                </div>
              )}

              {showPictures && selectedPicture ? (
                <div className="space-y-3">
                  <div className="relative aspect-video w-full overflow-hidden rounded-lg border border-subtle bg-card">
                    <img
                      src={resolveMediaPreviewSrc(project.id, selectedPicture.path)}
                      alt={selectedPicture.label}
                      className="size-full object-cover"
                    />
                    <span className="absolute left-3 top-3 rounded bg-black/75 px-2.5 py-1 text-xs font-medium text-white">
                      {selectedPicture.kind === 'reference'
                        ? selectedPicture.sent
                          ? `Reference ${selectedPicture.index + 1}, sent with this look`
                          : `Reference ${selectedPicture.index + 1}, not sent (only the first ${MAX_STYLE_REFERENCES} are sent)`
                        : `${selectedPicture.label}, from Cast and places. Not sent with this look`}
                    </span>
                  </div>

                  <div
                    role="group"
                    aria-label="Film pictures"
                    className="flex gap-2 overflow-x-auto p-1 [scrollbar-width:thin]"
                  >
                    {filmPictures.map((picture) => {
                      const active = picture.path === selectedPicture.path;
                      return (
                        <button
                          key={picture.path}
                          type="button"
                          aria-label={picture.label}
                          aria-pressed={active}
                          onClick={() => setSelectedPicturePath(picture.path)}
                          className={cn(
                            'relative aspect-video w-28 shrink-0 overflow-hidden rounded-md border border-subtle bg-card transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-app',
                            active && 'ring-2 ring-text-primary ring-offset-2 ring-offset-app',
                          )}
                        >
                          <img
                            src={resolveMediaPreviewSrc(project.id, picture.path)}
                            alt=""
                            loading="lazy"
                            className="size-full object-cover"
                          />
                        </button>
                      );
                    })}
                  </div>

                  {selectedPicture.kind === 'asset' ? (
                    <div>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={wallBusy || actingPicture}
                        onClick={() => void addAsReference(selectedPicture, addFile)}
                      >
                        Use as reference
                      </Button>
                    </div>
                  ) : selectedPicture.index > 0 ? (
                    <div>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={wallBusy || actingPicture}
                        onClick={() => void makeFirstReference(selectedPicture.imageId, moveToFirst)}
                      >
                        Make it the first
                      </Button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div
                  role="group"
                  aria-label="Look"
                  className="grid grid-cols-2 gap-3 [@container_(min-width:620px)]:grid-cols-[repeat(auto-fill,minmax(190px,1fr))]"
                >
                  {LOOK_PRESETS.map((item) => {
                    const chosen = draft.lookPresetId === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-label={item.name}
                        aria-pressed={chosen}
                        onClick={() => void pickLook(item)}
                        className="group text-left focus-visible:outline-none"
                      >
                        <div
                          className={cn(
                            'relative aspect-video w-full overflow-hidden rounded-lg border border-subtle bg-card transition group-focus-visible:ring-2 group-focus-visible:ring-focus group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-app',
                            chosen && 'ring-2 ring-text-primary ring-offset-2 ring-offset-app',
                          )}
                        >
                          <TreatmentPicture
                            src={exampleSrc(item.id)}
                            alt=""
                            isExample={chosen}
                            grain={chosen ? draft.grain : undefined}
                            haze={chosen ? draft.haze : undefined}
                          />
                          {chosen && (
                            <>
                              <span
                                aria-hidden="true"
                                className="absolute left-2 top-2 grid size-5 place-items-center rounded-full bg-text-primary text-surface shadow-sm"
                              >
                                <Check className="size-3 stroke-[2.5]" />
                              </span>
                              <span className="absolute right-2 top-2 rounded bg-black/75 px-2 py-0.5 text-xs font-medium text-white">
                                Example
                              </span>
                            </>
                          )}
                        </div>
                        <span
                          className="mt-1.5 block truncate font-medium text-text-primary"
                          style={{ fontSize: 13, lineHeight: '18px' }}
                        >
                          {item.name}
                        </span>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    aria-label="No preset"
                    aria-pressed={!draft.lookPresetId}
                    onClick={() => void pickLook(undefined)}
                    className="group text-left focus-visible:outline-none"
                  >
                    <div
                      className={cn(
                        'relative flex aspect-video w-full items-center justify-center rounded-lg border border-dashed border-control bg-card/40 transition group-focus-visible:ring-2 group-focus-visible:ring-focus group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-app',
                        !draft.lookPresetId && 'ring-2 ring-text-primary ring-offset-2 ring-offset-app',
                      )}
                    >
                      {!draft.lookPresetId && (
                        <span
                          aria-hidden="true"
                          className="absolute left-2 top-2 grid size-5 place-items-center rounded-full bg-text-primary text-surface shadow-sm"
                        >
                          <Check className="size-3 stroke-[2.5]" />
                        </span>
                      )}
                      <span className="text-sm font-medium text-text-muted">Your words only</span>
                    </div>
                    <span
                      className="mt-1.5 block truncate font-medium text-text-primary"
                      style={{ fontSize: 13, lineHeight: '18px' }}
                    >
                      No preset
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      />
    </div>
  );
}
