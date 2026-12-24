import { isPerformer, type ShotSetChanges } from '../../../../../server/src/domain/shotSet';
import { useState } from 'react';
import { PREVIS_STANCES, resolveLookAt, standInSize, type PrevisActorBody, type PrevisLayout, type PrevisObject, type PrevisStance } from '../../../../../server/src/services/previsLayout';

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
  const points = layout.objects.flatMap(item => [item.position, ...(item.endPosition ? [item.endPosition] : []), ...(item.motion ?? []).map(m=>m.position), ...(item.marks ?? []).map(mark => mark.position)]);
  if (!points.length) return { cx: 0, cz: 0, radius: 4 };
  const xs = points.map(([x]) => x), zs = points.map(([, , z]) => z);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const half = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2;
  return { cx, cz, radius: Math.max(2, half * 1.2) };
}

export function StageMap({ layout, change, select }: { select?: (index: number) => void; layout: PrevisLayout; change: (layout: PrevisLayout) => void }) {
  const [drag, setDrag] = useState<{ index: number; mark?: number; end?: boolean; frame: ReturnType<typeof stageMapFrame> }>();
  const frame = drag?.frame ?? stageMapFrame(layout);
  const { cx, cz, radius } = frame;
  const labelled = stageMapLabelled(layout);
  const a = layout.objects.find(item => item.name === layout.axis?.a)?.position;
  const b = layout.objects.find(item => item.name === layout.axis?.b)?.position;
  // Draw scenery first so people stay on top.
  const order = layout.objects.map((_, index) => index).sort((i, j) => Number(labelled[i]) - Number(labelled[j]));
  return <svg aria-label="Top-down stage" viewBox="-150 -150 300 300" className={select ? "h-full w-full touch-none" : "w-full h-64 touch-none rounded bg-canvas"}
    onPointerUp={() => setDrag(undefined)} onPointerCancel={() => setDrag(undefined)}
    onPointerMove={event => {
      const matrix = event.currentTarget.getScreenCTM();
      if (!drag || !matrix) return;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      const metres = (value: number, centre: number) => Math.max(-600, Math.min(600, Math.round((value * radius / 150 + centre) * 10) / 10));
      const move = (position: PrevisObject['position']): PrevisObject['position'] =>
        [metres(point.x, cx), position[1], metres(point.y, cz)];
      change({ ...layout, objects: layout.objects.map((item, i) => {
        if (i !== drag.index) return item;
        if (drag.end && item.endPosition) return { ...item, endPosition: move(item.endPosition) };
        if (drag.mark !== undefined) return { ...item, marks: item.marks?.map((m,j) =>
          j === drag.mark ? { ...m, position:move(m.position) } : m) };
        const position = move(item.position);
        return { ...item, position, ...(item.motion ? { motion:item.motion.map((m,j)=>j===0?{...m,position}:m) } : {}) };
      }) });
    }}>
    <g transform={`scale(${150 / radius}) translate(${-cx} ${-cz})`}>
      <path d={`M${-600} 0H600 M0 -600V600`} stroke="currentColor" opacity=".2" strokeWidth={radius / 150} />
      {a && b && <line x1={a[0]} y1={a[2]} x2={b[0]} y2={b[2]} stroke="#eab308" strokeWidth={radius / 70} />}
      {order.map(index => {
        const item = layout.objects[index];
        return <g key={index}>
          {select && item.endPosition && <>
            <line x1={item.position[0]} y1={item.position[2]} x2={item.endPosition[0]} y2={item.endPosition[2]} stroke={item.color} strokeWidth={radius/100}/>
            <circle cx={item.endPosition[0]} cy={item.endPosition[2]} r={radius/12} stroke={item.color} fill="transparent" strokeWidth={radius/70}
              className="cursor-grab" onPointerDown={event=>{
                event.currentTarget.setPointerCapture(event.pointerId);
                select(index);setDrag({index,frame,end:true});
              }}><title>{item.name} destination</title></circle>
          </>}
          {item.marks?.map((mark, i) => <circle onPointerDown={event=>{
              if (!select) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              select(index);setDrag({index,frame,mark:i});
            }} key={i} cx={mark.position[0]} cy={mark.position[2]} r={radius / 34}
            fill="transparent" stroke={item.color} strokeWidth={radius / 90}><title>{mark.label}</title></circle>)}
          <g transform={`translate(${item.position[0]} ${item.position[2]}) scale(${radius / 150})`} className="cursor-grab"
            opacity={labelled[index] ? 1 : 0.55}
            onPointerDown={event => {
              event.stopPropagation();
              event.currentTarget.setPointerCapture(event.pointerId);
              select?.(index); setDrag({ index, frame });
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

export function BlockingEditor({ links=[], hover, selected, select, point, blocking, only, mark, reset, changes, count, visibility, busy, plannedDuration, onChange }: {
  links?: {id:string;name:string;image?:string}[]; hover?:(i?:number)=>void;
  selected?: number; select?: (i:number)=>void; point?: number;
  blocking: PrevisLayout; only:(o:PrevisObject)=>boolean; mark:(o:PrevisObject)=>void; reset:(o:PrevisObject)=>void;
  busy?:boolean; changes?: ShotSetChanges; count:number; visibility:(hidden:boolean)=>void; plannedDuration: number; onChange: (next: PrevisLayout) => void;
}) {
  const [query,setQuery] = useState('');
  const [removed, setRemoved] = useState<PrevisLayout>();

  const setBlocking = (next: PrevisLayout) => onChange(updateGaze(blocking, next));
  const patch = (index: number, values: Partial<PrevisObject>) =>
    setBlocking({ ...blocking, objects: blocking.objects.map((item, i) => i === index ? { ...item, ...values } : item) });
  const options = (exclude?: string) => blocking.objects.map((item, i) =>
    <option key={i} disabled={item.name === exclude} value={item.name}>{item.name}</option>);
  return <div className="space-y-2 text-xs">
    {select && <>
      {blocking.objects.length > 6 && <input type="search" className="w-full rounded bg-card p-2" placeholder="Find a stand-in" value={query} onChange={e=>setQuery(e.target.value)} />}
      {['People','Set'].map(group=><section key={group} className="space-y-1">
      <h4 className="font-medium">{group}</h4>
      {group==='Set' && <label className="flex gap-2"><input type="checkbox" disabled={busy} checked={!!changes?.hideSet} onChange={e=>visibility(e.target.checked)}/>Hide the set in this shot</label>}
      <div className="max-h-32 overflow-y-auto">{blocking.objects.map((item,i)=> isPerformer(item)===(group==="People") && (blocking.objects.length <= 6 || item.name.toLowerCase().includes(query.toLowerCase())) &&
        <button type="button" key={i} onPointerEnter={()=>hover?.(i)} onPointerLeave={()=>hover?.()} onFocus={()=>hover?.(i)} onBlur={()=>hover?.()} aria-pressed={selected===i} onClick={()=>select(i)} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-card aria-pressed:bg-card aria-pressed:text-warning">
          {links.find(a=>a.id===item.subjectId)?.image && <img alt="" className="size-6 rounded object-cover" src={links.find(a=>a.id===item.subjectId)?.image}/>}
          <span className="size-2 rounded-full" style={{background:item.color}}/>{item.name || 'Unnamed'}<span className="ml-auto text-text-muted">{(changes?.items?.[item.id!] || changes?.added?.some(o=>o.id===item.id) || (!isPerformer(item)&&only(item))) && 'Only this shot'}</span>
        </button>)}</div></section>)}
      {removed && <button onClick={()=>{setBlocking(removed);setRemoved(undefined);}}>Undo removal</button>}
    </>}
    {!select && <StageMap layout={blocking} change={setBlocking} />}
    {blocking.objects.map((proxy, index) => (selected === undefined || index === selected) && (
      <div key={index} className="space-y-2 rounded-lg border border-subtle bg-canvas p-2">
        <p>{only(proxy) ? 'Moves in this shot' : count===1 ? 'Moves in the only shot' : 'Moves in all '+count+' shots'}</p>
        {!isPerformer(proxy) && <label className="flex gap-2"><input type="checkbox" checked={only(proxy)} disabled={changes?.added?.some(o=>o.id===proxy.id)} onChange={e=>e.target.checked?mark(proxy):reset(proxy)}/>Only this shot</label>}
        {changes?.items?.[proxy.id!] && <button type="button" onClick={()=>reset(proxy)}>{isPerformer(proxy)?'Use previous position':'Use scene position'}</button>}
        <div className="flex items-center gap-2">
          <input type="color" aria-label="Colour" className="w-6" value={proxy.color} onChange={e=>patch(index,{color:e.target.value})}/>
          <input aria-label={`Stand-in ${index + 1} name`} value={proxy.name} className="min-w-0 flex-1 bg-surface p-1 text-xs"
            onChange={event => setBlocking(renameSubject(blocking, index, event.target.value))} />
          <button type="button" className="text-xs" onClick={() => {setRemoved(blocking); select?.(0); setBlocking(renameSubject(blocking, index));}}>Remove</button>
        </div>
        {select && <label className="grid gap-1 text-text-secondary">Represents
          <select className="min-w-0 rounded bg-surface p-1.5" value={links.find(a=>a.id===proxy.subjectId)?.id ?? ''}
            onChange={event=>{
              const link=links.find(a=>a.id===event.target.value);
              const next=link ? renameSubject(blocking,index,link.name) : blocking;
              setBlocking({...next,objects:next.objects.map((o,i)=>i===index ? {...o,subjectId:link?.id}:o)});
            }}>
            <option value="">Unlinked stand-in</option>
            {links.map(a=><option key={a.id} value={a.id} disabled={blocking.objects.some((o,i)=>i!==index && (o.name===a.name || o.subjectId===a.id))}>{a.name}</option>)}
          </select>
        </label>}
        {proxy.kind === 'actor' && (
          <label className="flex items-center gap-2">Body
            <select
              value={proxy.body ?? 'person'}
              className="min-w-0 flex-1 bg-surface p-1"
              onChange={event => {
                const body = event.target.value as PrevisActorBody;
                patch(index, { body, size: standInSize(body, proxy.size[1]) });
              }}
            >
              <option value="person">Person</option>
              <option value="four_legs">Four legs</option>
            </select>
          </label>
        )}
        {proxy.kind === 'actor' && !proxy.motion && (
          <label className="flex items-center gap-2">Stance
            <select
              value={proxy.stance ?? 'stand'}
              className="min-w-0 flex-1 bg-surface p-1"
              onChange={event => patch(index, { stance: event.target.value as PrevisStance })}
            >
              {PREVIS_STANCES.map(s => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
            </select>
          </label>
        )}
        {(!select || (proxy.kind === "actor" && blocking.objects.length > 1)) && <label className="flex items-center gap-2">Look at
          <select value={proxy.lookAt ?? ''} className="min-w-0 flex-1 bg-surface p-1"
            onChange={event => patch(index, { lookAt: event.target.value || undefined, facingDeg: undefined })}>
            <option value="">None</option>{options(proxy.name)}
          </select>
        </label>}
        {!only(proxy) && <details open={select ? undefined : true} className="space-y-2">
          <summary className="cursor-pointer">Named positions · {proxy.marks?.length ?? 0}</summary>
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
            <button type="button" onClick={() => patch(index, { marks: proxy.marks?.filter((_, j) => j !== m) })}>{select ? 'Remove position' : 'Remove mark'}</button>
          </div>)}
          <button type="button" disabled={proxy.marks?.length === 40} onClick={() => patch(index, {
            marks: [...(proxy.marks ?? []), { label: proxy.marks?.length ? `Mark ${proxy.marks.length + 1}` : 'Entry', position: proxy.position }],
          })}>{select ? 'Add named position' : 'Add mark'}</button>
        </details>}
        {proxy.motion?.map((mark, markIndex) => (point === undefined || point === markIndex) && (
          <fieldset key={markIndex} className="grid grid-cols-4 gap-2">
            <legend className="text-text-secondary">Position {markIndex + 1} (m)</legend>
            {markIndex>0 && <p className="col-span-4 text-text-muted">After {(proxy.motion![markIndex-1].at*plannedDuration).toFixed(2)}s · {proxy.motion![markIndex+1]?'before '+(proxy.motion![markIndex+1].at*plannedDuration).toFixed(2)+'s':'up to '+plannedDuration+'s'}</p>}
            {markIndex === 0 ? <span>0.00s</span> : <label className="text-text-muted">Time (s)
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
            </label>}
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
            {proxy.kind === 'actor' && (
              <label className="col-span-4 flex items-center gap-2 text-text-muted">Stance
                <select
                  value={mark.stance ?? (markIndex === 0 ? proxy.stance : undefined) ?? 'stand'}
                  className="min-w-0 flex-1 bg-surface p-1 text-text-primary"
                  onChange={event => {
                    const stance = event.target.value as PrevisStance;
                    setBlocking({ ...blocking, objects: blocking.objects.map((item, i) => i === index
                      ? { ...item, ...(markIndex === 0 ? { stance } : {}), motion: proxy.motion!.map((frame, f) => f === markIndex ? { ...frame, stance } : frame) }
                      : item) });
                  }}
                >
                  {PREVIS_STANCES.map(s => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
                </select>
              </label>
            )}
          </fieldset>
        ))}
        {!proxy.motion && <details open={select ? undefined : true}>
          <summary className="cursor-pointer">Position coordinates</summary>
          {([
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
        </details>}
        {only(proxy) && !proxy.motion && <button type="button" className="rounded border border-subtle px-2 py-1"
          onClick={() => setBlocking({ ...blocking, objects: blocking.objects.map((item, i) => i === index
            ? { ...item, endPosition: item.endPosition ? undefined : [...item.position] }
            : item) })}>
          {proxy.endPosition ? 'Remove end mark' : select ? 'Add destination' : 'Add end mark'}
        </button>}
      </div>
    ))}
    <div className="flex flex-wrap gap-2 text-xs">
      {(['actor','prop'] as const).map(kind=><button key={kind} type="button" className="rounded border border-control px-2 py-1 hover:bg-card disabled:opacity-50" disabled={blocking.objects.length>=40 || (kind==='prop' && changes?.hideSet)} onClick={()=>{
        setQuery(''); select?.(blocking.objects.length);
        const name = (kind==='actor'?'Person ':'Set piece ')+(blocking.objects.length+1);
        setBlocking({...blocking,objects:[...blocking.objects,{id:crypto.randomUUID(),name,kind,shape:'box',color:'#94a3b8',position:[0,.9,0],size:[.5,1.8,.4]}]});
      }}>{kind==='actor'?'Add person':'Add set piece'}</button>)}
    </div>
    {blocking.objects.length >= 2 && <details open={!select || undefined} className="space-y-2"><summary className="cursor-pointer">180° line{blocking.axis ? ` · ${blocking.axis.a} and ${blocking.axis.b}` : ''}</summary>
      <div className="grid grid-cols-2 gap-2">
        {(['a', 'b'] as const).map(key => <label key={key}>Axis {key.toUpperCase()}
          <select className="block w-full bg-surface p-1" value={blocking.axis?.[key] ?? ''}
            onChange={event => setBlocking({ ...blocking, axis: event.target.value
              ? { a: '', b: '', ...blocking.axis, [key === 'a' ? 'b' : 'a']: blocking.axis?.[key === 'a' ? 'b' : 'a'] ?? blocking.objects.find(item=>item.name!==event.target.value)?.name ?? '', [key]: event.target.value } : undefined })}>
            <option value="">None</option>{options(blocking.axis?.[key === 'a' ? 'b' : 'a'])}
          </select>
        </label>)}
      </div>
    </details>}
  </div>;
}
