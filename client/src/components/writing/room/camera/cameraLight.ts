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
