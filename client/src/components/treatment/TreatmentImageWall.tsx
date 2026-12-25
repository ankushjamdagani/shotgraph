import { useEffect, useRef, useState, type DragEvent, type ReactNode, type RefObject } from 'react';
import { ArrowLeft, ArrowRight, Info, Loader2, Trash2 } from 'lucide-react';
import {
  MAX_STYLE_REFERENCES,
  MAX_TREATMENT_IMAGES,
  type TreatmentImage,
} from '../../../../server/src/domain/treatment';
import { apiJson, projectRevision } from '../../services/api';
import { toast } from '../../services/toastService.js';
import type { FilmProject, VersionNode } from '../../types';
import { resolveMediaPreviewSrc } from '../../utils/storyboardPreview';
import { parseImageModelId, useAiAction } from '../ai/useAiAction';
import { isActiveProjectJob, type ProjectJob } from '../activity/projectJobs';
import { jobForNode } from '../canvas/graph/nodeStatus';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Tooltip,
} from '../ui';
import { cn } from '../ui/cn';
import { AddImageCard } from './AddImageCard';
import { referenceUse } from './referenceUse';

const sectionHeadingClass = 'text-xs font-semibold uppercase tracking-wider text-text-muted';

/** Marks a drag as one of these images rather than a file. */
const IMAGE_DRAG = 'application/x-treatment-image';

const REFERENCE_NOTE = `Order sets priority. Up to ${MAX_STYLE_REFERENCES} go to assets, keyframes and video, after cast, places and props.`;

/** On the page, images sit in a row under the look's fields: two to a row on a phone, all one width otherwise. */
const PAGE_CARD = 'w-[calc(50%-4px)] shrink-0 [@container_(min-width:620px)]:w-[136px]';

export function TreatmentImageWall({
  node,
  project,
  projectJobs = [],
  onUpdateProject,
  flushDraft,
  projectRef,
  page,
}: {
  node: VersionNode;
  project: FilmProject;
  projectJobs?: readonly ProjectJob[];
  onUpdateProject: (project: FilmProject) => void;
  flushDraft: () => Promise<boolean>;
  projectRef?: RefObject<FilmProject>;
  /** Lays the parts out on the page: a field for the look's list, and the images under it. A panel stacks them. */
  page?: (parts: {
    field: ReactNode;
    row: ReactNode;
    addFile: (file: File) => Promise<boolean>;
    moveToFirst: (imageId: string) => Promise<void>;
    busy: boolean;
  }) => ReactNode;
}) {
  const [uploadingImages, setUploadingImages] = useState(false);
  const [dragOverImages, setDragOverImages] = useState(false);
  const [generateCount, setGenerateCount] = useState(0);
  const [startingImages, setStartingImages] = useState(false);
  const [busyImageId, setBusyImageId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<TreatmentImage | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const wallRef = useRef<HTMLElement | null>(null);

  const ownProjectRef = useRef(project);
  ownProjectRef.current = project;
  // A save that just finished may not have reached the page yet.
  const latestRevision = () => Math.max(projectRevision(project.id), (projectRef?.current ?? ownProjectRef.current).revision ?? 0);

  const imagesAction = useAiAction(project, 'treatment.images', onUpdateProject);
  const nodeJob = jobForNode(project, projectJobs, node.id);
  const activeImagesJob =
    nodeJob && nodeJob.kind === 'treatment-images' && isActiveProjectJob(nodeJob) ? nodeJob : undefined;
  const isGeneratingImages = startingImages || Boolean(activeImagesJob);

  const images = node.images ?? [];

  /** Adds images one after another, at the end of the list. */
  const addImages = async (
    bodies: Array<(revision: number) => { body: BodyInit; headers?: HeadersInit }>,
  ): Promise<boolean> => {
    setUploadingImages(true);
    try {
      if (!(await flushDraft())) return false;
      for (const makeBody of bodies) {
        const data = await apiJson<{ project?: FilmProject }>(
          `/api/projects/${project.id}/treatment/${node.id}/images`,
          { method: 'POST', errorToast: false, ...makeBody(latestRevision()) },
        );
        if (data.project) {
          if (projectRef) projectRef.current = data.project;
          else ownProjectRef.current = data.project;
          onUpdateProject(data.project);
        }
      }
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to add image.');
      return false;
    } finally {
      setUploadingImages(false);
    }
  };

  const uploadImageFiles = async (files: FileList | File[]) => {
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
    );
  };

  const addFile = (file: File) =>
    addImages([
      (revision) => {
        const form = new FormData();
        form.append('file', file);
        form.append('revision', String(revision));
        return { body: form };
      },
    ]);

  const addImageFromUrl = (url: string) =>
    addImages(
      [(revision) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, revision }) })],
    );

  const handleImagesDrop = (event: DragEvent<HTMLElement>) => {
    setDragOverImages(false);
    // The Add image box takes its own drops, and passes them on to here.
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (event.dataTransfer.files?.length) {
      void uploadImageFiles(event.dataTransfer.files);
    }
  };

  const handleGenerateImages = async (count: number) => {
    if (!imagesAction.ready) return;
    setGenerateCount(count);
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
            count,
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

  /** Moves an image to another place; the earliest are the first to be sent. */
  const refocusOn = useRef<{ imageId: string; move: 'earlier' | 'later' } | undefined>(undefined);
  const moveImage = async (imageId: string, position: number, refocus?: 'earlier' | 'later') => {
    if (images.findIndex((image) => image.id === imageId) === position) return;
    refocusOn.current = refocus && { imageId, move: refocus };
    setBusyImageId(imageId);
    try {
      if (!(await flushDraft())) return;
      const data = await apiJson<{ project?: FilmProject }>(
        `/api/projects/${project.id}/treatment/${node.id}/images/${imageId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          errorToast: false,
          body: JSON.stringify({ position, revision: latestRevision() }),
        },
      );
      if (data.project) {
        if (projectRef) projectRef.current = data.project;
        onUpdateProject(data.project);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to move image.');
    } finally {
      setBusyImageId(null);
    }
  };
  // The button was disabled while saving, so the keyboard would otherwise lose its place.
  useEffect(() => {
    const target = refocusOn.current;
    if (!target || busyImageId) return;
    refocusOn.current = undefined;
    const card = wallRef.current?.querySelector(`[data-image-id="${target.imageId}"]`);
    const moved = card?.querySelector<HTMLButtonElement>(`[data-move="${target.move}"]`);
    (moved?.disabled ? card?.querySelector<HTMLButtonElement>('[data-move]:not(:disabled)') : moved)?.focus();
  }, [busyImageId, images]);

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

  const renderImage = (image: TreatmentImage, index: number) => {
    const name = image.name || `image ${index + 1}`;
    const use = referenceUse(index);
    const sent = index < MAX_STYLE_REFERENCES;
    const busy = busyImageId !== null;
    const iconButton =
      'rounded p-1.5 text-white/80 transition hover:text-white focus-visible:outline-offset-[-2px] disabled:pointer-events-none disabled:opacity-30';
    return (
      <div
        key={image.id}
        role="group"
        aria-label={`Reference image ${index + 1}`}
        data-image-id={image.id}
        draggable={!busy}
        onDragStart={(event) => {
          event.dataTransfer.setData(IMAGE_DRAG, image.id);
          event.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes(IMAGE_DRAG)) return;
          event.preventDefault();
          setDropIndex(index);
        }}
        onDragLeave={() => setDropIndex(null)}
        onDragEnd={() => setDropIndex(null)}
        onDrop={(event) => {
          const id = event.dataTransfer.getData(IMAGE_DRAG);
          if (!id) return;
          event.preventDefault();
          event.stopPropagation();
          setDropIndex(null);
          void moveImage(id, index);
        }}
        className={cn(
          'group/image relative overflow-hidden rounded-md border bg-card transition',
          page && PAGE_CARD,
          dropIndex === index ? 'border-focus' : 'border-subtle',
        )}
      >
        <button
          type="button"
          onClick={() => setPreviewImage(image)}
          className="block w-full overflow-hidden focus:outline-none focus-visible:opacity-80"
          aria-label={`View ${name}`}
        >
          <img
            src={resolveMediaPreviewSrc(project.id, image.path)}
            alt={image.name ?? 'Look image'}
            draggable={false}
            className={cn('aspect-video w-full object-cover', !sent && 'opacity-40')}
          />
        </button>
        <span
          title={use.detail}
          className="absolute left-1 top-1 rounded bg-black/75 px-1.5 text-xs font-medium leading-[18px] text-white"
        >
          {index + 1}
          {!sent && ` · ${use.label}`}
        </span>
        {/* Shown on hover or focus; always shown where there is no hover. */}
        <div className="absolute bottom-1 right-1 flex rounded bg-black/75 opacity-0 transition focus-within:opacity-100 group-hover/image:opacity-100 [@media(hover:none)]:opacity-100">
          <button
            type="button"
            data-move="earlier"
            aria-label={`Move ${name} earlier`}
            disabled={busy || index === 0}
            onClick={() => void moveImage(image.id, index - 1, 'earlier')}
            className={iconButton}
          >
            <ArrowLeft className="size-3" />
          </button>
          <button
            type="button"
            data-move="later"
            aria-label={`Move ${name} later`}
            disabled={busy || index === images.length - 1}
            onClick={() => void moveImage(image.id, index + 1, 'later')}
            className={iconButton}
          >
            <ArrowRight className="size-3" />
          </button>
          <button
            type="button"
            aria-label={`Delete ${name}`}
            disabled={busy}
            onClick={() => void handleDeleteImage(image.id)}
            className={iconButton}
          >
            <Trash2 className="size-3" />
          </button>
        </div>
      </div>
    );
  };

  const addCard = (
    <AddImageCard
      busy={uploadingImages}
      generating={isGeneratingImages}
      room={MAX_TREATMENT_IMAGES - images.length}
      action={imagesAction}
      onUpload={() => imageInputRef.current?.click()}
      onFiles={(files) => void uploadImageFiles(files)}
      onUrl={addImageFromUrl}
      onGenerate={(count) => void handleGenerateImages(count)}
      small={Boolean(page)}
    />
  );
  const fileInput = (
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
  );
  const pendingTiles = isGeneratingImages &&
    Array.from({ length: generateCount || 1 }).map((_, idx) => (
      <div
        key={`pending-${idx}`}
        className={cn(
          'flex aspect-video items-center justify-center rounded-md border border-subtle bg-card text-text-muted',
          page && cn(PAGE_CARD, 'self-start'),
        )}
      >
        <Loader2 className="size-4 animate-spin" />
      </div>
    ));
  const dropTarget = {
    onDragOver: (e: DragEvent<HTMLElement>) => {
      if (!e.dataTransfer.types.includes('Files')) return;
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
          <DialogTitle>{previewImage?.name || 'Look image'}</DialogTitle>
          {previewImage?.modelId && (
            <DialogDescription className="font-mono text-xs">{previewImage.modelId}</DialogDescription>
          )}
        </div>
        {previewImage && (
          <div className="space-y-3">
            <img
              src={resolveMediaPreviewSrc(project.id, previewImage.path)}
              alt={previewImage.name ?? 'Look image full preview'}
              className="aspect-video w-full rounded-md border border-subtle bg-black object-contain"
            />
            {previewImage.prompt && (
              <p className="text-xs text-text-muted">{previewImage.prompt}</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );

  const list = (
    <div
      role="group"
      aria-label="Reference images in order"
      className={page ? 'flex flex-wrap gap-2' : 'grid grid-cols-2 gap-2'}
    >
      {images.map(renderImage)}
      {pendingTiles}
      {!page && addCard}
    </div>
  );

  if (page) {
    const field = (
      <div className="flex min-w-0 items-center justify-between gap-1">
        <span className="flex items-center whitespace-nowrap text-sm font-medium">
          {images.length ? `${Math.min(MAX_STYLE_REFERENCES, images.length)} of ${images.length} sent` : 'None yet'}
          <Tooltip label={REFERENCE_NOTE}>
            <button
              type="button"
              aria-label="How reference images are used"
              className="grid size-6 shrink-0 place-items-center rounded text-text-muted transition hover:text-text-primary"
            >
              <Info aria-hidden="true" className="size-3.5" />
            </button>
          </Tooltip>
        </span>
        {addCard}
      </div>
    );
    return (
      <section
        ref={wallRef}
        {...dropTarget}
        className={cn('rounded-lg', dragOverImages && 'outline outline-2 outline-focus')}
      >
        {page({
          field,
          row: (images.length > 0 || isGeneratingImages) && <div className="pt-3">{list}</div>,
          addFile,
          moveToFirst: (imageId) => moveImage(imageId, 0),
          busy: uploadingImages || busyImageId !== null,
        })}
        {fileInput}
        {previewDialog}
      </section>
    );
  }

  return (
    <section
      ref={wallRef}
      {...dropTarget}
      className={cn('space-y-3 border-t border-subtle pt-4 transition', dragOverImages && 'bg-hover')}
    >
      <h3 className={sectionHeadingClass}>Reference images</h3>
      {list}
      <p className="text-xs text-text-muted">{REFERENCE_NOTE}</p>
      {fileInput}
      {previewDialog}
    </section>
  );
}
