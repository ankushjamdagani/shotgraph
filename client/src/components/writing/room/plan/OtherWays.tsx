import { ChevronDown, Sparkles } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { SEEN_FROM_WORDS, SIZE_WORDS } from '../../../../../../server/src/domain/shotSpec';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { priceFor } from '../../../../../../server/src/observability/pricing';
import type { Way } from '../../../../../../server/src/skills/storyboard/otherWays';
import { apiJson } from '../../../../services/api';
import { toast } from '../../../../services/toastService';
import { AiModelMenu } from '../../../ai/AiActionButton';
import { textModelEngine, type AiActionState, type AiModelOption } from '../../../ai/useAiAction';
import { Button } from '../../../ui/button';
import { Popover, PopoverContent, PopoverTrigger, SheetTitle } from '../../../ui/popover';
import { usePhone } from '../../../ui/usePhone';
import { changedSince, wayPatch, waysStore } from './waysStore';

function Reading({ start, cancel }: { start: number; cancel: () => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="flex items-center justify-between">
      <span>Reading the scene… {Math.floor((now - start) / 1000)} s</span>
      <Button variant="ghost" className="phone:h-11" onClick={cancel}>Cancel</Button>
    </div>
  );
}

const heading = 'Other ways to film it';

function modelCost(model?: AiModelOption) {
  const billing = priceFor('llm', textModelEngine(model?.id))?.billing;
  return model?.cost ?? (billing === 'local' ? 'runs locally' : billing === 'subscription' ? 'your subscription' : undefined);
}

export function OtherWays({ projectId, sceneId, plan, action, flush, patch, covered }: {
  projectId: string;
  sceneId: string;
  plan: ShotPlan;
  action: AiActionState;
  flush: () => Promise<boolean>;
  patch: (changes: Partial<ShotPlan>) => void;
  covered: boolean;
}) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [saving, setSaving] = useState(false);
  const store = waysStore(projectId, sceneId, plan.id);
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const { direction, previous, ways, running, unseen, error } = state;
  useEffect(() => { if (open && unseen) store.seen(); }, [open, unseen, store]);
  const label = running ? 'Finding other ways…' : unseen ? `${ways.length} other way${ways.length === 1 ? '' : 's'}` : heading;
  const options = action.options.map(option => ({ ...option, cost: modelCost(option) }));
  const empty = !plan.action.trim() && !covered;

  async function suggest() {
    setSaving(true);
    try {
      if (!(await flush())) return;
      void store.ask(plan, async signal => {
        const result = await apiJson<{ ways: Way[] }>(
          `/api/projects/${projectId}/nodes/${sceneId}/plans/${encodeURIComponent(plan.id)}/ways`, {
            method: 'POST', signal, action: action.action, errorToast: false,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ direction, previous, modelEngine: textModelEngine(action.model?.id), modelName: action.model?.modelName }),
          });
        return result.ways;
      });
    } finally {
      setSaving(false);
    }
  }

  async function take(way: Way) {
    if (saving) return;
    setSaving(true);
    try {
      if (!(await flush())) return;
      // Register the changed draft before asking the editor for a second, separate undo step.
      flushSync(() => {
        setOpen(false);
        patch(wayPatch(plan, way));
      });
      if (await flush()) toast.success(`“${way.title}” is the plan now. Undo brings yours back.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="quiet" aria-label={label} className="phone:px-2">
          <Sparkles aria-hidden />{phone ? 'Other ways' : label}
        </Button>
      </PopoverTrigger>
      <PopoverContent sheet side="top" align="end" aria-label={heading} onOpenAutoFocus={event => { event.preventDefault(); (event.currentTarget as HTMLElement).focus(); }}
        className="max-h-[min(75dvh,var(--radix-popover-content-available-height))] flex w-[430px] flex-col gap-3 p-4 text-sm">
        <SheetTitle always>{heading}</SheetTitle>
        {!ways.length && <p className="text-text-muted">A model reads this shot and its scene and suggests three. Nothing changes until you choose one.</p>}
        {changedSince(state, plan) && <p>You changed the plan since. Suggest again for ways that fit it.</p>}
        {ways.length > 0 && (
          <div className="-mx-1 min-h-24 shrink overflow-y-auto">
            {ways.map((way, i) => (
              <button key={i} aria-disabled={saving} onClick={() => void take(way)}
                className="grid min-h-11 w-full gap-1 rounded-lg p-2.5 text-left [overflow-wrap:anywhere] hover:bg-hover focus-visible:ring-1 focus-visible:ring-focus">
                <strong>{way.title}</strong>
                <span className="leading-relaxed text-text-muted">{way.action}</span>
                <small className="text-xs">{[SIZE_WORDS[way.shotType], way.seenFrom && SEEN_FROM_WORDS[way.seenFrom].toLowerCase(),
                  way.movement.toLowerCase(), Number(way.duration.toFixed(2)) + ' s'].filter(Boolean).join(', ')}</small>
              </button>
            ))}
          </div>
        )}
        <label className="block">Say what you want
          <textarea rows={2} maxLength={1000} value={direction} onChange={event => store.direct(event.target.value)}
            placeholder="Optional. For example: make it lonelier"
            className="mt-1 block w-full resize-none rounded-md border border-control bg-transparent p-2" />
        </label>
        {error && <p role="alert">{error}</p>}
        {running ? <Reading start={running.start} cancel={store.cancel} /> : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <AiModelMenu action={{ ...action, options }} open={menu} onOpenChange={setMenu} align="start">
              <Button variant="quiet" className="h-auto min-h-11 max-w-full whitespace-normal px-1">
                {[action.model?.label ?? 'Choose a model', modelCost(action.model)].filter(Boolean).join(', ')}<ChevronDown />
              </Button>
            </AiModelMenu>
            <Button className="phone:h-11" disabled={empty || saving || !action.ready || action.choosing} onClick={() => void suggest()}>
              {ways.length ? 'Suggest again' : 'Suggest three ways'}
            </Button>
            {empty && <p>Write what happens first.</p>}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
