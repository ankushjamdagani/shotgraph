import type { MutableRefObject } from 'react';
import { Archive, Check, Download, Plus, X } from 'lucide-react';
import type { motionTakeInfo } from '../../../../../../server/src/domain/motionTakeInfo';
import type { TakeRequest } from '../../../../../../server/src/domain/takeRequest';
import { toast } from '../../../../services/toastService';
import { canDelete } from '../../../../services/variants';
import type { FilmProject, VersionNode } from '../../../../types';
import { shortModel } from '../../../ai/modelCost';
import { Button, buttonVariants, IconButton } from '../../../ui/button';
import { debugBundleHref, traceHref } from '../../../ui/generation-feedback';
import { ModelAction } from '../layout/ModelAction';
import { WordsSent } from '../layout/WordsSent';
import { MadeFrom } from './MadeFrom';
import type { ShotVideoNoteInput } from './takeJobs';
import { inSentence } from './takeState';
import { exactWords, requestRows, takeTiles } from './takeWords';
import type { useTakeJobs } from './useTakeJobs';
import type { useChangeTakeDraft, useTakeNotes } from './useTakeWords';

const field = 'mt-2 block w-full resize-none rounded-md border border-control bg-surface p-3 font-normal [field-sizing:content] focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus phone:text-writing';
const secs = (s: number) => `${s.toFixed(1)} s`;

function askedSummary(take: VersionNode, nameOf: (take: VersionNode) => string, allTakes: readonly VersionNode[]): string {
  const asked = take.artifacts.metadata?.asked as { after?: string; note?: string; notes?: ShotVideoNoteInput[] } | undefined;
  const parts: string[] = [];
  if (asked?.after) {
    const parent = allTakes.find((t) => t.id === asked.after);
    if (parent) parts.push(`After ${inSentence(nameOf(parent))}`);
  }
  if (asked?.notes?.length) {
    parts.push(...asked.notes.map((n) => `At ${secs(n.atSec)}: ${n.text}`));
  }
  if (asked?.note) parts.push(asked.note);
  if (parts.length) return parts.join('. ');
  if (take.type === 'source.motion') return 'Code animation';
  return take.prompt ? 'From the frame and the plan' : 'Imported';
}

export function TakePanel({
  project,
  shown,
  name,
  inFilm,
  src,
  code,
  info,
  main,
  allTakes,
  nameOf,
  takeBusy,
  canStart,
  hasChangeWords,
  playheadSec,
  takeNotes,
  changeDraft,
  makes,
  madeWith,
  madeTiles,
  noteFields,
  onDownloadSrc,
  onSeekTo,
  onAddNote,
  onMakeAnother,
  onArchive,
  onAskDelete,
  onOpenCodeTake,
  onSelectNew,
  onPlan,
  onOpenCamera,
  onOpenLook,
}: {
  project: FilmProject;
  shown: VersionNode;
  name: string;
  inFilm: boolean;
  src?: string;
  code: boolean;
  info?: ReturnType<typeof motionTakeInfo>;
  main?: string;
  allTakes: readonly VersionNode[];
  nameOf: (take: VersionNode) => string;
  takeBusy: boolean;
  canStart: boolean;
  hasChangeWords: boolean;
  playheadSec: number;
  takeNotes: ReturnType<typeof useTakeNotes>;
  changeDraft: ReturnType<typeof useChangeTakeDraft>;
  makes: ReturnType<typeof useTakeJobs>;
  madeWith?: TakeRequest;
  madeTiles?: ReturnType<typeof takeTiles>;
  noteFields: MutableRefObject<Record<string, HTMLTextAreaElement | null>>;
  onDownloadSrc: (path?: string) => string | undefined;
  onSeekTo: (sec: number) => void;
  onAddNote: () => void;
  onMakeAnother: () => void;
  onArchive: (archived: boolean) => void;
  onAskDelete: (take: VersionNode) => void;
  onOpenCodeTake: (takeId: string) => void;
  onSelectNew: () => void;
  onPlan: () => void;
  onOpenCamera: () => void;
  onOpenLook: () => void;
}) {
  const traceId = shown.artifacts.metadata?.lastTraceId;
  const madeBy = makes.takeAction.options.find((option) => option.id === `workflow:${shown.artifacts.metadata?.workflowId ?? ''}`);
  const madeSec = Number(shown.artifacts.metadata?.durationSec);

  return (
    <div key={shown.id} className="space-y-4">
      <div>
        <div className="flex items-center gap-2">
          <h2 className="text-heading font-semibold">{name}</h2>
          {inFilm && (
            <span className="inline-flex items-center gap-1 rounded bg-card px-2 py-0.5 text-xs font-medium text-text-primary">
              <Check aria-hidden className="size-3" />In the film
            </span>
          )}
          <div className="ml-auto flex items-center gap-1">
            {src && (
              <a download href={src} aria-label="Download" title="Download" className={buttonVariants({ size: 'icon-sm', variant: 'quiet' }) + ' phone:size-11'}>
                <Download />
              </a>
            )}
            {!shown.videoTakeArchived && (
              <IconButton size="icon-sm" variant="quiet" label="Archive" className="phone:size-11" disabled={takeBusy} onClick={() => onArchive(true)}>
                <Archive />
              </IconButton>
            )}
          </div>
        </div>
        <p className="mt-1 text-xs text-text-secondary">{askedSummary(shown, nameOf, allTakes)}</p>
      </div>

      {shown.videoTakeArchived ? (
        <section className="space-y-3 border-t border-subtle pt-4">
          <p className="text-text-secondary">This take is archived.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" disabled={takeBusy} onClick={() => onArchive(false)}>Restore</Button>
            {canDelete(shown, allTakes.length) && (
              <Button size="sm" variant="quiet" disabled={takeBusy} onClick={() => onAskDelete(shown)}>Delete for good</Button>
            )}
          </div>
        </section>
      ) : code && info ? (
        <section aria-label="Code animation" className="space-y-3 border-t border-subtle pt-4">
          <h3 className="font-semibold">Code animation</h3>
          <p className="text-text-secondary">Drawn by code, not by a model. {info.dimensionsLabel}{info.durationSec ? `, ${info.durationSec} seconds` : ''}.</p>
          {main !== 'open-code' && <Button variant="secondary" className="w-full" onClick={() => onOpenCodeTake(shown.id)}>Open the code animation</Button>}
          <Button variant="secondary" className="w-full" onClick={onSelectNew}>Make a take with a model instead</Button>
        </section>
      ) : (
        <section className="space-y-3 border-t border-subtle pt-4">
          <h3 className="font-semibold">What should be different?</h3>
          {takeNotes.notes.length > 0 && (
            <ol className="space-y-2">
              {takeNotes.notes.map((n) => (
                <li key={n.id} className="flex items-start gap-2">
                  <button
                    type="button"
                    title="Go there"
                    onClick={() => onSeekTo(n.atSec)}
                    className="mt-1.5 shrink-0 rounded bg-card px-2 py-1 text-xs font-medium tabular-nums text-text-secondary hover:text-text-primary phone:min-h-11 phone:mt-0"
                  >
                    {secs(n.atSec)}
                  </button>
                  <textarea
                    rows={1}
                    ref={(el) => { noteFields.current[n.id] = el; }}
                    aria-label={`Note at ${secs(n.atSec)}`}
                    maxLength={300}
                    value={n.text}
                    placeholder="What should change here?"
                    onChange={(e) => takeNotes.updateNote(n.id, e.target.value)}
                    className="min-w-0 flex-1 resize-none rounded-md border border-control bg-surface p-2 [field-sizing:content] focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus phone:min-h-11 phone:text-writing"
                  />
                  <IconButton label={`Remove note at ${secs(n.atSec)}`} variant="quiet" className="phone:size-11" onClick={() => takeNotes.removeNote(n.id)}>
                    <X />
                  </IconButton>
                </li>
              ))}
            </ol>
          )}
          <button
            type="button"
            disabled={takeNotes.notes.length >= 8}
            onClick={onAddNote}
            className="flex items-center gap-2 text-xs text-text-secondary hover:text-text-primary disabled:opacity-40 phone:min-h-11"
          >
            <Plus className="size-3.5" />
            <span>Note at <strong className="tabular-nums text-text-primary">{secs(playheadSec)}</strong></span>
            <kbd className="rounded border border-control px-1 text-xs">N</kbd>
          </button>
          {takeNotes.error && (
            <p role="alert" className="text-xs text-danger">
              {takeNotes.error} <button type="button" className="underline" onClick={takeNotes.retry}>Retry</button>
            </p>
          )}
          <label className="block">
            For the whole take
            <textarea
              rows={2}
              maxLength={1000}
              placeholder="She hesitates longer"
              value={changeDraft.text}
              onChange={(e) => changeDraft.setText(e.target.value)}
              className={field}
            />
          </label>
          <p className="text-xs text-text-secondary">A take cannot be changed. This makes a new one from the frame, so other things will differ too.</p>
          <ModelAction
            action={makes.takeAction}
            label="Make another take"
            disabled={!canStart || !hasChangeWords}
            onClick={onMakeAnother}
          />
        </section>
      )}

      <section className="space-y-3 border-t border-subtle pt-4">
        <h3 className="font-semibold">How it was made</h3>
        {madeTiles && <MadeFrom tiles={madeTiles} srcOf={onDownloadSrc} bare />}
        <p className="text-xs text-text-secondary">
          {madeBy ? shortModel(madeBy.label) : madeWith?.model ?? shown.modelEngine}
          {Number.isFinite(madeSec) && madeSec > 0 ? `, ${madeSec.toFixed(1)} s` : ''}
        </p>
        {madeWith?.seed !== undefined && (
          <p className="text-xs text-text-secondary">
            Seed {madeWith.seed}{' '}
            <button
              type="button"
              className="underline underline-offset-2 hover:text-text-primary phone:py-2"
              onClick={() => {
                makes.setSeed(madeWith.seed);
                onSelectNew();
                if (makes.workflow && !makes.workflow.seed) {
                  toast.show(`${makes.workflow.name} takes no seed.`);
                }
              }}
            >
              Use it again
            </button>
          </p>
        )}
        {madeWith ? (
          <WordsSent
            rows={requestRows(madeWith)}
            copy={exactWords(madeWith)}
            open={(from) => (from === 'Plan' ? onPlan() : from === 'Camera' ? onOpenCamera() : onOpenLook())}
          />
        ) : shown.prompt ? (
          <WordsSent rows={[{ name: 'Words', text: shown.prompt }]} copy={shown.prompt} />
        ) : null}
        <div className="flex flex-wrap gap-3 text-xs text-text-secondary phone:[&_a]:py-4">
          <a download href={debugBundleHref(project.id, { kind: 'take', id: shown.id })}>Report for support</a>
          {typeof traceId === 'string' && <a href={traceHref(traceId, project.id)} target="_blank" rel="noreferrer">Technical details</a>}
        </div>
      </section>
    </div>
  );
}
