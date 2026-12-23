import { useMemo, useRef, useState, type DragEvent, type RefObject } from 'react';
import { Check, ImagePlus, Loader2, Trash2, X } from 'lucide-react';
import {
  MAX_GUIDE_IMAGES,
  MAX_TREATMENT_IMAGES,
  type TreatmentImage,
} from '../../../../server/src/domain/treatment';
import { apiJson, isGuideLimitError } from '../../services/api';
import { toast } from '../../services/toastService.js';
import type { FilmProject, VersionNode } from '../../types';
import { resolveMediaPreviewSrc } from '../../utils/storyboardPreview';
import { AiActionButton } from '../ai/AiActionButton';
import { parseImageModelId, useAiAction } from '../ai/useAiAction';
import { isActiveProjectJob, type ProjectJob } from '../activity/projectJobs';
import { jobForNode } from '../canvas/graph/nodeStatus';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui';
import { cn } from '../ui/cn';
import { AddImageCard } from './AddImageCard';
import { guideName, guideOrder } from './guideOrder';

const sectionHeadingClass = 'text-[11px] font-semibold uppercase tracking-wider text-text-muted';

/** Where each guide is sent, in the order they are chosen. */
const GUIDE_SLOTS = [
  { name: 'Main guide', use: 'Assets, keyframes and video' },
  { name: 'Second guide', use: 'Video only, if there is room' },
] as const;

/** Every card on the page is this wide, filled or empty: two to a row on a phone, fixed beside each other otherwise. */
const PAGE_CARD = 'w-[calc(50%-4px)] shrink-0 [@container_(min-width:620px)]:w-[176px]';

export function TreatmentImageWall({
  node,
  project,
  projectJobs = [],
  onUpdateProject,
  flushDraft,
  projectRef,
  columns,
}: {
  node: VersionNode;
  project: FilmProject;
  projectJobs?: readonly ProjectJob[];
  onUpdateProject: (project: FilmProject) => void;
  flushDraft: () => Promise<boolean>;
  projectRef?: RefObject<FilmProject>;
  columns: 'panel' | 'page';
}) {
  const [uploadingImages, setUploadingImages] = useState(false);
  const [dragOverImages, setDragOverImages] = useState(false);
  const [generateCount, setGenerateCount] = useState('4');
  const [startingImages, setStartingImages] = useState(false);
  const [busyImageId, setBusyImageId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<TreatmentImage | null>(null);
  const [replacePrompt, setReplacePrompt] = useState<{ imageId: string; guideIds: string[] } | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAsGuideRef = useRef(false);

  const ownProjectRef = useRef(project);
  ownProjectRef.current = project;
  const latestRevision = () => (projectRef?.current ?? ownProjectRef.current).revision ?? 0;

  const imagesAction = useAiAction(project, 'treatment.images', onUpdateProject);
  const nodeJob = jobForNode(project, projectJobs, node.id);
  const activeImagesJob =
    nodeJob && nodeJob.kind === 'treatment-images' && isActiveProjectJob(nodeJob) ? nodeJob : undefined;
  const isGeneratingImages = startingImages || Boolean(activeImagesJob);

  const nodeImages = useMemo(() => node.images ?? [], [node.images]);
  const images = useMemo(() => [...nodeImages].reverse(), [nodeImages]);
  const guideCount = useMemo(
    () => nodeImages.filter((image) => image.guideAt).length,
    [nodeImages],
  );

  /** Adds images one after another. With `asGuide`, the first one also becomes a guide. */
  const addImages = async (
    bodies: Array<(revision: number) => { body: BodyInit; headers?: HeadersInit }>,
    asGuide = false,
  ): Promise<boolean> => {
    setUploadingImages(true);
    let first: TreatmentImage | undefined;
    try {
      if (!(await flushDraft())) return false;
      let currentRevision = latestRevision();
      for (const makeBody of bodies) {
        const data = await apiJson<{ image?: TreatmentImage; project?: FilmProject }>(
          `/api/projects/${project.id}/treatment/${node.id}/images`,
          { method: 'POST', errorToast: false, ...makeBody(currentRevision) },
        );
        first ??= data.image;
        if (data.project) {
          currentRevision = data.project.revision ?? currentRevision;
          if (projectRef) projectRef.current = data.project;
          else ownProjectRef.current = data.project;
          onUpdateProject(data.project);
        }
      }
      if (asGuide && first) await handleSetGuide(first, true);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to add image.');
      return false;
    } finally {
      setUploadingImages(false);
    }
  };

  const uploadImageFiles = async (files: FileList | File[], asGuide = false) => {
    const list = Array.from(files).filter((file) => file.type.startsWith('image/'));
    if (list.length === 0) {
      toast.error('Choose an image file.');
      return;
    }
    await addImages(
      list.map((file) => (revision) => {
        const form = new FormData();
        form.append('file', file);
        form.append('revision', String(revision));
        return { body: form };
      }),
      asGuide,
    );
  };

  const addImageFromUrl = (url: string, asGuide: boolean) =>
    addImages(
      [(revision) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, revision }) })],
      asGuide,
    );

  const handleImagesDrop = (event: DragEvent<HTMLElement>) => {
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
            revision: latestRevision(),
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
      if (!(await flushDraft())) return;
      const data = await apiJson<{ success: boolean; project?: FilmProject }>(
        `/api/projects/${project.id}/treatment/${node.id}/images/${image.id}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          errorToast: false,
          body: JSON.stringify({
            guide,
            ...(replaceId ? { replaceId } : {}),
            revision: latestRevision(),
          }),
        },
      );
      if (data.project) {
        if (projectRef) projectRef.current = data.project;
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
      if (!(await flushDraft())) return;
      const data = await apiJson<{ success: boolean; project?: FilmProject }>(
        `/api/projects/${project.id}/treatment/${node.id}/images/${imageId}`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: latestRevision() }),
        },
      );
      if (data.project) {
        if (projectRef) projectRef.current = data.project;
        onUpdateProject(data.project);
      }
      if (previewImage?.id === imageId) setPreviewImage(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete image.');
    } finally {
      setBusyImageId(null);
    }
  };

  const guideLabel = (guideId: string, index: number) => {
    const named = guideName(nodeImages, guideId);
    if (named) return named;
    const found = nodeImages.find((img) => img.id === guideId);
    return found?.name || `Guide ${index + 1}`;
  };

  const renderImage = (image: TreatmentImage) => {
    const isGuide = Boolean(image.guideAt);
    const name = guideName(nodeImages, image.id);
    // A guide slot is already titled, so its button says what it does.
    const label = name ? (columns === 'page' ? 'Remove guide' : name) : 'Use as guide';
    const inSlot = isGuide && columns === 'page';
    const replacing = replacePrompt?.imageId === image.id;
    return (
      <div
        key={image.id}
        className={cn(
          'overflow-hidden rounded-md border bg-card transition',
          columns === 'page' && PAGE_CARD,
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
                  {label}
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
                      src={resolveMediaPreviewSrc(
                        project.id,
                        nodeImages.find((item) => item.id === guideId)?.path,
                      )}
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
              aria-pressed={inSlot ? undefined : isGuide}
              disabled={busyImageId === image.id}
              onClick={() => void handleSetGuide(image, !isGuide)}
              className={cn(
                'inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium transition',
                isGuide && !inSlot
                  ? 'bg-text-primary text-surface'
                  : 'text-text-muted hover:bg-surface hover:text-text-primary',
              )}
            >
              {inSlot ? <X className="size-3" /> : <Check className="size-3" />}
              {label}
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
  };

  const previewGuideName = previewImage ? guideName(nodeImages, previewImage.id) : undefined;

  const controls = (
    <>
      {columns === 'panel' && (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={uploadingImages || nodeImages.length >= MAX_TREATMENT_IMAGES}
          onClick={() => imageInputRef.current?.click()}
        >
          <ImagePlus className="size-3.5" />
          Add
        </Button>
      )}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) void uploadImageFiles(e.target.files, uploadAsGuideRef.current);
          uploadAsGuideRef.current = false;
          e.target.value = '';
        }}
      />
      <Select value={generateCount} onValueChange={setGenerateCount}>
        <SelectTrigger aria-label="Image count" className="h-7 w-14 min-w-0 gap-1 px-2 text-xs">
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
        className={columns === 'panel' ? 'flex-1' : undefined}
        onClick={() => void handleGenerateImages()}
      />
    </>
  );
  const pendingTiles = isGeneratingImages &&
    Array.from({ length: Number(generateCount) || 4 }).map((_, idx) => (
      <div
        key={`pending-${idx}`}
        className={cn(
          'flex aspect-video items-center justify-center rounded-md border border-subtle bg-card text-text-muted',
          columns === 'page' && cn(PAGE_CARD, 'self-start'),
        )}
      >
        <Loader2 className="size-4 animate-spin" />
      </div>
    ));
  const dropTarget = {
    onDragOver: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      setDragOverImages(true);
    },
    onDragLeave: () => setDragOverImages(false),
    onDrop: handleImagesDrop,
  };
  const previewDialog = (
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
                {previewGuideName ?? 'Use as guide'}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );

  if (columns === 'page') {
    const guides = guideOrder(nodeImages);
    const others = images.filter((image) => !image.guideAt);
    const full = nodeImages.length >= MAX_TREATMENT_IMAGES;
    const addCard = (label: string, asGuide: boolean, hint?: string, disabled = false) => (
      <AddImageCard
        label={label}
        hint={hint}
        busy={uploadingImages}
        disabled={disabled || full}
        generateLabel={generateCount === '1' ? 'Generate 1 image' : `Generate ${generateCount} images`}
        canGenerate={imagesAction.ready && !isGeneratingImages}
        onUpload={() => {
          uploadAsGuideRef.current = asGuide;
          imageInputRef.current?.click();
        }}
        onUrl={(url) => addImageFromUrl(url, asGuide)}
        onGenerate={() => void handleGenerateImages()}
        className={PAGE_CARD}
      />
    );
    return (
      <section
        aria-label="Images"
        {...dropTarget}
        className={cn(
          'flex flex-wrap gap-x-4 gap-y-5 rounded-lg border bg-surface p-3 transition',
          dragOverImages ? 'border-focus' : 'border-subtle',
        )}
      >
        <div className="grid w-full grid-cols-[repeat(2,calc(50%-4px))] gap-2 [@container_(min-width:620px)]:w-[360px]">
          {GUIDE_SLOTS.map((slot, index) => (
            <div key={slot.name} role="group" aria-label={slot.name} className="flex min-w-0 flex-col [&>:last-child]:w-full">
              <h3 className="text-xs font-medium leading-4 text-text-primary">{slot.name}</h3>
              <p className="mb-2 truncate text-[11px] leading-4 text-text-muted" title={slot.use}>
                {slot.use}
              </p>
              {guides[index]
                ? renderImage(guides[index])
                : addCard(
                    `Add ${slot.name.toLowerCase()}`,
                    true,
                    index > guides.length ? 'Add the main guide first' : undefined,
                    index > guides.length,
                  )}
            </div>
          ))}
        </div>

        <div className="flex w-full min-w-0 flex-col [@container_(min-width:620px)]:w-auto [@container_(min-width:620px)]:flex-1">
          <div className="mb-2 flex min-h-8 flex-wrap items-center gap-2">
            <h3 className="mr-auto whitespace-nowrap text-xs font-medium text-text-primary">
              Other images{others.length > 0 && ` (${others.length})`}
            </h3>
            {controls}
          </div>
          <div
            tabIndex={0}
            role="group"
            aria-label="Other images"
            className="flex flex-1 gap-2 overflow-x-auto [scrollbar-width:thin]"
          >
            {addCard('Add image', false)}
            {pendingTiles}
            {others.map(renderImage)}
          </div>
        </div>
        {previewDialog}
      </section>
    );
  }

  return (
    <section className="space-y-3 border-t border-subtle pt-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className={sectionHeadingClass}>
          Images
        </h3>
        <span className="text-[11px] text-text-muted">
          {guideCount} of {MAX_GUIDE_IMAGES} guide shots
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {controls}
      </div>

      <div
        {...dropTarget}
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
            {pendingTiles}
            {images.map(renderImage)}
          </div>
        )}
      </div>

      {guideCount > 0 && (
        <p className="text-xs text-text-muted">
          The main guide goes to assets, keyframes and video. The second goes to video only. Video
          models take people, places and props first, then guides if there is room.
        </p>
      )}

      {previewDialog}
    </section>
  );
}
