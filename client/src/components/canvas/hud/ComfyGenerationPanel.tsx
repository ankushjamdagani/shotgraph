import { createPortal } from 'react-dom';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../ui/dialog';
import type { FilmProject, VersionNode } from '../../../types';
import { AiActionButton } from '../../ai/AiActionButton';
import { Button } from '../../ui/button';
import { Input, Textarea } from '../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
import { useTakeGeneration } from './shot/useTakeGeneration';

const statuses: Record<string, string> = {
  cancelled: 'Generation cancelled',
  preparing: 'Preparing the workflow and reference',
  submitting: 'Submitting to ComfyUI',
  waiting: 'Waiting for ComfyUI to finish',
  complete: 'Generated file saved',
  failed: 'Generation failed',
};

export function ComfyGenerationPanel({
  node,
  project,
  onUpdateProject,
  expanded,
  blocked,
  embedded,
  actionTarget,
}: {
  node: VersionNode;
  project: FilmProject;
  onUpdateProject: (project: FilmProject) => void;
  expanded?: boolean;
  blocked?: boolean;
  embedded?: boolean;
  actionTarget?: HTMLElement | null;
}) {
  const {
    kind,
    takeAction,
    workflows,
    workflow,
    jobId,
    job,
    elapsed,
    error,
    submitting,
    saving,
    busy: hookBusy,
    seed,
    setSeed,
    reference,
    setReference,
    keyframeReference,
    references,
    prompt,
    setPromptOverride,
    review,
    setReview,
    reviewGeneration,
    start,
    attach,
    cancelJob,
    showCachedJob,
  } = useTakeGeneration({ project, node, onUpdateProject });

  const busy = blocked || hookBusy;

  const trigger = (
    <div className="flex flex-wrap gap-2">
      <AiActionButton
        action={takeAction}
        label={actionTarget ? 'Generate video' : 'Review generation inputs'}
        busy={submitting}
        disabled={
          busy ||
          job?.status === 'submitting' ||
          (kind === 'image' && !prompt.trim()) ||
          Boolean(workflow?.reference && !reference)
        }
        onClick={() => void reviewGeneration()}
      />
    </div>
  );
  const progress = (
    <>
      {(submitting || saving || job) && (
        <p role="status" className="text-xs text-text-muted">
          {submitting
            ? 'Preparing and submitting the request…'
            : saving
              ? 'Attaching the variant…'
              : job?.phase === 'queued' && job.status === 'waiting'
                ? 'Queued in ComfyUI'
                : job?.phase === 'running' && job.status === 'waiting'
                  ? 'Generating in ComfyUI'
                  : statuses[job?.status ?? '']}
          {job?.status === 'waiting' && <span aria-hidden="true"> · {elapsed}s elapsed</span>}
        </p>
      )}
      {job?.status === 'complete' && (
        <Button disabled={saving} onClick={() => void attach()}>
          Save take to Shot
        </Button>
      )}
    </>
  );
  const content = (
    <>
      <details open={!embedded || undefined} className="space-y-2">
        <summary className="cursor-pointer text-xs text-text-secondary">Generation settings</summary>
        {!workflows.length && <p className="text-xs text-text-muted">Import a workflow in Settings → AI Providers.</p>}
        {kind === 'image' && (
          <Textarea
            aria-label="Generation prompt"
            value={prompt}
            disabled={busy}
            onChange={(event) => setPromptOverride(event.target.value)}
          />
        )}
        {workflow?.reference && (
          <Select value={reference} disabled={busy} onValueChange={setReference}>
            <SelectTrigger aria-label="Reference image" className="w-full">
              <SelectValue placeholder="Choose a project image" />
            </SelectTrigger>
            <SelectContent>
              {keyframeReference && <SelectItem value={keyframeReference}>Keyframe</SelectItem>}
              {references
                .filter((item) => item.url !== keyframeReference)
                .map((item) => (
                  <SelectItem key={item.id} value={item.url}>
                    {item.label}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        )}
        {workflow?.seed && (
          <label className="block text-xs">
            Seed
            <Input
              type="number"
              min="0"
              step="1"
              value={seed}
              disabled={busy}
              onChange={(event) => setSeed(Number(event.target.value))}
            />
          </label>
        )}
      </details>
      {actionTarget
        ? createPortal(
            job?.status === 'waiting' ? (
              <Button size="sm" disabled={job.cancellationRequested} onClick={() => void cancelJob()}>
                {job.cancellationRequested ? 'Cancelling…' : 'Cancel generation'}
              </Button>
            ) : job?.status === 'complete' || saving || submitting ? null : (
              trigger
            ),
            actionTarget,
          )
        : actionTarget === undefined
          ? trigger
          : null}
      {workflow?.bindings && workflow.bindings.length > 0 && (
        <p className="text-[11px] text-text-muted">Workflow bindings: {workflow.bindings.join(', ')}</p>
      )}
      <Dialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open && !submitting) setReview(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>Review generation</DialogTitle>
          <DialogDescription>{review?.workflowName} · ComfyUI. An estimated cost is unavailable.</DialogDescription>
          <p className="max-h-40 overflow-y-auto whitespace-pre-wrap text-sm">{review?.prompt}</p>
          {review?.appliedParameters && Object.keys(review.appliedParameters).length > 0 && (
            <p className="text-xs text-text-muted">
              Applied settings ·{' '}
              {Object.entries(review.appliedParameters)
                .map(
                  ([key, value]) =>
                    `${{ width: 'Width', height: 'Height', fps: 'FPS', frames: 'Frames', durationSec: 'Duration (s)' }[key] ?? key} ${value}`,
                )
                .join(' · ')}
            </p>
          )}
          {kind === 'video' && (
            <p className="text-xs text-text-muted">
              Action, camera direction and selected screenplay beats are passed as prompt text.
            </p>
          )}
          {review?.unsupportedSettings && review.unsupportedSettings.length > 0 && (
            <div className="rounded border border-subtle bg-card p-2 text-xs text-text-muted">
              {review.unsupportedSettings.map((item, idx) => (
                <div key={idx}>• {item}</div>
              ))}
            </div>
          )}
          {review?.reference && <p className="break-all text-xs text-text-muted">Reference: {review.reference}</p>}
          {review?.seed !== undefined && <p className="text-xs text-text-muted">Seed: {review.seed}</p>}
          {error && (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {review?.cachedJob ? (
              <>
                <Button disabled={submitting} onClick={() => showCachedJob(review.cachedJob!)}>
                  Use existing result
                </Button>
                <Button variant="secondary" disabled={submitting} onClick={() => void start(true)}>
                  Generate new variant
                </Button>
              </>
            ) : (
              <Button loading={submitting} onClick={() => void start(false)}>
                Start generation
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
      {actionTarget ? createPortal(progress, actionTarget) : progress}
      {(error || job?.error) && (
        <p role="alert" className="text-xs text-danger">
          {error || job?.error}
        </p>
      )}
    </>
  );
  if (embedded)
    return expanded || jobId ? (
      <section aria-label="Generation settings" className="space-y-3 border-t border-subtle pt-3">
        {content}
      </section>
    ) : null;
  return (
    <details
      className="space-y-3 border-t border-subtle p-4 text-text-primary"
      open={expanded || Boolean(jobId) || undefined}
    >
      <summary className="cursor-pointer text-sm font-medium">Generate {kind} with ComfyUI</summary>
      {content}
    </details>
  );
}
