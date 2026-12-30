import { useRef, useState } from 'react';
import type { LightRig } from '../../../../../../server/src/domain/scene';
import { stableStringify } from '../../../../../../server/src/domain/shotBundle';
import { sceneChangeReach } from '../../../../../../server/src/domain/shotRehearsal';
import { previsAt, shotLight, withPlace } from '../../../../../../server/src/domain/shotSet';
import type { ShotCamera } from '../../../../../../server/src/services/projectService';
import { apiJson } from '../../../../services/api';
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

/** The light of every shot at this place, or of this shot alone. */
export function useCameraLight({ project, node, planId, locationId, camera, draft: [draft, setDraft], onUpdateProject }: {
  project: FilmProject; node: VersionNode; planId: string; locationId?: string; camera: ShotCamera | undefined;
  draft: [Rig, (rig: Rig) => void]; onUpdateProject: (project: FilmProject) => void;
}) {
  const [picked, setPicked] = useState<'shot' | 'all'>();
  const scope = picked ?? (camera?.lightRig ? 'shot' : 'all');
  const latest = useRef({ draft, picked });
  latest.current = { draft, picked };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const shared = previsAt(node, locationId).lightRig;
  const saved = scope === 'shot' ? shotLight(node, locationId, camera) : shared;
  const rig = draft === null ? saved : draft;
  // Going back to everybody's light is a change too, even if nothing about the light itself was touched.
  const letGo = picked === 'all' && Boolean(camera?.lightRig);
  const dirty = letGo || (draft !== null && stableStringify(draft) !== stableStringify(saved));
  const reach = scope === 'all' && draft !== null ? sceneChangeReach(project, node, withPlace(node, locationId, { lightRig: rig ?? undefined })).length : 0;
  const write = (url: string, method: string, body: object) => rebasedWrite(project.id, (_revision, rebases) =>
    apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/nodes/${node.id}${url}`, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), errorToast: false, rebases,
    }));
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const own = `/shots/${encodeURIComponent(planId)}/cameras/${camera?.id ?? 'in-use'}/light`;
      let result: { project: FilmProject } | undefined;
      if (scope === 'shot') result = await write(own, 'PUT', { lightRig: rig ?? null });
      else {
        if (camera?.lightRig) result = await write(own, 'PUT', { lightRig: null });
        if (draft !== null) result = await write('', 'PATCH', { lightRig: rig ?? null, locationId });
      }
      if (result) onUpdateProject(result.project);
      // Changed again meanwhile: that is saved next.
      if (latest.current.draft === draft && latest.current.picked === picked) { setDraft(null); setPicked(undefined); }
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save the light.');
      return false;
    } finally {
      setSaving(false);
    }
  };
  useHudDraft(dirty, save, { rebases: true, signature: stableStringify({ scope, rig: rig ?? null }), valid: !reach });
  return { rig, scope, setScope: setPicked, set: setDraft, saving, error, dirty, reach, save, discard: () => { setDraft(null); setPicked(undefined); setError(''); } };
}

export function LightPanel({ light, shotsHere, hasLamps, disabled }: { light: ReturnType<typeof useCameraLight>; shotsHere: number; hasLamps: boolean; disabled: boolean }) {
  const { rig, set } = light;
  const slider = 'mt-2 w-full accent-text-primary';
  return (
    <fieldset disabled={disabled} className="space-y-5">
      {rig ? <>
        <label className="block text-xs text-text-secondary">Warm to cool
          <input type="range" className={slider} min={1500} max={12000} step={100} value={rig.key.colorK ?? 5600} aria-valuetext={`${rig.key.colorK ?? 5600} kelvin`}
            onChange={(event) => set({ ...rig, key: { ...rig.key, colorK: event.target.valueAsNumber } })} /></label>
        <label className="block text-xs text-text-secondary">Soft to strong
          <input type="range" className={slider} min={1} max={16} step={0.5} value={Math.min(16, rig.keyToFill)} aria-valuetext={`${rig.keyToFill} to 1`}
            onChange={(event) => set({ ...rig, keyToFill: event.target.valueAsNumber })} /></label>
        {hasLamps && <Chips label="Lamps in the set" value={rig.lamps ?? ''} options={[['', 'As built'], ['on', 'On'], ['off', 'Off']]}
          onChange={(value) => { const { lamps: _old, ...rest } = rig; set(value === 'on' || value === 'off' ? { ...rest, lamps: value } : rest); }} />}
      </> : <p className="text-text-secondary">Pick a light on the dial.</p>}
      <Chips label="Change for" value={light.scope} options={[['all', shotsHere === 1 ? 'The shots here' : `All ${shotsHere} shots here`], ['shot', 'Only this shot']]} onChange={(value) => light.setScope(value as 'all' | 'shot')} />
      {light.reach > 0 && <div role="note" className="space-y-2">
        <p className="text-xs text-text-secondary">Changes {light.reach} approved {light.reach === 1 ? 'camera' : 'cameras'} in this scene.</p>
        <div className="flex gap-2"><Button size="sm" onClick={() => void light.save()}>Change them</Button><Button size="sm" variant="ghost" onClick={light.discard}>Discard</Button></div>
      </div>}
      {light.error && <p role="alert" className="text-xs text-danger">{light.error} <button type="button" className="underline" onClick={() => void light.save()}>Retry</button></p>}
    </fieldset>
  );
}
