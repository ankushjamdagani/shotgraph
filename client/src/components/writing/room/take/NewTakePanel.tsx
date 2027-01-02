import { useRef } from 'react';
import type { TakeRequest } from '../../../../../../server/src/domain/takeRequest';
import { Button } from '../../../ui/button';
import { WordsSent } from '../layout/WordsSent';
import { MadeFrom } from './MadeFrom';
import { exactWords, requestRows, type takeTiles } from './takeWords';
import type { useTakeJobs } from './useTakeJobs';
import type { LastingWords } from './useTakeWords';

const field = 'mt-2 block w-full resize-none rounded-md border border-control bg-surface p-3 font-normal [field-sizing:content] focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus phone:text-writing';

export function NewTakePanel({
  hasTakes,
  noModel,
  newTakeWords,
  keep,
  leaveOut,
  makingHere,
  takeBusy,
  shotDurationSec,
  many,
  tiles,
  request,
  requestFailed,
  lasting,
  makes,
  onChangeWords,
  onToggleKeep,
  onChangeLeaveOut,
  onChangeMany,
  onMediaDrop,
  onSelectTake,
  onOpenFrame,
  onOpenLook,
  onOpenCamera,
  onPlan,
  onCreateCodeTake,
  onImportTake,
  media,
}: {
  hasTakes: boolean;
  noModel: boolean;
  newTakeWords: string;
  keep: boolean;
  leaveOut: string;
  makingHere: boolean;
  takeBusy: boolean;
  shotDurationSec?: number;
  many: number;
  tiles?: ReturnType<typeof takeTiles>;
  request?: TakeRequest;
  requestFailed?: string;
  lasting: LastingWords;
  makes: ReturnType<typeof useTakeJobs>;
  onChangeWords: (text: string) => void;
  onToggleKeep: (checked: boolean) => void;
  onChangeLeaveOut: (text: string) => void;
  onChangeMany: (n: number) => void;
  onMediaDrop?: (nodeId: string, file: File) => void;
  onSelectTake: (id: string) => void;
  onOpenFrame: () => void;
  onOpenLook: () => void;
  onOpenCamera: () => void;
  onPlan: () => void;
  onCreateCodeTake: () => Promise<string | undefined>;
  onImportTake: () => Promise<string | undefined>;
  media: (path?: string) => string | undefined;
}) {
  const file = useRef<HTMLInputElement>(null);

  return (
    <div className="space-y-4">
      <h2 className="text-heading font-semibold">{hasTakes ? 'New take' : 'The first take'}</h2>
      {noModel ? (
        <div className="space-y-2 rounded-lg border border-subtle bg-card p-3 text-xs">
          <p className="text-text-secondary">No video model is connected, so no take can be made.</p>
          <Button size="sm" variant="secondary" onClick={onOpenLook}>Open settings</Button>
        </div>
      ) : (
        <>
          <label className="block">
            {hasTakes ? 'What should be different?' : 'Anything special?'}
            <textarea
              rows={2}
              maxLength={1000}
              placeholder={hasTakes ? 'Optional. She hesitates longer' : 'Optional. The light flickers once'}
              value={newTakeWords}
              onChange={(e) => onChangeWords(e.target.value)}
              className={field}
            />
          </label>
          {(Boolean(newTakeWords.trim()) || keep) && (
            <label className="flex min-h-9 items-center gap-2 text-xs phone:min-h-11">
              <input
                type="checkbox"
                checked={keep}
                onChange={(e) => onToggleKeep(e.target.checked)}
                className="size-4 accent-[var(--text-primary)]"
              />
              Keep these words for later takes
            </label>
          )}
          {lasting.error && (
            <p role="alert" className="text-xs text-danger">
              {lasting.error} <button type="button" className="underline" onClick={() => void lasting.retry()}>Retry</button>
            </p>
          )}
          <label className="block">
            Leave out
            <textarea
              rows={1}
              maxLength={500}
              placeholder="Optional"
              value={leaveOut}
              onChange={(e) => onChangeLeaveOut(e.target.value)}
              className={field}
            />
          </label>
        </>
      )}

      <MadeFrom
        tiles={tiles}
        cannot={request?.cannot}
        failed={requestFailed}
        srcOf={media}
        onChooseFrame={onOpenFrame}
        picture={makes.workflow?.reference ? {
          value: makes.reference,
          frame: makes.keyframeReference,
          others: makes.references.filter(({ url }) => url !== makes.keyframeReference),
          disabled: makingHere,
          onChange: makes.setReference,
        } : undefined}
      />

      {lasting.sounds.length > 0 && (
        <fieldset className="space-y-2 border-t border-subtle pt-4">
          <legend className="float-left mb-2 w-full font-semibold [&+*]:clear-both">{lasting.sounds.every(({ kind }) => kind === 'dialogue') ? 'Spoken in it' : 'Heard in it'}</legend>
          {lasting.sounds.map(({ id, text, detail, on }) => (
            <label key={id} className="flex items-start gap-2.5 text-xs phone:min-h-11 phone:items-center">
              <input
                type="checkbox"
                checked={on}
                onChange={(e) => lasting.toggle(id, e.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-[var(--text-primary)] phone:mt-0"
              />
              <span className="min-w-0">
                {text}
                {detail && <span className="text-text-secondary"> ({detail})</span>}
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {!noModel && (
        <section className="space-y-3 border-t border-subtle pt-4">
          {shotDurationSec !== undefined && (
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="text-text-secondary">Length</span>
              <span className="text-right">
                {shotDurationSec.toFixed(1)} s
                {makes.unsentInputs.length > 0 && <span className="block text-text-secondary">{makes.unsentInputs[0]}</span>}
              </span>
            </div>
          )}
          <div role="radiogroup" aria-label="How many" className="flex items-center gap-1">
            <span className="mr-auto">How many</span>
            {[1, 2, 4].map((n) => (
              <label key={n} className="relative grid h-9 w-11 cursor-pointer place-items-center rounded-md bg-card has-[:checked]:bg-text-primary has-[:checked]:text-app has-[:focus-visible]:ring-2 phone:h-11">
                <input type="radio" name="take-count" className="absolute inset-0 size-full cursor-pointer opacity-0" checked={many === n} onChange={() => onChangeMany(n)} />
                {n}
              </label>
            ))}
          </div>
          {makes.seed !== undefined && makes.workflow?.seed && (
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-secondary">Seed {makes.seed}</span>
              <button type="button" className="underline underline-offset-2 hover:text-text-primary phone:py-2" onClick={() => makes.setSeed(undefined)}>Clear</button>
            </div>
          )}
        </section>
      )}

      {request && (
        <WordsSent
          rows={requestRows(request)}
          copy={exactWords(request)}
          open={(from) => (from === 'Plan' ? onPlan() : from === 'Camera' ? onOpenCamera() : onOpenLook())}
        />
      )}

      <div className="flex flex-wrap gap-4 border-t border-subtle pt-3 text-xs text-text-secondary">
        <button type="button" className="underline underline-offset-2 hover:text-text-primary disabled:opacity-40 phone:min-h-11" disabled={takeBusy || makingHere} onClick={() => file.current?.click()}>
          Import a take
        </button>
        <button type="button" className="underline underline-offset-2 hover:text-text-primary disabled:opacity-40 phone:min-h-11" disabled={takeBusy || makingHere} onClick={() => void onCreateCodeTake().then((id) => { if (id) onSelectTake(id); })}>
          Code animation
        </button>
        <input
          hidden
          ref={file}
          type="file"
          aria-label="Import a take"
          accept="video/*,image/*"
          onChange={(event) => {
            const chosen = event.target.files?.[0];
            if (chosen) void onImportTake().then((id) => {
              if (!id) return;
              onMediaDrop?.(id, chosen);
              onSelectTake(id);
            });
            event.target.value = '';
          }}
        />
      </div>
    </div>
  );
}
