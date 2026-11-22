import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Trash2, ExternalLink } from 'lucide-react';
import { motionSequenceSchema, type MotionPlacement } from '../../../../server/src/domain/motionComposition';
import { motionCompositionSchema, type MotionComposition, type MotionJob } from '../../../../server/src/domain/motionComposition';
import { variantFamily } from '../../../../server/src/domain/variantFamilies';
import type { FilmProject, VersionNode } from '../../types';
import { apiJson, projectRevision } from '../../services/api';
import { toast } from '../../services/toastService';
import { useProjectEditor } from '../../services/projectEditing';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { Button, IconButton } from '../ui/button';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { mediaUrl } from './productionAssembly';

export function MotionAssemblyWorkspace({ project, node, children, onUpdateProject, onSelectNode, initialDescription }: {
  initialDescription?: { job?: MotionJob };
  project: FilmProject; node: VersionNode; children: ReactNode;
  onUpdateProject: (project: FilmProject) => void; onSelectNode: (id: string) => void;
}) {
  const metadata = node.artifacts.metadata!;
  const [sequence, setSequence] = useState<MotionPlacement[]>(metadata.motionSequence);
  const [baseline, setBaseline] = useState(JSON.stringify(metadata.motionSequence));
  const [config, setConfig] = useState<MotionComposition>(metadata.motion);
  const [configBaseline, setConfigBaseline] = useState(JSON.stringify(metadata.motion));
  const [job, setJob] = useState<MotionJob>(), [preview, setPreview] = useState('');
  const [ready, setReady] = useState(false), [playing, setPlaying] = useState(false), [time, setTime] = useState(0), [busy, setBusy] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null), latest = useRef(project); latest.current = project;
  const editor = useProjectEditor(), route = `/api/projects/${project.id}/nodes/${node.id}/motion`;
  const takes = Object.values(project.nodes).filter(n => n.type === 'source.motion');
  const signature = JSON.stringify(sequence), configSignature = JSON.stringify(config);
  const incomingSequence = JSON.stringify(metadata.motionSequence), incomingConfig = JSON.stringify(metadata.motion);
  const duration = sequence.reduce((total, s) => total + s.durationSec, 0);
  const valid = motionSequenceSchema.safeParse(sequence).success && sequence.every(s => s.trimStartSec + s.durationSec <= (project.nodes[s.takeId]?.artifacts.metadata?.motion?.durationSec ?? 0) + 0.00001);
  const configValid = motionCompositionSchema.safeParse(config).success;
  const saveSequence = async () => {
    if (signature === baseline) return true;
    if (!valid) { toast.error('Keep each Motion placement inside its source Take duration.'); return false; }
    try {
      const result = await apiJson<{ project: FilmProject }>(route + '/sequence', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0, sequence }) });
      latest.current = result.project; onUpdateProject(result.project); setBaseline(signature); setPreview(''); return true;
    } catch { return false; }
  };
  const saveConfig = async () => {
    if (configSignature === configBaseline) return true;
    try {
      const result = await apiJson<{ project: FilmProject }>(route, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0, composition: config }) });
      latest.current = result.project; onUpdateProject(result.project); setConfigBaseline(configSignature); setPreview(''); return true;
    } catch { return false; }
  };
  useHudDraft(signature !== baseline, saveSequence, { signature, valid });
  useHudDraft(configSignature !== configBaseline, saveConfig, { signature: configSignature, valid: configValid });
  useEffect(() => {
    if (signature === baseline) { setSequence(metadata.motionSequence); setBaseline(JSON.stringify(metadata.motionSequence)); }
    if (configSignature === configBaseline) { setConfig(metadata.motion); setConfigBaseline(JSON.stringify(metadata.motion)); }
    setPreview('');
  }, [incomingSequence, incomingConfig]);
  const load = async () => {
    const value = initialDescription ?? await apiJson<{ job?: MotionJob }>(route); setJob(value.job); setPreview(value.job?.previewUrl ?? ''); return value;
  };
  useEffect(() => { void load().catch(e => toast.error(e.message)); }, [route, project.revision]);
  useEffect(() => {
    if (job?.status !== 'running') return;
    const timer = setInterval(() => { void load().then(async value => {
      if (value.job?.status === 'complete') { const fresh = await apiJson<FilmProject>(`/api/projects/${project.id}`); onUpdateProject(fresh); }
    }).catch(e => toast.error(e.message)); }, 700);
    return () => clearInterval(timer);
  }, [job?.status, route]);
  useEffect(() => { if (job?.error) toast.error(job.error); }, [job?.id, job?.error]);
  useEffect(() => {
    setReady(false); setPlaying(false); setTime(0);
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.data?.channel !== 'shotgraph-motion') return;
      if (event.data.type === 'ready') setReady(true);
      if (event.data.type === 'time' && Number.isFinite(event.data.time)) setTime(event.data.time);
      if (event.data.type === 'error') toast.error(String(event.data.message));
    };
    addEventListener('message', receive); return () => removeEventListener('message', receive);
  }, [preview]);
  const flush = () => editor ? editor.save(async () => {}) : (async () => await saveSequence() && await saveConfig())();
  const run = async (action: 'prepare' | 'render' | 'export') => {
    setBusy(true);
    try {
      if (!await flush()) return;
      const value = await apiJson<{ job?: MotionJob; folder?: string }>(route + '/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0 }) });
      if (value.job) setJob(value.job);
      if (value.folder) toast.success('Editable composition exported to ' + value.folder);
    } catch { /* Transport reports operation failures. */ } finally { setBusy(false); }
  };
  const send = (type: string, t?: number) => frame.current?.contentWindow?.postMessage({ channel: 'shotgraph-motion', type, time: t }, '*');
  const running = busy || job?.status === 'running';
  const variants = variantFamily(project.nodes, node.id);
  const updatePlacement = (id: string, patch: Partial<MotionPlacement>) => setSequence(items => items.map(s => s.id === id ? { ...s, ...patch } : s));
  const move = (index: number, delta: number) => setSequence(items => { const result = [...items]; [result[index], result[index + delta]] = [result[index + delta], result[index]]; return result; });
  return <div className="flex size-full min-h-0 flex-col bg-app" data-testid="motion-assembly-workspace">
    <header className="flex min-h-11 flex-wrap items-center gap-3 border-b border-subtle px-4 py-2 text-sm">
      <strong>Motion · {node.title}</strong>
      {variants.length > 1 && <Select value={node.id} onValueChange={id => { void flush().then(saved => { if (saved) onSelectNode(id); }); }}><SelectTrigger aria-label="Motion Variant" className="w-36"><SelectValue /></SelectTrigger><SelectContent>{variants.map(n => <SelectItem key={n.id} value={n.id}>{n.variantLabel}</SelectItem>)}</SelectContent></Select>}
      <span className="text-text-muted">{sequence.length} Motion Takes · {duration.toFixed(2)}s</span>
      <div className="ml-auto flex flex-wrap gap-2"><Button size="sm" variant="secondary" disabled={running || !sequence.length || !valid || !configValid} onClick={() => void run('prepare')}>Prepare composition</Button><Button size="sm" disabled={running || !sequence.length || !valid || !configValid} onClick={() => void run('render')}>Render Motion</Button></div>
    </header>
    <div className="flex min-h-0 flex-1"><div className="min-w-0 flex-1">{children}</div>
      <aside aria-label="Motion composition inspector" className="flex w-[480px] max-w-[50vw] shrink-0 flex-col gap-4 overflow-y-auto border-l border-subtle bg-card p-4 text-sm">
        <div className="relative mx-auto w-full shrink-0 overflow-hidden rounded-lg bg-black" style={{ aspectRatio: `${config.width}/${config.height}`, width: `min(100%, ${42 * config.width / config.height}vh)`, maxWidth: `${420 * config.width / config.height}px` }}>
          {preview ? <iframe ref={frame} src={preview} title="Whole Motion preview" sandbox="allow-scripts" allow="autoplay" className="absolute inset-0 size-full border-0" /> : <div className="flex size-full items-center justify-center px-8 text-center text-white/70">Add Motion Takes, then prepare the complete composition.</div>}
        </div>
        <div className="flex items-center gap-3"><Button size="sm" variant="secondary" disabled={!ready} onClick={() => { send(playing ? 'pause' : 'play'); setPlaying(!playing); }}>{playing ? 'Pause' : 'Play'}</Button><input aria-label="Composition time" type="range" className="min-w-0 flex-1" min="0" max={duration} step={1/config.fps} value={time} disabled={!ready} onChange={e => { const t = Number(e.target.value); setTime(t); send('seek', t); }} /><output className="tabular-nums">{time.toFixed(2)}s</output></div>
        {job && <div role="status" className="space-y-2 text-xs text-text-muted"><p>{job.message}</p>{job.status === 'running' && <><progress aria-label="Composition progress" value={job.progress} max="1" className="w-full" /><Button size="sm" variant="secondary" onClick={() => void apiJson(route + '/job', { method: 'DELETE' }).catch(() => {})}>Cancel</Button></>}</div>}
        <section className="space-y-3"><h2 className="font-semibold">Motion Takes</h2><p className="text-xs leading-relaxed text-text-muted">Each Take retains its editable source and Shot planning. Arrange the complete composition here.</p>
          <Select value="" disabled={running} onValueChange={takeId => setSequence(items => [...items, { id: crypto.randomUUID(), takeId, trimStartSec: 0, durationSec: project.nodes[takeId].artifacts.metadata!.motion.durationSec }])}><SelectTrigger aria-label="Add Motion Take"><SelectValue placeholder="Add a planned Motion Take" /></SelectTrigger><SelectContent>{takes.map(take => <SelectItem key={take.id} value={take.id}>{take.title} · {project.nodes[take.shotId!]?.title}</SelectItem>)}</SelectContent></Select>
          {!sequence.length && <p className="py-4 text-xs text-text-muted">Create a Motion Take from a Shot, then connect or add it here.</p>}
          <ol className="space-y-3">{sequence.map((placement, index) => {
            const take = project.nodes[placement.takeId], shot = project.nodes[take?.shotId ?? ''], scene = project.scenes.find(s => s.id === take?.sceneId), family = variantFamily(project.nodes, placement.takeId);
            return <li key={placement.id} className="space-y-2 border-t border-subtle pt-3" data-testid="motion-placement">
              <div className="flex items-start justify-between gap-2"><div className="min-w-0"><h3 className="truncate font-semibold">{take?.title}</h3><p className="text-xs text-text-muted">{scene?.name} / {shot?.title}</p></div><div className="flex gap-1"><IconButton size="icon-sm" variant="quiet" label="Move Take earlier" disabled={running || index === 0} onClick={() => move(index,-1)}><ArrowUp /></IconButton><IconButton size="icon-sm" variant="quiet" label="Move Take later" disabled={running || index === sequence.length-1} onClick={() => move(index,1)}><ArrowDown /></IconButton><IconButton size="icon-sm" variant="quiet" label="Remove Motion Take" disabled={running} onClick={() => setSequence(items => items.filter(s => s.id !== placement.id))}><Trash2 /></IconButton></div></div>
              {family.length > 1 && <Select value={placement.takeId} disabled={running} onValueChange={takeId => updatePlacement(placement.id, { takeId, trimStartSec: 0, durationSec: Math.min(placement.durationSec, project.nodes[takeId].artifacts.metadata!.motion.durationSec) })}><SelectTrigger aria-label="Motion Take Variant"><SelectValue /></SelectTrigger><SelectContent>{family.map(t => <SelectItem key={t.id} value={t.id}>{t.variantLabel} · {t.title}</SelectItem>)}</SelectContent></Select>}
              <fieldset disabled={running} className="grid grid-cols-2 gap-3"><label className="grid gap-1 text-xs">Source start (s)<Input aria-label={`Source start ${index+1}`} type="number" min="0" step={1/config.fps} value={placement.trimStartSec} onChange={e => updatePlacement(placement.id,{trimStartSec:Number(e.target.value)})} /></label><label className="grid gap-1 text-xs">Duration (s)<Input aria-label={`Duration ${index+1}`} type="number" min={1/config.fps} step={1/config.fps} value={placement.durationSec} onChange={e => updatePlacement(placement.id,{durationSec:Number(e.target.value)})} /></label></fieldset>
              <Button size="sm" variant="quiet" onClick={() => void flush().then(saved => { if (saved) onSelectNode(take.id); })}><ExternalLink className="size-3.5" />Inspect Take source</Button>
            </li>;
          })}</ol>
          {!valid && <p className="text-xs text-danger">Keep every placement inside its source Take duration.</p>}
          {signature !== baseline && <Button size="sm" variant="secondary" disabled={!valid || running} onClick={() => void saveSequence()}>Save composition</Button>}
        </section>
        <details className="border-t border-subtle pt-3"><summary className="cursor-pointer font-semibold">Output settings</summary><div className="mt-3 grid grid-cols-3 gap-3">{(['width','height','fps'] as const).map(key => <label key={key} className="grid gap-1 text-xs">{{width:'Width',height:'Height',fps:'FPS'}[key]}<Input type="number" value={config[key]} disabled={running} onChange={e=>setConfig(c=>({...c,[key]:Number(e.target.value)}))}/></label>)}</div></details>
        <Button size="sm" variant="secondary" disabled={running || !sequence.length} onClick={() => void run('export')}>Export editable composition</Button>
        {node.artifacts.mediaUrl && <section className="space-y-2 border-t border-subtle pt-3"><h2 className="font-semibold">Rendered Motion {node.isStale ? '· Out of date' : ''}</h2><video controls src={mediaUrl(project.id,node.artifacts.mediaUrl)} className="w-full rounded-lg"/><p className="text-xs text-text-muted">Connect this rendered output to Video. Its Shot and Scene provenance is retained.</p></section>}
      </aside>
    </div>
  </div>;
}
