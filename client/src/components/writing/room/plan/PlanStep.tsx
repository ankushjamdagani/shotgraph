import { useEffect, useState, type ReactNode } from 'react';
import { Minus, MoreHorizontal, Plus } from 'lucide-react';
import { planCast, shotPlaceId } from '../../../../../../server/src/domain/assets';
import { setHasPlan } from '../../../../../../server/src/domain/builtPlace';
import { dialogueFit, fitDuration } from '../../../../../../server/src/domain/dialogueFit';
import type { ScriptBeat } from '../../../../../../server/src/domain/screenplay';
import { cameraInUseOf, isUntouched, notInSet } from '../../../../../../server/src/domain/shotCameras';
import { needsNoCamera, SIZE_WORDS } from '../../../../../../server/src/domain/shotSpec';
import { SHOT_TYPES, type ShotPlan, type ShotType, type StoryboardFrameStyle } from '../../../../../../server/src/domain/storyboard';
import { apiJson } from '../../../../services/api';
import { listWords } from '../../../../services/cameraMoves';
import { createPanelPrevis } from '../../../../services/createPanelPrevis';
import { useProjectEditor } from '../../../../services/projectEditing';
import { toast } from '../../../../services/toastService';
import type { FilmProject, VersionNode } from '../../../../types';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { isActiveProjectJob, type ProjectJob } from '../../../activity/projectJobs';
import { FRAME_STYLE_OPTIONS } from '../../../canvas/hud/FrameProviderPicker';
import { textModelEngine, useAiAction } from '../../../ai/useAiAction';
import { useCameraActions, useMaking } from '../../../canvas/hud/previs/CameraBar';
import type { useShotListController } from '../../../canvas/hud/shotList/useShotListController';
import { Button, IconButton } from '../../../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '../../../ui/dropdown-menu';
import { OutputRating, traceHref } from '../../../ui/generation-feedback';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../ui/select';
import { coveredLines } from '../../shotRoomModel';
import { OtherCamera } from '../camera/OtherCamera';
import { CompareView } from '../layout/CompareView';
import { FromTheScript } from '../layout/FromTheScript';
import { MakingPicture } from '../layout/MakingPicture';
import { usePhone } from '../../../ui/usePhone';
import { Note } from '../layout/Note';
import { VersionBar } from '../layout/VersionBar';
import { RoomLayout } from '../RoomLayout';
import { planChangeRows } from './planChange';
import { PlanDiagram } from './PlanPicture';
import { SketchPad } from './SketchPad';
import { SketchTools } from './SketchTools';
import { WhereField } from './WhereField';
import { WhoIsIn } from './WhoIsIn';

const field = 'mt-1 block w-full rounded-md border border-control bg-surface p-3 focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus';

/** The Plan step: what the shot shows, in words, with a diagram of it until somebody wants a sketch. */
export function PlanStep({ project, scene, previs, sceneIndex, elements, plan, controller, jobs, hasCamera, busy, flush, buildError, next, onCamera, onFrame, onUndo, onUpdateProject }: {
  project: FilmProject; scene: VersionNode; previs?: VersionNode; sceneIndex: number; elements: ScriptBeat[]; plan: ShotPlan;
  controller: ReturnType<typeof useShotListController>; jobs?: readonly ProjectJob[];
  /** The shot already has one to open. */
  hasCamera: boolean;
  busy: boolean; flush: () => Promise<boolean>; buildError?: string; next?: ReactNode;
  onCamera: () => void; onFrame: () => void;
  /** Undoes the last saved change of the film. */
  onUndo?: () => void;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const { draft, panelJobs, failedFrameUrls } = controller;
  const [drawing, setDrawing] = useState(false);
  const phone = usePhone();
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const [startedAt, setStartedAt] = useState<number>();
  const [file, setFile] = useState<File>();
  const [comparing, setComparing] = useState(false);
  const [against, setAgainst] = useState('');
  const [keepsLength, setKeepsLength] = useState<number>();
  const [changingCamera, setChangingCamera] = useState(false);
  const patch = (changes: Partial<ShotPlan>) => draft.patchPlan(plan.id, changes);
  const ratio = plan.aspectRatio ?? draft.aspectRatio;

  const takes = plan.frameTakes ?? [];
  const sketches = plan.frame && !takes.some(({ id }) => id === plan.frame?.id) ? [plan.frame, ...takes] : takes;
  const at = sketches.findIndex(({ id }) => id === plan.frame?.id);
  const src = resolveMediaPreviewSrc(project.id, plan.frame?.mediaUrl);
  const sketch = src && !failedFrameUrls.has(src) ? src : undefined;

  const local = panelJobs[plan.id];
  // A sketch that was started before somebody left is still on the list of jobs.
  const running = jobs?.find((job) => job.registry === 'plan' && job.nodeId === scene.id && job.planId === plan.id && isActiveProjectJob(job));
  const making = startedAt !== undefined || local?.status === 'queued' || local?.status === 'running' || Boolean(running);
  const jobId = local?.jobId ?? running?.id;
  const error = making ? undefined : local?.error || plan.frameError;
  const editor = useProjectEditor();
  useEffect(() => {
    // This screen owns import retries, so leaving must not replay the upload.
    const state = editor?.getSnapshot();
    if (local?.error && state?.status === 'error' && state.error === local.error && !state.retryable) editor?.clearFailure();
  }, [editor, local?.error]);
  const make = async () => {
    setFile(undefined);
    setStartedAt(Date.now());
    try {
      if (await flush()) await controller.handleGenerateFrame(plan);
    } finally {
      setStartedAt(undefined);
    }
  };
  const importSketch = (image: File, done: () => void) => controller.handleImportFrame(plan, image, done);
  const importFile = (image: File) => {
    setFile(image);
    void importSketch(image, () => setFile(undefined));
  };

  const camera = previs && cameraInUseOf(project, previs, plan.id);
  const saved = scene.shotList?.find(({ id }) => id === plan.id);
  // An untouched camera follows the plan by itself, and typing is not a change yet.
  const changes = camera && saved && !needsNoCamera(saved) && !isUntouched(camera, saved) ? planChangeRows(project, camera, saved) : [];
  const act = useCameraActions({ project, previsId: previs?.id ?? '', planId: plan.id, onUpdateProject, onBusy: setChangingCamera });

  // Only a model that takes pictures can look at the sketch, whatever makes the other cameras of the scene.
  const framingModel = useAiAction(project, 'camera.framing', onUpdateProject, { requireReference: true });
  const placeAsset = project.assets?.[shotPlaceId(project, scene, plan) ?? ''];
  const beingMade = previs?.previsShots?.[plan.id]?.cameras.find(({ making }) => making);
  const makingCamera = useMaking(project.id, beingMade?.making);
  const takeFraming = async () => {
    const engine = textModelEngine(framingModel.model?.id);
    if (!plan.frame || !engine || !framingModel.ready) return;
    const model = framingModel.model?.modelName;
    setChangingCamera(true);
    try {
      if (!(await flush())) return;
      let at = previs?.id;
      if (!at) {
        const made = await createPanelPrevis(project, scene, plan, undefined, project.aspectRatio);
        onUpdateProject(made.project);
        at = made.node.id;
      }
      if (await act('', { fromPlan: true, framing: { sketchId: plan.frame.id, engine, ...(model ? { model } : {}) } }, at)) onCamera();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'The camera could not be made.');
    } finally {
      setChangingCamera(false);
    }
  };

  const choices = [
    ...(camera ? [['camera', `Camera ${camera.number}`] as const] : []),
    ...sketches.flatMap(({ id }, i) => i === at ? [] : [[id, `Sketch ${i + 1}`] as const]),
  ];
  const other = choices.find(([id]) => id === against)?.[0] ?? choices[0]?.[0];
  const compared = sketches.find(({ id }) => id === other);
  const compare = comparing && sketch && other && !drawing;

  const cast = planCast(project, scene, plan);
  const people = cast.filter(({ asset }) => asset.category === 'character').map(({ asset }) => asset.name);
  const place = project.assets?.[shotPlaceId(project, scene, plan) ?? '']?.name;
  const timing = dialogueFit(project, scene.id, draft.plans).find(({ planId }) => planId === plan.id);
  const fits = timing && fitDuration(timing.needSec, project.fps);
  const lines = coveredLines(elements, plan.beatIds);
  const speakers = [...new Set(lines.flatMap(({ speaker }) => speaker ? [speaker] : []))];
  const written = Boolean(plan.action.trim());
  const noCamera = needsNoCamera(plan);
  const seconds = plan.duration ?? 4;
  const setSeconds = (value: number) => patch({ duration: Math.min(300, Math.max(0.5, Math.round(value * 10) / 10)) });
  const sketchNote = camera ? `Camera ${camera.number} stays as it is. Sketches are only for comparing.` : undefined;
  const sketchTools = <SketchTools plan={plan} controller={controller} busy={making} onMake={() => void make()} onDraw={() => setDrawing(true)} onImport={importFile}
    onCompare={other ? () => setComparing(!comparing) : undefined}
    framing={noCamera ? undefined : {
      action: framingModel, busy: changingCamera, onUse: () => void takeFraming(),
      blocked: !sketch ? 'The sketch could not be loaded.' : makingCamera ? 'A camera is being made for this shot.' : !written ? 'Say what we see first.' : !placeAsset ? 'Choose where the shot is first.'
        : !placeAsset.builtPlaceId || !setHasPlan(project.builtPlaces?.[placeAsset.builtPlaceId]) ? `${placeAsset.name} has no 3D set yet. Open Camera to make it.` : undefined,
    }} />;

  return (
    <RoomLayout
      picture={drawing ? (
        <SketchPad ratio={ratio} picture={sketch} error={local?.error} tools={tools} actions={actions} onClose={() => setDrawing(false)} onSave={importSketch} />
      ) : <>
        {compare ? (
          <CompareView leftName={`Sketch ${at + 1}`} left={<img src={sketch} alt="" className="absolute inset-0 size-full object-contain p-2" />} choices={choices} value={other} onChange={setAgainst} onStop={() => setComparing(false)}
            right={other === 'camera' && camera && previs
              ? <OtherCamera key={camera.id} project={project} node={previs} scene={scene} plans={draft.plans} plan={plan} camera={camera} sec={0} />
              : <img src={resolveMediaPreviewSrc(project.id, compared?.mediaUrl)} alt="" className="absolute inset-0 size-full object-contain p-2" />} />
        ) : sketch ? (
          <img className="absolute inset-0 size-full object-contain" src={sketch} alt={plan.label || 'Shot'} onError={() => controller.onFrameError(sketch)} />
        ) : (
          <PlanDiagram project={project} scene={scene} plan={plan} ratio={ratio}>
            {!written && <div className="text-center"><p className="font-semibold">Say what we see first</p><p className="text-xs text-text-secondary">The sketch and the camera are made from those words.</p></div>}
            {!phone && sketchTools}
          </PlanDiagram>
        )}
        {making && <MakingPicture title="Making a sketch" since={startedAt ?? running?.startedAt ?? Date.now()} note={sketchNote} onCancel={jobId ? () => void apiJson(`/api/projects/${project.id}/jobs/${jobId}/cancel`, { method: 'POST' }).catch(() => {}) : undefined} />}
      </>}
      bar={drawing ? <div ref={setTools} data-room-overlay /> : sketch || phone ? sketchTools : undefined}
      versions={!drawing && sketch ? <VersionBar what="Sketch" number={at + 1} index={at} count={sketches.length} disabled={making} note={controller.frameIsOutdated(plan) ? 'The plan changed since' : undefined}
          onStep={(by) => { const to = sketches[at + by]; if (to) draft.selectSketchTake(plan.id, to.id); }} />
        : undefined}
      playBar={<FromTheScript lines={lines}>
        {sketch && plan.frame?.traceId && <OutputRating projectId={project.id} output={{ kind: 'frame', id: plan.frame.id, traceId: plan.frame.traceId }} />}
        <DropdownMenu>
          <DropdownMenuTrigger asChild><IconButton size="icon-sm" variant="secondary" label="More for this sketch"><MoreHorizontal /></IconButton></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <div className="px-3 py-1 text-xs text-text-secondary">New sketches look like</div>
            <DropdownMenuRadioGroup aria-label="New sketches look like" value={controller.sketchStyleFor(plan)} onValueChange={(style) => controller.setSketchStyle(plan.id, style as StoryboardFrameStyle)}>
              {FRAME_STYLE_OPTIONS.map(({ id }) => <DropdownMenuRadioItem key={id} value={id}>{id === 'cinematic_frame' ? 'Film picture' : 'Storyboard sketch'}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
            {(onUndo || plan.frame?.traceId) && <DropdownMenuSeparator />}
            {onUndo && <DropdownMenuItem onSelect={onUndo}>Undo</DropdownMenuItem>}
            {plan.frame?.traceId && <DropdownMenuItem asChild><a href={traceHref(plan.frame.traceId, project.id)} target="_blank" rel="noreferrer">How it was made</a></DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </FromTheScript>}
      fields={<>
        {drawing && <section><h3 className="font-semibold">Draw it</h3><p className="mt-1 text-xs text-text-secondary">Stick people are fine. Only you and your crew see this.</p></section>}
        {!drawing && camera && changes.length > 0 && <Note title={`Camera ${camera.number} still shows the old plan`} actions={<>
          <Button size="sm" disabled={changingCamera} title="Makes a new camera from the plan. This one stays." onClick={() => void act('', { fromPlan: true }).then((done) => { if (done) onCamera(); })}>Update the camera</Button>
          {previs && !notInSet(project, previs, plan.id, camera) && <Button size="sm" variant="secondary" disabled={changingCamera} onClick={() => void act(`/${camera.id}/keep`)}>Keep camera {camera.number}</Button>}
        </>}>
          <dl className="space-y-1.5">{changes.map(({ name, from, to }) => <div key={name}>
            <dt>{name}</dt><dd className="line-clamp-3 text-text-primary"><s className="text-text-muted">{from}</s> <span className="sr-only">now</span> {to}</dd>
          </div>)}</dl>
        </Note>}
        {!drawing && timing && fits !== undefined && keepsLength !== seconds && <Note title={`${speakers.length === 1 ? `${speakers[0]}’s line needs` : 'The lines need'} ${Math.max(0.1, Math.ceil((fits - timing.haveSec) * 10) / 10)} more seconds`} actions={<>
          <Button size="sm" disabled={fits > 300} onClick={() => patch({ duration: fits })}>Make it {Math.round(fits * 100) / 100} seconds</Button>
          <Button size="sm" variant="secondary" onClick={() => setKeepsLength(seconds)}>Keep {seconds}</Button>
        </>}>At {Math.round(timing.haveSec * 100) / 100} seconds {speakers.length === 1 ? 'it gets' : 'they get'} cut off.</Note>}
        <label className="block font-semibold">What we see
          <textarea id="room-plan-action" rows={3} maxLength={2000} readOnly={drawing} placeholder="Who is here, and what happens?" value={plan.action} onChange={(event) => patch({ action: event.target.value })}
            className={`${field} resize-none text-writing font-normal [field-sizing:content]`} />
        </label>
        {!drawing && <>
          <WhoIsIn project={project} scene={scene} sceneIndex={sceneIndex} plan={plan} flush={flush} onChange={(subjectAssetIds) => patch({ subjectAssetIds })} />
          <WhereField project={project} scene={scene} plan={plan} plans={draft.plans} onPatchPlan={draft.patchPlan} onUpdateProject={onUpdateProject} />
          <div className="grid grid-cols-2 gap-3">
            <div><span className="text-text-secondary">Shot type</span>
              <Select value={plan.shotType ?? ''} onValueChange={(value) => patch({ shotType: value as ShotType })}>
                <SelectTrigger aria-label="Shot type" className="mt-1 h-9 w-full text-sm"><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>{SHOT_TYPES.map((type) => <SelectItem key={type} value={type}>{SIZE_WORDS[type]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div><label htmlFor="room-plan-seconds" className="text-text-secondary">Seconds</label>
              <div className="mt-1 flex h-9 items-center rounded-md border border-control bg-surface">
                <IconButton size="icon-sm" variant="quiet" label="Shorter" disabled={seconds <= 0.5} onClick={() => setSeconds(seconds - 0.5)}><Minus /></IconButton>
                <input id="room-plan-seconds" type="number" min="0.1" max="300" step="0.1" value={plan.duration ?? ''} onChange={(event) => patch({ duration: event.target.valueAsNumber || undefined })}
                  className="h-full w-0 min-w-0 flex-1 bg-transparent text-center tabular-nums outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" />
                <IconButton size="icon-sm" variant="quiet" label="Longer" disabled={seconds >= 300} onClick={() => setSeconds(seconds + 0.5)}><Plus /></IconButton>
              </div>
            </div>
          </div>
          <label className="block text-text-secondary">Notes
            <textarea rows={1} maxLength={3100} placeholder="Optional" value={plan.notes} onChange={(event) => patch({ notes: event.target.value })} className={`${field} resize-none text-text-primary [field-sizing:content]`} />
          </label>
        </>}
      </>}
      action={drawing ? <div ref={setActions} data-room-overlay /> : <>
        {buildError && <p role="alert" className="text-danger">{buildError}</p>}
        {error && <Note alert title={file ? 'The sketch was not imported' : 'The sketch was not made'} actions={<Button size="sm" variant="secondary" onClick={() => (file ? importFile(file) : void make())}>Try again</Button>}>
          {error} You can go on without it.</Note>}
        <p className="text-xs text-text-secondary empty:hidden">
          {making ? 'You can leave. The sketch waits here when it is done.' : noCamera ? 'This shot is made without a camera.'
            : !hasCamera && written && people.length > 0 && place ? `Camera puts ${listWords(people)} in ${place} for you.` : ''}
        </p>
        {noCamera ? <>
          <Button className="w-full" disabled={busy} onClick={onFrame}>Go to the frame</Button>
          <Button className="w-full" variant="ghost" disabled={busy} onClick={onCamera}>Go to the camera</Button>
        </> : <Button className="w-full" disabled={busy} onClick={onCamera}>Go to the camera</Button>}
        {next}
      </>}
    />
  );
}
