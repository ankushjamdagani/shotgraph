import { isPerformer } from '../../../../../../server/src/domain/shotSet';
import { samplePrevisObject } from '../../../../../../server/src/domain/previs/motion';
import type { PrevisObject, PrevisStance } from '../../../../../../server/src/services/previsLayout';
import type { useShotSet } from '../../../canvas/hud/previs/useShotSet';
import { renameSubject } from '../../../canvas/hud/BlockingEditor';
import { Button } from '../../../ui/button';
import { Chips } from './Dial';
import type { Stop } from './dials';

const STANCES: ReadonlyArray<readonly [PrevisStance | 'walk', string]> = [
  ['walk', 'Walks'], ['stand', 'Stands'], ['sit', 'Sits'], ['crouch', 'Crouches'], ['kneel', 'Kneels'], ['lie', 'Lies'],
];

/** Who is in the shot, how they stand and where they look. */
export function PeoplePanel({ stage, selected, onSelect, inSet, shotsHere, disabled }: {
  stage: ReturnType<typeof useShotSet>; selected: number; onSelect: (index: number) => void; inSet: boolean; shotsHere: number; disabled: boolean;
}) {
  const layout = stage.layout ?? { objects: [] };
  const person = layout.objects[selected] as PrevisObject | undefined;
  const patch = (values: Partial<PrevisObject>) =>
    stage.change({ ...layout, objects: layout.objects.map((object, index) => index === selected ? { ...object, ...values } : object) });
  const stance = person?.motion ? person.motion.at(-1)!.stance ?? person.motion[0].stance ?? person.stance ?? 'stand' : person?.stance ?? 'stand';
  const walks = Boolean(person?.endPosition || (person?.motion && person.motion.length > 1));
  const stand = (value: string) => {
    if (!person) return;
    if (value === 'walk') {
      if (walks) return;
      // A few steps the way they face. The end is dragged on the map or set in Fine control.
      const { yaw } = samplePrevisObject(person, 0), [x, y, z] = person.position;
      return patch({ stance: 'stand', motion: undefined, endPosition: [x + Math.sin(yaw) * 1.5, y, z + Math.cos(yaw) * 1.5] });
    }
    patch({ stance: value as PrevisStance, endPosition: undefined, motion: undefined });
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
      {person?.kind === 'actor' && <Chips label={`${person.name}`} value={walks ? 'walk' : stance} options={STANCES} onChange={stand} />}
      {person?.kind === 'actor' && others.length > 0 && <Chips label="Looks at" value={person.lookAt ?? ''} options={[...others, ['', 'Nobody']]}
        onChange={(name) => patch({ lookAt: name || undefined, facingDeg: undefined })} />}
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
