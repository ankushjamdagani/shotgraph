import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Check, Copy, ImagePlus, Loader2, Palette, Trash2 } from 'lucide-react';
import { LOOK_PRESETS } from '../../../../../server/src/domain/lookPresets';
import {
  MAX_GUIDE_IMAGES,
  MAX_TREATMENT_IMAGES,
  type TreatmentFields,
  type TreatmentImage,
} from '../../../../../server/src/domain/treatment';
import { describeTreatment } from '../../../../../server/src/domain/treatmentPrompt';
import { apiFetch, apiJson, isGuideLimitError } from '../../../services/api';
import { toast } from '../../../services/toastService.js';
import type { FilmProject, VersionNode } from '../../../types';
import { resolveMediaPreviewSrc } from '../../../utils/storyboardPreview';
import { AiActionButton } from '../../ai/AiActionButton';
import { parseImageModelId, useAiAction } from '../../ai/useAiAction';
import { isActiveProjectJob, type ProjectJob } from '../../activity/projectJobs';
import { GrainSelect, HazeSelect, PaletteInput } from '../../treatment/TreatmentFieldInputs';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '../../ui';
import { cn } from '../../ui/cn';
import { useHudDraft } from '../graph/HudDraftContext';
import { jobForNode } from '../graph/nodeStatus';
import { ChipListEditor } from './ChipListEditor';
import {
  LIGHTING_SUGGESTIONS,
  NEGATIVE_GUARD_SUGGESTIONS,
  PACING_SUGGESTIONS,
} from './directionSuggestions';

const NOT_SET = '__not_set__';
const sectionHeadingClass = 'text-[11px] font-semibold uppercase tracking-wider text-text-muted';
const fieldLabelClass = 'block text-[10px] font-mono uppercase text-text-muted';

function SuggestionChips({
  items,
  activeValue,
  onPick,
}: {
  items: readonly string[];
  activeValue?: string;
  onPick: (item: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1 pt-0.5">
      {items.map((item) => {
        const active = activeValue?.toLowerCase() === item.toLowerCase();
        return (
          <button
            key={item}
            type="button"
            onClick={() => onPick(item)}
            className={cn(
              'rounded-full border px-2 py-0.5 text-[11px] transition',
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

export function cleanTreatment(fields: TreatmentFields): TreatmentFields {
  return Object.fromEntries(
    Object.entries(fields)
      .map(([key, value]) => [
        key,
        typeof value === 'string'
          ? value.trim()
          : Array.isArray(value)
            ? value.map((item) => item.trim()).filter(Boolean)
            : value,
      ])
      .filter(
        ([, value]) =>
          value !== undefined && value !== '' && !(Array.isArray(value) && !value.length),
      )
      // Stable order: the server may return the same fields in another order.
      .sort(([a], [b]) => String(a).localeCompare(String(b))),
  );
}

export function shouldResetTreatmentDraft(
  prevNodeId: string,
  prevSerialized: string,
  nextNodeId: string,
  nextTreatment: TreatmentFields | undefined,
): { reset: boolean; serialized: string } {
  const serialized = JSON.stringify(cleanTreatment(nextTreatment ?? {}));
  return {
    reset: prevNodeId !== nextNodeId || prevSerialized !== serialized,
    serialized,
  };
}

export function TreatmentFloatingHud({
  node,
  project,
  projectJobs = [],
  onUpdateProject,
}: {
  node: VersionNode;
  project: FilmProject;
  projectJobs?: ProjectJob[];
  onUpdateProject: (project: FilmProject) => void;
}) {
  const initialTreatment = useMemo(() => cleanTreatment(node.treatment ?? {}), [node.treatment]);
  const [draft, setDraft] = useState<TreatmentFields>(() => ({ ...(node.treatment ?? {}) }));
  const [copied, setCopied] = useState(false);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [dragOverImages, setDragOverImages] = useState(false);
  const [generateCount, setGenerateCount] = useState('4');
  const [startingImages, setStartingImages] = useState(false);
  const [busyImageId, setBusyImageId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<TreatmentImage | null>(null);
  const [replacePrompt, setReplacePrompt] = useState<{ imageId: string; guideIds: string[] } | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const imagesAction = useAiAction(project, 'treatment.images', onUpdateProject);
  const nodeJob = jobForNode(project, projectJobs, node.id);
  const activeImagesJob =
    nodeJob && nodeJob.kind === 'treatment-images' && isActiveProjectJob(nodeJob) ? nodeJob : undefined;
  const isGeneratingImages = startingImages || Boolean(activeImagesJob);

  const lastSentRef = useRef<string | undefined>(undefined);
  const prevNodeIdRef = useRef(node.id);
  const prevTreatmentSerializedRef = useRef(JSON.stringify(cleanTreatment(node.treatment ?? {})));

  useEffect(() => {
    const check = shouldResetTreatmentDraft(
      prevNodeIdRef.current,
      prevTreatmentSerializedRef.current,
      node.id,
      node.treatment,
    );
    const nodeChanged = prevNodeIdRef.current !== node.id;
    prevNodeIdRef.current = node.id;
    prevTreatmentSerializedRef.current = check.serialized;
    // The answer to our own save must not replace what was typed since.
    if (check.reset && (nodeChanged || check.serialized !== lastSentRef.current)) {
      setDraft({ ...(node.treatment ?? {}) });
    }
  }, [node.id, node.treatment]);

  const cleanedDraft = useMemo(() => cleanTreatment(draft), [draft]);
  const isDirty = useMemo(
    () => JSON.stringify(cleanedDraft) !== JSON.stringify(initialTreatment),
    [cleanedDraft, initialTreatment],
  );

  const projectRef = useRef(project);
  projectRef.current = project;
  const sendDraft = async () => {
    lastSentRef.current = JSON.stringify(cleanedDraft);
    try {
      const data = await apiJson<{ success: boolean; project?: FilmProject }>(
        `/api/projects/${project.id}/nodes/${node.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ treatment: cleanedDraft }),
        },
      );
      if (data.project) {
        projectRef.current = data.project;
        onUpdateProject(data.project);
        return true;
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save treatment');
    }
    return false;
  };
  const pendingSave = useRef<Promise<boolean> | undefined>(undefined);
  const handleSave = () => {
    // Autosave and Generate may both ask to save the same draft; send it once.
    if (pendingSave.current && lastSentRef.current === JSON.stringify(cleanedDraft)) return pendingSave.current;
    const pending = sendDraft().finally(() => {
      if (pendingSave.current === pending) pendingSave.current = undefined;
    });
    pendingSave.current = pending;
    return pending;
  };
  // Latest draft state for work that waits for a save.
  const latest = useRef({ isDirty, handleSave });
  latest.current = { isDirty, handleSave };
  const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const flushDraft = async (): Promise<boolean> => {
    await pendingSave.current;
    await nextFrame();
    if (latest.current.isDirty && !(await latest.current.handleSave())) return false;
    await nextFrame();
    return true;
  };

  useHudDraft(isDirty, handleSave, { signature: JSON.stringify(cleanedDraft) });

  const avoidList = draft.avoid ?? [];
  const images = useMemo(() => [...(node.images ?? [])].reverse(), [node.images]);
  const guideCount = useMemo(
    () => (node.images ?? []).filter((image) => image.guideAt).length,
    [node.images],
  );

  const uploadImageFiles = async (files: FileList | File[]) => {
    const list = Array.from(files).filter((file) => file.type.startsWith('image/'));
    if (list.length === 0) {
      toast.error('Choose an image file.');
      return;
    }
    setUploadingImages(true);
    let currentProject = project;
    try {
      for (const file of list) {
        const form = new FormData();
        form.append('file', file);
        form.append('revision', String(currentProject.revision ?? 0));
        const res = await apiFetch(
          `/api/projects/${project.id}/treatment/${node.id}/images`,
          { method: 'POST', body: form },
        );
        const data = (await res.json()) as { project?: FilmProject };
        if (data.project) {
          currentProject = data.project;
          onUpdateProject(data.project);
        }
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to upload image.');
    } finally {
      setUploadingImages(false);
    }
  };

  const handleImagesDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOverImages(false);
    if (event.dataTransfer.files?.length) {
      void uploadImageFiles(event.dataTransfer.files);
    }
  };

  const handleGenerateImages = async () => {
    if (!imagesAction.ready) return;
    const parsed = parseImageModelId(imagesAction.model?.id);
    setStartingImages(true);
    try {
      // Images are made from the saved Treatment.
      if (!(await flushDraft())) return;
      await apiJson<{ success: boolean }>(
        `/api/projects/${project.id}/treatment/${node.id}/images/generate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            count: Number(generateCount) || 4,
            ...(parsed ?? {}),
            revision: projectRef.current.revision ?? 0,
          }),
        },
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to start image generation.');
    } finally {
      setStartingImages(false);
    }
  };

  const handleSetGuide = async (image: TreatmentImage, guide: boolean, replaceId?: string) => {
    setBusyImageId(image.id);
    setReplacePrompt(null);
    try {
      const data = await apiJson<{ success: boolean; project?: FilmProject }>(
        `/api/projects/${project.id}/treatment/${node.id}/images/${image.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          errorToast: false,
          body: JSON.stringify({
            guide,
            ...(replaceId ? { replaceId } : {}),
            revision: project.revision ?? 0,
          }),
        },
      );
      if (data.project) {
        onUpdateProject(data.project);
        const updated = data.project.nodes[node.id]?.images?.find((item) => item.id === image.id);
        if (updated && previewImage?.id === image.id) setPreviewImage(updated);
      }
    } catch (error) {
      const guideIds = isGuideLimitError(error);
      if (guideIds) {
        setPreviewImage(null); // the replace menu opens on the image in the grid
        setReplacePrompt({ imageId: image.id, guideIds });
      } else {
        toast.error(error instanceof Error ? error.message : 'Failed to update guide image.');
      }
    } finally {
      setBusyImageId(null);
    }
  };

  const handleDeleteImage = async (imageId: string) => {
    setBusyImageId(imageId);
    try {
      const data = await apiJson<{ success: boolean; project?: FilmProject }>(
        `/api/projects/${project.id}/treatment/${node.id}/images/${imageId}`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: project.revision ?? 0 }),
        },
      );
      if (data.project) onUpdateProject(data.project);
      if (previewImage?.id === imageId) setPreviewImage(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete image.');
    } finally {
      setBusyImageId(null);
    }
  };

  const handleCopy = () => {
    const brief = describeTreatment(cleanedDraft);
    if (!brief) return;
    void navigator.clipboard.writeText(brief);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const guideLabel = (guideId: string, index: number) => {
    const found = (node.images ?? []).find((img) => img.id === guideId);
    return found?.name || `Guide ${index + 1}`;
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-surface text-text-primary select-none">
      <div className="shrink-0 border-b border-subtle bg-surface">
        <div className="flex items-center justify-between px-4 pt-3.5 pb-2.5">
          <div className="flex items-center gap-2">
            <div className="flex size-6 items-center justify-center rounded-md border border-subtle bg-card text-text-primary">
              <Palette className="size-3.5" />
            </div>
            <span className="text-xs font-semibold text-text-primary">Treatment</span>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="rounded-md p-1 text-text-muted transition hover:bg-card hover:text-text-primary"
            title={copied ? 'Copied' : 'Copy Treatment'}
          >
            {copied ? <Check className="size-3.5 text-emerald-500" /> : <Copy className="size-3.5" />}
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        <div className="space-y-1">
          <Label htmlFor={`treatment-feel-${node.id}`} className={fieldLabelClass}>
            Feel
          </Label>
          <Input
            id={`treatment-feel-${node.id}`}
            className="h-8 text-xs"
            maxLength={500}
            value={draft.feel ?? ''}
            placeholder="e.g. Melancholic, tense, intimate"
            onChange={(e) => setDraft((prev) => ({ ...prev, feel: e.target.value }))}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor={`treatment-preset-${node.id}`} className={fieldLabelClass}>
            Look preset
          </Label>
          <Select
            value={draft.lookPresetId || NOT_SET}
            onValueChange={(value) =>
              setDraft((prev) => ({
                ...prev,
                lookPresetId: value === NOT_SET ? undefined : value,
              }))
            }
          >
            <SelectTrigger id={`treatment-preset-${node.id}`} className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NOT_SET}>Not set</SelectItem>
              {LOOK_PRESETS.map((preset) => (
                <SelectItem key={preset.id} value={preset.id}>
                  {preset.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor={`treatment-look-words-${node.id}`} className={fieldLabelClass}>
            Look in your words
          </Label>
          <Textarea
            id={`treatment-look-words-${node.id}`}
            rows={2}
            maxLength={500}
            value={draft.lookWords ?? ''}
            placeholder="e.g. Warm 35mm film, soft halation, muted earth tones"
            onChange={(e) => setDraft((prev) => ({ ...prev, lookWords: e.target.value }))}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <Label htmlFor={`treatment-grain-${node.id}`} className={fieldLabelClass}>
              Grain
            </Label>
            <GrainSelect
              id={`treatment-grain-${node.id}`}
              value={draft.grain}
              onChange={(grain) => setDraft((prev) => ({ ...prev, grain }))}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor={`treatment-haze-${node.id}`} className={fieldLabelClass}>
              Haze
            </Label>
            <HazeSelect
              id={`treatment-haze-${node.id}`}
              value={draft.haze}
              onChange={(haze) => setDraft((prev) => ({ ...prev, haze }))}
            />
          </div>
        </div>

        <div className="space-y-1">
          <Label htmlFor={`treatment-lighting-${node.id}`} className={fieldLabelClass}>
            Light
          </Label>
          <Input
            id={`treatment-lighting-${node.id}`}
            className="h-8 text-xs"
            maxLength={500}
            value={draft.lighting ?? ''}
            placeholder="e.g. Motivated warm tungsten, overcast daylight"
            onChange={(e) => setDraft((prev) => ({ ...prev, lighting: e.target.value }))}
          />
          <SuggestionChips
            items={LIGHTING_SUGGESTIONS}
            activeValue={draft.lighting}
            onPick={(lighting) => setDraft((prev) => ({ ...prev, lighting }))}
          />
        </div>

        <div className="space-y-1">
          <span className={fieldLabelClass}>Palette</span>
          <PaletteInput
            id={`treatment-palette-${node.id}`}
            value={draft.palette}
            onChange={(palette) => setDraft((prev) => ({ ...prev, palette }))}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor={`treatment-pace-${node.id}`} className={fieldLabelClass}>
            Pace
          </Label>
          <Input
            id={`treatment-pace-${node.id}`}
            className="h-8 text-xs"
            maxLength={500}
            value={draft.pace ?? ''}
            placeholder="e.g. Unhurried, 4–8s shots with 1.5s holds"
            onChange={(e) => setDraft((prev) => ({ ...prev, pace: e.target.value }))}
          />
          <SuggestionChips
            items={PACING_SUGGESTIONS}
            activeValue={draft.pace}
            onPick={(pace) => setDraft((prev) => ({ ...prev, pace }))}
          />
        </div>

        <div className="space-y-2">
          <span className={fieldLabelClass}>Avoid</span>
          <ChipListEditor
            value={avoidList}
            onChange={(next) =>
              setDraft((prev) => ({
                ...prev,
                avoid: next.length ? next : undefined,
              }))
            }
            suggestions={NEGATIVE_GUARD_SUGGESTIONS}
          />
        </div>

        {/* Images */}
        <section className="space-y-3 border-t border-subtle pt-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className={sectionHeadingClass}>Images</h3>
            <span className="text-[11px] text-text-muted">
              {guideCount} of {MAX_GUIDE_IMAGES} guide shots
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={uploadingImages || (node.images?.length ?? 0) >= MAX_TREATMENT_IMAGES}
              onClick={() => imageInputRef.current?.click()}
            >
              <ImagePlus className="size-3.5" />
              Add
            </Button>
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) void uploadImageFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <Select value={generateCount} onValueChange={setGenerateCount}>
              <SelectTrigger aria-label="Image count" className="h-8 w-16 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {['1', '2', '3', '4', '5', '6'].map((count) => (
                  <SelectItem key={count} value={count}>
                    {count}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <AiActionButton
              action={imagesAction}
              label="Generate"
              busyLabel="Generating..."
              busy={isGeneratingImages}
              size="sm"
              className="flex-1"
              onClick={() => void handleGenerateImages()}
            />
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverImages(true);
            }}
            onDragLeave={() => setDragOverImages(false)}
            onDrop={handleImagesDrop}
            className={cn(
              'rounded-lg border border-dashed p-2.5 transition',
              dragOverImages ? 'border-focus bg-card' : 'border-subtle',
            )}
          >
            {images.length === 0 && !isGeneratingImages ? (
              <p className="py-1 text-xs text-text-muted">
                Add or generate images, then choose up to {MAX_GUIDE_IMAGES} to guide the shots.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {isGeneratingImages &&
                  Array.from({ length: Number(generateCount) || 4 }).map((_, idx) => (
                    <div
                      key={`pending-${idx}`}
                      className="flex aspect-video items-center justify-center rounded-md border border-subtle bg-card text-text-muted"
                    >
                      <Loader2 className="size-4 animate-spin" />
                    </div>
                  ))}
                {images.map((image) => {
                  const isGuide = Boolean(image.guideAt);
                  const replacing = replacePrompt?.imageId === image.id;
                  return (
                    <div
                      key={image.id}
                      className={cn(
                        'overflow-hidden rounded-md border bg-card transition',
                        isGuide ? 'border-text-primary' : 'border-subtle',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setPreviewImage(image)}
                        className="block w-full overflow-hidden focus:outline-none"
                        aria-label={image.name ? `View ${image.name}` : 'View treatment image'}
                      >
                        <img
                          src={resolveMediaPreviewSrc(project.id, image.path)}
                          alt={image.name ?? 'Treatment image'}
                          className="aspect-video w-full object-cover"
                        />
                      </button>
                      <div className="flex items-center justify-between gap-1 border-t border-subtle px-2 py-1.5">
                        {replacing ? (
                          <DropdownMenu
                            open
                            onOpenChange={(open) => {
                              if (!open) setReplacePrompt(null);
                            }}
                          >
                            <DropdownMenuTrigger asChild>
                              <button
                                type="button"
                                aria-pressed={isGuide}
                                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-text-muted hover:bg-surface hover:text-text-primary"
                              >
                                <Check className="size-3" />
                                Guides shots
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start">
                              <div className="px-3 py-1.5 text-[11px] font-medium text-text-muted">
                                Replace which image?
                              </div>
                              {replacePrompt.guideIds.map((guideId, idx) => (
                                <DropdownMenuItem
                                  key={guideId}
                                  onSelect={() => void handleSetGuide(image, true, guideId)}
                                >
                                  <img
                                    src={resolveMediaPreviewSrc(project.id, node.images?.find((item) => item.id === guideId)?.path)}
                                    alt=""
                                    className="mr-2 h-6 w-10 rounded object-cover"
                                  />
                                  {guideLabel(guideId, idx)}
                                </DropdownMenuItem>
                              ))}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : (
                          <button
                            type="button"
                            aria-pressed={isGuide}
                            disabled={busyImageId === image.id}
                            onClick={() => void handleSetGuide(image, !isGuide)}
                            className={cn(
                              'inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium transition',
                              isGuide
                                ? 'bg-text-primary text-surface'
                                : 'text-text-muted hover:bg-surface hover:text-text-primary',
                            )}
                          >
                            <Check className="size-3" />
                            Guides shots
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={image.name ? `Delete ${image.name}` : 'Delete image'}
                          disabled={busyImageId === image.id}
                          onClick={() => void handleDeleteImage(image.id)}
                          className="rounded p-1 text-text-muted transition hover:bg-surface hover:text-text-primary"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>

      <Dialog open={Boolean(previewImage)} onOpenChange={(open) => !open && setPreviewImage(null)}>
        <DialogContent className="max-w-3xl">
          <div className="space-y-1">
            <DialogTitle>{previewImage?.name || 'Treatment image'}</DialogTitle>
            {previewImage?.modelId && (
              <DialogDescription className="font-mono text-xs">{previewImage.modelId}</DialogDescription>
            )}
          </div>
          {previewImage && (
            <div className="space-y-3">
              <img
                src={resolveMediaPreviewSrc(project.id, previewImage.path)}
                alt={previewImage.name ?? 'Treatment image full preview'}
                className="aspect-video w-full rounded-md border border-subtle bg-black object-contain"
              />
              {previewImage.prompt && (
                <p className="text-xs text-text-muted">{previewImage.prompt}</p>
              )}
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={previewImage.guideAt ? 'primary' : 'secondary'}
                  aria-pressed={Boolean(previewImage.guideAt)}
                  disabled={busyImageId === previewImage.id}
                  onClick={() => void handleSetGuide(previewImage, !previewImage.guideAt)}
                >
                  <Check className="size-3.5" />
                  Guides shots
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
