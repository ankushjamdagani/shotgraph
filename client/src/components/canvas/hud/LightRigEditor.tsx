import { useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import type { LightRig } from '../../../../../server/src/domain/scene';
import type { FilmProject, VersionNode } from '../../../types';
import { apiFetch } from '../../../services/api';
import { sceneChangeReach } from '../../../../../server/src/domain/shotRehearsal';
import { previsAt, withPlace } from '../../../../../server/src/domain/shotSet';
import { useHudDraft } from '../graph/HudDraftContext';

const DEFAULT_LIGHT_RIG: LightRig = {
  sun: { azimuthDeg: 45, elevationDeg: 35 },
  key: { source: 'window', colorK: 5600, hardness: 'soft' },
  keyToFill: 4,
};

export const looks: Record<string,LightRig> = {
  Daylight: DEFAULT_LIGHT_RIG,
  'Golden hour': {sun:{azimuthDeg:260,elevationDeg:9},key:{source:'sun',colorK:3400,hardness:'hard'},keyToFill:6},
  Overcast: {key:{source:'sky',colorK:6700,hardness:'soft'},keyToFill:1.5},
  Night: {sun:{azimuthDeg:110,elevationDeg:30},key:{source:'moon',colorK:8500,hardness:'hard'},keyToFill:12},
  Studio: {key:{source:'softbox',colorK:5100,hardness:'soft'},keyToFill:3},
};

const labelClass = 'mb-1 block text-xs text-text-muted';
const inputClass =
  'h-8 w-full rounded-lg border border-subtle bg-canvas px-2.5 text-xs text-text-primary placeholder:text-text-muted focus:border-text-primary focus:outline-none';

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * The light rig of one place, saved on the Scene's Previs: one rig lights every shot there. Practical lights are listed
 * in the Scene's Setting, not here.
 */
export function LightRigEditor({ project, previsNode, onUpdateProject, sharedDraft, shotCount, place, hasPlaceLights }: {
  sharedDraft?: [LightRig | null | undefined, (value: LightRig | null | undefined) => void];
  shotCount?: number;
  /** Where these shots happen, when not at the scene's own place. */
  place?: { id: string; name: string };
  hasPlaceLights?: boolean;
  project: FilmProject;
  previsNode: VersionNode;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const saved = previsAt(previsNode, place?.id).lightRig;
  const local = useState<LightRig | undefined | null>(null);
  const [draft, setDraft] = sharedDraft ?? local;
  const [saving, setSaving] = useState(false);
  const rig = draft === null ? saved : draft;
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(saved);
  const patch = (next: Partial<LightRig>) => rig && setDraft({ ...rig, ...next });
  const patchKey = (next: Partial<LightRig['key']>) => rig && setDraft({ ...rig, key: { ...rig.key, ...next } });

  const [error,setError] = useState('');
  const reach = dirty ? sceneChangeReach(project,previsNode,withPlace(previsNode,place?.id,{lightRig:rig})).length : 0;
  const save = async () => {
    setError('');
    setSaving(true);
    try {
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${previsNode.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lightRig: rig ?? null, locationId: place?.id }),
      });
      const result = await response.json();
      if (!response.ok || !result.project) throw new Error(result.error || 'Could not save the light rig.');
      onUpdateProject(result.project);
      setDraft(null);
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save the light rig.'); return false;
    } finally {
      setSaving(false);
    }
  };

  useHudDraft(dirty,save,{signature:JSON.stringify(rig ?? null),valid:!reach});
  return (
    <section aria-label="Light rig" className="space-y-3" inert={saving}>
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-semibold">Light rig</h4>
          <p className="text-xs text-text-muted">{place ? `${place.name} lighting` : 'Scene lighting'} · {shotCount ?? 'All'} {shotCount === 1 ? 'shot' : 'shots'}{place && !shotCount ? ' there' : ''}</p>
        </div>
        {rig ? (
          <button type="button" onClick={() => setDraft(undefined)} className="text-xs text-text-muted hover:text-text-primary">
            {shotCount ? "Revert to default lighting" : "Remove rig"}
          </button>
        ) : (
          <button type="button" onClick={() => setDraft(structuredClone(DEFAULT_LIGHT_RIG))}
            className="rounded-lg border border-subtle px-2.5 py-1 text-xs hover:bg-card">
            {shotCount ? "Customize lighting" : "Add rig"}
          </button>
        )}
      </div>

      {shotCount && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lighting presets">
        {Object.entries(looks).map(([name,look])=><button type="button" key={name} disabled={saving}
          className="rounded border border-subtle px-2 py-1 hover:bg-card aria-pressed:border-focus"
          aria-pressed={JSON.stringify(look)===JSON.stringify(rig)} onClick={()=>setDraft(structuredClone(look))}>{name}</button>)}
      </div>}
      {rig && (
        <div className="grid grid-cols-2 gap-2.5">
          <label>
            <span className={labelClass}>Shadow edges</span>
            <select aria-label="Key hardness" value={rig.key.hardness}
              onChange={(e) => patchKey({ hardness: e.target.value === 'hard' ? 'hard' : 'soft' })} className={inputClass}>
              <option value="soft">Soft</option>
              <option value="hard">Hard</option>
            </select>
          </label>
          <label className="flex h-8 items-center gap-2 self-end text-xs text-text-muted">
            <input type="checkbox" aria-label={shotCount?"Sun":"No sun"} checked={shotCount?!!rig.sun:!rig.sun}
              onChange={(e) => {
                const { sun: _old, ...rest } = rig;
                setDraft((shotCount?!e.target.checked:e.target.checked) ? rest : { ...rest, sun: { azimuthDeg: 45, elevationDeg: 35 } });
              }} />
            {shotCount?"Sun":"No sun"}
          </label>
          {hasPlaceLights && (
            <label className="col-span-2">
              <span className={labelClass}>Lamps</span>
              <select
                aria-label="Lamps"
                value={rig.lamps ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  const { lamps: _old, ...rest } = rig;
                  setDraft(val === 'on' || val === 'off' ? { ...rest, lamps: val } : rest);
                }}
                className={inputClass}
              >
                <option value="">As built</option>
                <option value="on">On</option>
                <option value="off">Off</option>
              </select>
            </label>
          )}
          {shotCount && <>
            <label className="col-span-2">Warm → Cool · {rig.key.colorK ?? 5600} K
              <input className="w-full accent-focus" type="range" min="1500" max="12000" step="100" value={rig.key.colorK ?? 5600} onChange={e=>patchKey({colorK:e.target.valueAsNumber})}/></label>
            <label className="col-span-2">Contrast · {rig.keyToFill} to 1
              <input className="w-full accent-focus" type="range" min="1" max="32" step=".5" value={rig.keyToFill} onChange={e=>patch({keyToFill:e.target.valueAsNumber})}/></label>
          </>}
          {rig.sun && (
            <div className="col-span-2">
              <div className="mb-1 text-xs text-text-secondary">Drag to aim the sun</div>
              <div className="relative h-24 cursor-crosshair touch-none overflow-hidden rounded-md border border-subtle bg-canvas"
                onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); }}
                onPointerMove={e => {
                  if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
                  const box = e.currentTarget.getBoundingClientRect();
                  patch({ sun: { azimuthDeg: Math.round(360*clamp((e.clientX-box.left)/box.width,0,1)),
                    elevationDeg: Math.round(90-100*clamp((e.clientY-box.top)/box.height,0,1)) } });
                }}>
                <div className="absolute inset-x-0 top-[90%] border-t border-subtle" />
                <div className="absolute inset-y-0 left-1/2 border-l border-subtle" />
                <span className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-text-primary"
                  style={{ left: ((rig.sun.azimuthDeg + 360) % 360)/3.6 + '%', top: (90-rig.sun.elevationDeg) + '%' }} />
              </div>
            </div>
          )}
          <details open={shotCount ? undefined : true} className="col-span-2">
          <summary className="cursor-pointer py-2 text-text-secondary">Light settings</summary>
          <div className="grid grid-cols-2 gap-2">
          <label className="col-span-2">
            <span className={labelClass}>Key source (direction notes)</span>
            <input aria-label="Key source" value={rig.key.source} placeholder="window, sun, oil lamp…"
              onChange={(e) => patchKey({ source: e.target.value })} className={inputClass} />
          </label>
          <label>
            <span className={labelClass}>Colour (K)</span>
            <input type="number" aria-label="Key color temperature" min={1500} max={12000} step={100} placeholder="5600"
              value={rig.key.colorK ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const { colorK: _old, ...key } = rig.key;
                setDraft({ ...rig, key: raw === '' ? key : { ...key, colorK: clamp(Number(raw) || 5600, 1500, 12000) } });
              }}
              className={inputClass} />
          </label>
          <label>
            <span className={labelClass}>Key : fill</span>
            <input type="number" aria-label="Key to fill ratio" min={1} max={32} step={0.5} value={rig.keyToFill}
              onChange={(e) => patch({ keyToFill: clamp(Number(e.target.value) || 4, 1, 32) })} className={inputClass} />
          </label>
          {rig.sun && (
            <>
              <label>
                <span className={labelClass}>Sun azimuth (°)</span>
                <input type="number" aria-label="Sun azimuth degrees" min={-180} max={360} step={5} value={rig.sun.azimuthDeg}
                  onChange={(e) => patch({ sun: { ...rig.sun!, azimuthDeg: clamp(Number(e.target.value) || 0, -180, 360) } })}
                  className={inputClass} />
              </label>
              <label>
                <span className={labelClass}>Sun elevation (°)</span>
                <input type="number" aria-label="Sun elevation degrees" min={-10} max={90} step={5} value={rig.sun.elevationDeg}
                  onChange={(e) => patch({ sun: { ...rig.sun!, elevationDeg: clamp(Number(e.target.value) || 0, -10, 90) } })}
                  className={inputClass} />
              </label>
            </>
          )}
          </div></details>
        </div>
      )}

      {dirty && !!reach && <p role="note">This changes {reach} approved {reach === 1 ? 'shot. It keeps its picture until you approve it' : 'shots. They keep their pictures until you approve them'} again.</p>}
      {dirty && error && <p role="alert" className="text-danger">{error}</p>}
      {dirty && (
        <div className="sticky bottom-0 flex justify-end gap-1.5 border-t border-subtle bg-surface py-2">
          <button type="button" disabled={saving} onClick={() => setDraft(null)}
            className="h-7 rounded-lg border border-subtle px-2.5 text-xs text-text-muted hover:text-text-primary disabled:opacity-40">
            {shotCount ? "Discard" : "Cancel"}
          </button>
          <button type="button" disabled={saving} onClick={() => void save()}
            className="inline-flex h-7 items-center gap-1 rounded-lg bg-text-primary px-2.5 text-xs font-medium text-surface disabled:opacity-40">
            {saving ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
            {error?'Retry':'Apply'}
          </button>
        </div>
      )}
    </section>
  );
}
