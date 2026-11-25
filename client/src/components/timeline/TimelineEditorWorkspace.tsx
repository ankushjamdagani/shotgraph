import { resolveSelectedVoiceTake } from '../../../../server/src/domain/voiceContracts';
import { availableVideoSource, videoSourceDuration } from '../../../../server/src/domain/videoSources';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { frameRate, timelineIssues, timelineFrames, emptyTimeline, type DeliveryProfile, type TimelineColorSpace, type TimelineDocument } from '../../../../server/src/domain/timeline';
import { SUPPORTED_PROJECT_FPS, normalizeProjectFps } from '../../../../server/src/domain/timebase';
import type { MotionJob } from '../../../../server/src/domain/motionComposition';
import type { FilmProject, VersionNode, WorkspaceFocusMode } from '../../types';
import { apiJson, projectRevision } from '../../services/api';
import { toast } from '../../services/toastService';
import { useProjectEditor } from '../../services/projectEditing';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { DropdownMenuItem } from '../ui/dropdown-menu';
import { AssemblyWorkspace } from './AssemblyWorkspace';
import { TimelinePreviewSurface } from './TimelinePreviewSurface';
import { readAssembly, writeAssembly, emptyAssembly, mediaUrl, previewVideoSources, type AssemblyDocument } from './productionAssembly';
import { editorAdapters, editorSources } from './editorAdapters';
import type { TimelineRequest } from '../canvas/workingCuts';
export function TimelineEditorWorkspace({ project, node, children, onUpdateProject, onSelectNode, selectedNodeId, request, safeAreas, workspaceFocus, onOpenDaVinciExport, initialStatus }: {
    project: FilmProject;
    node?: VersionNode;
    children: ReactNode;
    onUpdateProject: (p: FilmProject) => void;
    onSelectNode: (id: string) => void;
    selectedNodeId?: string | null;
    request?: TimelineRequest;
    safeAreas?: boolean;
    workspaceFocus?: WorkspaceFocusMode;
    onOpenDaVinciExport?: () => void;
    initialStatus?: {
        previewUrl?: string;
        job?: MotionJob;
    };
}) {
    const base = node ? project.timelines[node.id] : undefined, adapter = editorAdapters[base?.kind ?? 'video'];
    const [view, setView] = useState<AssemblyDocument>(() => base ? readAssembly(project, base) : structuredClone(emptyAssembly));
    const [settings, setSettings] = useState<{
        fps: number;
        width: number;
        height: number;
        deliveryProfile: DeliveryProfile;
        colorSpace: TimelineColorSpace;
    }>(() => ({
        fps: base?.fps ?? project.fps,
        width: base?.width ?? 1280,
        height: base?.height ?? 720,
        deliveryProfile: base?.deliveryProfile ?? 'h264_review',
        colorSpace: base?.colorSpace ?? 'rec709',
    }));
    const [epoch, setEpoch] = useState(0), [editing, setEditing] = useState(false), [busy, setBusy] = useState(false), [preview, setPreview] = useState(initialStatus?.previewUrl), [job, setJob] = useState<MotionJob | undefined>(initialStatus?.job);
    const [picker, setPicker] = useState<'audio' | 'overlay'>(), [settingsOpen, setSettingsOpen] = useState(false), [variantOpen, setVariantOpen] = useState(false), [variantTitle, setVariantTitle] = useState('');
    const [readyPreview, setReadyPreview] = useState<string>();
    const latest = useRef(project);
    latest.current = project;
    const activeSave = useRef<Promise<boolean> | undefined>(undefined);
    const editingRef = useRef(editing);
    editingRef.current = editing;
    const docRef = useRef(view);
    docRef.current = view;
    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const initial = JSON.stringify({ view, settings }), baseline = useRef(initial), external = useRef(JSON.stringify(base ? readAssembly(project,base) : null));
    const signature = JSON.stringify({ view, settings });
    const route = `/api/projects/${project.id}/timelines/${node?.id ?? ''}`, editor = useProjectEditor();
    let document: TimelineDocument = base ?? emptyTimeline(adapter.kind, settings.fps, settings.width, settings.height), valid = true;
    try {
        document = writeAssembly(project, { ...document, ...settings }, view).cut;
        valid = !timelineIssues(document).length && view.shots.every(s => s.duration >= 1 / settings.fps - .00001 && (s.trimStart ?? 0) >= 0 && (s.sourceDuration === undefined || (s.trimStart ?? 0) + s.duration <= s.sourceDuration + 1 / settings.fps));
    }
    catch {
        valid = false;
    }
    const validRef = useRef(valid);
    validRef.current = valid;
    const save = useCallback(async (): Promise<boolean> => {
        if (activeSave.current)
            return activeSave.current;
        if (!node || editingRef.current)
            return false;
        const captured = { view: docRef.current, settings: settingsRef.current }, serialized = JSON.stringify(captured);
        if (serialized === baseline.current)
            return true;
        if (!validRef.current)
            return false;
        const operation = (async () => {
            try {
                const p = latest.current, existing = p.timelines[node.id], result = writeAssembly(p, { ...existing, ...captured.settings }, captured.view);
                const response = await apiJson<{
                    project: FilmProject;
                }>(route, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: projectRevision(p.id) || p.revision || 0, document: result.cut, sources: result.sources }) });
                baseline.current = serialized;
                external.current = JSON.stringify(readAssembly(response.project,response.project.timelines[node.id]));
                latest.current = response.project;
                onUpdateProject(response.project);
                return true;
            }
            catch {
                return false;
            }
        })();
        activeSave.current = operation;
        try {
            return await operation;
        }
        finally {
            activeSave.current = undefined;
        }
    }, [node?.id, route, onUpdateProject]);
    useHudDraft(signature !== baseline.current, save, { signature: signature + String(editing), valid });
    useEffect(() => { if (!base || activeSave.current || JSON.stringify({ view: docRef.current, settings: settingsRef.current }) !== baseline.current)
        return; const incoming = JSON.stringify(readAssembly(project,base)); if (incoming !== external.current) {
        const next = readAssembly(project, base), nextSettings = {
            fps: base.fps,
            width: base.width,
            height: base.height,
            deliveryProfile: base.deliveryProfile ?? ('h264_review' as DeliveryProfile),
            colorSpace: base.colorSpace ?? ('rec709' as TimelineColorSpace),
        };
        setView(next);
        setSettings(nextSettings);
        baseline.current = JSON.stringify({ view: next, settings: nextSettings });
        external.current = incoming;
        setEpoch(n => n + 1);
    } }, [base, project.revision]);
    const changed = useCallback((next: AssemblyDocument) => setView(next), []);
    const flush = () => editor ? editor.save(async () => { }) : save();
    const load = async () => { const value = initialStatus ?? await apiJson<{
        job?: MotionJob;
        previewUrl?: string;
    }>(route + '/status'); setJob(value.job); setPreview(value.previewUrl); return value; };
    useEffect(() => { if (!node || initialStatus)
        return; void load().catch(e => toast.error(e.message)); }, [route]);
    useEffect(() => { if (job?.status !== 'running' || initialStatus)
        return; const timer = setInterval(() => { void load().then(async (result) => { if (result.job?.status === 'complete' && result.job.action === 'render') {
        const fresh = await apiJson<FilmProject>(`/api/projects/${project.id}`);
        latest.current = fresh;
        onUpdateProject(fresh);
    } }).catch(e => toast.error(e.message)); }, 700); return () => clearInterval(timer); }, [job?.status, route]);
    useEffect(() => { if (job?.status === 'failed' && job.error)
        toast.error(job.error); }, [job?.id, job?.status]);
    const run = async (action: 'prepare' | 'export' | 'source-export') => { if (!node)
        return; setBusy(true); try {
        if (!await flush())
            return;
        const result = await apiJson<{
            job?: MotionJob;
            folder?: string;
        }>(route + '/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0 }) });
        if (result.job){setJob(result.job);if(result.job.previewUrl)setPreview(result.job.previewUrl);}
        if (result.folder)
            toast.success('Editable composition exported to ' + result.folder);
    }
    catch { /* Transport reports errors. */ }
    finally {
        setBusy(false);
    } };
    const place = async (sourceId: string, kind: 'main' | 'layer') => { if (!node || !await flush())
        return; try {
        const result = await apiJson<{
            project: FilmProject;
        }>(route + '/place-source', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0, sourceId, kind }) });
        onUpdateProject(result.project);
        setPicker(undefined);
    }
    catch { /* Transport reports errors. */ } };
    const replaceAudio = async (layerId: string, replacementNodeId: string) => {
        if (!node || !await flush()) return;
        try {
            const result = await apiJson<{ project: FilmProject }>(route + '/replace-audio', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0, layerId, replacementNodeId }),
            });
            onUpdateProject(result.project);
            toast.success('Replaced placed audio take.');
        } catch { /* Transport reports errors. */ }
    };
    const audioPlaceables = Object.values(project.nodes).filter((n) => {
        if (n.type === 'gen.voice') return Boolean(resolveSelectedVoiceTake(project.nodes, n.id)?.artifacts.audioUrl);
        return n.stage !== 'script' && !n.type?.startsWith('editor.') && Boolean(n.artifacts.audioUrl);
    });
    const addMain = (sourceId: string) => { const n = project.nodes[sourceId], shot = project.nodes[n.shotId ?? ''], scene = project.scenes.find(s => s.id === n.sceneId); setView(old => ({ ...old, shots: [...old.shots.filter(s => !s.placeholder || s.sceneId !== n.sceneId), { id: crypto.randomUUID(), nodeId: n.shotId, sceneId: n.sceneId, takeId: n.id, scene: scene?.name ?? 'Imported media', name: shot?.title ?? n.title, duration: adapter.duration(n) ?? 5, take: n.title, trimStart: 0, sourceDuration: adapter.duration(n), volume: 100 }] })); };
    const importFile = async (file: File, placementId?: string) => {
        if (!node || !await flush())
            return;
        setBusy(true);
        try {
            const image = file.type.startsWith('image'), audio = file.type.startsWith('audio');
            const duration = image ? 5 : await new Promise<number>((resolve, reject) => { const el = window.document.createElement(audio ? 'audio' : 'video'), url = URL.createObjectURL(file); const finish = () => { clearTimeout(timer); URL.revokeObjectURL(url); el.removeAttribute('src'); el.load(); }; const timer = setTimeout(() => { finish(); reject(new Error('Media metadata could not be read.')); }, 15000); el.onloadedmetadata = () => { const d = el.duration; finish(); Number.isFinite(d) && d > 0 ? resolve(d) : reject(new Error('Invalid media duration.')); }; el.onerror = () => { finish(); reject(new Error('Media could not be read.')); }; el.src = url; });
            const main = adapter.importMain(file);
            const query = new URLSearchParams({ filename: file.name, duration: String(duration), as: main ? 'clip' : 'layer', ...(placementId ? { placementId } : {}) });
            const result = await apiJson<{
                project: FilmProject;
            }>(route + '/import?' + query, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
            onUpdateProject(result.project);
        }
        catch (e) {
            toast.error(e instanceof Error ? e.message : 'Import failed.');
        }
        finally {
            setBusy(false);
        }
    };
    const sourceKey = JSON.stringify([...new Set([...view.shots.flatMap(s => s.takeId ? [s.takeId] : []), ...view.items.map(i => i.nodeId ?? i.id)])].sort().map(id => { const n = project.nodes[id]; return [id, n?.type, n?.artifacts.mediaUrl, n?.artifacts.audioUrl, n?.artifacts.alphaOverlayUrl, n?.artifacts.metadata?.motionSourceRoot, n?.artifacts.metadata?.motion]; }));
    const preparedKey = useRef('');
    useEffect(() => {
        if (!node || initialStatus || job?.status === 'running' || signature !== baseline.current || preparedKey.current === sourceKey)
            return;
        preparedKey.current = sourceKey;
        void apiJson<{
            job: MotionJob;
        }>(route + '/prepare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0 }) }).then(value => {setJob(value.job);if(value.job.previewUrl)setPreview(value.job.previewUrl);}).catch(() => { });
    }, [sourceKey, project.revision, signature, job?.status]);
    const running = busy || job?.status === 'running';
    const roots = Object.keys(project.timelines).filter(id => project.timelines[id].kind === adapter.kind);
    const configControls = <><Button size="sm" variant="quiet" disabled={!node} onClick={() => setSettingsOpen(true)}>Output settings</Button><Button size="sm" variant="secondary" disabled={!node || running || !valid} onClick={() => void run('prepare')}>Prepare preview</Button><Button size="sm" disabled={!node || running || !valid || !timelineFrames(document)} onClick={() => void run('export')}>{settings.deliveryProfile === 'prores_422_hq' ? 'Export ProRes MOV' : 'Export MP4'}</Button><Button size="sm" variant="quiet" disabled={!node || running} onClick={() => void run('source-export')}>Export sources</Button></>;
    return <div className="flex size-full min-h-0 flex-col bg-app" data-testid="timeline-editor-workspace" data-editor-kind={adapter.kind}>
  {node && <div role="status" className="flex h-10 min-w-0 shrink-0 items-center gap-3 border-b border-subtle px-3 py-1 text-xs text-text-muted"><span className="truncate">{job?.message??'Timeline'}</span>{job?.status === 'running' && <><progress aria-label="Export progress" value={job.progress} max="1" className="w-32"/><Button size="sm" variant="quiet" onClick={() => void apiJson(route + '/job', { method: 'DELETE' }).catch(() => { })}>Cancel</Button></>}</div>}
  <AssemblyWorkspace key={node?.id + ':' + epoch} kind={adapter.kind} workspaceFocus={workspaceFocus} canEdit={!!node && !busy && !(job?.status === 'running' && job.action === 'render')} initial={view} document={view} playbackReady={!!preview && readyPreview === preview} production fps={frameRate(settings.fps)} onChange={changed} onEditing={setEditing} selectedSource={selectedNodeId} onSelectSource={onSelectNode} onImport={importFile} onPickSource={setPicker} audioOptions={audioPlaceables.filter(n => n.type !== 'gen.voice').map(n => ({ id: n.id, title: n.title, duration: n.voiceTake?.durationSec ?? videoSourceDuration(n) }))} onReplaceAudio={replaceAudio} request={request} takeOptions={shot => editorSources(project, adapter, shot.nodeId).map(n => ({ id: n.id, title: n.title, duration: adapter.duration(n) }))} renderPreview={(draft, time, playing, pause) => { let live = document; try {
        live = writeAssembly(project, { ...(base ?? document), ...settings }, draft).cut;
    }
    catch { /* Keep the last valid frame while a field is being edited. */ } return <TimelinePreviewSurface url={preview} document={live} time={time} playing={playing} onPause={pause} onReadyChange={ready => setReadyPreview(ready ? preview : undefined)} sources={[...(adapter.kind === 'video' ? previewVideoSources(project, draft, window.location.origin) : []), ...draft.items.filter(i => i.kind === 'text').map(i => ({ id: i.nodeId ?? i.id, kind: 'text' as const, text: i.text, font: i.font, size: i.size, color: i.color, align: i.align }))]} safeAreas={safeAreas}/>; }} toolbar={<><strong className="text-sm">{adapter.label}</strong>{node && <Select value={node.id} onValueChange={id => void flush().then(saved => { if (saved)
        onSelectNode(id); })}><SelectTrigger aria-label={`Active ${adapter.label}`} className="h-8 w-44"><SelectValue /></SelectTrigger><SelectContent>{roots.map(id => <SelectItem key={id} value={id}>{project.nodes[id].title}</SelectItem>)}</SelectContent></Select>}<Button size="sm" variant="quiet" disabled={!node || running} onClick={() => { setVariantTitle(''); setVariantOpen(true); }}>New Variant</Button>{configControls}{node?.artifacts.mediaUrl && <a download href={mediaUrl(project.id, node.artifacts.mediaUrl)} className="text-xs underline underline-offset-4">Download last export{node.isStale ? ' (out of date)' : ''}</a>}{adapter.canHandoff && onOpenDaVinciExport && <Button size="sm" variant="quiet" onClick={() => void flush().then(saved => { if (saved)
        onOpenDaVinciExport(); })}>DaVinci handoff</Button>}{!node && <span className="text-xs text-text-muted">Create a Video or Motion node to begin.</span>}</>} addOptions={<>{editorSources(project, adapter).map(n => <DropdownMenuItem key={n.id} onSelect={() => addMain(n.id)}>Add {adapter.sourceLabel}: {n.title}</DropdownMenuItem>)}{adapter.canAddScenes && project.scenes.map(scene => <DropdownMenuItem key={scene.id} onSelect={() => { const shots = Object.values(project.nodes).filter(n => n.stage === 'shot' && n.sceneId === scene.id); setView(v => ({ ...v, shots: [...v.shots, ...(shots.length ? shots.map(n => ({ id: crypto.randomUUID(), nodeId: n.id, sceneId: scene.id, scene: scene.name, name: n.title, duration: n.plannedDurationSec ?? scene.targetDurationSec, take: 'Choose take', volume: 100 })) : [{ id: crypto.randomUUID(), sceneId: scene.id, scene: scene.name, name: scene.name, duration: scene.targetDurationSec, take: 'Add a shot', placeholder: true }])] })); }}>Add scene: {scene.name}</DropdownMenuItem>)}</>}>{children}</AssemblyWorkspace>
  <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}><DialogContent><DialogTitle>{adapter.label} output settings</DialogTitle><DialogDescription>Timing is stored in output frames. Source trims retain their original source time.</DialogDescription><div className="grid grid-cols-3 gap-3">{(['width', 'height'] as const).map(key => <label key={key} className="grid gap-1 text-sm">{{ width: 'Width', height: 'Height' }[key]}<Input aria-label={`Output ${key}`} type="number" value={settings[key]} onChange={e => setSettings(s => ({ ...s, [key]: Number(e.target.value) }))}/></label>)}<label className="grid gap-1 text-sm">FPS<Select value={String(normalizeProjectFps(settings.fps))} onValueChange={v => setSettings(s => ({ ...s, fps: Number(v) }))}><SelectTrigger aria-label="Output fps"><SelectValue /></SelectTrigger><SelectContent>{SUPPORTED_PROJECT_FPS.map(rate => <SelectItem key={rate} value={String(rate)}>{rate === 23.976 ? '23.976 (24000/1001)' : rate === 29.97 ? '29.97 (30000/1001)' : rate === 59.94 ? '59.94 (60000/1001)' : `${rate} fps`}</SelectItem>)}</SelectContent></Select></label></div><div className="grid grid-cols-2 gap-3"><label className="grid gap-1 text-sm">Delivery profile<Select value={settings.deliveryProfile} onValueChange={v => setSettings(s => ({ ...s, deliveryProfile: v as DeliveryProfile }))}><SelectTrigger aria-label="Delivery profile"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="h264_review">H.264 Review (MP4 8-bit 4:2:0)</SelectItem><SelectItem value="prores_422_hq">ProRes 422 HQ Master (MOV 10-bit 4:2:2)</SelectItem></SelectContent></Select></label><label className="grid gap-1 text-sm">Color space<Select value={settings.colorSpace} onValueChange={v => setSettings(s => ({ ...s, colorSpace: v as TimelineColorSpace }))}><SelectTrigger aria-label="Output color space"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="rec709">Rec.709</SelectItem><SelectItem value="srgb">sRGB</SelectItem><SelectItem value="rec2020">Rec.2020</SelectItem></SelectContent></Select></label></div><Button disabled={!valid} onClick={() => { void save().then(saved => { if (saved)
        setSettingsOpen(false); }); }}>Save output settings</Button></DialogContent></Dialog>
  <Dialog open={!!picker} onOpenChange={open => { if (!open)
        setPicker(undefined); }}><DialogContent><DialogTitle>Place {picker === 'audio' ? 'audio' : 'visual layer'}</DialogTitle><DialogDescription>Source content stays reusable. Placement timing and transforms belong to this timeline.</DialogDescription><div className="max-h-80 space-y-2 overflow-y-auto">{(picker === 'audio' ? audioPlaceables : Object.values(project.nodes).filter(n => !!(n.artifacts.mediaUrl || n.artifacts.alphaOverlayUrl) || adapter.kind === 'motion' && n.type === 'source.motion').filter(n => adapter.kind === 'video' ? availableVideoSource(n) : !n.type?.startsWith('editor.'))).map(n => <Button key={n.id} variant="secondary" className="w-full justify-start" onClick={() => void place(n.id, 'layer')}>{n.type === 'gen.voice' ? `${n.title} (selected take)` : n.title}</Button>)}</div></DialogContent></Dialog>
  <Dialog open={variantOpen} onOpenChange={setVariantOpen}><DialogContent><DialogTitle>Create {adapter.label} Variant</DialogTitle><DialogDescription>The current selection stays active.</DialogDescription><Input aria-label="Variant name" value={variantTitle} onChange={e => setVariantTitle(e.target.value)}/><div className="flex gap-2">{(['copy', 'empty'] as const).map(start => <Button key={start} disabled={!variantTitle.trim() || running} variant={start === 'copy' ? 'primary' : 'secondary'} onClick={() => { void (async () => { if (!node || !await flush())
        return; try {
        const result = await apiJson<{
            project: FilmProject;
        }>(`/api/projects/${project.id}/timelines`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0, sourceId: node.id, title: variantTitle.trim(), start }) });
        onUpdateProject(result.project);
        setVariantOpen(false);
        toast.success('Variant created.');
    }
    catch { /* Transport reports errors. */ } })(); }}>{start === 'copy' ? 'Copy current timeline' : 'Start empty'}</Button>)}</div></DialogContent></Dialog>
 </div>;
}
