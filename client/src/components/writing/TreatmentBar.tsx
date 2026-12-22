import React, { useCallback, useMemo, useRef, useState } from 'react';
import { HudDraftContext, type HudDraft } from '../canvas/graph/HudDraftContext';
import { Palette, Plus } from 'lucide-react';
import { describeTreatment } from '../../../../server/src/domain/treatmentPrompt';
import type { FilmProject, VersionNode } from '../../types';
import { apiJson } from '../../services/api';
import { toast } from '../../services/toastService';
import { resolveMediaPreviewSrc } from '../../utils/storyboardPreview';
import { TreatmentFloatingHud } from '../canvas/hud/TreatmentFloatingHud';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog';
import { listStageNodes } from './writingUtils';

interface TreatmentBarProps {
  project: FilmProject;
  storyNode?: VersionNode;
  treatmentNode?: VersionNode;
  onUpdateProject: (updated: FilmProject) => void;
  onEnsureStoryNode?: () => Promise<VersionNode | undefined>;
}

export const TreatmentBar: React.FC<TreatmentBarProps> = ({
  project,
  storyNode,
  treatmentNode,
  onUpdateProject,
  onEnsureStoryNode,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [linking, setLinking] = useState(false);

  const drafts = useRef(new Map<string, HudDraft>());
  const registerDraft = useCallback((key: string, draft: HudDraft | undefined) => {
    if (draft) drafts.current.set(key, draft);
    else drafts.current.delete(key);
  }, []);
  const closing = useRef(false);
  /** Closing right after an edit still saves it; the form stays open if the save fails. */
  const closeDrawer = async () => {
    if (closing.current) return;
    closing.current = true;
    try {
      // save() also waits for a save in progress. Repeat for edits made while waiting.
      do {
        for (const draft of [...drafts.current.values()]) {
          if (!(await draft.save())) return;
        }
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      } while ([...drafts.current.values()].some((draft) => draft.dirty()));
      setDrawerOpen(false);
    } finally {
      closing.current = false;
    }
  };
  const allTreatments = useMemo(() => listStageNodes(project, 'treatment'), [project]);
  const summary = treatmentNode?.treatment ? describeTreatment(treatmentNode.treatment) : '';
  const guideImages = useMemo(
    () => (treatmentNode?.images ?? []).filter((image) => image.guideAt),
    [treatmentNode?.images],
  );

  const handleCreateAndLink = async () => {
    setCreating(true);
    try {
      const targetStory = storyNode ?? (onEnsureStoryNode ? await onEnsureStoryNode() : undefined);
      const created = await apiJson<{ node: VersionNode; project: FilmProject }>(
        `/api/projects/${project.id}/nodes`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ stage: 'treatment', title: 'Treatment' }),
        },
      );
      if (targetStory) {
        const linked = await apiJson<{ project: FilmProject }>(
          `/api/projects/${project.id}/treatment-links`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              revision: created.project.revision ?? 0,
              treatmentId: created.node.id,
              storyId: targetStory.id,
            }),
          },
        );
        onUpdateProject(linked.project);
      } else {
        onUpdateProject(created.project);
      }
      setDrawerOpen(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create Treatment');
    } finally {
      setCreating(false);
    }
  };

  const handleLinkExisting = async (treatmentId: string) => {
    if (!storyNode || !treatmentId) return;
    setLinking(true);
    try {
      const linked = await apiJson<{ project: FilmProject }>(
        `/api/projects/${project.id}/treatment-links`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: project.revision ?? 0,
            treatmentId,
            storyId: storyNode.id,
          }),
        },
      );
      onUpdateProject(linked.project);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to link Treatment');
    } finally {
      setLinking(false);
    }
  };

  return (
    <>
      <div className="rounded-xl border border-subtle bg-card/60 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Palette className="size-4 shrink-0 text-text-muted" aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-text-primary">
                  {treatmentNode ? treatmentNode.variantLabel || treatmentNode.title || 'Treatment' : 'Visual Treatment'}
                </span>
                {allTreatments.length > 1 && storyNode && (
                  <select
                    aria-label="Select treatment"
                    disabled={linking}
                    value={treatmentNode?.id ?? ''}
                    onChange={(e) => void handleLinkExisting(e.target.value)}
                    className="rounded-md border border-subtle bg-surface px-2 py-0.5 text-[11px] text-text-primary focus:outline-none"
                  >
                    {allTreatments.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.variantLabel || tr.title || 'Treatment'}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <p className="truncate text-xs text-text-muted">
                {summary || 'Feel, pace, look preset, light, and guide images for this story.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {guideImages.length > 0 && (
              <div className="flex -space-x-1.5">
                {guideImages.map((image) => {
                  const src = resolveMediaPreviewSrc(project.id, image.path);
                  if (!src) return null;
                  return (
                    <img
                      key={image.id}
                      src={src}
                      alt=""
                      className="size-7 rounded-md border border-surface object-cover"
                    />
                  );
                })}
              </div>
            )}

            {treatmentNode ? (
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-text-primary transition hover:bg-card"
              >
                Edit Treatment
              </button>
            ) : (
              <button
                type="button"
                disabled={creating}
                onClick={() => void handleCreateAndLink()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-text-primary transition hover:bg-card disabled:opacity-50"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{creating ? 'Creating…' : 'Add Treatment'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {treatmentNode && (
        <Dialog open={drawerOpen} onOpenChange={(open) => (open ? setDrawerOpen(true) : void closeDrawer())}>
          <DialogContent className="flex h-[min(85vh,760px)] w-[min(92vw,520px)] max-w-none flex-col overflow-hidden border border-subtle bg-surface p-0 text-text-primary">
            <div className="flex items-center justify-between border-b border-subtle px-4 py-3">
              <DialogTitle className="text-sm font-semibold">
                {treatmentNode.variantLabel || treatmentNode.title || 'Treatment'}
              </DialogTitle>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <HudDraftContext.Provider value={registerDraft}>
                <TreatmentFloatingHud
                  node={treatmentNode}
                  project={project}
                  onUpdateProject={onUpdateProject}
                />
              </HudDraftContext.Provider>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
};
