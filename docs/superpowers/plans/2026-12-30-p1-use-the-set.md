# Phase 1: use the 3D set that exists

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Codex implements a task, Claude reviews, checks and commits: see the [roadmap](2026-12-30-shots-and-3d-set-roadmap.md).

**Goal:** "Set up cameras" puts shots into their location's 3D set with the plan's own cameras, and says why when it cannot.

**Architecture:** the code behind "Stage in …" moves out of its route into a service. The camera batch asks that service
first; only a location without a set still goes to the old planner. Reasons travel with the job to the board.

**Tech stack:** as phase 0.

**Global Constraints:** those of the roadmap. No model is called for a shot whose location has a set.

## Decisions

1. **A location has a set** when its Asset has a `builtPlaceId` and that place exists. If its plan cannot be read, the shot is skipped with a reason. It never falls back to the old planner.
2. **Left alone:** shots with an approved camera, a camera path of their own, or changes of their own. `overwrite` does not reach approved cameras.
3. **No record for a shot that could not be placed.** A record makes the board say the shot has a camera draft.
4. **One rule for "needs no camera"**: `plan.noCamera ?? canSkipPrevis(spec)`. `noCamera: false` now means "I want one", so setting a camera up by hand for a static Insert sticks.
5. Codes on the wire, words in the client. The server keeps the code; one shared function turns it into a sentence.

## Task 1: Staging as a service

**Files:** Create `server/src/services/placePlan/store.ts`, `server/src/services/placeShot.ts`; Test `server/test/placeShot.test.ts`. Modify `stageShotInPlace` in `server/src/domain/placeStaging.ts`, the stage-in-place route in `server/src/index.ts` (~1588–1668), `placeBuild/buildDetail.ts:155-165` and `rebuildPart.ts:128-137` (use the same reader).

**Interfaces — produces:**

```ts
// store.ts — undefined when there is no plan or it cannot be read
export function readPlacePlan(projectRoot: string, placeId: string, versionId: string): Promise<PlacePlanStoredData | undefined>;

// placeShot.ts
export type PlaceShotReason = 'already.has_changes' | 'set.no_plan' | 'set.shot_missing' | 'set.no_camera_keys' | 'camera.approved' | 'camera.custom' | 'camera.placed';
export interface SetOfShot { placeId: string; versionId: string; plan?: PlacePlan }
/** The set of the shot's location; undefined when the location has none, or the shot has no location. */
export function setOfShot(project: FilmProject, scene: VersionNode, plan: ShotPlan,
  read?: typeof readPlacePlan): Promise<SetOfShot | undefined>;
/** Writes the plan's camera and people into the shot. Changes nothing when it returns a reason. */
export function placeShotInSet(project: FilmProject, previs: VersionNode, scene: VersionNode, plan: ShotPlan,
  set: SetOfShot, options?: { replace?: boolean; aspectRatio?: string }): { placed: true } | { placed: false; reason: PlaceShotReason };
```

- [ ] **Step 1: Failing tests,** with the project of `server/test/placeStaging.test.ts` (move its `makeProject` and `makePlacePlan` to `server/test/helpers/placeProject.ts`):

```ts
it('places a shot and records its set', () => {
  const { project, previs, scene, plan, placePlan } = placeProject();
  expect(placeShotInSet(project, previs, scene, plan, { placeId: 'place-1', versionId: 'v1', plan: placePlan })).toEqual({ placed: true });
  expect(previs.previsShots![plan.id]).toMatchObject({ stagedIn: 'place-1', camera: { path: { keys: expect.any(Array) } } });
});
it('leaves no record behind when the set has no camera for the shot', () => {
  const { project, previs, scene, plan, placePlan } = placeProject();
  delete previs.previsShots;
  const result = placeShotInSet(project, previs, scene, plan, { placeId: 'place-1', versionId: 'v1', plan: { ...placePlan, shots: [] } });
  expect(result).toEqual({ placed: false, reason: 'set.shot_missing' });
  expect(previs.previsShots?.[plan.id]).toBeUndefined();
});
it('never replaces an approved camera in a batch', () => {
  const { project, previs, scene, plan, placePlan } = placeProject({ approved: true });
  expect(placeShotInSet(project, previs, scene, plan, { placeId: 'place-1', versionId: 'v1', plan: placePlan }))
    .toEqual({ placed: false, reason: 'camera.approved' });
});
```

```ts
it('leaves a layout someone made by hand alone', () => {
  const { project, previs, scene, plan, placePlan } = placeProject();
  previs.previsShots = { [plan.id]: { changes: { hidden: ['lamp'] } } };
  expect(placeShotInSet(project, previs, scene, plan, { placeId: 'place-1', versionId: 'v1', plan: placePlan }))
    .toEqual({ placed: false, reason: 'already.has_changes' });
});
```

- [ ] **Step 2:** `npm --workspace=server test -- placeShot` fails.
- [ ] **Step 3:** `stageShotInPlace` returns the codes above in place of sentences. Then:

```ts
export const placeShotInSet: PlaceShotInSet = (project, previs, scene, plan, set, { replace, aspectRatio } = {}) => {
  const before = previs.previsShots?.[plan.id];
  if (!replace) {
    // Approval first: a placed and approved camera is left alone because it is approved.
    if (before?.approvedRehearsal) return { placed: false, reason: 'camera.approved' };
    if (before?.changes && !before.stagedIn) return { placed: false, reason: 'already.has_changes' };
  }
  if (!set.plan) return { placed: false, reason: 'set.no_plan' } as const;
  const result = stageShotInPlace({ project, scene, previs, plan, placeId: set.placeId, placePlan: set.plan, replace });
  if (result.status === 'skipped') return { placed: false, reason: result.reason } as const;
  const shot = ensurePrevisShot(project, previs, scene, plan, { aspectRatio });
  shot.stagedIn = result.stagedIn;
  shot.changes = result.changes;
  shot.camera = { ...shot.camera, path: result.path };
  if (replace) delete shot.approvedRehearsal;
  return { placed: true };
};
```

`PlaceShotInSet` is the signature above as a type.

- [ ] **Step 4:** The route keeps its request and answer, loops over `setOfShot` and `placeShotInSet` with one cached read per set, and puts `skippedShotWords(reason, setName)` (Task 3) in `skipped`. Its existing tests pass with only the wording changed.
- [ ] **Step 5:** Commit "Move placing a shot in its set out of the route".

## Task 2: One rule for shots without a camera

**Files:** `server/src/domain/shotSpec.ts`, `server/src/domain/storyboard.ts` (`noCamera: z.boolean().optional()`), `previsBatch.ts`, `client/src/components/writing/sceneSteps.ts`, `shotRoomModel.ts`, `mergePlans.ts:18` (keeps only true today), `ShotRoom.tsx:401`, `scenePrevisNode.ts` (`ensurePrevisShot` deletes the field), `placePlan/input.ts`, every other reader of `noCamera` (`grep -rn noCamera server/src client/src`). Test: `server/test/domain/shotSpec.test.ts`, `sceneSteps.test.ts`.

**Interfaces — produces:** `needsNoCamera(plan: ShotPlan): boolean` in `shotSpec.ts`:

```ts
/** Shots made straight from the plan: marked so, or a static Insert or extreme close-up nobody asked a camera for. */
export const needsNoCamera = (plan: ShotPlan) => plan.noCamera ?? canSkipPrevis(shotSpecFromPanel(plan));
```

- [ ] **Step 1: Failing tests:** static Insert → true; the same with `noCamera: false` → false; moving Insert → false; WS with `noCamera: true` → true.
- [ ] **Step 2:** Every reader uses the function. Writers: "no camera" writes `true`; setting one up by hand writes `false`; `ensurePrevisShot` no longer touches it, since records are also made by jobs. All three states survive an edit, a merge and a reload: test it. The batch stops writing `noCamera: true` into plans.
- [ ] **Step 3:** `extractPlaceInput` (`placePlan/input.ts:126-217`) picks its shots by the same rules as everything else: scenes from `activeScenes`, place from `shotPlaceId`, `needsNoCamera` shots left out. Tests in `placePlan.test.ts`: an inactive scene variant is left out; a static Insert is left out, and is in with `noCamera: false`.
- [ ] **Step 4:** The batch test "skips a static Insert or ECU panel" now expects the plans unchanged, and also skips such a shot when it already has an empty record.
- [ ] **Step 5:** Commit "Decide in one place which shots need no camera".

## Task 3: The batch uses the set, and says what it skipped

**Files:** `server/src/services/previsBatch.ts`, `server/src/services/projectJobs.ts`, `client/src/services/previsAllPanels.ts`, `client/src/components/writing/pipelineFlowModel.ts` (`partWork`), `shotStatus.ts`, `scene/ShotActions.tsx`, the "all panels" list of the node workspace. Create `server/src/domain/cameraReasons.ts`. Test `server/test/previsBatch.test.ts`, `shotStatus.test.ts`.

**Interfaces — produces:**

```ts
// cameraReasons.ts, used on both sides
export type CameraReason = PlaceShotReason | 'spec.skips_previs' | 'already.has_changes' | 'panel.removed' | 'panel.changed' | 'cancelled';
/** A sentence for the user, or undefined when there is nothing to say (already done, removed, cancelled). */
export function cameraReasonWords(reason: string | undefined, setName?: string): string | undefined;
/** For someone who asked about this one shot: always a sentence ("This camera is approved."). */
export function skippedShotWords(reason: CameraReason, setName?: string): string;
// ProjectJobItem and PrevisBatchProgress
reason?: string;            // on `skipped`
status: … | 'skipped';      // PrevisBatchProgress
```

| Reason | Words |
|---|---|
| `set.shot_missing` | "The 3D set of {name} was made before this shot. Make the set again to include it, or set the camera up by hand." |
| `set.no_plan` | "The 3D set of {name} has no plan, so cameras cannot be placed in it. Make the set again." |
| `set.no_camera_keys` | "The 3D set of {name} has no camera for this shot." |
| `panel.changed` | "The shot changed while its camera was being set up. Try again." |
| the rest | none |

- [ ] **Step 1: Failing test**

```ts
it('places shots in their set without asking a model, and says which it could not place', async () => {
  const project = await createSceneProject(2);
  await giveSceneASet(project, { shots: ['pnl-1'] }); // helper: location Asset, builtPlace, plan.json.gz on disk
  const generateLayout = vi.fn();
  const job = startPrevisBatchJob({ project, projectRoot: project.projectRoot, nodeId: 'node_scene', generateLayout });
  const done = await waitForPrevisBatchJob(job.id);
  expect(generateLayout).not.toHaveBeenCalled();
  expect(done?.panels).toMatchObject([{ status: 'done' }, { status: 'skipped', reason: 'set.shot_missing' }]);
  const saved = await ProjectService.loadProject(project.projectRoot, { trackOpened: false });
  const previs = Object.values(saved.nodes).find((node) => node.stage === 'previs')!;
  expect(previs.previsShots!['pnl-1']!.stagedIn).toBe('place-1');
  expect(previs.previsShots!['pnl-2']).toBeUndefined();
});
```

- [ ] **Step 2:** In `runPrevisBatchJob`, before the first `mutateProject` of a panel, load the project and call `setOfShot`. With a set, make one write: check that the shot, its `locationId` and the set's version are still those that were read (else `panel.changed`), ensure the Previs, call `placeShotInSet`. Without one, the old path runs, but its `previsPanelBasis` also holds the shot's place (`shotPlaceId`), the set's id and version, or that there is none: a set that appears, goes or changes while the model works ends in `panel.changed`, never in invented scenery.
- [ ] **Step 3:** `overwrite` leaves out approved cameras and says so: `camera.approved`.
- [ ] **Step 4:** `normalizePrevisBatch` passes `reason` on `skipped`; `mapPanelProgress` maps `skipped` to itself with `reason`. In `partWork`, a skipped item with words counts as `failed` with these words as `error`; without words it is no work. The board then shows "No camera" with the sentence, as it does for a failure.
- [ ] **Step 5:** `ProjectJobItem` also carries `previsId`, and `partWork` only shows an item of the active Previs. A record that is only its seed (no approval, no `changes`, no path, no action marks, camera and length equal to `seedPrevisShot`) counts as `none` in `pipelineFlowModel.ts`, so "Set up cameras" offers the shot and its reason is seen. Tests: a seeded shot, a later success, a variant switch.
- [ ] **Step 6:** A shot that had an earlier skip and is now placed shows no old reason: `partWork` already reads the newest job, assert it.
- [ ] **Step 7:** Commit "Set up cameras inside the location's 3D set, and say which shots it could not place".

## Task 4: Browser test and words

- [ ] In `e2e/places.spec.ts`, using `setupStagedShot`'s film, with an option that leaves out its first Previs request (it seeds the camera this test wants to make): "Set up cameras puts a scene's shots in its 3D set": press the scene's button, expect "In Yard" in the shot room for shot 1 and the `set.shot_missing` sentence on the board for a shot added after the set; the fake model got no request.
- [ ] In what this phase touches in Linear, "3D place" becomes "3D set": the camera panel, reasons, board. `PlaceSection.tsx` and `PlaceViewer.tsx` follow in phase 4. Update the specs that look for the old words.
- [ ] AGENTS.md: a shot that could not be placed has no record; `needsNoCamera`; `readPlacePlan`.
- [ ] Commit "Test cameras placed in a set from the board".

## Phase check

`npm run check`, `npm run lint`, `npm test`, then
`npx playwright test e2e/places.spec.ts e2e/shoot-and-previs.spec.ts e2e/where.spec.ts e2e/linear-flow.spec.ts`.
By eye: one scene with two locations, one with a set and one without; both workspaces.

## Risks to check by hand

| Risk | Check |
|---|---|
| The open camera panel autosaves its old camera over the placed one | Have the shot open while the batch runs; wait 4 s; the key includes `stagedIn` |
| A shot in two Previs variants | The batch writes only to the Previs it started from |
| A skipped shot blocks the scene's next job | "Set up cameras" still offers only that shot, and other jobs remain in "More" |
