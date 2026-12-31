import { isPerformer } from '../../../../../../server/src/domain/shotSet';
import { previsStanceAtMark } from '../../../../../../server/src/domain/previs/motion';
import type { PrevisObject, PrevisStance } from '../../../../../../server/src/services/previsLayout';
import type { useShotSet } from '../../../canvas/hud/previs/useShotSet';
import { renameSubject } from '../../../canvas/hud/BlockingEditor';
import { Button } from '../../../ui/button';
import { Chips } from './Dial';
import type { Stop } from './dials';
import { look, looksAt, stand, stepsOf, timeStep, walk, walksTo, withSteps } from './steps';

const STANCES: ReadonlyArray<readonly [PrevisStance | 'walk', string]> = [
  ['walk', 'Walks'], ['stand', 'Stands'], ['sit', 'Sits'], ['crouch', 'Crouches'], ['kneel', 'Kneels'], ['lie', 'Lies'],
];

/** Who is in the shot, and what the chosen person does at the chosen step: how they stand, whether they walk and where they look. */
export function PeoplePanel({ stage, selected, onSelect, step, onStep, duration, inSet, shotsHere, disabled }: {
  stage: ReturnType<typeof useShotSet>; selected: number; onSelect: (index: number) => void; inSet: boolean; shotsHere: number; disabled: boolean;
  /** The step of the chosen person at this moment, and the way to another one of these. */
  step: number; onStep: (at: number) => void; duration: number;
}) {
  const layout = stage.layout ?? { objects: [] };
  const person = layout.objects[selected] as PrevisObject | undefined;
  const change = (next: PrevisObject) => stage.change({ ...layout, objects: layout.objects.map((object, index) => index === selected ? next : object) });
  const steps = person ? stepsOf(person) : [];
  const stanceAt = (index: number) => previsStanceAtMark({ ...person!, motion: steps }, index);
  const doing = !person ? undefined : walksTo(steps, step) && stanceAt(step) === stanceAt(step - 1) ? 'walk' : stanceAt(step);
  const choose = (value: string) => {
    if (!person || value === doing) return;
    const next = value === 'walk' ? walk(person, step) : stand(person, step, value as PrevisStance);
    change(withSteps(person, next));
    // Somebody who only stood there walks in a step of its own.
    if (value === 'walk' && step === 0) onStep(next[1].at);
  };
  const others: Stop[] = layout.objects.filter((object) => object !== person).map(({ name }) => [name, name]);
  const add = (kind: 'actor' | 'prop') => {
    const word = kind === 'actor' ? 'Person' : 'Thing';
    let number = 1;
    while (layout.objects.some(({ name }) => name === `${word} ${number}`)) number += 1;
    const beside = layout.objects.find(isPerformer)?.position ?? [0, 0, 0];
    const size: PrevisObject['size'] = kind === 'actor' ? [0.5, 1.8, 0.4] : [0.4, 0.4, 0.4];
    onSelect(layout.objects.length);
    stage.change({ ...layout, objects: [...layout.objects, { id: crypto.randomUUID(), name: `${word} ${number}`, kind, shape: 'box', color: '#94a3b8', position: [beside[0] + 1, size[1] / 2, beside[2]], size }] });
  };
  const shotOnly = person ? stage.only(person) : true;
  return (
    <fieldset disabled={disabled} className="space-y-5">
      {layout.objects.length > 0 && <Chips label="Who or what" value={person?.name} options={layout.objects.map(({ name }) => [name, name] as const)}
        onChange={(name) => onSelect(layout.objects.findIndex((object) => object.name === name))} />}
      {person?.kind === 'actor' && <Chips label={steps.length > 1 ? `${person.name}, step ${step + 1} of ${steps.length}` : person.name} value={doing} options={STANCES} onChange={choose} />}
      {person?.kind === 'actor' && others.length > 0 && <Chips label={steps.length > 1 ? 'Looks at, from this step on' : 'Looks at'} value={looksAt(person, step) ?? ''} options={[...others, ['', 'Nobody']]}
        onChange={(name) => change(look(person, step, name || undefined))} />}
      {person?.kind === 'actor' && step > 0 && <div className="flex items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-xs text-text-secondary">Done at
          <input type="number" min={0} max={duration} step={0.1} value={Number((steps[step].at * duration).toFixed(2))} className="h-8 w-20 rounded-md bg-card px-2 text-sm text-text-primary"
            onChange={(event) => {
              if (!Number.isFinite(event.target.valueAsNumber)) return;
              const next = timeStep(steps, step, event.target.valueAsNumber / duration);
              change(withSteps(person, next));
              onStep(next[step].at);
            }} /> seconds</label>
        <Button size="sm" variant="ghost" onClick={() => { change(withSteps(person, steps.filter((_, index) => index !== step))); onStep(steps[step - 1].at); }}>Take this step out</Button>
      </div>}
      {person && !inSet && !isPerformer(person) && <Chips label="Change for" value={shotOnly ? 'shot' : 'all'} options={[['shot', 'Only this shot'], ['all', `All ${shotsHere} shots here`]]}
        onChange={(value) => value === 'shot' ? stage.mark(person) : stage.reset(person)} />}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={() => add('actor')}>Add a person</Button>
        <Button size="sm" variant="secondary" onClick={() => add('prop')}>Add a thing</Button>
        {person && <Button size="sm" variant="ghost" onClick={() => { onSelect(0); stage.change(renameSubject(layout, selected)); }}>Take {person.name} out</Button>}
      </div>
    </fieldset>
  );
}
