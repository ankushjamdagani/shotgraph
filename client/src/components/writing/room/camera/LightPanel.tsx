import { useRef, useState } from 'react';
import type { LightRig } from '../../../../../../server/src/domain/scene';
import { stableStringify } from '../../../../../../server/src/domain/shotBundle';
import { sceneChangeReach } from '../../../../../../server/src/domain/shotRehearsal';
import { previsAt, shotLight, withPlace } from '../../../../../../server/src/domain/shotSet';
import type { ShotCamera } from '../../../../../../server/src/services/projectService';
import { ApiError, apiJson } from '../../../../services/api';
import { rebasedWrite } from '../../../../services/rebasedWrite';
import type { FilmProject, VersionNode } from '../../../../types';
import { useHudDraft } from '../../../canvas/graph/HudDraftContext';
import { looks } from '../../../canvas/hud/LightRigEditor';
import { Button } from '../../../ui/button';
import { Chips } from './Dial';
import type { Stop } from './dials';

type Rig = LightRig | null | undefined;
export const LIGHTS: readonly Stop[] = ['Studio', 'Golden hour', 'Night', 'Daylight', 'Overcast'].map((name) => [name, name] as const);
export const lightNamed = (name: string): LightRig => structuredClone(looks[name]);
/** Which of the ready lights this is. One that was adjusted since is "Your own". */
export const lightName = (rig: Rig): string | undefined =>
  rig ? LIGHTS.find(([name]) => stableStringify(looks[name]) === stableStringify(rig))?.[0] ?? 'Your own' : undefined;

/**
 * A light nobody saved yet. It belongs to the camera it was set on: only one for all shots of the place, with a
 * light picked, goes along to another camera.
 */
export interface LightDraft {
  locationId?: string; cameraKey: string; scope: 'shot' | 'all';
  /** Null while only the scope was changed. */
  rig: Rig;
  /** What was stored when it was started. */
  base: string;
}
const CHANGED_ELSEWHERE = 'The light was changed somewhere else. Retry to save yours over it.';

/** The light of every shot at this place, or of this shot alone. */
export function useCameraLight({ project, node, planId, locationId, camera, cameraKey, draft, setDraft, onUpdateProject }: {
  project: FilmProject; node: VersionNode; planId: string; locationId?: string; camera: ShotCamera | undefined; cameraKey: string;
  draft: LightDraft | null; setDraft: (draft: LightDraft | null) => void; onUpdateProject: (project: FilmProject) => void;
}) {
  const usual = camera?.lightRig ? 'shot' : 'all';
  const scope = draft?.scope ?? usual;
  const latest = useRef(draft);
  latest.current = draft;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const shared = previsAt(node, locationId).lightRig;
  const saved = scope === 'shot' ? shotLight(node, locationId, camera) : shared;
  const picked = draft?.rig ?? null;
  const touched = Boolean(draft) && draft!.rig !== null;
  const rig = touched ? draft!.rig : saved;
  // Going back to everybody's light is a change too, even if nothing about the light itself was touched.
  const letGo = scope === 'all' && Boolean(camera?.lightRig);
  const dirty = letGo || (touched && stableStringify(picked) !== stableStringify(saved ?? null));
  const reach = scope === 'all' && touched ? sceneChangeReach(project, node, withPlace(node, locationId, { lightRig: rig ?? undefined })).length : 0;
  const storedIn = (previs: VersionNode, of: 'shot' | 'all') => stableStringify((of === 'all' ? previsAt(previs, locationId).lightRig
    : previs.previsShots?.[planId]?.cameras.find(({ id }) => id === camera?.id)?.lightRig) ?? null);
  const start = (of: 'shot' | 'all', next: Rig): LightDraft => ({ locationId, cameraKey, scope: of, rig: next, base: draft?.scope === of ? draft.base : storedIn(node, of) });
  const set = (next: Rig) => {
    // While a save is on its way, going back to what was stored before it is a change of its own.
    const same = !saving && stableStringify(next ?? null) === stableStringify(saved ?? null);
    setDraft(same && scope === usual ? null : start(scope, same ? null : next));
  };
  const setScope = (next: 'shot' | 'all') => setDraft(next === usual && !touched ? null : start(next, touched ? draft!.rig : null));
  const discard = () => { setDraft(null); setError(''); };
  const save = async (over?: unknown) => {
    if (!draft) return true;
    setSaving(true);
    setError('');
    const stands = (previs: VersionNode | undefined) => over === true || Boolean(previs && storedIn(previs, scope) === draft.base);
    const write = (url: string, method: string, body: object) => rebasedWrite(project.id, (_revision, rebases) =>
      apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/nodes/${node.id}${url}`, {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), errorToast: false, rebases,
      }), (fresh) => stands(fresh.nodes[node.id]));
    try {
      if (!stands(node)) throw new Error(CHANGED_ELSEWHERE);
      const own = `/shots/${encodeURIComponent(planId)}/cameras/${camera?.id ?? 'in-use'}/light`;
      const result = scope === 'shot' ? await write(own, 'PUT', { lightRig: rig ?? null })
        : letGo ? await write(own, 'PUT', { lightRig: null, ...(touched ? { place: rig ?? null } : {}) })
        : await write('', 'PATCH', { lightRig: rig ?? null, locationId });
      onUpdateProject(result.project);
      // Changed again meanwhile: that is saved next, from what is stored now.
      const newer = latest.current;
      if (newer === draft) setDraft(null);
      else if (newer) setDraft({ ...newer, base: storedIn(result.project.nodes[node.id], newer.scope) });
      return true;
    } catch (cause) {
      setError(cause instanceof ApiError && cause.status === 409 ? CHANGED_ELSEWHERE : cause instanceof Error ? cause.message : 'Could not save the light.');
      return false;
    } finally {
      setSaving(false);
    }
  };
  useHudDraft(dirty, save, { rebases: true, signature: stableStringify({ scope, rig: rig ?? null }), valid: !reach });
  return { rig, scope, setScope, set, saving, error, dirty, reach, save, discard };
}

const warmth = (kelvin: number) => (kelvin < 4300 ? 'Warm' : kelvin < 6000 ? 'Neutral' : 'Cool');
const strength = (ratio: number) => (ratio < 3 ? 'Soft' : ratio < 6 ? 'Medium' : 'Strong');
/** What the light that can be moved is called. */
export const sunName = (rig: LightRig) => (/moon/i.test(rig.key.source) ? 'Moon' : 'Sun');

export function LightPanel({ light, shotsHere, hasLamps, disabled }: { light: ReturnType<typeof useCameraLight>; shotsHere: number; hasLamps: boolean; disabled: boolean }) {
  const { rig, set } = light;
  const slider = 'mt-2 w-full accent-text-primary';
  return (
    <fieldset disabled={disabled} className="space-y-5">
      {rig ? <>
        <label className="block text-xs text-text-secondary"><span className="flex justify-between">Warm to cool <span aria-hidden className="text-text-primary">{warmth(rig.key.colorK ?? 5600)}</span></span>
          <input type="range" className={slider} min={1500} max={12000} step={100} value={rig.key.colorK ?? 5600} aria-label="Warm to cool" aria-valuetext={`${warmth(rig.key.colorK ?? 5600)}, ${rig.key.colorK ?? 5600} kelvin`}
            onChange={(event) => set({ ...rig, key: { ...rig.key, colorK: event.target.valueAsNumber } })} /></label>
        <label className="block text-xs text-text-secondary"><span className="flex justify-between">Soft to strong <span aria-hidden className="text-text-primary">{strength(rig.keyToFill)}</span></span>
          <input type="range" className={slider} min={1} max={16} step={0.5} value={Math.min(16, rig.keyToFill)} aria-label="Soft to strong" aria-valuetext={`${strength(rig.keyToFill)}, ${rig.keyToFill} to 1`}
            onChange={(event) => set({ ...rig, keyToFill: event.target.valueAsNumber })} /></label>
        {hasLamps && <Chips label="Lamps in the set" value={rig.lamps ?? ''} options={[['', 'As built'], ['on', 'On'], ['off', 'Off']]}
          onChange={(value) => { const { lamps: _old, ...rest } = rig; set(value === 'on' || value === 'off' ? { ...rest, lamps: value } : rest); }} />}
        {!rig.sun && <p className="text-xs text-text-secondary">This light comes from all around. <button type="button" className="text-text-primary underline underline-offset-4" onClick={() => set({ ...rig, sun: { azimuthDeg: 45, elevationDeg: 35 } })}>Add a sun</button> to give it a side.</p>}
        <details className="space-y-3">
          <summary className="cursor-pointer text-xs text-text-secondary">Sun and shadows</summary>
          <Chips label="Shadow edges" value={rig.key.hardness} options={[['soft', 'Soft'], ['hard', 'Hard']]} onChange={(value) => set({ ...rig, key: { ...rig.key, hardness: value as 'soft' | 'hard' } })} />
          <label className="flex items-center gap-2 text-xs text-text-secondary"><input type="checkbox" checked={Boolean(rig.sun)}
            onChange={(event) => { const { sun: _old, ...rest } = rig; set(event.target.checked ? { ...rest, sun: { azimuthDeg: 45, elevationDeg: 35 } } : rest); }} />Sun</label>
          {rig.sun && <>
            <label className="block text-xs text-text-secondary">Where the sun comes from
              <input type="range" className={slider} min={0} max={360} step={5} value={(rig.sun.azimuthDeg + 360) % 360} aria-valuetext={`${rig.sun.azimuthDeg} degrees around`}
                onChange={(event) => set({ ...rig, sun: { ...rig.sun!, azimuthDeg: event.target.valueAsNumber } })} /></label>
            <label className="block text-xs text-text-secondary">How high the sun stands
              <input type="range" className={slider} min={-10} max={90} step={5} value={rig.sun.elevationDeg} aria-valuetext={`${rig.sun.elevationDeg} degrees high`}
                onChange={(event) => set({ ...rig, sun: { ...rig.sun!, elevationDeg: event.target.valueAsNumber } })} /></label>
          </>}
          <label className="block text-xs text-text-secondary">What gives the light
            <input value={rig.key.source} placeholder="Window, moon, oil lamp…" className="mt-1.5 h-8 w-full rounded-md bg-card px-2 text-text-primary" onChange={(event) => set({ ...rig, key: { ...rig.key, source: event.target.value } })} /></label>
          <Button size="sm" variant="secondary" onClick={() => set(undefined)}>Use the default light</Button>
        </details>
      </> : <p className="text-text-secondary">Pick a light on the dial.</p>}
      <Chips label="Change for" value={light.scope} options={[['all', shotsHere === 1 ? 'The shots here' : `All ${shotsHere} shots here`], ['shot', 'Only this shot']]} onChange={(value) => light.setScope(value as 'all' | 'shot')} />
      {light.reach > 0 && <div role="note" className="space-y-2">
        <p className="text-xs text-text-secondary">Changes {light.reach} approved {light.reach === 1 ? 'camera' : 'cameras'} in this scene.</p>
        <div className="flex gap-2"><Button size="sm" onClick={() => void light.save()}>Change them</Button><Button size="sm" variant="ghost" onClick={light.discard}>Discard</Button></div>
      </div>}
      {light.error && <p role="alert" className="text-xs text-danger">{light.error} <button type="button" className="underline" onClick={() => void light.save(light.error === CHANGED_ELSEWHERE)}>Retry</button></p>}
    </fieldset>
  );
}
