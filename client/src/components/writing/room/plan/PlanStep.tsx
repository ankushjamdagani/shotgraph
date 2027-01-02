import { useEffect, useState } from 'react';
import { activeShot } from '../../../../../../server/src/domain/activeChoices';
import { planCast, shotPlaceId } from '../../../../../../server/src/domain/assets';
import { beatsForPanel } from '../../../../../../server/src/domain/beatTiming';
import { dialogueFit, fitDuration, spokenLength } from '../../../../../../server/src/domain/dialogueFit';
import type { ScriptBeat } from '../../../../../../server/src/domain/screenplay';
import { approvedCameraOf, cameraInUseOf, isUntouched, notInSet } from '../../../../../../server/src/domain/shotCameras';
import { needsNoCamera } from '../../../../../../server/src/domain/shotSpec';
import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import { apiJson } from '../../../../services/api';
import { listWords } from '../../../../services/cameraMoves';
import { useProjectEditor } from '../../../../services/projectEditing';
import type { FilmProject, VersionNode } from '../../../../types';
import { resolveMediaPreviewSrc } from '../../../../utils/storyboardPreview';
import { isActiveProjectJob, type ProjectJob } from '../../../activity/projectJobs';
import { useCameraActions } from '../../../canvas/hud/previs/CameraBar';
import type { useShotListController } from '../../../canvas/hud/shotList/useShotListController';
import { Button } from '../../../ui/button';
import { OutputRating } from '../../../ui/generation-feedback';
import { frameChoices } from '../../pipelineFlowModel';
import { changeShotLines, shotAngles } from '../../shotRoomModel';
import { OtherCamera } from '../camera/OtherCamera';
import { CompareView } from '../layout/CompareView';
import { MakingPicture } from '../layout/MakingPicture';
import { News, type NewsItem } from '../layout/News';
import { VersionBar } from '../layout/VersionBar';
import { RoomLayout } from '../RoomLayout';
import { LinedScript } from './LinedScript';
import { planChangeRows } from './planChange';
import { OtherWays } from './OtherWays';
import { PlanFacts } from './PlanFacts';
import { PlanDiagram } from './PlanPicture';
import { SketchPad } from './SketchPad';
import { SketchTools } from './SketchTools';

const textareaClass =
  'mt-1 block w-full resize-none rounded-md border-0 bg-transparent p-0 text-writing text-text-primary font-normal [field-sizing:content] transition-colors hover:bg-surface/60 focus:bg-surface focus-visible:outline-none';

/** The Plan step: lined script on the left, picture + facts + texts on the right. */
export function PlanStep({
  project,
  scene,
  previs,
  sceneIndex,
  elements,
  plan,
  controller,
  jobs,
  hasCamera,
  busy,
  flush,
  buildError,
  onCamera,
  onFrame,
  onOpenShot,
  onDrawingChange,
  onUpdateProject,
}: {
  project: FilmProject;
  scene: VersionNode;
  previs?: VersionNode;
  sceneIndex: number;
  elements: ScriptBeat[];
  plan: ShotPlan;
  controller: ReturnType<typeof useShotListController>;
  jobs?: readonly ProjectJob[];
  /** The shot already has one to open. */
  hasCamera: boolean;
  busy: boolean;
  flush: () => Promise<boolean>;
  buildError?: string;
  onCamera: () => void;
  onFrame: () => void;
  onOpenShot: (planId: string) => void;
  onDrawingChange?: (drawing: boolean) => void;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const { draft, panelJobs, failedFrameUrls } = controller;
  const [drawing, setDrawing] = useState(false);
  const [tools, setTools] = useState<HTMLElement | null>(null);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const [startedAt, setStartedAt] = useState<number>();
  const [file, setFile] = useState<File>();
  const [comparing, setComparing] = useState(false);
  const [against, setAgainst] = useState('');
  const [dismissedTimingKey, setDismissedTimingKey] = useState<string>();
  const [changingCamera, setChangingCamera] = useState(false);
  const patch = (changes: Partial<ShotPlan>) => draft.patchPlan(plan.id, changes);
  const setDrawingState = (next: boolean) => {
    setDrawing(next);
    onDrawingChange?.(next);
  };
  useEffect(() => () => onDrawingChange?.(false), [onDrawingChange]);
  const ratio = plan.aspectRatio ?? draft.aspectRatio;

  const takes = plan.frameTakes ?? [];
  const sketches = plan.frame && !takes.some(({ id }) => id === plan.frame?.id) ? [plan.frame, ...takes] : takes;
  const at = sketches.findIndex(({ id }) => id === plan.frame?.id);
  const src = resolveMediaPreviewSrc(project.id, plan.frame?.mediaUrl);
  const sketch = src && !failedFrameUrls.has(src) ? src : undefined;

  const { frames: startTakes, working: chosenFrame } = frameChoices(activeShot(project, scene.id, plan.id));
  const frameSrc = chosenFrame ? resolveMediaPreviewSrc(project.id, chosenFrame.mediaUrl) : undefined;
  const frameIndex = chosenFrame ? startTakes.findIndex((t) => t.id === chosenFrame.id) : -1;

  const approvedCamera = previs && approvedCameraOf(project, previs, plan.id);
  const cameraStill = approvedCamera?.approvedRehearsal?.frames?.startUrl
    ? resolveMediaPreviewSrc(project.id, approvedCamera.approvedRehearsal.frames.startUrl)
    : undefined;

  const local = panelJobs[plan.id];
  const running = jobs?.find((job) => job.registry === 'plan' && job.nodeId === scene.id && job.planId === plan.id && isActiveProjectJob(job));
  const making = startedAt !== undefined || local?.status === 'queued' || local?.status === 'running' || Boolean(running);
  const jobId = local?.jobId ?? running?.id;
  const error = making ? undefined : local?.error || plan.frameError;
  const editor = useProjectEditor();
  useEffect(() => {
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
  const changes = camera && saved && !needsNoCamera(saved) && !isUntouched(camera, saved) ? planChangeRows(project, camera, saved) : [];
  const act = useCameraActions({ project, previsId: previs?.id ?? '', planId: plan.id, onUpdateProject, onBusy: setChangingCamera });

  const choices = [
    ...(camera ? [['camera', `Camera ${camera.number}`] as const] : []),
    ...sketches.flatMap(({ id }, i) => (i === at ? [] : [[id, `Sketch ${i + 1}`] as const])),
  ];
  const other = choices.find(([id]) => id === against)?.[0] ?? choices[0]?.[0];
  const compared = sketches.find(({ id }) => id === other);
  const compare = comparing && sketch && other && !drawing;

  const cast = planCast(project, scene, plan);
  const people = cast.filter(({ asset }) => asset.category === 'character').map(({ asset }) => asset.name);
  const place = project.assets?.[shotPlaceId(project, scene, plan) ?? '']?.name;

  // Compute spoken duration directly from covered beats so Length always shows true speech time.
  const lead = shotAngles(draft.plans, plan.id)[0] ?? plan;
  const dialogue = beatsForPanel(lead, elements).filter(beat => beat.kind === 'dialogue');
  const { needSec: spokenSec } = spokenLength(lead, elements);

  const timing = dialogueFit(project, scene.id, draft.plans).find(({ planId }) => planId === plan.id);
  const fits = timing && fitDuration(timing.needSec, project.fps);
  const seconds = plan.duration ?? 4;
  const timingKey = JSON.stringify([plan.id, seconds, timing?.haveSec, timing?.needSec,
    dialogue.map(beat => [beat.id, beat.line]),
  ]);
  useEffect(() => setDismissedTimingKey(undefined), [timingKey]);
  const written = Boolean(plan.action.trim());
  const noCamera = needsNoCamera(plan);
  const sketchNote = camera ? `Camera ${camera.number} stays as it is. Sketches are only for comparing.` : undefined;

  const caption = sketch
    ? undefined
    : frameSrc
      ? frameIndex >= 0
        ? `Frame ${frameIndex + 1}`
        : 'Frame'
      : cameraStill && approvedCamera
        ? `Camera ${approvedCamera.number}`
        : 'Drawn from your plan';

  const newsItems: NewsItem[] = [];
  if (buildError) {
    newsItems.push({ id: 'build-error', title: buildError, alert: true });
  }
  if (error) {
    newsItems.push({
      id: 'sketch-error',
      title: file ? 'The sketch was not imported' : 'The sketch was not made',
      alert: true,
      children: `${error} You can go on without it.`,
      actions: (
        <Button size="sm" variant="secondary" onClick={() => (file ? importFile(file) : void make())}>
          Try again
        </Button>
      ),
    });
  }
  if (timing && fits !== undefined && dismissedTimingKey !== timingKey) {
    const more = Math.max(0.1, Math.ceil((fits - timing.haveSec) * 10) / 10);
    newsItems.push({
      id: 'line-timing',
      title: `The line needs ${more} more seconds`,
      actions: (
        <>
          <Button size="sm" variant="secondary" disabled={fits > 300} onClick={() => patch({ duration: fits })}>
            Make it {Math.round(fits * 100) / 100} s
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDismissedTimingKey(timingKey)}>
            Keep {seconds} s
          </Button>
        </>
      ),
    });
  }
  if (camera && changes.length > 0) {
    newsItems.push({
      id: 'camera-old',
      title: `Camera ${camera.number} still shows the old plan`,
      children: (
        <dl className="space-y-1">
          {changes.map(({ name, from, to }) => (
            <div key={name}>
              <dt className="inline font-medium">{name}: </dt>
              <dd className="inline text-text-primary">
                {from && <s className="text-text-muted">{from}</s>} {to}
              </dd>
            </div>
          ))}
        </dl>
      ),
      actions: (
        <>
          <Button
            size="sm"
            variant="secondary"
            disabled={changingCamera}
            title="Makes a new camera from the plan. This one stays."
            onClick={() => void act('', { fromPlan: true }).then((done) => { if (done) onCamera(); })}
          >
            Update the camera
          </Button>
          {previs && !notInSet(project, previs, plan.id, camera) && (
            <Button size="sm" variant="ghost" disabled={changingCamera} onClick={() => void act(`/${camera.id}/keep`)}>
              Keep camera {camera.number}
            </Button>
          )}
        </>
      ),
    });
  }

  const changeBeatIds = (beatIds: string[]) =>
    draft.setPlans(plans => changeShotLines(plans, plan.id, beatIds));

  const script = (
    <LinedScript
      slugline={project.nodes[scene.parentId ?? '']?.artifacts.scenes?.find((s) => s.id === scene.artifacts.scriptSceneId)?.slugline}
      elements={elements}
      plans={draft.plans}
      currentPlanId={plan.id}
      onChangeBeatIds={changeBeatIds}
      onOpenShot={onOpenShot}
    />
  );

  const staleNote = controller.frameIsOutdated(plan) ? 'The plan changed since' : undefined;
  const pictureFooter = !drawing && (
    <div className="on-cover pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-wrap items-end justify-between gap-2 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pb-2.5 pt-8 text-text-primary [&>:last-child]:ml-auto phone:[&_button]:min-h-11 [&>*]:pointer-events-auto">
      <div className="flex min-w-0 flex-wrap items-center gap-2 [&>*]:max-w-full">
        {sketch ? (
          <>
            {sketches.length > 1 ? (
              <VersionBar
                what="Sketch"
                number={at + 1}
                index={at}
                count={sketches.length}
                disabled={making}
                note={staleNote}
                onStep={(by) => {
                  const to = sketches[at + by];
                  if (to) draft.selectSketchTake(plan.id, to.id);
                }}
              />
            ) : (
              <span className="text-xs font-medium text-text-primary">
                Sketch 1{staleNote ? ` · ${staleNote}` : ''}
              </span>
            )}
            {other && (
              <Button size="sm" variant="ghost" aria-pressed={comparing} onClick={() => setComparing(!comparing)}>
                Compare
              </Button>
            )}
            {plan.frame?.traceId && (
              <OutputRating projectId={project.id} output={{ kind: 'frame', id: plan.frame.id, traceId: plan.frame.traceId }} />
            )}
          </>
        ) : (
          <span className="text-xs font-medium text-text-primary">{caption}</span>
        )}
      </div>
      <SketchTools
        plan={plan}
        controller={controller}
        busy={making}
        onMake={() => void make()}
        onDraw={() => setDrawingState(true)}
        onImport={importFile}
      />
    </div>
  );

  const texts = (
    <div className="grid grid-cols-1 gap-4 min-[700px]:grid-cols-2">
      <label className="block text-xs font-semibold text-text-secondary">
        What happens
        <textarea
          id="room-plan-action"
          rows={3}
          maxLength={2000}
          readOnly={drawing}
          placeholder="Who is here, and what do they do?"
          value={plan.action}
          onChange={(event) => patch({ action: event.target.value })}
          className={textareaClass}
        />
      </label>
      <label className="block text-xs font-semibold text-text-secondary">
        How it should look
        <textarea
          rows={3}
          maxLength={3100}
          readOnly={drawing}
          placeholder="Optional. Light, mood, what has to match the other shots"
          value={plan.notes}
          onChange={(event) => patch({ notes: event.target.value })}
          className={textareaClass}
        />
      </label>
    </div>
  );

  return (
    <RoomLayout
      script={script}
      picture={
        drawing ? (
          <SketchPad ratio={ratio} picture={sketch} error={local?.error} tools={tools} actions={actions} onClose={() => setDrawingState(false)} onSave={importSketch} />
        ) : (
          <>
            {compare ? (
              <CompareView
                leftName={`Sketch ${at + 1}`}
                left={<img src={sketch} alt="" className="absolute inset-0 size-full object-contain p-2" />}
                choices={choices}
                value={other}
                onChange={setAgainst}
                onStop={() => setComparing(false)}
                right={
                  other === 'camera' && camera && previs ? (
                    <OtherCamera key={camera.id} project={project} node={previs} scene={scene} plans={draft.plans} plan={plan} camera={camera} sec={0} />
                  ) : (
                    <img src={resolveMediaPreviewSrc(project.id, compared?.mediaUrl)} alt="" className="absolute inset-0 size-full object-contain p-2" />
                  )
                }
              />
            ) : sketch ? (
              <img className="absolute inset-0 size-full object-contain" src={sketch} alt={plan.label || 'Shot'} onError={() => controller.onFrameError(sketch)} />
            ) : frameSrc ? (
              <img className="absolute inset-0 size-full object-contain" src={frameSrc} alt={plan.label || 'Frame'} />
            ) : cameraStill ? (
              <img className="absolute inset-0 size-full object-contain" src={cameraStill} alt={plan.label || 'Camera'} />
            ) : (
              <PlanDiagram project={project} scene={scene} plan={plan} ratio={ratio} />
            )}
            {!compare && pictureFooter}
            {making && (
              <MakingPicture
                title="Making a sketch"
                since={startedAt ?? running?.startedAt ?? Date.now()}
                note={sketchNote}
                onCancel={jobId ? () => void apiJson(`/api/projects/${project.id}/jobs/${jobId}/cancel`, { method: 'POST' }).catch(() => {}) : undefined}
              />
            )}
          </>
        )
      }
      bar={drawing ? <div ref={setTools} data-room-overlay /> : undefined}
      fields={
        drawing ? (
          <section>
            <h3 className="font-semibold">Draw it</h3>
            <p className="mt-1 text-xs text-text-secondary">Stick people are fine. Only you and your crew see this.</p>
          </section>
        ) : (
          <PlanFacts
            project={project}
            scene={scene}
            sceneIndex={sceneIndex}
            plan={plan}
            plans={draft.plans}
            hasDialogue={dialogue.length > 0}
            saidSeconds={spokenSec}
            onPatchPlan={patch}
            onPatchAnyPlan={draft.patchPlan}
            onUpdateProject={onUpdateProject}
            flush={flush}
          />
        )
      }
      texts={drawing ? undefined : texts}
      status={
        !drawing && (
          <>
            <News items={newsItems} />
            <p className="text-xs text-text-secondary empty:hidden">
              {making
                ? 'You can leave. The sketch waits here when it is done.'
                : noCamera
                  ? 'This shot is made without a camera.'
                  : !hasCamera && written && people.length > 0 && place
                    ? `Camera puts ${listWords(people)} in ${place} for you.`
                    : ''}
            </p>
          </>
        )
      }
      action={
        drawing ? (
          <div ref={setActions} data-room-overlay className="flex items-center gap-1" />
        ) : (
          <div className="flex flex-wrap items-center justify-end gap-1 phone:w-full phone:gap-2 phone:[&_button]:h-12 phone:[&_button]:text-sm">
            <OtherWays key={plan.id} projectId={project.id} sceneId={scene.id} plan={plan} action={controller.refineAction}
              flush={flush} patch={patch} covered={!!beatsForPanel(lead, elements).length} />
            <Button variant={noCamera ? 'ghost' : 'primary'} disabled={busy} onClick={onCamera}>Go to the camera</Button>
            {noCamera && <Button className="phone:flex-1" disabled={busy} onClick={onFrame}>Go to the frame</Button>}
          </div>
        )
      }
    />
  );
}
