import { useState } from 'react';
import { resolveLookAt, sceneStageSchema, type PrevisLayout, type PrevisObject } from '../../../../../server/src/services/previsLayout';
import { apiFetch } from '../../../services/api';
import { toast } from '../../../services/toastService';
import { useAppliedDrafts } from '../../../services/useSkillGeneration';
import type { FilmProject, VersionNode } from '../../../types';
import { useHudDraft } from '../graph/HudDraftContext';
import { PrevisViewport3D } from '../graph/PrevisViewport3D';

// A drag from the viewport and a numeric edit must update both ends of a gaze link identically.
export function updateGaze(before: PrevisLayout | undefined, next: PrevisLayout) {
  if (!before || !before.objects.some(item => item.lookAt)) return resolveLookAt(next);
  const inferred = resolveLookAt({ objects: before.objects.map(item => ({ ...item, facingDeg: undefined })) });
  const objects = next.objects.map(item => {
    const i = before.objects.findIndex(old => old.name === item.name);
    const old = before.objects[i];
    if (!old?.lookAt || old.facingDeg !== inferred.objects[i].facingDeg || item.facingDeg !== old.facingDeg) return item;
    return { ...item, facingDeg: undefined };
  });
  return resolveLookAt({ ...next, objects });
}

export function renameSubject(layout: PrevisLayout, index: number, name?: string): PrevisLayout {
  const old = layout.objects[index].name;
  const rename = (value: string) => value === old ? name : value;
  const a = layout.axis && rename(layout.axis.a), b = layout.axis && rename(layout.axis.b);
  const subjects = layout.camera?.subjects.flatMap(value => rename(value) ?? []);
  return {
    ...layout, axis: a !== undefined && b !== undefined ? { a, b } : undefined,
    objects: layout.objects.flatMap((item, i) => {
      if (i === index) return name === undefined ? [] : [{ ...item, name }];
      return item.lookAt === old ? [{ ...item, lookAt: name, facingDeg: undefined }] : [item];
    }),
    camera: layout.camera && subjects?.length ? { ...layout.camera, subjects,
      reveal: layout.camera.reveal?.subject === old ? name ? { ...layout.camera.reveal, subject: name } : undefined : layout.camera.reveal,
    } : undefined,
  };
}

const LABELLED_KINDS = new Set(['actor', 'vehicle', 'bird']);

/** People, creatures, vehicles and anything the stage points at get a name on the plan; scenery stays a quiet dot. */
export function stageMapLabelled(layout: PrevisLayout) {
  const targets = new Set([layout.axis?.a, layout.axis?.b, ...layout.objects.map(item => item.lookAt)].filter(Boolean));
  return layout.objects.map(item => LABELLED_KINDS.has(item.kind ?? '') || Boolean(item.subjectId) || targets.has(item.name));
}

/** Square plan extent (centre + half-size in metres) that fits every object and mark. */
export function stageMapFrame(layout: PrevisLayout) {
  const points = layout.objects.flatMap(item => [item.position, ...(item.marks ?? []).map(mark => mark.position)]);
  if (!points.length) return { cx: 0, cz: 0, radius: 4 };
  const xs = points.map(([x]) => x), zs = points.map(([, , z]) => z);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const half = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2;
  return { cx, cz, radius: Math.max(2, half * 1.2) };
}

function StageMap({ layout, change }: { layout: PrevisLayout; change: (layout: PrevisLayout) => void }) {
  const [drag, setDrag] = useState<{ index: number; frame: ReturnType<typeof stageMapFrame> }>();
  const frame = drag?.frame ?? stageMapFrame(layout);
  const { cx, cz, radius } = frame;
  const labelled = stageMapLabelled(layout);
  const a = layout.objects.find(item => item.name === layout.axis?.a)?.position;
  const b = layout.objects.find(item => item.name === layout.axis?.b)?.position;
  // Draw scenery first so people stay on top.
  const order = layout.objects.map((_, index) => index).sort((i, j) => Number(labelled[i]) - Number(labelled[j]));
  return <svg aria-label="Top-down stage" viewBox="-150 -150 300 300" className="w-full h-64 touch-none rounded bg-canvas"
    onPointerUp={() => setDrag(undefined)} onPointerCancel={() => setDrag(undefined)}
    onPointerMove={event => {
      const matrix = event.currentTarget.getScreenCTM();
      if (!drag || !matrix) return;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      const metres = (value: number, centre: number) => Math.max(-600, Math.min(600, Math.round((value * radius / 150 + centre) * 10) / 10));
      change({ ...layout, objects: layout.objects.map((item, i) => i !== drag.index ? item :
        { ...item, position: [metres(point.x, cx), item.position[1], metres(point.y, cz)] }) });
    }}>
    <g transform={`scale(${150 / radius}) translate(${-cx} ${-cz})`}>
      <path d={`M${-600} 0H600 M0 -600V600`} stroke="currentColor" opacity=".2" strokeWidth={radius / 150} />
      {a && b && <line x1={a[0]} y1={a[2]} x2={b[0]} y2={b[2]} stroke="#eab308" strokeWidth={radius / 70} />}
      {order.map(index => {
        const item = layout.objects[index];
        return <g key={index}>
          {item.marks?.map((mark, i) => <circle key={i} cx={mark.position[0]} cy={mark.position[2]} r={radius / 34}
            fill="none" stroke={item.color} strokeWidth={radius / 90}><title>{mark.label}</title></circle>)}
          <g transform={`translate(${item.position[0]} ${item.position[2]}) scale(${radius / 150})`} className="cursor-grab"
            opacity={labelled[index] ? 1 : 0.55}
            onPointerDown={event => {
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
              setDrag({ index, frame });
            }}>
            <title>{item.name}</title>
            <circle r={labelled[index] ? 9 : 4} fill={item.color} stroke={labelled[index] ? 'currentColor' : 'none'} />
            {labelled[index] && <text y="-13" textAnchor="middle" fontSize="11" fill="currentColor">{item.name}</text>}
          </g>
        </g>;
      })}
    </g>
  </svg>;
}

export function BlockingEditor({ blocking, blockingScope, plannedDuration, onChange }: {
  blocking: PrevisLayout; blockingScope: 'shot' | 'scene'; plannedDuration: number; onChange: (next: PrevisLayout) => void;
}) {
  const scene = blockingScope === 'scene';
  const setBlocking = (next: PrevisLayout) => onChange(updateGaze(blocking, next));
  const patch = (index: number, values: Partial<PrevisObject>) =>
    setBlocking({ ...blocking, objects: blocking.objects.map((item, i) => i === index ? { ...item, ...values } : item) });
  const options = (exclude?: string) => blocking.objects.map((item, i) =>
    <option key={i} disabled={item.name === exclude} value={item.name}>{item.name}</option>);
  return <div className="space-y-2 text-xs">
    {scene && <>
      <StageMap layout={blocking} change={setBlocking} />
      <div className="grid grid-cols-2 gap-2">
        {(['a', 'b'] as const).map(key => <label key={key}>Axis {key.toUpperCase()}
          <select className="block w-full bg-surface p-1" value={blocking.axis?.[key] ?? ''}
            onChange={event => setBlocking({ ...blocking, axis: event.target.value
              ? { a: '', b: '', ...blocking.axis, [key]: event.target.value } : undefined })}>
            <option value="">None</option>{options(blocking.axis?.[key === 'a' ? 'b' : 'a'])}
          </select>
        </label>)}
      </div>
    </>}
    {blocking.objects.map((proxy, index) => (
      <div key={index} className="space-y-2 rounded-lg border border-subtle bg-canvas p-2">
        <div className="flex items-center gap-2">
          <input aria-label={`Stand-in ${index + 1} name`} value={proxy.name} className="min-w-0 flex-1 bg-surface p-1 text-xs"
            onChange={event => setBlocking(renameSubject(blocking, index, event.target.value))} />
          <button type="button" className="text-xs" onClick={() => setBlocking(renameSubject(blocking, index))}>Remove</button>
        </div>
        <label className="flex items-center gap-2">Look at
          <select value={proxy.lookAt ?? ''} className="min-w-0 flex-1 bg-surface p-1"
            onChange={event => patch(index, { lookAt: event.target.value || undefined, facingDeg: undefined })}>
            <option value="">None</option>{options(proxy.name)}
          </select>
        </label>
        {scene && <>
          {proxy.marks?.map((mark, m) => <div key={m} className="grid grid-cols-5 gap-1">
            <input aria-label={`Mark ${m + 1} label`} value={mark.label} className="bg-surface"
              onChange={event => patch(index, { marks: proxy.marks?.map((value, j) =>
                j === m ? { ...value, label: event.target.value } : value) })} />
            {mark.position.map((value, k) => <input key={k} type="number" step=".1" aria-label={`${mark.label} ${'XYZ'[k]}`}
              className="bg-surface" value={value} onChange={event => {
                const position = [...mark.position] as typeof mark.position;
                position[k] = Number(event.target.value);
                patch(index, { marks: proxy.marks?.map((value, j) => j === m ? { ...value, position } : value) });
              }} />)}
            <button type="button" onClick={() => patch(index, { marks: proxy.marks?.filter((_, j) => j !== m) })}>Remove mark</button>
          </div>)}
          <button type="button" disabled={proxy.marks?.length === 40} onClick={() => patch(index, {
            marks: [...(proxy.marks ?? []), { label: proxy.marks?.length ? `Mark ${proxy.marks.length + 1}` : 'Entry', position: proxy.position }],
          })}>Add mark</button>
        </>}
        {proxy.motion?.map((mark, markIndex) => (
          <fieldset key={markIndex} className="grid grid-cols-4 gap-2">
            <legend className="text-text-secondary">Action mark {markIndex + 1} (m)</legend>
            <label className="text-text-muted">Time (s)
              <input type="number" step="0.01" min="0" max={plannedDuration} disabled={markIndex === 0}
                value={Number((mark.at * plannedDuration).toFixed(2))}
                className="w-full bg-surface p-1 text-text-primary"
                onChange={event => {
                  const at = Number(event.target.value) / plannedDuration;
                  if (!Number.isFinite(at) || at <= proxy.motion![markIndex - 1].at || at > 1 || at >= (proxy.motion![markIndex + 1]?.at ?? 2)) return;
                  setBlocking({ ...blocking, objects: blocking.objects.map((item, i) => i === index
                    ? { ...item, motion: proxy.motion!.map((frame, f) => f === markIndex ? { ...frame, at } : frame) }
                    : item) });
                }} />
            </label>
            {(['X', 'Y', 'Z'] as const).map((axis, axisIndex) => (
              <label key={axis} className="text-text-muted">{axis}
                <input type="number" step="0.1" min="-600" max="600" value={mark.position[axisIndex]}
                  className="w-full bg-surface p-1 text-text-primary"
                  onChange={event => {
                    const value = Number(event.target.value);
                    if (!Number.isFinite(value) || value < -600 || value > 600) return;
                    const position = [...mark.position] as typeof mark.position;
                    position[axisIndex] = value;
                    setBlocking({ ...blocking, objects: blocking.objects.map((item, i) => i === index
                      ? { ...item, ...(markIndex === 0 ? { position } : {}), motion: proxy.motion!.map((frame, f) => f === markIndex ? { ...frame, position } : frame) }
                      : item) });
                  }} />
              </label>
            ))}
          </fieldset>
        ))}
        {!proxy.motion && ([
          ['Start mark', 'position', proxy.position],
          ['End mark', 'endPosition', proxy.endPosition],
        ] as const).map(([label, key, coordinates]) => coordinates && (
          <fieldset key={key} className="grid grid-cols-3 gap-2">
            <legend className="text-text-secondary">{label} (m)</legend>
            {(['X', 'Y', 'Z'] as const).map((axis, axisIndex) => (
              <label key={axis} className="text-text-muted">{axis}
                <input type="number" step="0.1" min="-600" max="600" value={coordinates[axisIndex]}
                  className="w-full bg-surface p-1 text-text-primary"
                  onChange={event => {
                    const value = Number(event.target.value);
                    if (!Number.isFinite(value) || value < -600 || value > 600) return;
                    const next = [...coordinates] as typeof proxy.position;
                    next[axisIndex] = value;
                    setBlocking({ ...blocking, objects: blocking.objects.map((item, i) => i === index ? { ...item, [key]: next } : item) });
                  }} />
              </label>
            ))}
          </fieldset>
        ))}
        {blockingScope === 'shot' && !proxy.motion && <button type="button" className="rounded border border-subtle px-2 py-1"
          onClick={() => setBlocking({ ...blocking, objects: blocking.objects.map((item, i) => i === index
            ? { ...item, endPosition: item.endPosition ? undefined : [...item.position] }
            : item) })}>
          {proxy.endPosition ? 'Remove end mark' : 'Add end mark'}
        </button>}
      </div>
    ))}
    <div className="flex flex-wrap gap-2 text-xs">
      <button type="button" disabled={blocking.objects.length >= 40} onClick={() => setBlocking({ ...blocking, objects: [...blocking.objects, { name: `Stand-in ${blocking.objects.length + 1}`, kind: 'actor', shape: 'box', color: '#94a3b8', position: [0, 0.9, 0], size: [0.5, 1.8, 0.4] }] })}>Add stand-in</button>
    </div>
  </div>;
}

export function SceneStage({ project, node, onUpdateProject, visible }: {
  project: FilmProject; node: VersionNode; onUpdateProject: (project: FilmProject) => void; visible: boolean;
}) {
  const [draft, setDraft] = useState<{ layout: PrevisLayout; revision: number; base: PrevisLayout | null }>();
  const [busy, setBusy] = useState(false);
  const drafts = useAppliedDrafts();
  const layout = draft?.layout ?? node.previsBlocking ?? { objects: [] };
  const edit = (next: PrevisLayout) => setDraft({
    ...(draft ?? { revision: project.revision ?? 0, base: node.previsBlocking ?? null }), layout: next,
  });
  const request = async (save: boolean) => {
    if (busy || (save && !draft)) return false;
    setBusy(true);
    try {
      const path = save ? 'previs-blocking' : 'scene-stage/suggest';
      const response = await apiFetch(`/api/projects/${project.id}/nodes/${node.id}/${path}`, {
        method: save ? 'PUT' : 'POST',
        ...(save && draft ? { headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ blocking: draft.layout, revision: draft.revision, base: draft.base,
            ...(drafts.list().length ? { appliedDrafts: drafts.list() } : {}) }) } : {}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update the stage.');
      if (save) {
        drafts.clear();
        setDraft(undefined);
        onUpdateProject(result.project);
        toast.success('Stage saved');
      } else {
        drafts.set(result.draftId ?? result.traceId);
        edit(result.layout);
      }
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not update the stage.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  const validation = sceneStageSchema.safeParse(layout);
  useHudDraft(Boolean(draft), () => request(true), { reviewOnClose: true, valid: validation.success });
  if (!visible) return null;
  return <fieldset disabled={busy} className="space-y-3 text-xs">
    <div className="flex gap-3">
      <button type="button" onClick={() => void request(false)}>Suggest stage</button>
      <button type="button" disabled={!draft || !validation.success} onClick={() => void request(true)}
        className="rounded border border-subtle px-2 py-1 disabled:opacity-50">Save stage</button>
      {draft && <button type="button" onClick={() => { drafts.clear(); setDraft(undefined); }}>Cancel</button>}
    </div>
    {!validation.success && <p role="alert">{validation.error.issues[0].message}</p>}
    <PrevisViewport3D blocking={layout} viewMode="god_view" isPlaying={false} onBlockingChange={busy ? undefined : next => edit(updateGaze(layout, next))} />
    <BlockingEditor blockingScope="scene" blocking={layout} plannedDuration={1} onChange={edit} />
  </fieldset>;
}
