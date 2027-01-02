import { useEffect, useState } from 'react';
import { stableStringify } from '../../../../../../../server/src/domain/shotBundle';
import { previsAt } from '../../../../../../../server/src/domain/shotSet';
import type { VersionNode } from '../../../../../types';
import { Button } from '../../../../ui/button';
import { Switch } from '../../../../ui/switch';
import { LIGHTS, lightName, lightNamed, type useCameraLight } from '../cameraLight';
import type { SnapOptions, SnapVariant } from '../stage/stageEngine';
import { Field, SnapTiles, type SnapChoice } from './Field';

const warmth = (kelvin: number) => (kelvin < 4300 ? 'Warm' : kelvin < 6000 ? 'Neutral' : 'Cool');
const strength = (ratio: number) => (ratio < 3 ? 'Soft' : ratio < 6 ? 'Medium' : 'Strong');

export function LightFields({
  kind,
  node,
  locationId,
  light,
  shotsHere,
  hasLamps,
  disabled,
  openField,
  onToggleField,
  snap,
}: {
  kind: 'mood' | 'sun';
  node: VersionNode;
  locationId?: string;
  light: ReturnType<typeof useCameraLight>;
  shotsHere: number;
  hasLamps: boolean;
  disabled: boolean;
  openField: string | null;
  onToggleField: (id: string) => void;
  snap: (variants: readonly SnapVariant[], options: SnapOptions) => () => void;
}) {
  const { rig, set } = light;
  const savedRig = previsAt(node, locationId).lightRig;
  const changed = stableStringify(rig ?? null) !== stableStringify(savedRig ?? null);
  const [sourceText, setSourceText] = useState(rig?.key.source ?? '');
  useEffect(() => { setSourceText(rig?.key.source ?? ''); }, [rig?.key.source]);

  const scopeField = (
    <Field
      id="light-scope"
      label="Counts for"
      value={light.scope === 'all' ? (shotsHere === 1 ? 'The shots here' : `All ${shotsHere} shots here`) : 'Only this shot'}
      open={openField === 'light-scope'}
      onToggle={onToggleField}
    >
      <div className="grid grid-cols-2 gap-1.5">
        {([['all', shotsHere === 1 ? 'The shots here' : `All ${shotsHere} shots here`], ['shot', 'Only this shot']] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            disabled={disabled}
            aria-pressed={light.scope === id}
            onClick={() => light.setScope(id)}
            className="h-8 rounded bg-card px-2 text-xs font-medium text-text-secondary aria-pressed:bg-text-primary aria-pressed:text-app"
          >
            {label}
          </button>
        ))}
      </div>
    </Field>
  );

  if (kind === 'sun') {
    const sunOn = Boolean(rig?.sun);
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-heading font-semibold text-text-primary">Sun</h2>
          {changed && (
            <button type="button" disabled={disabled} onClick={() => set(savedRig)} className="text-xs text-text-secondary underline underline-offset-4 hover:text-text-primary">
              Reset
            </button>
          )}
        </div>
        <div className="flex items-center justify-between border-b border-subtle py-2 text-xs">
          <span className="text-text-muted">Sun</span>
          <Switch
            checked={sunOn}
            disabled={disabled || !rig}
            onCheckedChange={(checked) => {
              if (!rig) return;
              const { sun: _old, ...rest } = rig;
              set(checked ? { ...rest, sun: { azimuthDeg: 45, elevationDeg: 35 } } : rest);
            }}
          />
        </div>
        {rig?.sun && (
          <>
            <Field id="sun-turn" label="Turn" value={`${Math.round(rig.sun.azimuthDeg)}°`} open={openField === 'sun-turn'} onToggle={onToggleField}>
              <input
                type="range"
                min={0}
                max={360}
                step={5}
                value={(rig.sun.azimuthDeg + 360) % 360}
                disabled={disabled}
                aria-label="Sun turn"
                onChange={(e) => set({ ...rig, sun: { ...rig.sun!, azimuthDeg: e.target.valueAsNumber } })}
                className="w-full accent-text-primary"
              />
            </Field>
            <Field id="sun-height" label="Height" value={`${Math.round(rig.sun.elevationDeg)}°`} open={openField === 'sun-height'} onToggle={onToggleField}>
              <input
                type="range"
                min={-10}
                max={90}
                step={5}
                value={rig.sun.elevationDeg}
                disabled={disabled}
                aria-label="Sun height"
                onChange={(e) => set({ ...rig, sun: { ...rig.sun!, elevationDeg: e.target.valueAsNumber } })}
                className="w-full accent-text-primary"
              />
            </Field>
          </>
        )}
        {scopeField}
      </div>
    );
  }

  const moodChoices: SnapChoice[] = LIGHTS.map(([id, name]) => ({
    id,
    label: name,
    active: lightName(rig) === id,
    variant: { key: `light:${id}`, light: lightNamed(id) },
  }));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-heading font-semibold text-text-primary">Mood of the light</h2>
        {changed && (
          <button type="button" disabled={disabled} onClick={() => set(savedRig)} className="text-xs text-text-secondary underline underline-offset-4 hover:text-text-primary">
            Reset
          </button>
        )}
      </div>

      <Field id="light-mood" label="Mood" value={lightName(rig) ?? 'Default'} open={openField === 'light-mood'} onToggle={onToggleField}>
        <SnapTiles choices={moodChoices} snap={snap} disabled={disabled} onPick={(id) => set(lightNamed(id))} />
      </Field>

      {rig && (
        <>
          <Field id="light-warmth" label="Warmth" value={warmth(rig.key.colorK ?? 5600)} open={openField === 'light-warmth'} onToggle={onToggleField}>
            <input
              type="range"
              min={1500}
              max={12000}
              step={100}
              value={rig.key.colorK ?? 5600}
              disabled={disabled}
              aria-label="Warmth"
              onChange={(e) => set({ ...rig, key: { ...rig.key, colorK: e.target.valueAsNumber } })}
              className="w-full accent-text-primary"
            />
          </Field>
          <Field id="light-shadows" label="Shadows" value={strength(rig.keyToFill)} open={openField === 'light-shadows'} onToggle={onToggleField}>
            <input
              type="range"
              min={1}
              max={16}
              step={0.5}
              value={Math.min(16, rig.keyToFill)}
              disabled={disabled}
              aria-label="Shadows"
              onChange={(e) => set({ ...rig, keyToFill: e.target.valueAsNumber })}
              className="w-full accent-text-primary"
            />
          </Field>
          <Field id="light-edges" label="Edges" value={rig.key.hardness === 'hard' ? 'Hard' : 'Soft'} open={openField === 'light-edges'} onToggle={onToggleField}>
            <div className="grid grid-cols-2 gap-1.5">
              {(['soft', 'hard'] as const).map((edge) => (
                <button
                  key={edge}
                  type="button"
                  disabled={disabled}
                  aria-pressed={rig.key.hardness === edge}
                  onClick={() => set({ ...rig, key: { ...rig.key, hardness: edge } })}
                  className="h-8 rounded bg-card px-2 text-xs font-medium text-text-secondary aria-pressed:bg-text-primary aria-pressed:text-app"
                >
                  {edge === 'soft' ? 'Soft' : 'Hard'}
                </button>
              ))}
            </div>
          </Field>
          {hasLamps && (
            <Field id="light-lamps" label="Lamps" value={rig.lamps === 'on' ? 'On' : rig.lamps === 'off' ? 'Off' : 'As built'} open={openField === 'light-lamps'} onToggle={onToggleField}>
              <div className="grid grid-cols-3 gap-1.5">
                {([['', 'As built'], ['on', 'On'], ['off', 'Off']] as const).map(([val, label]) => (
                  <button
                    key={val || 'built'}
                    type="button"
                    disabled={disabled}
                    aria-pressed={(rig.lamps ?? '') === val}
                    onClick={() => {
                      const { lamps: _old, ...rest } = rig;
                      set(val === 'on' || val === 'off' ? { ...rest, lamps: val } : rest);
                    }}
                    className="h-8 rounded bg-card px-2 text-xs font-medium text-text-secondary aria-pressed:bg-text-primary aria-pressed:text-app"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </Field>
          )}
          <Field id="light-source" label="Comes from" value={rig.key.source || 'Not said'} open={openField === 'light-source'} onToggle={onToggleField}>
            <input
              type="text"
              value={sourceText}
              disabled={disabled}
              placeholder="Window, moon, oil lamp…"
              onChange={(e) => setSourceText(e.target.value)}
              onBlur={() => set({ ...rig, key: { ...rig.key, source: sourceText } })}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); set({ ...rig, key: { ...rig.key, source: sourceText } }); } }}
              className="h-8 w-full rounded border border-control bg-card px-2 text-xs text-text-primary"
            />
          </Field>
        </>
      )}

      {scopeField}

      {light.reach > 0 && (
        <div role="note" className="space-y-2 rounded-lg border border-subtle p-2.5 text-xs">
          <p className="text-text-secondary">
            Changes {light.reach} approved {light.reach === 1 ? 'camera' : 'cameras'} in this scene.
          </p>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void light.save()}>Change them</Button>
            <Button size="sm" variant="ghost" onClick={light.discard}>Discard</Button>
          </div>
        </div>
      )}
      {light.error && (
        <p role="alert" className="text-xs text-danger">
          {light.error}{' '}
          <button type="button" className="underline" onClick={() => void light.save(true)}>Retry</button>
        </p>
      )}
    </div>
  );
}
