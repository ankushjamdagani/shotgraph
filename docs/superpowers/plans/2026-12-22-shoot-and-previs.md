# Shoot and Previs steps (slices 4 and 5)

Design: `docs/linear-direction-and-shot-room.md` ("Shot room", "States and failures"). Two parts, built in parallel on separate files, then combined.

## Rules for both parts

- React + Tailwind client imports `server/src/domain` directly; Fastify + zod server; Vitest; vanilla three (no R3F).
- No backward compatibility and no migration. Remove the code a part replaces.
- Copy is short, sentence case, no jargon. Buttons and labels are quoted exactly below.
- No new modals in the shot room. Errors are inline with **Retry**.
- Colours only through existing theme tokens (`success`, `warning`, `danger`, `text-*`, `surface`, `card`, `canvas`, `subtle`, `focus`). Must work in light and dark, and below 900px (`RoomLayout` already stacks).
- Drafts use `useHudDraft` with a `signature`, so autosave and `flushBeforeSwitch` see them. Seed a draft from the stored value only.
- Previs rendering stays a pure function of `t`.
- The Nodes workspace (`SpatialDirectorCanvas.tsx`) uses `ShotFloatingHud` and `PrevisFloatingHud`. They keep their layout and must save the new data.
- Do not edit: `client/src/components/writing/ShotRoom.tsx`, `writing/shotRoomModel.ts`, `writing/room/RoomLayout.tsx`, `writing/room/RoomPlan.tsx`, anything under `timeline/`, `docs/`. The reviewer wires `ShotRoom.tsx`.

## File ownership

| Part A: Shoot (slice 4) | Part B: Previs (slice 5) |
|---|---|
| `client/.../writing/room/RoomShoot.tsx` and `room/shoot/*` (new) | `client/.../writing/room/RoomPrevis.tsx` and `room/previs/*` (new) |
| `canvas/hud/{ShotFloatingHud,ShotFramesPanel,ShotGenerationReview,ComfyGenerationPanel,ShotBundlePanel}.tsx` | `canvas/hud/{PrevisFloatingHud,BlockingEditor,VirtualCamera,LightRigEditor}.tsx`, `canvas/hud/shotList/ShotListStrip.tsx` |
| `server/src/services/{frameFreshness,shotGenerationBrief,shotBundleBuilder,comfyWorkflows,storyboardFrames}.ts` | `server/src/domain/{shotRehearsal,cutContinuity}.ts`, `services/{previsLayout,previsBatch,rehearsalContext,motionPrevisSeed,motionRuntime,scriptSceneSync}.ts` |
| `server/src/domain/{shotBundleReadiness,storyboard}.ts`, `routes/shotKeyframeRoutes.ts` | `server/src/domain/shotSet.ts` (new) |
| `server/src/index.ts`: `shot-brief`, `pull-rehearsal`, `*-video-take` routes only | `server/src/index.ts`: `previs-blocking`, `shots/:planId*`, `previs-layout`, `set/suggest` routes only |
| `projectService.ts`: fields on `VersionNode` for Shot and take only | `projectService.ts`: `PrevisShot`, `RehearsalSnapshot`, blocking reads only |

`shotGenerationBrief.ts:28` reads an approved snapshot (`sourceRehearsal.blocking`). Snapshots keep the full resolved layout, so it does not change for Part B.

---

## Part A: Shoot

### A1. Extra direction (server)

Today `shot.prompt` replaces the plan's action, and `shotBundleBuilder` ignores it once a rehearsal is approved.

- `VersionNode.extraDirection?: string` (Shot).
- `shotGenerationBrief` returns `action` = the approved beat (`sourceRehearsal.context.panel.action`) or else the plan's action, plus `extraDirection`. Remove `actionSource` and `planAction`.
- `PATCH shot-brief` body becomes `{ extraDirection: string (trim, max 2000), performanceBeatIds }`. Empty text deletes the field.
- The Shot's `prompt` is no longer an override. Keep it only as the plan's action where `createShot` and `pull-rehearsal` set it; `pull-rehearsal` always sets it to the approved action.
- Every prompt sent for a Shot (bundle `text.sections.action` and its assembled prompt; the ComfyUI video prompt via `resolveNodeCreativePlan`; the code-take motion prompt) contains the plan's action **and then** the extra direction, once. Unset adds no words. Add provenance `text.sections.action` note when it is present.
- Video requests no longer send a `prompt` from the client: the server builds it. Reject nothing for a missing prompt.
- Code-take freshness (`motionAssembly.ts`, `motionRuntime.ts` input hashes) must include `extraDirection` so an edit marks a code take out of date. Only that line in those files; Part B also touches `motionRuntime.ts:439`.

Tests (server): plan action present and extra direction after it, both in the bundle and in the ComfyUI review prompt; with and without an approved rehearsal; unset adds nothing; saving `''` clears it.

### A2. Keep a frame, keep a take (server)

- `shotKeyframesSchema.approval` gains `keptFor?: string` and takes gain nothing.
- `POST /api/projects/:id/nodes/:shotId/keyframe-approval/keep`: if a newer approved rehearsal is available (`shotRehearsalState` is `update_available`), adopt it with the same code as `pull-rehearsal` (extract `adoptRehearsal(project, shot, candidate)`); then set `approval.keptFor = shotFingerprint(project, shotId)`. 409 when nothing is approved, or when the state is `outdated` (error: "Approve the camera again first.").
- `shotApprovalState`: a stale or reconfirm result becomes `approved` while `approval.keptFor === shotFingerprint(project, shot.id)`. `invalid`, and `incomplete` because the wanted end frame is missing, never become approved this way. The style conflict check still applies. `currentInputs` in `shotBundleReadiness.ts` must agree.
- Move `shotFingerprint` out of `storyboardFrames.ts` if an import cycle appears.
- Take node (footage): `keptAgainst?: ReturnType<typeof generatedAgainst>`.
- `domain/takeFreshness.ts` (new, pure, used by the client):

```ts
/** A generated take is flagged when the approved frames or camera moved on since it was made. */
export function takeFlag(shot: VersionNode, take: VersionNode): 'current' | 'frame_changed' | 'camera_changed' | 'imported';
```

  Compare `take.keptAgainst ?? take.generatedAgainst` with `generatedAgainst(shot)`. No `generatedAgainst` on the take means `imported`. Frame ids first, then `rehearsalId`.
- `POST /api/projects/:id/nodes/:takeId/keep-video-take` sets `keptAgainst = generatedAgainst(shot)`; 409 when the shot has no approved frame. `generatedAgainst` itself never changes: checks read it.

Tests (server): camera re-approved → frame flagged and its takes flagged; Keep on the frame → approved and video generation allowed; another camera change flags it again; Keep on a take clears only that take; Keep refused while the rehearsal is out of date.

### A3. Shared logic (client)

Extract from the HUD panels, without changing what the Nodes panels show, so the room and Nodes run the same code:

- `canvas/hud/shot/useShotFrames.ts` from `ShotFramesPanel`: status, start and end takes, selected takes, generate, import, select, end intent, approve, keep, style conflict, per-end busy and error. A frame job continues after unmount; on mount, pick a running job back up if the existing job endpoints allow it.
- `canvas/hud/shot/useTakeGeneration.ts` from `ComfyGenerationPanel`: model action, seed, reference, job polling and resume (`latest`), start, cancel, attach, elapsed, error.
- `canvas/hud/shot/useShotTakes.ts` from `ShotFloatingHud`: takes, add file, add code take, prefer, archive, restore, keep.

`ShotGenerationReview` becomes an **Extra direction** text field that autosaves (signature set), shows the plan's action above it as read-only text, and keeps the timed dialogue and cues picker.

### A4. `RoomShoot` (client)

```ts
export interface RoomShootProps {
  project: FilmProject;
  node: VersionNode;                    // the Shot
  plan: ShotPlan;
  onUpdateProject: (project: FilmProject) => void;
  onMediaDrop?: ShotFloatingHudProps['onMediaDrop'];
  onOpenPrevis: () => void;
  onOpenCodeTake: (takeId: string) => void;
  onPlaceTake: ShotFloatingHudProps['onPlaceTake'];
}
```

Renders `RoomLayout`.

**Picture.** The selected tray item: frame, take (video with the existing player and frame step) or, with nothing made yet, the approved camera's still or 3D view. One small caption at the bottom left: "Start frame", "End frame", "Take 2", "Approved camera"; add "· Not approved" for an unapproved frame. "Compare with camera" toggles a side by side for frames.

**Tray**, one row (`role="group"`, `aria-label="Frames and takes"`): start frame; end frame or "Add end frame"; a divider; takes, newest last. The chosen take reads "In the film". Unapproved frame reads "Not approved". A flagged item has a warning dot and "Needs a look". Selecting the frame shows "Earlier versions" (thumbnails) under the row when there is more than one. Archived takes are behind "Archived (n)". Frames appear only for AI video.

**Fields**, in order:
1. **Make it with**: segmented control "AI video", "Code animation", "Import a file". Starts on what the chosen take used, else AI video. Local view state.
2. **Extra direction** (A3). Placeholder: "Anything the plan doesn't say". Hidden for Import.
3. **Guided by**: rows with thumbnail and name for the approved camera, people and other linked assets, and treatment images. Read them from the shot bundle, not a second calculation. A button "What the model receives" opens `ShotBundlePanel` content in place.
4. For a selected take: duration, "Use in the film" (`prefer`), "Place on timeline" when offered today, take checks, archive, and rating or trace links already shown today.
5. **Advanced** (closed): seed, workflow reference, negative prompt, frame style, priority references, frame direction, action marks and alignment. Everything `ShotFloatingHud`, `ShotFramesPanel` and `ComfyGenerationPanel` offer today must be reachable in the room; list anything you leave out in your report.

**Action area.** One main button. For AI video:

| State | Button |
|---|---|
| No start frame | "Generate frame" (model picker on the button) and a quiet "Import a frame" |
| Frame not approved | "Approve frame" and a quiet "Generate another frame" |
| End frame wanted but missing or not approved | the same two steps for the end frame |
| Frame approved, no take | "Generate take" (video model picker) |
| Has a take | "Generate another take" |
| Working | "Generating frame…" or "Generating take… 0:42", disabled, and a quiet "Cancel" where cancelling exists |

- Code animation: "Create code animation", or "Open code animation" when the selected take is one. Import: "Choose a file".
- "Generate take" starts at once: run the review call, then generate with its `reviewId`. No dialog. If the review returns a cached result, "Generate another take" passes `fresh: true`; a first take uses the cached result. A finished job attaches itself once and is selected.
- Unsupported settings from the review appear as one muted line under the button.
- Failure: reason and **Retry** above the button (`role="alert"`). Existing items stay. A failure while another shot is open shows when the user returns.
- No model: the button is disabled and says why in its label or directly under it. Never switch provider.
- A style conflict shows inline above the button: the reason, "Open style settings", "Approve anyway".

**Flags**, above the main button, first one only, frame before takes:
- Camera re-approved: "The camera changed after this frame." **Keep** (A2) / **Redo** (adopt the new camera, then generate a frame).
- Frame inputs changed otherwise: "The plan changed after this frame." Keep / Redo.
- Selected or chosen take flagged: "The frame changed after this take." or "The camera changed after this take." Keep / Redo (generates another take).
- Rehearsal `outdated`: "The scene changed since this camera was approved." with "Open Previs". No Keep here.

While the frame is flagged, "Generate take" is not offered.

Tests (client): the main button's state as a pure function `shootStep(input)` in `room/shoot/shootStep.ts`, one test per table row and per flag; the frame flag wins over the take flag.

---

## Part B: Previs

### B1. A shot stores only its differences

`server/src/domain/shotSet.ts`, pure, imported by client and server.

```ts
export interface ShotItemChange {
  /** Set together: when present, endPosition and motion come only from here. */
  place?: Pick<PrevisObject, 'position' | 'endPosition' | 'motion'>;
  gaze?: Pick<PrevisObject, 'facingDeg' | 'lookAt'>;
  /** Any other field that differs. null clears it. */
  fields?: { [K in OtherKeys]?: PrevisObject[K] | null };
}
export interface ShotSetChanges {
  items?: Record<string, ShotItemChange>;  // by item id
  added?: PrevisObject[];                  // each with an id
  hidden?: string[];                       // item ids
  hideSet?: boolean;                       // hides everything except people
  axis?: PrevisLayout['axis'] | null;
  camera?: PrevisLayout['camera'];
}
```

- `PrevisShot.blocking` is **replaced** by `PrevisShot.changes?: ShotSetChanges`.
- Layout objects gain `id?: string`. `itemId(object, layout)` is `object.id`, or the name's `previsSubjectKey` made unique within the layout. Saving a set or a shot writes ids into stored objects; an item keeps its id when renamed. An object arriving without an id (a model's layout) takes the id of the inherited item with the same name.
- People are `kind === 'actor'`. Animals and vehicles that move (`bird`, `vehicle`) follow the same rule as people. Export `isPerformer(object)`. Everything else is the set.

```ts
/** The set as this shot starts from it: performers stand where the previous shot left them. */
export function inheritedLayout(previs, plans, planId): PrevisLayout | undefined;
/** inheritedLayout plus the shot's own changes. Replaces every `shot.blocking ?? previs.previsBlocking`. */
export function shotLayout(previs, plans, planId): PrevisLayout | undefined;
/** What to store so that shotLayout returns `next`. Undefined when nothing differs. */
export function shotChanges(inherited: PrevisLayout | undefined, next: PrevisLayout): ShotSetChanges | undefined;
```

`plans` is the scene's `shotList`. Rules:
- "Previous" means earlier plans that are in the cut (`inCut`), skipping plans in the same `coverageGroupId`: alternates cover the same moment. Walk once from the first shot, carrying each performer's last end position and facing (`samplePrevisObject(object, 1)`). A performer hidden in a shot carries through from the one before.
- Only position and facing carry. Motion never does. Facing carries only if the item has no `lookAt`.
- `resolveLookAt` runs on the resolved result, after changes. `shotChanges` must not store a facing that `lookAt` produced.
- `shotLayout(shotChanges(x)) ` round-trips: test it with moved, added, removed, renamed, recoloured, motion added, motion removed, axis cleared, and camera set.
- Hiding a set piece that `lookAt`, `axis` or the camera's `subjects` or `reveal` name must not produce an invalid layout: drop the dangling reference in the result only. If the camera loses every subject, keep its other fields valid by falling back to the remaining performers, else drop `camera`.
- A change for an item the set no longer has is ignored.

Replace every read listed here with `shotLayout`: `server/src/index.ts` (approve: spec check and snapshot), `domain/shotRehearsal.ts`, `services/previsBatch.ts` (`previsBlocking: shotRecord.blocking`, `previous`, `has_blocking` checks → "has changes"), `services/{motionPrevisSeed,motionRuntime,projectService,scriptSceneSync}.ts`, client `types.ts`, `tree/CustomVersionNode.tsx`, `writing/pipelineFlowModel.ts`, `shotList/ShotListStrip.tsx`, `PrevisFloatingHud.tsx`. Then `grep -rn "\.blocking" server/src client/src` and account for every remaining hit (approved snapshots only).

`PUT previs-blocking` keeps its body: with `planId` it receives the full layout the user sees and stores `shotChanges(inherited, blocking)`. `base` with `planId` is compared with the resolved layout, so a stale editor gets the 409. Without `planId` it saves the set. New: `POST /shots/:planId/set-visibility { hideSet: boolean }`.

Tests (server, `test/shotSet.test.ts`): **a set change reaches a shot that moved something else**; a set change does not move an item the shot placed itself; recolouring a set piece reaches a shot that moved it; the previous-shot rule, alternates, and hidden performer; round trip; hidden references.

### B2. What makes an approval out of date

- `resolveRehearsalContext` drops `scene.stage`; `currentApprovedRehearsal` drops the stage comparison. The resolved layout comparison already covers what the shot sees, so a set change to an item this shot does not show or places itself does not flag it. `cutContinuity` reads the axis from the set as before.
- `rehearsalChange(project, previs, planId): 'none' | 'current' | 'scene' | 'shot'` in the rehearsal domain/service. `shot` when the shot's own camera, duration, beats or own `changes` differ from what was approved; `scene` when only inherited things differ (set, light, weather, plan, assets). Store what is needed on the snapshot: `ownChanges?: ShotSetChanges`.
- `POST /shots/:planId/keep-camera`: allowed only for `scene`. Stores `approvedRehearsal.keptFor` (a hash of the current inputs). `currentApprovedRehearsal` and `currentGenerationRehearsal` treat the approval as current while the hash matches. The id, frames, camera and blocking snapshot do not change. 409 otherwise: "Approve the camera again."
- `sceneChangeReach(project, previs, nextPrevis): string[]` returns the ids of approved, currently valid shots that the change would flag. Client and server use it; it must evaluate the real rule by comparing before and after, not count shots.

Tests: set change flags only shots that show the item; Keep camera makes it current with the same id; a second set change flags again; own camera edit gives `shot` and Keep is refused; reach count equals the shots that actually go out of date.

### B3. Tabs and reach (client)

`PrevisShotWorkspace` stays one component, used by Nodes (`layout="workspace"`) and the room. Add `layout="room"`. Split the file: `canvas/hud/previs/` for the tab bodies and hooks. Both layouts get the new tabs.

**Tabs:** "Camera", "Set and people", "Light". Keep the ids `spline`, `stage`, `lighting` (`plan` still maps to Camera): other panels open Previs with them.

**Set and people**
- Remove the "This shot / Shared set" switch and `blockingScope` as a user choice. The item decides.
- The list has two groups: "People" and "Set". Each row: swatch or picture, name, and "Only this shot" when the shot has its own change to it.
- Selecting an item shows a line: "Moves in this shot" or "Moves in all N shots". N is the scene's shot count.
- For a set item: checkbox **Only this shot**. On: later edits to it are saved to the shot. Off again: "Use scene position" removes the shot's change for that item. For a person placed in this shot: "Use previous position".
- Edits to performers, and to set items marked Only this shot, autosave to the shot. Dragging in the 3D view and on the top-down map follow the same rule.
- Edits to a set item for all shots are a pending change shown live in the picture. If `sceneChangeReach` is empty, autosave it. Otherwise show before saving: "This changes N approved shots. They keep their pictures until you approve them again." with **Apply to all shots**, **Only this shot**, **Discard**. Light uses the same line with "Apply" and "Discard".
- **Hide the set in this shot**: checkbox at the top of the Set group.
- "Add person" adds to this shot. "Add set piece" adds to the set. Removing a person removes them from this shot (`hidden`, or from `added`); removing a set piece follows its reach, with Undo.
- "Suggest from plan" returns a full layout and is saved as this shot's differences after "Accept suggestion". "Suggest set" stays, for the set.

**Camera**
- Shown: movement, lens, angle, side, seconds, "Restore from plan".
- Under **More camera** (closed): aperture, camera body, offsets, keys table, approval history, preview quality.
- Shot brief, sketch reference and spec failures stay as today, more compact.

**Room layout** (`writing/room/RoomPrevis.tsx`)

```ts
export interface RoomPrevisProps {
  project: FilmProject;
  node: VersionNode;            // the Previs
  planId: string;
  onUpdateProject: (project: FilmProject) => void;
  onPlanChange: (planId: string) => void;   // play-through moves to the next shot
  initialTab?: string;
  tabRequestId?: number;
  onGoToShoot: () => void;
}
```

- Uses `RoomLayout`. Picture: the viewport (`aria-label="Previs viewport"` stays). Tray: Play or Pause, playback scope, time slider with camera keys and beats, seconds, + Beat, Record move, Draw path, Undo, Guides, 3D or top down. Fields: tabs and their bodies.
- No header, no shot picker, no "Hide inspector" in the room: the film strip is the only picker. `SceneStrip` stays for Nodes.
- Clean preview and recording still work, and Escape leaves clean preview first.
- Action: **Approve camera** (working: "Approving…"). Once approved and unchanged: **Go to shoot**. "Recapture frames" is a quiet action under More camera.
- When `rehearsalChange` is `scene`: "The scene changed since you approved this camera." with **Keep camera**; the main button stays "Approve camera". When it is `shot`: "You changed this shot since approving it." and no Keep.
- Save failures: reason and Retry above the button.

Tests (client): the reach rule as a pure function `itemReach(item, changes)`; the tabs render with the new names; `previsAllPanels`, `sceneStage`, `nodeStatus` updated to `changes`.

---

## Combine, check and commit (reviewer)

1. Apply Part B's diff onto the tree, wire `RoomShoot` and `RoomPrevis` into `ShotRoom.tsx`, remove what that makes unused.
2. E2E `shot-room.spec.ts`: walk a shot through Plan, Previs and Shoot with the mock provider; change the set in one shot and see it in a shot that moved a person; Keep camera; Keep a frame. Update `write-continuous-pipeline`, `previs-handoff`, `scene-panel`, `comfy-generation`, `connector-growth`.
3. `npm run check`, `npm run lint`, client and server tests, touched specs, then the full E2E run once with `scripts/e2e-diff.mjs`.
4. Look at both steps in light and dark, wide and narrow, and at both Nodes panels.
5. Update the design doc's build table and `flow-redesign.md` ("One blocking for the scene", Previs section names).
6. Commit slice 4 and slice 5.
