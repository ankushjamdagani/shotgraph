import { useEffect, useState } from "react";
import { dialogueFit } from "../../../../../server/src/domain/dialogueFit";
import {
  planCast, resolveNodeAssets,
  toggledSubjects,
} from "../../../../../server/src/domain/assets";
import type { ScriptBeat } from "../../../../../server/src/domain/screenplay";
import {
  MAX_FINAL_CAST_IMAGES, MAX_REFERENCE_IMAGES, SHOT_TYPES,
  type ShotPlan,
  type ShotType,
} from "../../../../../server/src/domain/storyboard";
import { useProjectEditor } from "../../../services/projectEditing";
import type { FilmProject, VersionNode } from "../../../types";
import { schematicUrl } from "../../../utils/shotBundleView";
import { resolveMediaPreviewSrc } from "../../../utils/storyboardPreview";
import { PanelTimingBadge } from "../../canvas/hud/PanelTimingBadge";
import type { useShotListController } from "../../canvas/hud/shotList/useShotListController";
import { FaceLink, useCastLinks } from "../../cast/castLinks"; import { Button } from "../../ui/button"; import { cn } from "../../ui/cn";
import { OutputRating, TraceLink } from "../../ui/generation-feedback";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../ui/select";
import { coveredLines } from "../shotRoomModel";
import { OwnSceneOffer } from "./OwnSceneOffer";
import { RoomLayout } from "./RoomLayout";
import { SketchPad } from "./SketchPad";
import { SketchTray } from "./SketchTray";
import { WhereField } from "./WhereField";

const field =
  "mt-1 block w-full rounded-md border border-control bg-surface p-2";

export function RoomPlan({
  project,
  scene, sceneIndex,
  elements,
  plan,
  controller,
  camera,
  hasCamera,
  noCamera,
  busy,
  flush,
  buildError,
  onOwnScene,
}: {
  project: FilmProject;
  scene: VersionNode; sceneIndex: number;
  elements: ScriptBeat[];
  plan: ShotPlan;
  controller: ReturnType<typeof useShotListController>;
  buildError?: string;
  camera: () => void;
  /** The shot already has one to open. */
  hasCamera: boolean;
  /** Absent once a camera is approved. */
  noCamera?: () => void;
  busy: boolean;
  flush: () => Promise<boolean>;
  onOwnScene: (project: FilmProject, sceneNodeId: string) => void;
}) {
  const [drawing, setDrawing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [file, setFile] = useState<File>();
  const { draft, panelJobs, spawningPlanId, failedFrameUrls } = controller;
  const patch = (changes: Partial<ShotPlan>) =>
    draft.patchPlan(plan.id, changes);
  const ratio = plan.aspectRatio ?? draft.aspectRatio;
  const frame = resolveMediaPreviewSrc(project.id, plan.frame?.mediaUrl);
  const reference = resolveMediaPreviewSrc(project.id, plan.reference);
  const schematic = schematicUrl(
    project.id,
    scene.id,
    plan.id,
    ratio,
    String(project.revision),
  );
  const src = [frame, reference, schematic].find(
    (url) => url && !failedFrameUrls.has(url),
  );
  const job = panelJobs[plan.id];
  const generating =
    starting || job?.status === "queued" || job?.status === "running";
  const building = spawningPlanId === plan.id;
  const error = job?.error || plan.frameError;
  const editor = useProjectEditor();
  useEffect(() => {
    // The tray or drawing owns import retries, so leaving must not replay the upload.
    const state = editor?.getSnapshot();
    if (
      job?.error &&
      state?.status === "error" &&
      state.error === job.error &&
      !state.retryable
    )
      editor?.clearFailure();
  }, [editor, job?.error]);
  const generate = async () => {
    setFile(undefined);
    setStarting(true);
    try {
      if (await flush()) await controller.handleGenerateFrame(plan);
    } finally {
      setStarting(false);
    }
  };
  const importSketch = (image: File, done: () => void) =>
    controller.handleImportFrame(plan, image, done);
  const importFile = (image: File) => {
    setFile(image);
    void importSketch(image, () => setFile(undefined));
  };
  // The place is always in the shot: Where changes it.
  const present = resolveNodeAssets(project, scene.id).filter(
    ({ asset }) => asset.category !== "environment",
  );
  const everyone = present.map(({ asset }) => asset.id);
  const shown = planCast(project, scene, plan);
  const place = shown.find(({ asset }) => asset.category === "environment");
  const pictured = shown.filter(({ variant }) => variant.media?.mediaUrl).length;
  const links = useCastLinks();
  const toggleSubject = (assetId: string, present: boolean) =>
    patch({
      subjectAssetIds: toggledSubjects(
        plan.subjectAssetIds,
        assetId,
        present,
        everyone,
      ),
    });
  const timing = dialogueFit(project, scene.id, draft.plans).find(
    (issue) => issue.planId === plan.id,
  );
  return (
    <RoomLayout
      picture={
        drawing ? (
          <SketchPad
            ratio={ratio}
            picture={src}
            error={job?.error}
            onClose={() => setDrawing(false)}
            onSave={importSketch}
          />
        ) : (
          <>
            {src && (
              <img
                className="absolute inset-0 size-full object-contain"
                src={src}
                alt={plan.label || "Shot"}
                onError={() => controller.onFrameError(src)}
              />
            )}
            <div className="absolute left-3 top-3 flex gap-2 rounded bg-surface/90 text-xs empty:hidden">
              {src === schematic && <span className="p-2">Schematic</span>}
              {controller.frameIsOutdated(plan) && (
                <span className="p-2">Out of date</span>
              )}
              {generating && (
                <span role="status" className="p-2">
                  Generating sketch…
                </span>
              )}
            </div>
            {frame && src === frame && plan.frame?.traceId && (
              <div className="absolute bottom-3 right-3 flex gap-2 rounded bg-surface/90 p-2">
                <OutputRating
                  projectId={project.id}
                  output={{
                    kind: "frame",
                    id: plan.frame.id,
                    traceId: plan.frame.traceId,
                  }}
                  compact
                />
                <TraceLink
                  projectId={project.id}
                  traceId={plan.frame.traceId}
                />
              </div>
            )}
          </>
        )
      }
      tray={
        !drawing && (
          <SketchTray
            projectId={project.id}
            plan={plan}
            controller={controller}
            generating={generating}
            draw={() => setDrawing(true)}
            generate={generate}
            importFile={importFile}
          />
        )
      }
      fields={
        <>
          <label className="block">
            What we see
            <textarea
              id="room-plan-action"
              rows={3}
              maxLength={2000}
              className={
                field + " resize-none text-writing [field-sizing:content]"
              }
              value={plan.action}
              onChange={(e) => patch({ action: e.target.value })}
            />
          </label>
          {coveredLines(elements, plan.beatIds).map((line) => (
            <p
              className="whitespace-pre-wrap text-xs text-text-secondary"
              key={line.id}
            >
              {line.speaker && <strong>{line.speaker} </strong>}
              {line.text}
            </p>
          ))}
          <div className="flex items-start gap-3">
            <div className="flex-1">
              Shot type
              <Select
                value={plan.shotType ?? ""}
                onValueChange={(value) =>
                  patch({ shotType: value as ShotType })
                }
              >
                <SelectTrigger
                  aria-label="Shot type"
                  className="mt-1 h-9 w-full text-sm"
                >
                  <SelectValue placeholder="Choose type" />
                </SelectTrigger>
                <SelectContent>
                  {SHOT_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {type}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <label className="w-24">
              Seconds
              <input
                type="number"
                min="0.1"
                step="0.1"
                max="300"
                className={field + " h-9"}
                value={plan.duration ?? ""}
                onChange={(e) =>
                  patch({ duration: e.target.valueAsNumber || undefined })
                }
              />
            </label>
          </div>
          <PanelTimingBadge
            issue={timing}
            fps={project.fps}
            onFit={(duration) => patch({ duration })}
          />
          <WhereField
            project={project}
            scene={scene}
            plan={plan}
            plans={draft.plans}
            onPatchPlan={draft.patchPlan}
          />
          <OwnSceneOffer
            project={project}
            scene={scene}
            plan={plan}
            plans={draft.plans}
            flush={flush}
            onSplit={onOwnScene}
          />
          <fieldset className="space-y-2">
            <legend>In this shot</legend>
            {[...(place ? [place] : []), ...present].map(({ asset, variant }) => {
              const fixed = asset.category === "environment";
              const checked =
                fixed || (plan.subjectAssetIds?.includes(asset.id) ?? true);
              return (
                <div key={asset.id} className="flex items-center gap-2">
                  <FaceLink
                    asset={asset}
                    variant={variant}
                    sceneIndex={sceneIndex}
                    className={cn("size-9 text-xs", !checked && "opacity-40")}
                  />
                  <label className="flex min-h-9 min-w-0 flex-1 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{asset.name}</span>
                    {fixed && (
                      <span className="text-xs text-text-muted">Place</span>
                    )}
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={fixed}
                      onChange={(e) => toggleSubject(asset.id, e.target.checked)}
                    />
                  </label>
                </div>
              );
            })}
            {links && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void flush().then((saved) => {
                    if (saved)
                      links.openList(sceneIndex, {
                        sceneNodeId: scene.id,
                        planId: plan.id,
                      });
                  })
                }
              >
                Add someone else
              </Button>
            )}
            {plan.subjectAssetIds ? (
              <button
                type="button"
                className="text-xs text-text-muted underline underline-offset-2 hover:text-text-primary"
                onClick={() => patch({ subjectAssetIds: undefined })}
              >
                Everyone in the scene
              </button>
            ) : (
              <p className="text-xs text-text-muted">Everyone in the scene</p>
            )}
            {pictured > MAX_FINAL_CAST_IMAGES && (
              <p className="text-xs text-text-muted">
                Up to {MAX_REFERENCE_IMAGES} pictures guide a sketch,{" "}
                {MAX_FINAL_CAST_IMAGES} a final frame.
              </p>
            )}
          </fieldset>
          <label className="block">
            Notes
            <textarea
              className={field}
              maxLength={3100}
              value={plan.notes}
              onChange={(e) => patch({ notes: e.target.value })}
            />
          </label>
        </>
      }
      action={
        <>
          {buildError && (
            <p role="alert" className="text-danger">
              {buildError}
            </p>
          )}
          {error && !generating && !building && !drawing && (
            <p role="alert" className="text-danger">
              {error}{" "}
              <button
                className="underline"
                onClick={() => (file ? importFile(file) : void generate())}
              >
                Retry
              </button>
            </p>
          )}
          <Button className="w-full" disabled={building} onClick={camera}>
            {building ? "Building the set…" : hasCamera ? "Go to the camera" : "Set up the camera"}
          </Button>
          {plan.noCamera ? (
            <p className="text-center text-xs text-text-muted">This shot is made without a camera.</p>
          ) : noCamera && (
            <Button className="w-full" variant="ghost" disabled={busy || building} onClick={noCamera}>
              No camera needed
            </Button>
          )}
        </>
      }
    />
  );
}
