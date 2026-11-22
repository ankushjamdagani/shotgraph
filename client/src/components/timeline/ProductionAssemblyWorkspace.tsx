import { variantFamily, variantRoot } from '../../../../server/src/domain/variantFamilies';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { FilmProject, WorkingCut } from '../../types';
import { apiFetch, apiJson } from '../../services/api';
import { useProjectEditor } from '../../services/projectEditing';
import { activeWorkingCutId } from '../canvas/workingCuts';
import { WorkingCutControls } from '../canvas/WorkingCutControls';
import type { TimelineRequest } from '../canvas/workingCuts';
import { AssemblyWorkspace } from './AssemblyWorkspace';
import { AssemblyPreview } from './AssemblyPreview';
import { overruns } from './assemblyModel';
import {
  emptyAssembly,
  readAssembly,
  writeAssembly,
  type AssemblyDocument,
} from './productionAssembly';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '../ui/dialog';
import { DropdownMenuItem } from '../ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';

export function ProductionAssemblyWorkspace(props: {
  project: FilmProject;
  children: ReactNode;
  onUpdateProject: (project: FilmProject) => void;
  onSelectNode: (id: string) => void;
  selectedNodeId: string | null;
  timelineRequest?: TimelineRequest;
  safeAreas?: boolean;
  onOpenDaVinciExport?: () => void;
}) {
  const cutId = activeWorkingCutId(props.project);
  // A cut switch remounts the controller only after registered drafts have flushed.
  return (
    <CutWorkspace
      key={props.project.id + ':' + props.project.activeScriptId + ':' + cutId}
      {...props}
      cutId={cutId}
    />
  );
}
function CutWorkspace({
  project,
  cutId,
  children,
  onUpdateProject,
  onSelectNode,
  selectedNodeId,
  timelineRequest,
  safeAreas,
  onOpenDaVinciExport,
}: {
  project: FilmProject;
  cutId?: string;
  children: ReactNode;
  onUpdateProject: (project: FilmProject) => void;
  onSelectNode: (id: string) => void;
  selectedNodeId: string | null;
  timelineRequest?: TimelineRequest;
  safeAreas?: boolean;
  onOpenDaVinciExport?: () => void;
}) {
  const editor = useProjectEditor();
  const base = project.workingCutSequence.cuts[cutId ?? ''];
  const initial = base ? readAssembly(project, base) : structuredClone(emptyAssembly);
  const latest = useRef(project);
  latest.current = project;
  const draft = useRef(initial);
  const baseline = useRef(JSON.stringify(initial));
  const baselineDocument = useRef(initial);
  const external = useRef(JSON.stringify(initial));
  const editing = useRef(false);
  const inFlight = useRef<Promise<boolean> | undefined>(undefined);
  const [epoch, setEpoch] = useState(0);
  const [error, setError] = useState('');
  const [importing, setImporting] = useState(false);
  const [picker, setPicker] = useState<'audio' | 'overlay'>();
  const [deliveryReview, setDeliveryReview] = useState(false);
  const [deliveryResult, setDeliveryResult] = useState('');
  const [mode, setMode] = useState<'video' | 'three'>('video');
  const [, render] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const valid = () =>
    draft.current.lanes.every(
      (l) => !!(draft.current.laneNames[l] ?? l).trim(),
    ) &&
    draft.current.shots.every(
      (s) =>
        s.duration > 0 &&
        (s.sourceDuration === undefined ||
          (s.trimStart ?? 0) + s.duration <=
            s.sourceDuration + 1 / latest.current.fps),
    ) &&
    draft.current.items.every(
      (i) =>
        i.duration > 0 &&
        i.start >= 0 &&
        (i.fadeIn ?? i.fade) + (i.fadeOut ?? i.fade) <= i.duration + 0.00001 &&
        (i.sourceDuration === undefined ||
          i.kind === 'text' ||
          (i.sourceStart ?? 0) + i.duration <=
            i.sourceDuration + 1 / latest.current.fps),
    );
  const dirty = () => baseline.current !== JSON.stringify(draft.current);
  const save = useCallback(async (): Promise<boolean> => {
    if (inFlight.current) {
      const ok = await inFlight.current;
      if (!ok) return false;
    }
    if (!dirty()) return true;
    if (!cutId || editing.current || !valid()) return false;
    const captured = draft.current;
    const current = latest.current;
    const cut = current.workingCutSequence.cuts[cutId];
    if (!cut) return false;
    const operation = (async () => {
      try {
        const { cut: changed, sources: allSources } = writeAssembly(
          current,
          cut,
          captured,
        );
        const oldSources = writeAssembly(
          current,
          cut,
          baselineDocument.current,
        ).sources;
        const sources = allSources.filter(
          (source) =>
            !current.nodes[source.id] ||
            JSON.stringify(oldSources.find((old) => old.id === source.id)) !==
              JSON.stringify(source),
        );
        const result = await apiJson<{ project: FilmProject }>(
          `/api/projects/${current.id}/working-cuts/${cutId}`,
          {
            method: 'PATCH',
            errorToast: false,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              revision: current.revision ?? 0,
              cut: changed,
              sources,
            }),
          },
        );
        latest.current = result.project;
        baseline.current = JSON.stringify(captured);
        baselineDocument.current = captured;
        external.current = JSON.stringify(
          readAssembly(
            result.project,
            result.project.workingCutSequence!.cuts[cutId],
          ),
        );
        onUpdateProject(result.project);
        setError('');
        editor?.refresh();
        return true;
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : 'Could not save the cut.',
        );
        return false;
      }
    })();
    inFlight.current = operation;
    const result = await operation;
    inFlight.current = undefined;
    if (result && dirty() && !editing.current) return save();
    return result;
  }, [cutId, editor, onUpdateProject]);
  const schedule = useCallback(() => {
    clearTimeout(timer.current);
    if (!editing.current)
      timer.current = setTimeout(() => {
        void save();
      }, 450);
  }, [save]);
  const changed = useCallback(
    (doc: AssemblyDocument) => {
      draft.current = doc;
      render((n) => n + 1);
      editor?.refresh();
      schedule();
    },
    [editor, schedule],
  );
  useEffect(() => {
    const key = 'assembly:' + cutId;
    editor?.register(key, {
      dirty,
      valid,
      save,
      focus: () =>
        document
          .querySelector<HTMLElement>('[aria-label="Assembly timeline"]')
          ?.focus(),
    });
    return () => {
      clearTimeout(timer.current);
      editor?.register(key);
    };
  }, [editor, cutId, save]);
  // Server acknowledgements never overwrite local edits; clean external history changes do refresh.
  useEffect(() => {
    const displayCut = base;
    if (!displayCut || inFlight.current || dirty()) return;
    const incoming = JSON.stringify(readAssembly(project, displayCut));
    if (incoming !== external.current) {
      external.current = incoming;
      baseline.current = incoming;
      draft.current = readAssembly(project, displayCut);
      baselineDocument.current = draft.current;
      setEpoch((n) => n + 1);
    }
  }, [project.revision, base]);
  const refreshFrom = (next: FilmProject) => {
    latest.current = next;
    const doc = readAssembly(next, next.workingCutSequence!.cuts[cutId!]);
    draft.current = doc;
    baselineDocument.current = doc;
    baseline.current = JSON.stringify(doc);
    external.current = baseline.current;
    setEpoch((n) => n + 1);
    onUpdateProject(next);
    editor?.refresh();
  };
  const flush = async () => (editor ? editor.save(async () => {}) : save());
  const addShot = (nodeId: string) => {
    const current = latest.current;
    const choices = current.variantChoices?.[cutId ?? current.activeScriptId ?? 'project'] ?? {};
    nodeId = choices[variantRoot(current.nodes, nodeId)] ?? nodeId;
    const node = current.nodes[nodeId];
    if (!node?.sceneId) return;
    const preferred = Object.values(choices).map(id => current.nodes[id]).filter(n => n?.shotId === nodeId && ['footage'].includes(n.stage));
    const video = preferred.find(n => n.type !== 'take.threejs');
    const three = preferred.find(n => n.type === 'take.threejs');
    const durations = [video, three].map(n => Number(n?.artifacts.metadata?.durationSec)).filter(n => n > 0);
    const shot = {
      id: crypto.randomUUID(),
      nodeId,
      sceneId: node.sceneId,
      scene:
        latest.current.scenes.find((s) => s.id === node.sceneId)?.name ??
        'Scene',
      name: node.title,
      duration: Math.min(node.plannedDurationSec ?? 3, ...durations),
      take: video?.title ?? three?.title ?? 'Choose take',
      takeId: video?.id, threeTakeId: three?.id,
      videoSourceDuration: video?.artifacts.metadata?.durationSec,
      threeSourceDuration: three?.artifacts.metadata?.durationSec,
      trimStart: 0,
    };
    const placeholderIndex = draft.current.shots.findIndex(
      (s) => (s.placeholder) && s.sceneId === node.sceneId,
    );
    const at =
      placeholderIndex >= 0
        ? placeholderIndex - 1
        : draft.current.shots.reduce(
            (last, s, index) => (s.sceneId === node.sceneId ? index : last),
            -1,
          );
    const shots = draft.current.shots.filter(
      (s) => !(s.placeholder) || s.sceneId !== node.sceneId,
    );
    shots.splice(at < 0 ? shots.length : at + 1, 0, shot);
    changed({ ...draft.current, shots });
    setEpoch((n) => n + 1);
  };
  const addScene = async (sceneId: string) => {
    if (!(await flush()) || !cutId) return;
    const current = latest.current,
      cut = current.workingCutSequence!.cuts[cutId];
    const scene = current.scenes.find((s) => s.id === sceneId);
    if (!scene) return;
    const next: WorkingCut = {
      ...cut,
      scenes: [
        ...cut.scenes,
        { sceneId, shots: [] },
      ],
    };
    try {
      const result = await apiJson<{ project: FilmProject }>(
        `/api/projects/${current.id}/working-cuts/${cutId}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ revision: current.revision ?? 0, cut: next }),
        },
      );
      refreshFrom(result.project);
    } catch (cause) {
      setError(String(cause));
    }
  };
  const placeSource = async (nodeId: string) => {
    if (!cutId || !picker) return;
    const node = latest.current.nodes[nodeId];
    const kind = picker;
    const lane =
      draft.current.lanes.find((id) => draft.current.laneKinds[id] === kind) ??
      crypto.randomUUID();
    const doc: AssemblyDocument = {
      ...draft.current,
      lanes: draft.current.lanes.includes(lane)
        ? draft.current.lanes
        : [...draft.current.lanes, lane],
      laneNames: {
        ...draft.current.laneNames,
        [lane]:
          draft.current.laneNames[lane] ||
          (kind === 'audio' ? 'Audio' : 'Overlays'),
      },
      laneKinds: { ...draft.current.laneKinds, [lane]: kind },
    };
    const temporaryCut = writeAssembly(
      latest.current,
      latest.current.workingCutSequence!.cuts[cutId],
      doc,
    ).cut;
    temporaryCut.layers.push({
      id: crypto.randomUUID(),
      nodeId,
      kind: kind === 'audio' ? 'sound' : 'overlay',
      laneId: lane,
      offsetSec: 0,
      durationSec: Math.min(3, node.artifacts.metadata?.durationSec ?? 3),
    });
    const nextDoc = readAssembly(latest.current, temporaryCut);
    nextDoc.items = nextDoc.items.map(
      (item) => draft.current.items.find((old) => old.id === item.id) ?? item,
    );
    changed(nextDoc);
    setPicker(undefined);
    setEpoch((n) => n + 1);
  };
  const importFile = async (file: File, placementId?: string) => {
    if (!cutId || !(await flush())) return;
    setImporting(true);
    try {
      const audio = file.type.startsWith('audio'),
        image = file.type.startsWith('image');
      const duration = image
        ? 3
        : await new Promise<number>((resolve, reject) => {
            const media = document.createElement(audio ? 'audio' : 'video');
            const url = URL.createObjectURL(file);
            const finish = () => {
              clearTimeout(timeout);
              URL.revokeObjectURL(url);
              media.removeAttribute('src');
              media.load();
            };
            const timeout = setTimeout(() => {
              finish();
              reject(new Error('Media metadata could not be read.'));
            }, 15000);
            media.onloadedmetadata = () => {
              const value = media.duration;
              finish();
              Number.isFinite(value) && value > 0
                ? resolve(value)
                : reject(new Error('Invalid media duration.'));
            };
            media.onerror = () => {
              finish();
              reject(new Error('Unsupported or unreadable media.'));
            };
            media.src = url;
          });
      const query = new URLSearchParams({
        filename: file.name,
        duration: String(duration),
        ...(placementId ? { placementId } : {}),
      });
      const response = await apiFetch(
        `/api/projects/${project.id}/working-cuts/${cutId}/import?${query}`,
        {
          method: 'POST',
          errorToast: false,
          headers: { 'Content-Type': 'application/octet-stream' },
          body: file,
        },
      );
      refreshFrom((await response.json()).project);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };
  const coverage = draft.current.shots.map((shot) => {
    const node =
      project.nodes[(mode === 'video' ? shot.takeId : shot.threeTakeId) ?? ''];
    return {
      name: shot.name,
      missing:
        mode === 'video'
          ? !node?.artifacts.mediaUrl
          : !node?.artifacts.metadata?.three,
      stale: !!node?.isStale,
    };
  });
  const warnings = draft.current.items.filter((item) =>
    overruns(draft.current.shots, item),
  );
  const exportThree = async () => {
    if (!(await flush())) return;
    try {
      const result = await apiJson<{ folder: string }>('/api/export/threejs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          revision: latest.current.revision,
          allowStale: coverage.some((c) => c.stale),
        }),
      });
      setDeliveryResult('3D sequence exported to ' + result.folder);
      setDeliveryReview(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '3D delivery failed.');
    }
  };
  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      aria-busy={importing}
    >
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 border-b border-subtle px-3 py-1 text-xs text-danger"
        >
          {error}
          <Button
            size="sm"
            variant="quiet"
            onClick={() => {
              editor?.clearFailure();
              void save();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {importing && (
        <p role="status" className="px-3 py-2 text-xs">
          Importing media…
        </p>
      )}
      <div
        className="flex min-h-0 flex-1 flex-col"
        inert={importing || undefined}
      >
        <AssemblyWorkspace
          key={epoch}
          canEdit={!!base}
          request={timelineRequest}
          production
          initial={draft.current}
          fps={project.fps}
          onChange={changed}
          onEditing={(value) => {
            editing.current = value;
            if (!value) schedule();
          }}
          selectedSource={selectedNodeId}
          onSelectSource={onSelectNode}
          onImport={importFile}
          onPickSource={setPicker}
          takeOptions={(shot) =>
            Object.values(project.nodes)
              .filter(
                (n) =>
                  n.shotId === shot.nodeId &&
                  n.sceneId === shot.sceneId &&
                  (n.type === 'take.threejs' ||
                    ['footage'].includes(n.stage)),
              )
              .map((n) => ({
                id: n.id,
                title: n.title,
                duration: n.artifacts.metadata?.durationSec,
                three: n.type === 'take.threejs',
              }))
          }
          renderPreview={(doc, time, playing, pause) => (
            <AssemblyPreview
              project={project}
              doc={doc}
              time={time}
              playing={playing}
              onPause={pause}
              mode={mode}
              safeAreas={safeAreas}
            />
          )}
          toolbar={
            <>
              {Object.values(project.nodes).filter(
                (n) => n.stage === 'script' && !n.sceneId,
              ).length > 1 && (
                <Select
                  value={project.activeScriptId ?? ''}
                  onValueChange={async (activeScriptId) => {
                    if (!(await flush())) return;
                    try {
                      const result = await apiJson<{ project: FilmProject }>(
                        `/api/projects/${project.id}`,
                        {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            activeScriptId,
                            revision: latest.current.revision,
                          }),
                        },
                      );
                      onUpdateProject(result.project);
                    } catch (cause) {
                      setError(String(cause));
                    }
                  }}
                >
                  <SelectTrigger
                    aria-label="Working cut script branch"
                    className="h-7 max-w-48"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.values(project.nodes)
                      .filter((n) => n.stage === 'script' && !n.sceneId)
                      .map((n) => (
                        <SelectItem key={n.id} value={n.id}>
                          {n.title}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              )}
              <WorkingCutControls
                project={project}
                onChange={onUpdateProject}
              />
              {base && (
                <Select
                  value={mode}
                  onValueChange={(v) => setMode(v as 'video' | 'three')}
                >
                  <SelectTrigger
                    aria-label="Preview format"
                    className="h-7 w-28"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="video">Video</SelectItem>
                    <SelectItem value="three">Editable 3D</SelectItem>
                  </SelectContent>
                </Select>
              )}
              {base && (
                <Button
                  size="sm"
                  variant="quiet"
                  onClick={async () => {
                    if (await flush()) setDeliveryReview(true);
                  }}
                >
                  Review delivery
                </Button>
              )}
              {!base && (
                <span>
                  {project.activeScriptId
                    ? 'No Working Cut selected.'
                    : 'Select a script to begin assembly.'}
                </span>
              )}
            </>
          }
          addOptions={
            base && (
              <>
                {Object.values(project.nodes)
                  .filter(
                    (n) =>
                      n.stage === 'shot' &&
                      base.scenes.some((s) => s.sceneId === n.sceneId) &&
                      !draft.current.shots.some((s) => variantFamily(project.nodes, n.id).some(member => member.id === s.nodeId)) &&
                      variantFamily(project.nodes, n.id)[0]?.id === n.id,
                  )
                  .map((n) => (
                    <DropdownMenuItem key={n.id} onSelect={() => addShot(n.id)}>
                      {'Add shot: '}
                      {n.title}
                    </DropdownMenuItem>
                  ))}
                {project.scenes
                  .filter(
                    (s) =>
                      s.scriptId === base.scriptId &&
                      !base.scenes.some((p) => {
                        const sceneNode = Object.values(project.nodes).find(n => n.stage === 'scene' && n.sceneId === s.id);
                        return sceneNode ? variantFamily(project.nodes, sceneNode.id).some(n => n.sceneId === p.sceneId) : p.sceneId === s.id;
                      }),
                  )
                  .map((s) => (
                    <DropdownMenuItem
                      key={s.id}
                      onSelect={() => void addScene(s.id)}
                    >
                      Add scene: {s.name}
                    </DropdownMenuItem>
                  ))}
              </>
            )
          }
        >
          {children}
        </AssemblyWorkspace>
      </div>
      {deliveryResult && (
        <p role="status" className="px-3 text-xs text-text-muted">
          {deliveryResult}
        </p>
      )}
      <Dialog open={deliveryReview} onOpenChange={setDeliveryReview}>
        <DialogContent>
          <DialogTitle>Review delivery</DialogTitle>
          <DialogDescription>
            Check the active Working Cut before export.
          </DialogDescription>
          <Select
            value={mode}
            onValueChange={(v) => setMode(v as 'video' | 'three')}
          >
            <SelectTrigger aria-label="Delivery format">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="video">Video · DaVinci Resolve</SelectItem>
              <SelectItem value="three">Editable Three.js</SelectItem>
            </SelectContent>
          </Select>
          {coverage.some((c) => c.missing) && (
            <div role="alert" className="text-sm text-danger">
              Missing coverage
              <ul>
                {coverage
                  .filter((c) => c.missing)
                  .map((c, i) => (
                    <li key={i}>{c.name}</li>
                  ))}
              </ul>
            </div>
          )}
          {warnings.length > 0 && (
            <p role="alert" className="text-sm text-danger">
              Resolve timing warnings before delivery.
            </p>
          )}
          {coverage.some((c) => c.stale) && (
            <p className="text-sm">
              This cut contains out-of-date takes. Exporting confirms their use.
            </p>
          )}
          {mode === 'three' && draft.current.items.length > 0 && (
            <p role="alert" className="text-sm text-danger">
              Editable 3D delivery does not support text, audio, or overlays.
              Use video delivery.
            </p>
          )}
          <Button
            disabled={
              !coverage.length ||
              coverage.some((c) => c.missing) ||
              warnings.length > 0 ||
              (mode === 'three' && draft.current.items.length > 0)
            }
            onClick={async () => {
              if (mode === 'three') await exportThree();
              else if (await flush()) {
                setDeliveryReview(false);
                onOpenDaVinciExport?.();
              }
            }}
          >
            {mode === 'video'
              ? 'Open Resolve export'
              : 'Export editable Three.js'}
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!picker}
        onOpenChange={(open) => {
          if (!open) setPicker(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>
            Place {picker === 'audio' ? 'audio' : 'overlay'}
          </DialogTitle>
          <DialogDescription>
            Choose a graph source to place in the active cut.
          </DialogDescription>
          <div className="max-h-80 overflow-y-auto">
            {Object.values(project.nodes)
              .filter((n) =>
                picker === 'audio'
                  ? n.artifacts.audioUrl
                  : n.artifacts.alphaOverlayUrl || n.artifacts.mediaUrl,
              )
              .map((n) => (
                <Button
                  key={n.id}
                  variant="quiet"
                  className="w-full justify-start"
                  onClick={() => void placeSource(n.id)}
                >
                  {n.title}
                </Button>
              ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
