import { angleOptions } from '../../../../server/src/domain/storyboard';
import { panelPreview, timingPlan } from '../../../../server/src/domain/panelTiming';
import { preferredDialogueTake } from '../../../../server/src/domain/voiceContracts';
import { availableVideoSource, videoSourceDuration } from '../../../../server/src/domain/videoSources';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { frameRate, framesToSeconds, timelineIssues, timelineFrames, emptyTimeline, type DeliveryProfile, type TimelineColorSpace, type TimelineDocument } from '../../../../server/src/domain/timeline';
import { SUPPORTED_PROJECT_FPS, normalizeProjectFps } from '../../../../server/src/domain/timebase';
import type { MotionJob } from '../../../../server/src/domain/motionComposition';
import type { FilmProject, VersionNode } from '../../types';
import { apiJson, projectRevision } from '../../services/api';
import { toast } from '../../services/toastService';
import { useProjectEditor } from '../../services/projectEditing';
import { useHudDraft } from '../canvas/graph/HudDraftContext';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '../ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select';
import { resolveActiveSoundTake } from '../../../../server/src/domain/audio';
import { DropdownMenuItem } from '../ui/dropdown-menu';
import { AssemblyWorkspace } from './AssemblyWorkspace';
import { CutVersionMenu } from './CutVersionMenu';
import { MusicLibraryDialog } from '../canvas/hud/MusicLibraryDialog';
import { TimelinePreviewSurface } from './TimelinePreviewSurface';
import { readAssembly, writeAssembly, emptyAssembly, mediaUrl, previewVideoSources, forcePictureLayer, type AssemblyDocument } from './productionAssembly';
import { pictureLayers, type PictureLayer } from '../../../../server/src/domain/planPicture';
import { timelineSources, editorSources } from './editorAdapters';
import type { TimelineRequest } from '../canvas/workingCuts';
export function TimelineEditorWorkspace({ project, node, children, onUpdateProject, onSelectNode, selectedNodeId, request, safeAreas, onToggleSafeAreas, onOpenDaVinciExport, onInspectSource, initialStatus }: {
    project: FilmProject;
    node?: VersionNode;
    children: ReactNode;
    onUpdateProject: (p: FilmProject) => void;
    onSelectNode: (id: string) => void;
    selectedNodeId?: string | null;
    request?: TimelineRequest;
    safeAreas?: boolean;
    onToggleSafeAreas?: () => void;
    onOpenDaVinciExport?: () => void;
    onInspectSource?: (id: string, beatId?: string) => void;
    initialStatus?: {
        previewUrl?: string;
        job?: MotionJob;
    };
}) {
    const base = node ? project.timelines[node.id] : undefined, adapter = timelineSources;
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
    const [epoch, setEpoch] = useState(0), [editing, setEditing] = useState(false), [busy, setBusy] = useState(false), [preview, setPreview] = useState(initialStatus?.previewUrl), [mediaKey, setMediaKey] = useState<string>(), [job, setJob] = useState<MotionJob | undefined>(initialStatus?.job);
    const [picker, setPicker] = useState<'audio' | 'overlay'>(), [settingsOpen, setSettingsOpen] = useState(false);
    const [readyPreview, setReadyPreview] = useState<string>();
    const [musicOpen, setMusicOpen] = useState(false);
    const assetPictures = Object.values(project.assets ?? {}).flatMap((asset) => asset.variants
        .filter((variant) => variant.media?.mediaUrl).map((variant) => ({ asset, variant })));
    const placeAsset = async (assetId: string, variantId: string) => {
        if (!(await flush())) return;
        const result = await apiJson<{ project: FilmProject }>(route + '/asset-overlay', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0, assetId, variantId }) });
        onUpdateProject(result.project);
        setPicker(undefined);
    };
    // Viewing only: force one picture layer across the cut (timed storyboard, animatic, keyframes, takes).
    const [pictureLayer, setPictureLayer] = useState<PictureLayer | 'best'>('best');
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
    // Bumped whenever `baseline` moves: the project can arrive (live update) before the save response sets it.
    const [baselineVersion, setBaselineVersion] = useState(0);
    const route = `/api/projects/${project.id}/timelines/${node?.id ?? ''}`, editor = useProjectEditor();
    let document: TimelineDocument = base ?? emptyTimeline(settings.fps, settings.width, settings.height), valid = true;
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
                setBaselineVersion(v => v + 1);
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
    const timing = timingPlan(project, document);
    const chooseAngle = async (placementId: string, planId: string) => {
        if (!node || !await flush()) return;
        setBusy(true);
        try {
            const result = await apiJson<{ project: FilmProject }>(route + '/placements/' + encodeURIComponent(placementId) + '/angle', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ planId, baseRevision: projectRevision(project.id) || latest.current.revision || 0 }),
            });
            onUpdateProject(result.project);
        } catch { /* Transport reports errors. */ }
        finally { setBusy(false); }
    };
    const writeTiming = async () => {
        if (!node || !await flush()) return;
        setBusy(true);
        try {
            const fresh = await apiJson<FilmProject>(`/api/projects/${project.id}`);
            const cut = fresh.timelines[node.id];
            if (!cut) return;
            const { changed, ambiguous } = timingPlan(fresh, cut);
            const list = [
                ...changed.map(row => `${row.planId} · ${row.fromSec.toFixed(2)} s → ${row.toSec.toFixed(2)} s${row.needsReapproval ? ' · needs re-approval' : ''}`),
                ...ambiguous.map(row => `${row.planId} · skipped (multiple placements)`),
            ];
            if (!changed.length || !window.confirm(['Write timing to the shot list?', ...list].join('\n'))) return;
            const result = await apiJson<{ changed: unknown[] }>(route + '/timing-writeback', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ baseRevision: fresh.revision ?? 0 }),
            });
            onUpdateProject(await apiJson<FilmProject>(`/api/projects/${project.id}`));
            toast.success(`Updated timing for ${result.changed.length} shot plans.`);
        } catch { /* Transport reports errors. */ }
        finally { setBusy(false); }
    };
    const load = async () => { const value = initialStatus ?? await apiJson<{
        job?: MotionJob;
        previewUrl?: string;
    }>(route + '/status'); setJob((current) => value.job ?? current); setPreview((current) => value.previewUrl ?? current); return value; };
    useEffect(() => { if (!node || initialStatus)
        return; void load().catch(e => toast.error(e.message)); }, [route]);
    // The media key changes with the server's session, so fetch it again for every prepared preview.
    useEffect(() => {
        if (!preview) return;
        let current = true;
        void apiJson<{ key: string }>(`/api/projects/${encodeURIComponent(project.id)}/media-key`, { errorToast: false })
            .then(({ key }) => { if (current) setMediaKey(key); })
            .catch(() => undefined);
        return () => { current = false; };
    }, [project.id, preview]);
    useEffect(() => { if (job?.status !== 'running' || initialStatus)
        return; const timer = setInterval(() => { void load().then(async (result) => { if (result.job?.status === 'complete' && result.job.action === 'render') {
        const fresh = await apiJson<FilmProject>(`/api/projects/${project.id}`);
        latest.current = fresh;
        onUpdateProject(fresh);
    } }).catch(e => toast.error(e.message)); }, 700); return () => clearInterval(timer); }, [job?.status, route]);
    useEffect(() => {
        if (job?.status === 'failed' && job.error) toast.error(job.error);
        if (job?.status === 'complete' && job.action === 'render' && job.message) toast.info(job.message);
    }, [job?.id, job?.status]);
    const run = async (action: 'prepare' | 'export' | 'source-export') => { if (!node)
        return; setBusy(true); if (action === 'prepare') setPrepareError(undefined); try {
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
    catch (err) {
        if (action === 'prepare') setPrepareError(err instanceof Error ? err.message : 'Preview preparation failed.');
    }
    finally {
        setBusy(false);
    } };
    const place = async (sourceId: string, kind: 'main' | 'layer', take?: { itemId: string; takeId: string }) => { if (!node || !await flush())
        return; try {
        const result = await apiJson<{
            project: FilmProject;
        }>(route + '/place-source', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0, sourceId, kind, ...take }) });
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
        if (n.editorialAudio || n.filmTimelineSource) return false;
        return n.stage !== 'script' && !n.type?.startsWith('editor.') && Boolean(n.artifacts.audioUrl);
    });
    const activeScript = (project.activeScriptId ? project.nodes[project.activeScriptId] : undefined)
        ?? Object.values(project.nodes).find((n) => n.stage === 'script');
    const scriptDialogueTakes = activeScript?.stage === 'script'
        ? (activeScript.artifacts?.scenes ?? []).flatMap((scene) =>
            (scene.elements ?? []).flatMap((beat) => {
                if (beat.kind !== 'dialogue') return [];
                const take = preferredDialogueTake(beat);
                if (!take) return [];
                return [{
                    itemId: beat.id,
                    takeId: take.id,
                    sourceId: activeScript.id,
                    title: `${beat.speaker} · ${beat.line}`,
                }];
            }),
        )
        : [];
    const soundCueTakes = Object.values(project.nodes).flatMap((source) =>
        source.soundItems?.flatMap((cue) => {
            const take = resolveActiveSoundTake(cue.spec);
            return take ? [{ itemId: cue.id, takeId: take.id, sourceId: source.id, title: `${cue.title} · ${take.label}` }] : [];
        }) ?? [],
    );
    const editorialTakes = [...scriptDialogueTakes, ...soundCueTakes];
    const addMain = (sourceId: string) => { const n = project.nodes[sourceId], shot = project.nodes[n.shotId ?? ''], scene = project.scenes.find(s => s.id === n.sceneId); setView(old => ({ ...old, shots: [...old.shots.filter(s => !s.placeholder || s.sceneId !== n.sceneId), { id: crypto.randomUUID(), nodeId: n.shotId, sceneId: n.sceneId, takeId: n.id, scene: scene?.name ?? 'Imported media', name: shot?.title ?? n.title, duration: adapter.duration(n) ?? 5, take: n.title, trimStart: 0, sourceDuration: adapter.duration(n), volume: 100 }] })); };
    const importFile = async (file: File, placementId?: string) => {
        if (!node || !await flush())
            return;
        setBusy(true);
        try {
            const image = file.type.startsWith('image'), audio = file.type.startsWith('audio');
            const duration = image ? 5 : await new Promise<number>((resolve, reject) => { const el = window.document.createElement(audio ? 'audio' : 'video'), url = URL.createObjectURL(file); const finish = () => { clearTimeout(timer); URL.revokeObjectURL(url); el.removeAttribute('src'); el.load(); }; const timer = setTimeout(() => { finish(); reject(new Error('Media metadata could not be read.')); }, 15000); el.onloadedmetadata = () => { const d = el.duration; finish(); Number.isFinite(d) && d > 0 ? resolve(d) : reject(new Error('Invalid media duration.')); }; el.onerror = () => { finish(); reject(new Error('Media could not be read.')); }; el.src = url; });
            const main = adapter.importMain(file) || image;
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
    const sourceKey = JSON.stringify([...new Set([...view.shots.flatMap(s => s.takeId ? [s.takeId] : []), ...view.items.map(i => i.nodeId ?? i.id)])].sort().map(id => { const n = project.nodes[id]; return [id, n?.type, n?.artifacts.mediaUrl, n?.artifacts.audioUrl, n?.artifacts.alphaOverlayUrl, n?.artifacts.metadata?.motionSourceRoot, n?.artifacts.metadata?.motion, panelPreview(project, id)]; }));
    // Before any shot has media (storyboard and previs work) there is nothing to render, so skip the preview job.
    const hasRenderableSource = (JSON.parse(sourceKey) as unknown[][]).some(entry => entry.slice(2).some(Boolean));
    const [prepareError, setPrepareError] = useState<string>();
    const preparedKey = useRef('');
    useEffect(() => {
        if (!node || initialStatus || !hasRenderableSource || job?.status === 'running' || signature !== baseline.current || preparedKey.current === sourceKey)
            return;
        preparedKey.current = sourceKey;
        setPrepareError(undefined);
        void apiJson<{
            job: MotionJob;
        }>(route + '/prepare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0 }) }).then(value => {setJob(value.job);if(value.job.previewUrl)setPreview(value.job.previewUrl);}).catch((err: unknown) => {
            setPrepareError(err instanceof Error ? err.message : 'Preview preparation failed.');
        });
    }, [sourceKey, project.revision, signature, job?.status, baselineVersion]);
    const running = busy || job?.status === 'running';
    const [openingError, setOpeningError] = useState(false);
    const [openAttempt, setOpenAttempt] = useState(0);
    useEffect(() => {
        if (base?.filmSources || initialStatus) return;
        let active = true;
        void apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/film-timeline`, { method: 'POST' })
            .then(({ project }) => { if (active) onUpdateProject(project); })
            .catch(() => { if (active) setOpeningError(true); });
        return () => { active = false; };
    }, [project.id, base?.filmSources, openAttempt]);
    const [sourceUpdateId, setSourceUpdateId] = useState<string>();
    const replacementId = sourceUpdateId && base?.filmAlternatives?.[sourceUpdateId];
    const replacement = replacementId ? project.nodes[replacementId] : undefined;
    const oldAudio = view.items.find((clip) => clip.id === sourceUpdateId);
    const rate = frameRate(settings.fps);
    const sourceDuration = replacement ? videoSourceDuration(replacement) : undefined;
    const available = sourceDuration === undefined ? undefined : Math.floor((sourceDuration - (oldAudio?.sourceStart ?? 0)) * rate) / rate;
    const shorter = !!oldAudio && available !== undefined && available < oldAudio.duration - 0.00001;
    const applySourceUpdate = () => {
        if (!replacement || !sourceUpdateId || (available !== undefined && available < 1 / rate)) return;
        setView((current) => ({
            ...current,
            shots: current.shots.map((clip) => clip.id === sourceUpdateId ? {
                ...clip, thumbnail: undefined, takeId: replacement.id, name: replacement.title, take: replacement.title,
                nodeId: project.nodes[clip.nodeId ?? '']?.stage === 'shot' ? clip.nodeId : replacement.id,
            } : clip),
            items: current.items.map((clip) => {
                if (clip.id !== sourceUpdateId) return clip;
                const duration = Math.min(clip.duration, available ?? clip.duration);
                const fadeIn = Math.min(clip.fadeIn ?? 0, duration);
                return { ...clip, nodeId: replacement.id, name: replacement.title, placeholder: false,
                    duration, sourceDuration, fadeIn, fadeOut: Math.min(clip.fadeOut ?? 0, duration - fadeIn),
                    source: replacement.artifacts.audioUrl ? mediaUrl(project.id, replacement.artifacts.audioUrl) : undefined };
            }),
        }));
        setSourceUpdateId(undefined);
    };
    const configControls = <><Button size="sm" variant="quiet" disabled={!node} onClick={() => setSettingsOpen(true)}>Output settings</Button><Button size="sm" variant="secondary" disabled={!node || running || !valid} onClick={() => void run('prepare')}>Prepare preview</Button><Button size="sm" disabled={!node || running || !valid || !timelineFrames(document)} onClick={() => void run('export')}>{settings.deliveryProfile === 'prores_422_hq' ? 'Export ProRes MOV' : 'Export MP4'}</Button><Button size="sm" variant="quiet" disabled={!node || running} onClick={() => void run('source-export')}>Export sources</Button></>;
    return <div className="flex size-full min-h-0 flex-col bg-app" data-testid="timeline-editor-workspace">
  {node && job?.status === 'running' && <div role="status" className="flex h-10 min-w-0 shrink-0 items-center gap-3 border-b border-subtle px-3 py-1 text-xs text-text-muted"><span className="truncate">{job?.message??'Timeline'}</span>{job?.status === 'running' && <><progress aria-label="Export progress" value={job.progress} max="1" className="w-32"/><Button size="sm" variant="quiet" onClick={() => void apiJson(route + '/job', { method: 'DELETE' }).catch(() => { })}>Cancel</Button></>}</div>}
  <AssemblyWorkspace key={node?.id} documentScope={String(epoch)} layoutId={project.id} canEdit={!!node && !busy && !(job?.status === 'running' && job.action === 'render')} initial={view} document={view}
    safeAreas={safeAreas} onToggleSafeAreas={onToggleSafeAreas}
    defaultTitleSize={Math.max(8, Math.round(Math.min(settings.width, settings.height) * 32 / 720))}
    playbackReady={!!preview && readyPreview === preview}
    sourceUpdate={(placementId) => {
        const clip = base?.sequence.find(entry => entry.id === placementId);
        const origin = clip?.panelOrigin;
        const options = origin ? angleOptions(project.nodes[origin.ownerId]?.shotList ?? [], origin.itemId) : [];
        return <>
          {options.length > 0 && <Select disabled={running} value={clip?.angle ?? ''} onValueChange={id => void chooseAngle(placementId, id)}>
            <SelectTrigger aria-label={`Angles (${options.length})`}>Angles ({options.length})</SelectTrigger>
            <SelectContent>{options.map(panel => <SelectItem key={panel.id} value={panel.id}>
              {panel.label || panel.coverage || panel.id} · {panel.shotType ?? 'Shot'}{panel.coverageDefault ? ' (default)' : ''}
            </SelectItem>)}</SelectContent>
          </Select>}
          {base?.filmAlternatives?.[placementId] && <Button size="sm" variant="secondary"
        onClick={() => setSourceUpdateId(placementId)}>Update available</Button>}
        </>;
    }}
    production fps={frameRate(settings.fps)} onChange={changed} onEditing={setEditing} selectedSource={selectedNodeId} onSelectSource={(id) => onSelectNode(project.nodes[id]?.filmTimelineSource?.ownerId ?? project.nodes[id]?.editorialAudio?.ownerId ?? id)} onOpenSource={onInspectSource ? (id) => {
        const origin = project.nodes[id]?.filmTimelineSource;
        if (origin && project.nodes[origin.ownerId]) {
            onInspectSource(origin.ownerId, origin.itemId);
            return;
        }
        const source = project.nodes[id]?.editorialAudio;
        const owner = source && project.nodes[source.ownerId];
        const itemExists = source?.kind === 'dialogue'
            ? owner?.artifacts?.scenes?.some((s) => s.elements?.some((el) => el.id === source.itemId && el.kind === 'dialogue'))
            : owner?.soundItems?.some((cue) => cue.id === source?.itemId);
        if (source && itemExists) onInspectSource(source.ownerId, source.itemId);
        else onInspectSource(id);
    } : undefined} onImport={importFile} onPickSource={setPicker} audioOptions={audioPlaceables.map(n => ({ id: n.id, title: n.title, duration: videoSourceDuration(n) }))} onReplaceAudio={replaceAudio} request={request} takeOptions={shot => editorSources(project, shot.nodeId).map(n => ({ id: n.id, title: n.title, duration: adapter.duration(n) }))} renderPreview={(assembly, time, playing, pause, screening) => {
        if (!node) return <p className="max-w-60 px-3 text-center text-sm text-text-muted">
            {openingError ? 'Timeline could not be opened.' : 'Opening timeline…'}
        </p>;
        let live = document; try {
        live = writeAssembly(project, { ...(base ?? document), ...settings }, assembly).cut;
    }
    catch { /* Keep the last valid frame while a field is being edited. */ }
    const keyed = (file: string) => { const url = new URL(mediaUrl(project.id, file), window.location.origin); url.searchParams.set('key', mediaKey ?? ''); return url.href; };
    const forced = pictureLayer !== 'best' && mediaKey ? forcePictureLayer(project, live, pictureLayer, keyed) : undefined;
    if (forced) live = forced.document;
    if (screening.muted) live = { ...live,
        sequence: live.sequence.map((clip) => ({ ...clip, volume: 0 })),
        layers: live.layers.map((layer) => ({ ...layer, volume: 0 })),
    };
    return <TimelinePreviewSurface
      url={preview}
      document={live}
      time={time}
      playing={playing}
      onPause={pause}
      onReadyChange={ready => {
        setReadyPreview(ready ? preview : undefined);
        if (ready) setPrepareError(undefined);
      }}
      preparing={job?.status === 'running' && job?.action === 'prepare'}
      prepareError={prepareError ?? (job?.status === 'failed' && job?.action === 'prepare' ? job.error || 'Preview preparation failed.' : undefined)}
      onRetryPrepare={() => {
        setPrepareError(undefined);
        preparedKey.current = '';
        void run('prepare');
      }}
      sources={[...(forced?.sources ?? []), ...(mediaKey ? previewVideoSources(project, assembly, window.location.origin, mediaKey) : []), ...assembly.items.filter(i => i.kind === 'text').map(i => ({ id: i.nodeId ?? i.id, kind: 'text' as const, text: i.text, font: i.font, size: i.size, color: i.color, align: i.align }))]}
      safeAreas={screening.guides}
    />; }} toolbar={<>
        {node && base?.filmSources && <CutVersionMenu project={project} cutId={node.id} flush={flush} onUpdateProject={onUpdateProject} />}
        {node && <Select value={pictureLayer} onValueChange={(value) => setPictureLayer(value as PictureLayer | 'best')}>
          <SelectTrigger aria-label="Picture layer" className="h-7 w-auto gap-1.5 border-0 bg-transparent px-2 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="best">Best available</SelectItem>
            {pictureLayers.map((layer) => <SelectItem key={layer} value={layer}>{{ sketch: 'Sketches', previs: 'Previs', keyframe: 'Keyframes', take: 'Takes' }[layer]} only</SelectItem>)}
          </SelectContent>
        </Select>}
        {node && <span className="text-xs tabular-nums text-text-muted">
          Target {project.targetDurationSec}s · Timeline {framesToSeconds(timelineFrames(document), document.fps).toFixed(1)}s
        </span>}
        {node && timing.changed.length > 0 &&
          <Button size="sm" disabled={busy || !valid} onClick={() => void writeTiming()}>Write timing to shot list ({timing.changed.length})</Button>}
        {node && timing.ambiguous.length > 0 &&
          <span className="text-xs">Multiple placements skipped · {timing.ambiguous.map(row => row.planId).join(', ')}</span>}
        {node && configControls}
        {node?.artifacts.mediaUrl && <a download href={mediaUrl(project.id, node.artifacts.mediaUrl)} className="text-xs underline underline-offset-4">Download last export{node.isStale ? ' (out of date)' : ''}</a>}
        {node && onOpenDaVinciExport && <Button size="sm" variant="quiet" onClick={() => void flush().then(saved => { if (saved) onOpenDaVinciExport(); })}>DaVinci handoff</Button>}
        {openingError && <Button size="sm" onClick={() => { setOpeningError(false); setOpenAttempt((attempt) => attempt + 1); }}>Retry opening timeline</Button>}
    </>} addOptions={<><DropdownMenuItem onSelect={() => setMusicOpen(true)}>Add music…</DropdownMenuItem>{editorSources(project).map(n => <DropdownMenuItem key={n.id} onSelect={() => addMain(n.id)}>Add {adapter.sourceLabel}: {n.title}</DropdownMenuItem>)}{project.scenes.map(scene => <DropdownMenuItem key={scene.id} onSelect={() => { const shots = Object.values(project.nodes).filter(n => n.stage === 'shot' && n.sceneId === scene.id); setView(v => ({ ...v, shots: [...v.shots, ...(shots.length ? shots.map(n => ({ id: crypto.randomUUID(), nodeId: n.id, sceneId: scene.id, scene: scene.name, name: n.title, duration: n.plannedDurationSec ?? scene.targetDurationSec, take: 'Choose take', volume: 100 })) : [{ id: crypto.randomUUID(), sceneId: scene.id, scene: scene.name, name: scene.name, duration: scene.targetDurationSec, take: 'Add a shot', placeholder: true }])] })); }}>Add scene: {scene.name}</DropdownMenuItem>)}</>}>{children}</AssemblyWorkspace>
  {node && <MusicLibraryDialog open={musicOpen} onOpenChange={setMusicOpen} disabled={busy} useLabel="Add to timeline" onUse={async (musicTrackId) => {
    if (!(await flush())) return;
    const result = await apiJson<{ project: FilmProject }>(route + '/music', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision: projectRevision(project.id) || latest.current.revision || 0, musicTrackId }) });
    onUpdateProject(result.project);
  }} />}
  <Dialog open={!!sourceUpdateId} onOpenChange={(open) => { if (!open) setSourceUpdateId(undefined); }}>
    <DialogContent>
      <DialogTitle>Update clip source</DialogTitle>
      <DialogDescription>{shorter && available !== undefined
          ? available < 1 / rate ? 'The new take ends before the current source trim. Adjust the trim before updating.'
          : `This take fits ${available.toFixed(2)}s of the current ${oldAudio.duration.toFixed(2)}s clip. Shorten this clip in place?`
          : 'Use the new source at the current placement and timing.'}</DialogDescription>
      <Button disabled={!replacement || (available !== undefined && available < 1 / rate)} onClick={applySourceUpdate}>
        {shorter ? 'Shorten and update' : 'Update clip'}
      </Button>
    </DialogContent>
  </Dialog>
  <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}><DialogContent><DialogTitle>Timeline output settings</DialogTitle><DialogDescription>Timing is stored in output frames. Source trims retain their original source time.</DialogDescription><div className="grid grid-cols-3 gap-3">{(['width', 'height'] as const).map(key => <label key={key} className="grid gap-1 text-sm">{{ width: 'Width', height: 'Height' }[key]}<Input aria-label={`Output ${key}`} type="number" value={settings[key]} onChange={e => setSettings(s => ({ ...s, [key]: Number(e.target.value) }))}/></label>)}<label className="grid gap-1 text-sm">FPS<Select value={String(normalizeProjectFps(settings.fps))} onValueChange={v => setSettings(s => ({ ...s, fps: Number(v) }))}><SelectTrigger aria-label="Output fps"><SelectValue /></SelectTrigger><SelectContent>{SUPPORTED_PROJECT_FPS.map(rate => <SelectItem key={rate} value={String(rate)}>{rate === 23.976 ? '23.976 (24000/1001)' : rate === 29.97 ? '29.97 (30000/1001)' : rate === 59.94 ? '59.94 (60000/1001)' : `${rate} fps`}</SelectItem>)}</SelectContent></Select></label></div><div className="grid grid-cols-2 gap-3"><label className="grid gap-1 text-sm">Delivery profile<Select value={settings.deliveryProfile} onValueChange={v => setSettings(s => ({ ...s, deliveryProfile: v as DeliveryProfile }))}><SelectTrigger aria-label="Delivery profile"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="h264_review">H.264 Review (MP4 8-bit 4:2:0)</SelectItem><SelectItem value="prores_422_hq">ProRes 422 HQ Master (MOV 10-bit 4:2:2)</SelectItem></SelectContent></Select></label><label className="grid gap-1 text-sm">Color space<Select value={settings.colorSpace} onValueChange={v => setSettings(s => ({ ...s, colorSpace: v as TimelineColorSpace }))}><SelectTrigger aria-label="Output color space"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="rec709">Rec.709</SelectItem><SelectItem value="srgb">sRGB</SelectItem><SelectItem value="rec2020">Rec.2020</SelectItem></SelectContent></Select></label></div><Button disabled={!valid} onClick={() => { void save().then(saved => { if (saved)
        setSettingsOpen(false); }); }}>Save output settings</Button></DialogContent></Dialog>
  <Dialog open={!!picker} onOpenChange={open => { if (!open)
        setPicker(undefined); }}><DialogContent><DialogTitle>Place {picker === 'audio' ? 'audio' : 'visual layer'}</DialogTitle><DialogDescription>Source content stays reusable. Placement timing and transforms belong to this timeline.</DialogDescription><div className="max-h-80 space-y-2 overflow-y-auto">{picker === 'audio' && editorialTakes.map(({ sourceId, title, itemId, takeId }) =>
        <Button key={`${sourceId}:${itemId}`} variant="secondary" className="h-auto min-h-8 w-full justify-start whitespace-normal text-left"
            onClick={() => void place(sourceId, 'layer', { itemId, takeId })}>{title}</Button>)}{(picker === 'audio' ? audioPlaceables : Object.values(project.nodes).filter(n => !n.videoTakeArchived && (!!(n.artifacts.mediaUrl || n.artifacts.alphaOverlayUrl) || n.type === 'source.motion')).filter(n => availableVideoSource(n))).map(n => <Button key={n.id} variant="secondary" className="w-full justify-start" onClick={() => void place(n.id, 'layer')}>{n.title}</Button>)}
        {picker === 'overlay' && assetPictures.length > 0 && <>
          <p className="pt-2 text-xs font-medium text-text-muted">Assets</p>
          {assetPictures.map(({ asset, variant }) => <Button key={`${asset.id}:${variant.id}`} variant="secondary" className="h-auto min-h-10 w-full justify-start gap-3"
              onClick={() => void placeAsset(asset.id, variant.id)}>
            <img src={mediaUrl(project.id, variant.media!.mediaUrl)} alt="" className="size-8 rounded-sm object-contain" />
            {asset.name} · {variant.label}
          </Button>)}
        </>}</div></DialogContent></Dialog>
 </div>;
}
