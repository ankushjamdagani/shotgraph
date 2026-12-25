import { SourceFileEditor } from './SourceFileEditor';
import { FixedCompositionPreview } from './FixedCompositionPreview';
import { toast } from '../../services/toastService';
import { variantFamily } from '../../../../server/src/domain/variantFamilies';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { MotionComposition, MotionJob } from '../../../../server/src/domain/motionComposition';
import { motionCompositionSchema } from '../../../../server/src/domain/motionComposition';
import type { FilmProject, VersionNode } from '../../types';
import { mediaUrl } from './productionAssembly';
import { apiJson, projectRevision } from '../../services/api';
import { useSoleSound } from '../../services/soleSound';
import { useProjectEditor } from '../../services/projectEditing';
import { nodeLanguageEngines } from '../canvas/graph/GraphNodeControls';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';

interface Description { composition: MotionComposition; files: { path: string; size: number }[]; beats: { name: string; time: number }[]; job?: MotionJob }
const serialize = (v: unknown) => JSON.stringify(v, (_k, e) => e && typeof e === 'object' && !Array.isArray(e) ? Object.fromEntries(Object.entries(e).sort(([a], [b]) => a.localeCompare(b))) : e);
export function MotionWorkspace({ project, node, children, onUpdateProject, onSelectNode, initialDescription, returnToEditor }: {
  returnToEditor?:()=>void;
  project: FilmProject; node: VersionNode; children: ReactNode; initialDescription?: Description;
  onUpdateProject: (project: FilmProject) => void; onSelectNode: (id: string) => void;
}) {
  const initial = node.artifacts.metadata!.motion as MotionComposition;
  const [composition, setComposition] = useState(initial), [baseline, setBaseline] = useState(serialize(initial));
  const [parameters, setParameters] = useState(JSON.stringify(initial.parameters, null, 2));
  const [description, setDescription] = useState<Description>(), [job, setJob] = useState<MotionJob>();
  const [preview, setPreview] = useState(''), [ready, setReady] = useState(false), [playing, setPlaying] = useState(false), [time, setTime] = useState(0);
  const [folder, setFolder] = useState(''), [file, setFile] = useState(''), [content, setContent] = useState(''), [fileBaseline, setFileBaseline] = useState('');
  const [fileLoading, setFileLoading] = useState(false), [fileError, setFileError] = useState('');
  const fileRequest = useRef<AbortController | undefined>(undefined);
  const [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => { if (error) toast.error(error); }, [error]);
  const frame = useRef<HTMLIFrameElement>(null), latest = useRef(project); latest.current = project;
  const editor = useProjectEditor(), route = `/api/projects/${project.id}/nodes/${node.id}/motion`;
  useEffect(() => () => fileRequest.current?.abort(), [route]);
  const openFile = async (path: string) => {
    if (content !== fileBaseline) { setError('Save the current source file before opening another.'); return; }
    fileRequest.current?.abort();
    const request = new AbortController(); fileRequest.current = request;
    setFile(path); setContent(''); setFileBaseline(''); setFileError(''); setFileLoading(true);
    try {
      const result = await apiJson<{ content: string }>(route + '/file?file=' + encodeURIComponent(path), { signal: request.signal, errorToast: false });
      if (fileRequest.current !== request || request.signal.aborted) return;
      setContent(result.content); setFileBaseline(result.content);
    } catch (failure) {
      if (fileRequest.current !== request || request.signal.aborted) return;
      setFileError(failure instanceof Error ? failure.message : 'Could not load source file.');
    } finally { if (fileRequest.current === request) setFileLoading(false); }
  };
  let parsed = composition, valid = true;
  try { parsed = motionCompositionSchema.parse({ ...composition, parameters: JSON.parse(parameters) }); } catch { valid = false; }
  const signature = serialize(parsed) + (valid ? '' : parameters);
  const save = async () => {
    if (!valid) { setError('Correct the composition settings and parameters JSON before saving.'); return false; }
    if (signature === baseline) return true;
    try { const result = await apiJson<{ project: FilmProject }>(route, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0, composition: parsed }), errorToast: false }); onUpdateProject(result.project); setBaseline(serialize(parsed)); setPreview(''); return true; }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save settings.'); return false; }
  };
  useHudDraft(signature !== baseline, save, { signature, valid });
  const saveFile = async () => {
    if (fileLoading || fileError) return false;
    if (content === fileBaseline) return true;
    try {
      const result = await apiJson<{ project: FilmProject }>(route + '/file', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0, file, content }), errorToast: false });
      onUpdateProject(result.project); setFileBaseline(content); setPreview(''); return true;
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save source.'); return false; }
  };
  useHudDraft(content !== fileBaseline, saveFile, { signature: file + content });

  useEffect(() => { if (signature === baseline && serialize(initial) !== baseline) { setComposition(initial); setParameters(JSON.stringify(initial.parameters, null, 2)); setBaseline(serialize(initial)); } }, [initial, baseline, signature]);
  useEffect(() => { if (job?.error) toast.error(job.error); }, [job?.id, job?.error]);
  const refreshFlight = useRef<Promise<void> | undefined>(undefined);
  const refreshedJob = useRef('');
  const load = async () => {
    const result = initialDescription ?? await apiJson<Description>(route, { errorToast: false });
    if (!initialDescription && result.job?.status === 'complete' && refreshedJob.current !== result.job.id) {
      setRefreshing(true);
      refreshFlight.current ??= apiJson<FilmProject>(`/api/projects/${project.id}`).then(fresh => { latest.current = fresh; onUpdateProject(fresh); }).finally(() => { refreshFlight.current = undefined; });
      try { await refreshFlight.current; refreshedJob.current = result.job.id; } finally { setRefreshing(false); }
    }
    setDescription(result); setJob(result.job); setPreview(result.job?.previewUrl ?? ''); return result;
  };
  useEffect(() => { void load().catch(e => setError(e.message)); }, [route, node.artifacts.metadata?.motionSourceRoot, node.artifacts.metadata?.motion]);
  useEffect(() => {
    if (job?.status !== 'running') return;
    const timer = setInterval(() => { void load().catch(e => setError(e.message)); }, 700);
    return () => clearInterval(timer);
  }, [job?.status, route]);
  useEffect(() => {
    setReady(false); setPlaying(false); setTime(0);
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.data?.channel !== 'shotgraph-motion') return;
      if (event.data.type === 'ready') setReady(true);
      if (event.data.type === 'time' && Number.isFinite(event.data.time)) setTime(event.data.time);
      if (event.data.type === 'error') setError(String(event.data.message));
    };
    addEventListener('message', receive); return () => removeEventListener('message', receive);
  }, [preview]);
  const send = (type: string, value?: number) => frame.current?.contentWindow?.postMessage({ channel: 'shotgraph-motion', type, time: value }, '*');
  useSoleSound(playing, () => { send('pause'); setPlaying(false); });
  const family = variantFamily(project.nodes, node.id);
  const run = async (action: string, extra: object = {}) => {
    setError(''); setBusy(true);
    try {
      if (editor ? !await editor.save(async () => {}) : (!await save() || !await saveFile())) return;
      const result = await apiJson<{ project?: FilmProject; job?: MotionJob }>(route + '/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0, ...extra }), errorToast: false });
      if (result.project) { onUpdateProject(result.project); setPreview(''); await load(); }
      if (result.job) setJob(result.job);
    } catch (e) { setError(e instanceof Error ? e.message : 'Motion operation failed.'); } finally { setBusy(false); }
  };
  const exportSource = async () => {
    setError('');
    try {
      if (editor ? !await editor.save(async () => {}) : (!await save() || !await saveFile())) return;
      const result = await apiJson<{ folder: string }>(route + '/export', { method: 'POST' });
      setNotice('Source exported to ' + result.folder);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not export source.'); }
  };
  const changeEngine = async (modelEngine: string) => {
    try {
      if (editor && !await editor.save(async () => {})) return;
      const result = await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/nodes/${node.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ modelEngine, modelName: '' }) });
      onUpdateProject(result.project);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not change model.'); }
  };
  const running = busy || refreshing || fileLoading || job?.status === 'running';
  const shot = project.nodes[node.shotId!], scene = project.scenes.find(s => s.id === shot?.sceneId);
  const patch = (value: Partial<MotionComposition>) => setComposition(c => ({ ...c, ...value }));
  return <div className="flex size-full min-h-0 flex-col bg-app" data-testid="motion-workspace">
    <div className="flex min-h-11 flex-wrap items-center gap-3 border-b border-border-subtle px-4 py-2 text-sm">
      <>{returnToEditor&&<Button size="sm" variant="quiet" onClick={returnToEditor}>Back to timeline</Button>}</><strong>Code take · {node.title}</strong>
      {family.length > 1 && <Select value={node.id} onValueChange={id => { void (async () => { if (!editor || await editor.save(async () => {})) onSelectNode(id); })(); }}><SelectTrigger aria-label="Motion Variant" className="w-36"><SelectValue /></SelectTrigger><SelectContent>{family.map(n => <SelectItem key={n.id} value={n.id}>{n.variantLabel}</SelectItem>)}</SelectContent></Select>}
<span className="text-text-muted">{node.variantLabel ?? 'Variant A'} · {scene?.name} / {shot?.title}</span>
      <div className="ml-auto flex flex-wrap gap-2"><Select value={node.modelEngine} disabled={running} onValueChange={value => void changeEngine(value)}><SelectTrigger aria-label="Motion model" className="h-8 w-40"><SelectValue /></SelectTrigger><SelectContent>{!nodeLanguageEngines.some(([engine]) => engine === node.modelEngine) && <SelectItem value={node.modelEngine} disabled>Choose a language model</SelectItem>}{nodeLanguageEngines.map(([engine, name]) => <SelectItem key={engine} value={engine}>{name}</SelectItem>)}</SelectContent></Select><Button size="sm" disabled={running || !valid} onClick={() => void run('generate', { fresh: job?.action !== 'generate' || job.status !== 'failed' })}>{job?.action === 'generate' && job.status === 'failed' ? 'Retry generation' : 'Generate from Shot'}</Button><Button size="sm" variant="secondary" disabled={running || !description?.files.length || !valid} onClick={() => void run('prepare')}>Prepare preview</Button><Button size="sm" disabled={running || !description?.files.length || !valid} onClick={() => void run('render')}>Render output</Button></div>
    </div>
    <div className="flex min-h-0 flex-1"><div className="min-w-0 flex-1">{children}</div>
      <aside className="flex w-[460px] max-w-[50vw] shrink-0 flex-col overflow-y-auto border-l border-border-subtle bg-card p-4 text-sm">
        <div className="relative mx-auto w-full shrink-0 overflow-hidden rounded bg-black" style={{ aspectRatio: `${composition.width}/${composition.height}`, width: `min(100%, ${42 * composition.width / composition.height}vh)`, maxWidth: `${420 * composition.width / composition.height}px` }}>
          {preview ? <FixedCompositionPreview frame={frame} src={preview} width={composition.width} height={composition.height} /> : <div className="flex size-full items-center justify-center p-6 text-center text-white/70">Generate or import this Shot’s code take, then prepare its preview.</div>}
        </div>
        <div className="my-3 flex items-center gap-3"><Button size="sm" variant="secondary" disabled={!ready} onClick={() => { send(playing ? 'pause' : 'play'); setPlaying(!playing); }}>{playing ? 'Pause' : 'Play'}</Button><input aria-label="Motion time" type="range" min="0" max={composition.durationSec} step={1 / composition.fps} value={time} disabled={!ready} className="min-w-0 flex-1" onChange={e => { const t = Number(e.target.value); setTime(t); send('seek', t); }} /><output className="tabular-nums">{time.toFixed(2)}s</output></div>
        {!!description?.beats.length && <div className="mb-3 flex flex-wrap gap-1">{description.beats.map((beat, i) => <Button size="sm" variant="ghost" key={i} disabled={!ready} onClick={() => { setTime(beat.time); send('seek', beat.time); }}>{beat.name} · {beat.time}s</Button>)}</div>}
        {job && <div role="status" className="mb-3 space-y-2"><p>{job.message}</p>{job.timeoutMs && <p className="text-xs text-text-muted">Generation budget: {Math.round(job.timeoutMs / 1000)} seconds</p>}{job.status === 'failed' && <details><summary>Failure details</summary><p className="break-words text-xs">Job {job.id} · {job.provider ?? 'Motion'} · {job.errorCode ?? 'ERROR'} · {Math.round((job.elapsedMs ?? 0) / 1000)} seconds elapsed</p></details>}{job.status === 'running' && <><progress aria-label="Motion progress" value={job.progress} max="1" className="w-full" /><Button size="sm" variant="secondary" onClick={() => void apiJson(route + '/job', { method: 'DELETE' })}>Cancel</Button></>}</div>}
        {notice && <p role="status" className="mb-3 break-words text-text-muted">{notice}</p>}
        {node.artifacts.mediaUrl && <section className="mb-4 space-y-2"><h3 className="font-semibold">Rendered output {node.isStale ? '· Out of date' : ''}</h3><video controls src={mediaUrl(project.id, node.artifacts.mediaUrl)} className="w-full rounded" /><p className="text-text-muted">Use this rendered code take directly in a Video timeline.</p></section>}
        <details open className="border-t border-border-subtle py-3"><summary className="cursor-pointer font-semibold">Composition</summary><fieldset disabled={running} className="mt-3 space-y-3">
          <label className="grid gap-1">Runtime<Select value={composition.runtime} onValueChange={v => patch({ runtime: v as MotionComposition['runtime'] })}><SelectTrigger aria-label="Motion runtime"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="web">Web / Three.js</SelectItem><SelectItem value="remotion">Remotion</SelectItem></SelectContent></Select></label>
          <label className="grid gap-1">{composition.runtime === 'web' ? 'HTML entry' : 'Component module'}<Input value={composition.entry} onChange={e => patch({ entry: e.target.value })} /></label>
          {composition.runtime === 'remotion' && <label className="grid gap-1">Component export<Input value={composition.exportName} onChange={e => patch({ exportName: e.target.value })} /></label>}
          <div className="grid grid-cols-2 gap-3">{(['durationSec', 'fps', 'width', 'height'] as const).map(key => <label className="grid gap-1" key={key}>{{ durationSec: 'Duration (seconds)', fps: 'FPS', width: 'Width', height: 'Height' }[key]}<Input type="number" value={composition[key]} onChange={e => patch({ [key]: Number(e.target.value) })} /></label>)}</div>
          <label className="grid gap-1">Audio file (optional)<Input value={composition.audioFile ?? ''} onChange={e => patch({ audioFile: e.target.value || undefined })} /></label>
          <label className="grid gap-1">Composition parameters (JSON)<textarea aria-label="Composition parameters" value={parameters} onChange={e => setParameters(e.target.value)} className="min-h-24 w-full rounded border border-border-subtle bg-app p-2 font-mono text-xs" /></label>
          <Button size="sm" variant="secondary" disabled={!valid || signature === baseline} onClick={() => void save()}>Save settings</Button>
        </fieldset></details>
        <details className="border-t border-border-subtle py-3"><summary className="cursor-pointer font-semibold">Source project</summary><div className="mt-3 space-y-3"><p className="text-text-muted">Import a project folder. A separate editable source snapshot is kept for each Variant. Web scenes expose SIM.render(t), renderFrame(t), or render(t). Remotion uses the exported composition component.</p><Button size="sm" variant="secondary" disabled={running || !description?.files.length} onClick={() => void exportSource()}>Export source project</Button><Input aria-label="Source project folder" placeholder="/absolute/path/to/composition" value={folder} onChange={e => setFolder(e.target.value)} /><Button size="sm" variant="secondary" disabled={running || !folder.trim() || !valid} onClick={() => void run('import', { sourcePath: folder.trim(), composition: parsed })}>Import source folder</Button><Button size="sm" variant="secondary" disabled={running || !description?.files.some(f => f.path === 'package.json')} onClick={() => void run('prepare', { install: true })}>Install dependencies & prepare</Button>
          {!!description?.files.length && <Select value={file} onValueChange={value => void openFile(value)}><SelectTrigger aria-label="Source file"><SelectValue placeholder="Inspect a source file" /></SelectTrigger><SelectContent>{description.files.map(f => <SelectItem key={f.path} value={f.path}>{f.path}</SelectItem>)}</SelectContent></Select>}
          {file && <SourceFileEditor value={content} loading={fileLoading} error={fileError} disabled={busy || refreshing || job?.status === 'running'} dirty={content !== fileBaseline} onChange={setContent} onRetry={() => void openFile(file)} onSave={() => void saveFile()} />}
        </div></details>
        <details className="border-t border-border-subtle py-3"><summary className="cursor-pointer font-semibold">Inherited planning</summary><div className="mt-3 space-y-2"><p>{scene?.name} · {shot?.title}</p><p className="whitespace-pre-wrap text-text-muted">{shot?.prompt}</p>{shot?.shotContextOverrides && <pre className="whitespace-pre-wrap text-xs">{JSON.stringify(shot.shotContextOverrides, null, 2)}</pre>}<p className="whitespace-pre-wrap">{node.prompt}</p></div></details>
      </aside>
    </div>
  </div>;
}
