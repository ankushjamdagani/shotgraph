import type { ComponentProps } from 'react';
import { Button } from '../../../ui/button';
import { BlockingEditor } from '../BlockingEditor';
import type { useShotSet } from './useShotSet';

type Props = Pick<
  ComponentProps<typeof BlockingEditor>,
  'links' | 'selected' | 'point' | 'plannedDuration' | 'changes' | 'count' | 'visibility'
> & {
  stage: ReturnType<typeof useShotSet>;
  pending: boolean;
  setHovered: (index?: number) => void;
  setActor: (index: number) => void;
  isGeneratingLayout: boolean;
  suggest: (set: boolean) => Promise<void>;
};

export function SetAndPeople({
  stage,
  pending,
  links,
  setHovered,
  selected,
  setActor,
  point,
  plannedDuration,
  changes,
  count,
  visibility,
  isGeneratingLayout,
  suggest,
}: Props) {
  return (
    <fieldset className="min-w-0 space-y-3" disabled={pending}>
      <BlockingEditor
        links={links}
        hover={setHovered}
        selected={selected}
        select={setActor}
        point={point}
        blocking={stage.layout ?? { objects: [] }}
        plannedDuration={plannedDuration}
        onChange={stage.change}
        only={stage.only}
        reset={stage.reset}
        mark={stage.mark}
        changes={changes}
        count={count}
        visibility={visibility}
        busy={!!stage.draft}
      />
      {stage.reach > 0 && (
        <p role="note" className="text-xs text-text-secondary">
          This changes {stage.reach} approved{' '}
          {stage.reach === 1
            ? 'shot. It keeps its picture until you approve it again.'
            : 'shots. They keep their pictures until you approve them again.'}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!stage.draft && (
          <>
            <Button size="sm" variant="secondary" onClick={() => void suggest(false)}>
              Suggest from plan
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void suggest(true)}>
              Suggest set
            </Button>
          </>
        )}
        {isGeneratingLayout && <span className="text-xs text-text-muted">Suggesting…</span>}
        {stage.draft && (
          <>
            <Button size="sm" onClick={() => void stage.save()}>
              {stage.reach ? 'Apply to all shots' : stage.draft.suggestion ? 'Accept suggestion' : 'Save'}
            </Button>
            {stage.reach > 0 && (
              <Button size="sm" variant="secondary" onClick={stage.toShot}>
                Only this shot
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={stage.discard}>
              Discard
            </Button>
          </>
        )}
      </div>
    </fieldset>
  );
}
