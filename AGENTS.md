# Agent notes

Work in progress (shot editor, points from the "Floor 9" walkthrough): start with `docs/handover/README.md`.

## three.js

Project skills `threejs-*` (from CloudAI-X/threejs-skills, installed via `npx skills add cloudai-x/threejs-skills`) target three r186. Facts they cannot know about this repo:

- Client uses `three@^0.187.0` with `WebGLRenderer`, vanilla three (no React Three Fiber). Do not add R3F/drei.
- Previs code: `client/src/utils/three/*` and `client/src/components/canvas/graph/PrevisViewport3D.tsx`. Layout contract: `server/src/services/previsLayout.ts` (`previsLayoutSchema`).
- Rendering must be a pure function of time `t` (seconds). No wall-clock state (`Date.now`, `Timer` deltas, `mixer.update(dt)`) driving what is drawn; use `mixer.setTime(t)` and sample motion from `t`. Exports and motion captures render frame-by-frame.
- Motion compositions are captured in headless Playwright Chromium (`server/src/services/motionRuntime.ts`), where WebGL is usually software-rendered. Stay on WebGL; no WebGPU/TSL for now.
- Dispose geometries, materials, textures and renderers you create. Share unit geometries rather than allocating per mesh.

## Delegating to agy and Codex

Target design: `docs/flow-redesign.md`. Build it phase by phase; commit when a phase is verified.

**agy** (`agy -p`) implements; Claude writes the spec and verifies; Codex reviews.

- Headless print mode denies every shell command not on an allow-list. Run it with the repo's list:
  `agy -p "$(cat spec.md)" --mode accept-edits --settings scripts/agy-settings.json`
- Allow rules are command **prefixes** without wildcards: `command(grep)`, `command(sed -n)`. `command(grep *)` matches nothing.
- Tell agy to run one simple command per call (no pipes, `&&` or `;`) and to prefer its file tools. Do `rm` of whole directories yourself before handing off; then tell agy which paths are already gone.
- If agy needs a file's contents (defaults, constants), give them in the spec or delete the file only after agy runs. Otherwise it guesses.
- `npm --workspace=server test` is not matched by `command(npm --workspace=server run)`; both forms are on the list now. When adding a script, add every spelling agy may use.
- The allow list also covers `npm --workspace=client run …`, `npm --workspace=server run …` and `npx vitest run …`; name these in specs so agy can run one workspace or one test file.
- Never ask agy to run a command outside `scripts/agy-settings.json`; add a narrow prefix there first (e.g. `command(node client/scripts/check-contrast.mjs)`).
- agy cannot `rm`. Tell it to list files to delete in its report instead (you delete them after). A denied command **ends its print turn** mid-task; resume the same conversation with `agy -c -p "<what was denied; continue>" ... --log-file <scratch>/agy.jsonl`.
- Run agy as a background command and wait for its completion notice. Do not poll with `pgrep -f "agy ..."`: the pattern matches the polling shell's own command line, so the loop never ends.
- agy can stop with `RESOURCE_EXHAUSTED (code 429): Individual quota reached ... Resets in <time>` (result `status: ERROR`, empty response). Its edits so far stay in the tree; after the reset, resume the same conversation with `agy -c -p "Quota stopped you mid-task. Continue the spec; finish and report."`.
- agy may edit code after its last check and still report the earlier output. Re-run its checks on the final files yourself.
- agy exits 0 even when every tool call was denied. Check `git status` and the log for `auto-denied` before trusting its report.
- Run `npm run check`, `npm run lint` and `npm test` on a clean tree first, so pre-existing failures are known.

**Codex** reviews read-only:
  `codex exec -s read-only "<review instructions; run git diff yourself>"`
  `codex review --uncommitted` takes no custom prompt; combining them errors out.
  Run it with `</dev/null`: in a background shell `codex exec` otherwise waits forever on "Reading additional input from stdin".

**Browser checks** (restart `verify-client` after any `client/tailwind.config.js` change: the running Vite server keeps the old config and new colour classes silently don't exist): run this session's own servers (`.claude/launch.json` `verify-server` / `verify-client`). Projects are throwaway; any project may be opened, edited or deleted. The server registry resolves a project by id, so a copied folder with the same id opens the original path.

`verify-server` does not reload: restart it after any `server/src` change, or new routes 404.

**Panel drafts autosave**: the project editor saves any `useHudDraft` that reports dirty. A panel that seeds its form from defaults differing from what the server stores (e.g. a record the server creates on first use) reads as dirty after the next project update and silently overwrites the server's values. Seed from the same shared function the server uses (`seedPrevisShot`), and in e2e wait a few seconds after a save before asserting stored values.

**A shot has several cameras** (`server/src/domain/shotCameras.ts`; plan in `docs/superpowers/plans/2026-12-30-p2-several-cameras.md`): never read `previsShots[planId].cameras` yourself. Ask `approvedCameraOf` for what frames, takes and the cut are made from, `cameraInUseOf` for what the editor shows, `shotCameraOf` for the one that counts (approved, else in use), and `camerasHere` for those at the shot's place. A snapshot (`approvedRehearsal`) is not an approval: a camera keeps it after another one is approved; `shot.approved` names the one that counts. A camera never writes the plan: read size, lens, move and length as filmed through `filmedPlan` or `effectivePlan` (`reframe.ts`). A camera somebody worked on is never replaced: add one (`addCamera`) unless `isUntouched`.

**One camera draft, two screens** (`hud/previs/useCameraDraft.ts`): the node canvas (`PrevisFloatingHud`) and the room's Camera step (`room/camera/useCameraEditor.ts`) share the draft, its saving and its approval. The draft is seeded once, and both screens key their editor with `useCameraEditorKey`. If the server replaces a camera while it is open, the old draft looks like an unsaved edit and autosave writes it back: extend that key for any new route that does so. Saves go to the camera the editor was opened for. Anything that changes the camera in use goes through `useCameraActions`, which saves the open drafts first. The draft remembers the settings it was made from (`base`): a change from elsewhere is taken over while nothing is being edited, and otherwise refused until the user presses Retry. An unsaved light carries its camera and scope with it (`LightDraft`); never pass on the rig alone.

**What the Camera step shows** comes only from `cameraStepState` (`room/camera/cameraState.ts`). A camera sets itself up when somebody opens Camera on purpose: the caller passes `opened: 'asked'`, and it is never kept, so Next, the map, the row of shots and a reload start nothing. The check for a camera in a wall runs in the browser (`useSetPlan` with `checkShotCamera`) and again on approval.

**Notices in the shot room** (`room/layout/News.tsx`): every step shows its status in `News` under the fields (`status` slot, no warning icon, most urgent first, then `N more`). `alert` marks what has to be put right first, `calm` what is only good to know. A dialog a note opens is mounted outside the list, and a button that must not close it sits in `data-stays`. Camera's notices are sorted in `cameraNews.tsx`. In e2e: `openNews`, `expectNews`.

**Steps of a person** (`room/camera/steps.ts`) are the marks of `motion`; the set, the panel and the play bar all change the step nearest to the playhead. A mark's `lookAt` decides its `facingDeg`, so never compare or save the two together (`shotSet.ts`). The words sent to a video model still only say how somebody moves from start to end.

**The Camera step** (`room/camera/`): `useCameraEditor.ts` holds the state, `CameraEditor.tsx` only fills the slots, `panel/` shows the settings of what is selected. `stage/stageEngine.ts` (class `SetStage`) draws the set and the camera's picture with one renderer on one canvas; `stage/SetStage.tsx` is its React side. Keep the two file names apart: the disk ignores case. Turning the camera never rebuilds the scene (`sceneSignature`).
- The camera's picture is real: what stands before the lens hides what is behind it. In the set, `fadedSetObjectIds` lets through what hides people or the camera from the viewer, and is undone before the picture is drawn.
- `VirtualCamera` stays mounted, hidden while the set is large, because Record, Add mark and Draw work through it. Recording switches to the large picture with `flushSync` first.
- A camera without a path moves aside by itself to keep people in view, so a typed place goes through `shiftsTo` (`exact.ts`), never straight into `cameraOffset`. For the same reason a chosen Side may measure differently: the panel shows what was chosen until somebody moves the camera by hand, then what `measured.ts` finds.
- On a path, a field changes the mark at the playhead, or all marks after "Whole move". A ready move becomes a path without its shake and with few marks (`simplifyCameraPath`); with them, every key of the shake became a mark.
- Undo makes the editor anew (`useUndoneKey`). What was open, selected and looked at is taken over from the editor it replaces (`onScreen`); a new piece of screen state that should survive Undo belongs there.
- Pictures for the choices come from `snap`, one after another, and a failed one must not stop the rest.

**The Take step** (`room/take/`): `FrameAndTake` holds what Frame and Take share, so a take goes on being made while Frame is open. Which state and which main button come only from `takeState.ts`; what is older only from `shotFlag.ts`. What a take is made from is a `TakeRequest` (`server/src/domain/takeRequest.ts`), built beside the prompt when a job is prepared: the tiles and "Words sent along" (`artifacts.metadata.request` for a finished take) all read it. Never word there what the workflow is not sent. The camera and the people go in words; only the start picture, the end frame and a move clip can be sent. A new part of the prompt needs a row in `TAKE_ROWS`. The panel follows the selection (`takeSelection.ts`): a take, or "New take". Jobs come from the server's list (`useTakeJobs.ts`), and takes asked for together share a `group`; Try again and "It is not there, make it" send the words of the first time, not those in the fields. `TakePlayer.tsx` moves the playhead straight in the DOM; only the time for a note goes through React state. Buttons on the track carry `data-on-track`, or a phone's 44 px minimum stretches them.

**Words for a take** (`take/useTakeWords.ts`): with "Keep these words for later takes" they are a draft of the shot (`extraDirection`) and are saved before a take is made; otherwise they live outside React and are dropped when that take arrives, unless they were changed meanwhile. Notes at a moment belong to the take (`takeNotes`) and never make it old. An undefined `shotPerformanceBeatIds` sends the spoken lines of the plan, a list (also an empty one) is the user's choice: send `performanceBeatIds` only when a line was ticked.

**A video job that was refused has failed; one that got lost while it was sent stays `submitting`** with an error, because it may be in the queue. Never offer to try that one again: it could cost twice.

**The pictures of a frame** are decided only by `framePictures` (`server/src/domain/framePictures.ts`). The prompt, "Made from", "Words sent along" and the picker read its answer through `POST …/keyframes/inputs`, which saves nothing and is exempt from the revision check. A frame keeps what it was made from in `madeFrom`; freshness needs its `limit`, or a frame of a one-picture model looks old at once. Sketches choose their pictures themselves (`sketchReferences`), and a frame never gets the shot's sketch.

**Which camera a frame is made with**: a shot takes over a newer approved camera only when a frame is made, so until then `composition` in `keyframes/status` is the old camera's and `next` the newer one's. Read `next ?? composition` for what the next frame gets. The approval covers both ends at once; `approval.start` and `approval.end` in the same answer say which of the two is older. Words for a new frame live per end and changes per frame outside React (`frameDrafts.ts`), because the frame may be done while another shot is open. A changed frame inherits freshness from its parent, even through several changes to an import (`basedOnImport`), while `changedFrom` records the actual source. A job selects its result only if that end still has the selection it started with.

**Other ways to film it**: keep the scene id in the suggestion store key because a copied scene can reuse plan ids, and flush the draft on both sides of a choice so Undo leaves earlier typing intact.

**A shot without a sketch shows a diagram** (`planDiagram` in `planPicture.ts`), drawn from the draft as it is typed. It is no sketch: never put it in `plan.frame`, count it or send it to a model.

**What lies over the picture of the shot room** (picker, "What the model gets", the drawing pad) carries `data-room-overlay`, and its way out `data-room-cancel`. Escape then presses that button instead of closing the room.

**A new version of a picture in e2e needs new bytes**: importing the same file twice keeps one sketch or frame.

**Camera settings stay enabled while a save runs**: disabling a focused control drops the keyboard focus. The drafts keep what is changed meanwhile, so disable them only while recording, approving or generating.

**The room's camera in e2e** (`e2e/steps.ts`): `cameraControls` waits for the panel, and answers "Set it up myself" where a place has no 3D set. `cameraField(room, 'Shot size')` opens a field, `selectInScene(room, 'Mood')` chooses in the list, `cameraMore` opens the camera's menu.

**A save that takes shots to another place asks first** (`domain/cameraMoves.ts`), if they have a camera somebody worked on and go from one location to another: send it through `withCameraMoves` and put the old place back on `CamerasStay`.

**A route that compares its own `revision`** must be on the list of routes exempt from the server's revision hook (`index.ts`, beside `CAMERA_BLOCKING_ROUTE`), and its request must wait in the client's save queue (`isAuthoringWrite`) with `rebases`; otherwise it loses against a save sent just before it.

**A camera's size, lens and move are its own** (`domain/reframe.ts`): they never go into the shared plan's lens or movement. Ask `effectivePlan` for the shot as this camera films it, but compare the plan as written to tell whether it changed since approval. Saving a camera also rewrites the shot's framing, so a framing edit still open is carried over with `rebaseFraming`.

**Approved pictures and clips are always drawn in Look**, whatever the preview shows. Clips leave out lens blur: they guide movement, and blur costs most of the time in a browser without a graphics card (e2e).

**Autosave is opt-in**: `useHudDraft` only autosaves when it gets a `signature`. A form shown outside the canvas panel (e.g. a dialog in Linear) must also provide `HudDraftContext` and save before it closes, or closing drops the edits.

**Pushed project updates wait while the page saves**: a `project:updated` that arrives while a draft is dirty or a request is open is held and applied after (`App.tsx`). Code that waits for a job's result should react to the project changing, not to its own response. Background jobs also bump the revision, so a draft open meanwhile gets a 409. A save that can rebuild its change on the newest project passes `rebases` to `apiFetch` and `useHudDraft`, and retries (`savePlans` in `useStageActions.ts`).

**Any answer moves the known revision on**, a job poll included, while an open draft may still be from the version before. A save that replaces a whole list must not trust the known revision: compare the newest project (`latestProject`) with what the draft was made from in `prepare`, and send that project's revision (`saveScript` in `ScriptEditor.tsx`).

**`apiFetch` throws on every error status**: never test `response.status` after it. A 409 that asks the user to decide carries `needsDecision` (read it with `decisionRequired`); any other 409 marks the project as in conflict and blocks saving. So does every other refused write, except a camera or frame that was not approved and a camera that could not be added (`refusedAnswer`): a new route that only says no belongs there, or the page counts as unsaved and the next press does nothing.

**What counts as a save** (`isAuthoringWrite` in `api.ts`): a call that only asks a model or starts a job belongs in `ASKS` or `JOB_STARTS`. It waits for the saves before it, but no save waits for it, and stopping it is no failed save. Anything unknown counts as a save; `saveRoutes.test.ts` fails until a new route is sorted. The save label is calm (`calmSaveState.ts`): in code ask `saveState`, in e2e use `expectSaved` (`data-save-status`), never the label's words.

**Two editors, one cut**: Linear's Edit step (`timeline/edit/EditStep.tsx`) and the node workspace (`AssemblyWorkspace.tsx`) are separate screens over `TimelineEditorWorkspace`. Put a change to how a cut is edited in `assemblyModel.ts` or `assemblyState.ts`, not in one of them. `e2e/editFilm.ts` seeds a film with takes, frames and cameras, and a fake video provider.

**Which variant is in use**: always ask `server/src/domain/activeChoices.ts` (`activeScenes`, `activePrevis`, `activeShot`, `activeTake`, `activeLook`, `storyScript`, `isActiveVariant`), on both sides. A Scene can have several Previs and each has its own Shots, so finding a Shot by its plan alone gets the wrong one. Work on a given Previs or a running job keeps that node's id and never asks for the active one. Previs and take picks belong to the open cut.

**Switching a variant** goes through `switchVariant` (client) and `activateNodeVariant` (server) only. It makes the whole branch above the node active, saves the scene's clips under the branch that is left (`project.sceneEdits`) and brings back those of the chosen one. Deleting must call `leaveDeletedVariants` first, for the same hand-over.

**Variant switchers in e2e** use the helpers in `e2e/steps.ts`. Use `variantPill` for the trigger, `switchTo` or `newVariant` to change variants, and `actOnVariant` or `renameVariant` for the one in use. To act on another variant, use `openVariants`, focus or hover its row, then choose a button in the “Actions for <name>” group. Rename keeps the box open. On the canvas, a small card's Activate button is too small to click in a large film: `press('Enter')` on it.

**Work that draws many frames must not wait on timers**: a hidden tab gives `setTimeout`, `requestAnimationFrame` and `canvas.toBlob` about one turn a second. Use `toDataURL` and yield with a `MessageChannel` (`previsFrames.ts`).

**Long client jobs that end in a project write** (`services/moveClips.ts`): keep uploads and encoding out of `isAuthoringWrite` and the server's revision check, then make one short write with `rebases` and retry it on a 409. Without that, the 409 marks the project as in conflict and the result is lost.

**Linear generates a take in one click; the node workspace shows a review first.** Anything the user must know before paying goes beside Linear's button too (`unsentShotInputs`).

**Dialog content mounts late**: an effect in the component that renders a `Dialog` runs before the dialog's content exists, so a ref to an element inside it is still null and never triggers the effect again. Keep the element in state (`ref={setStage}`) and depend on it.

**3D places**: `server/places-runtime/` is plain browser JavaScript shared by the headless checker and the client. Anything that affects the picture (shadows, tone mapping, environment) belongs in `loadPlace.js`, or the app will differ from what was checked. Fastify's default request limit is 1 MB; the place route raises its own. Saving must give the same bytes for the same description, whatever was drawn before: three.js adds properties such as `_listeners` to materials it has drawn. A part rebuild keeps the saved files of all other parts (`keepOtherParts`). Places, their plans and bookmarks measure lenses on a 36 mm wide sensor; a shot's lens is for the film's own sensor (Super 35 by default). Convert through the field of view, never compare the numbers.

**Cameras in a 3D set** (`services/shotCamera/`): every camera a model sets up in a set comes from `planShotCamera` (one added by hand starts from `layoutByHand`), called outside the project write and saved by `putCameraInSet` (`placeShot.ts`) inside it. The set owns everything fixed; a shot's layout holds only its people and what they bring (`shotThings`). A part of the set the camera films is saved in `camera.targets`, so look subjects up through `filmable(layout)`, never in `objects` alone. A camera with `stagedIn` inherits only people, and only from shots in the same set: pass `cameraId` to `inheritedLayout` and `shotLayout`. Save what a camera keeps of a layout with `cameraChanges`, never `shotChanges` alone: in a set, people who were given a place must outlive their stand-in on the scene's stage. `checkShotCamera` holds the camera against the set; a blocking problem is saved with the camera and refuses approval. A reason to skip a shot needs its words in `cameraReasonWords`, or none if there is nothing for the user to do. Whether a shot needs a camera at all is `needsNoCamera` (`shotSpec.ts`), never `noCamera` read alone. A camera that was only opened counts as not set up yet (`emptyCamera`); ask `cameraToSetUp` and `cameraToApprove`, not `rehearsalState`.

**"Use this framing"** (`framing` in `planShotCamera`, `takeFraming` in `PlanStep.tsx`): a sketch gives its framing to a new camera only from this button. Its model is an AI action of its own (`camera.framing`), because only engines in `takesPictures` (`modelRunner.ts`) can be sent `images`; any other is refused before the call. In e2e `codex` is `e2e/bin/codex`, which asks `fakeLanguageModel`.

**Comparisons with real models** (`scripts/model-tests/`): dry without `--go`; with it, `--max-calls` is a hard stop. Each real run needs the user's yes, with number and cost.

**The camera a set was tested with** (`shotCamera/planned.ts`): `planShotCamera` uses it as the camera's `path` while the shot is still what the set was planned from (`input`) and it sees its lead with no more problems than the camera worked out from the layout, which is used otherwise. A mount, a kept framing and a sketch's framing never use it. A path that stands still (`pathStands`) leaves the settings on; changing one drops the path, so a new setting goes through `anew` in `useCameraEditor`. In a set's plan, `solid: false` boxes are drawn see-through, and what moves in a shot belongs to the shot.

**Making a 3D set** (`services/setForShots.ts`, client `services/missingSets.ts`): one job per location, which every camera job there waits for. Start one with `makeSet` or `startSet`, never `startPlacePlanJob` alone, or two are made. Cancelling a camera job stops the set only when nobody else waits and nobody asked for the set itself (`askForSet`). It takes long and costs a model run, so it starts only from a button that names the set; anything else goes through `withMissingSets`, which asks. A set overtaken by another choice is saved but not used (`expected`). A set without a plan counts as missing.

**After a set changed** (`domain/setCameras.ts`, `services/recheckCameras.ts`; plan in `docs/superpowers/plans/2026-12-30-p6-safe-set-changes.md`): a new version outdates every approval in the set, and only Keep brings one back. Which cameras wait for a look is `camerasToLookAt`; whether one still fits is `recheckCameras`, compared from the version the camera was last looked at in (`setVersionSeen`: `keptIn`, else the approved version). Never compare `stagedIn.versionId` with the set yourself. A camera in a detailed version is also held against the drawn shapes (`placeBuild/checkViews.ts`); the answers are in the version's `cameras.json`, by `viewKey` (what was looked at, so a changed camera has none), and a camera without one is `unchecked`. Approving and keeping ask for the same answer. A camera is named by `setCameraKey`: a copied Previs repeats camera ids. The list on screen opens through `openSetCameras`.

**Extending a set** (`placePlan/extend.ts`, `placeBuild/addParts.ts`): send `needs` to the plan route. Everything that was there is put back by the server after each answer, so an extension can only add. An extended set may hold more than the 40 things of a new one: pass `limits` to `checkPlan`. In a detailed set the new things become parts of their own (`added.<part>`), built by the loop shared with rebuilding a part (`buildZone.ts`), and saved in one version or not at all. A set that is busy answers 423, because a 409 marks the project as in conflict.

**A camera without a set** (`services/cameraByHand.ts`): "Set it up myself" stands the cast on a plain floor (`floor`). Once the location has a set (or another one), `notInSet` refuses to keep or approve the camera, and "Place it in the set" makes a new one with the same framing. `previsBlocking` holds only where people and movable things start; `sceneStageSchema` refuses walls, buildings and roads.

**A camera's job id is reserved before its camera is saved** (`reserveCameraJob`), or a parallel request takes the `making` camera for one a dead server left and removes it.

**A language model in e2e**: set the node's `modelEngine` to `ollama` and start `fakeLanguageModel` (`e2e/languageModel.ts`) on `ports.language`.

**Project undo** (`projectUndo.ts`, `projectChanges.ts`; plan in `docs/superpowers/plans/2026-12-24-project-undo.md`): a route joins it by passing `asStep(req.headers, { label })` to its save. Job results must not. Saves of one action share a `step` in `apiFetch`. Undo reverts the changed fields on the newest project and refuses when one was changed since. An edit that can be undone must not trash files. Clips, titles and positions yield to newer edits without a word, unless the step `owns` them because they are the change itself. An editor that fills its form once needs `useUndoneKey` (`undoneEdits.ts`) in its key, or autosave writes the undone value back.

**A scene on the board** (`scene/SceneLine.tsx`, `scene/SceneActions.tsx`): one button for its next job, everything else in its “…” menu (“Tools for scene N”; `sceneTool` in `e2e/steps.ts`). Variant pills show only once there is more than one variant or a name; before that they open from the same menu.

**In Edit the cast column is away** and the tools sit in Edit's header (`FloatingTools inline`, through `onToolsHost`), so the page is wider there than in the other steps. Use `activeCastWidth`, not `castWidth`, for anything placed beside the page. Toasts stand clear of the tools bar (`toaster.tsx`); keep that offset when the bar grows.

**Shots is one step of Linear** (`FilmStage.tsx`; plan in `docs/superpowers/plans/2026-12-29-shots-board.md`): Scenes, Previs and Takes are no longer steps of the page. `SceneStep` names a kind of work, not a place. What a shot or scene still needs comes only from `needsCamera` and `needsTake` (`sceneSteps.ts`) and `sceneJobs` (`sceneJobs.ts`); the card's button, Next, “Left to do” and the filters all read them, so change the rule there. An outdated camera is a job of its own (`check-cameras`): editing a scene's settings can make approved cameras outdated. A shot's three stages are Camera, Frame and Take everywhere, plus Plan in the room: names, states and “next in line” come from `shotStages.ts`.

**The board of Shots** is ordinary DOM that the browser scrolls. The stage is `sticky` by its foot and only pinned at its end, for the way of the map into Edit (`data-flying`). A filter hides the shots it leaves out and the scenes left empty (`hidden`), which changes the length of the page; the map keeps the whole film. Anything that leads to a scene or shot goes through `showShot` or `revealShot`, which let go of a filter that hides it. The script places its own scene cards (`useScriptCards.ts`).

**The map of the film** (`FilmMap.tsx`, `filmMapModel.ts`) lies over the board, for a film of any length. On the way into Edit its bars grow into the clips of the timeline (`landAt`, landed at `LANDED`); the cards only fade. Bars are keyed by the shot's id (`data-map-bar`), clips by the plan's (`data-clip-plan`, `data-map-plan`). `FilmStage` measures the bars once as they set off, because a bar on its way has no resting place to measure. What colour a shot has comes only from `stageTones` and `shotTone` (`StageBars.tsx`): amber means a person must decide.

**A card on the board** (`ShotCard`, `BoardFrames.tsx`) shows its controls while it is pointed at (`data-on`), but not when the pointer goes straight to the card's own button, which would move from under the click. Its upper left corner is Play: in e2e click a card with `openShot` or away from that corner. Which versions a card steps through comes from `shotVersions.ts`. Looking at another version saves nothing; only “Approve camera N”, “Approve frame N” and “Use take N” do.

**The film stage is hidden until shots are planned, but it is still mounted**: its box and anchors then measure 0. Check `getClientRects().length` before placing anything by them.

**Outline and tools of Linear** (`StepOutline.tsx`, `outlineRuler.ts`, `FloatingTools.tsx`): the steps stand in the header with a ruler under it, both drawn straight into the DOM on every scroll frame, never through React state. Undo is in the header too, and Linear has no status bar: activity, size, system and theme open from the header's “More” menu (`fromMore`, `switchTheme`, `undoButton` in `e2e/steps.ts`). “Next” comes from `nextUp` in `stepChecks.ts` and says what the scene's button says. Popovers belong in a portal or beside a step's title (`StepNotice`).

**On a phone (`usePhone`, under 640 px) Linear is three views**, Write, Shots and Film (`PhoneViews.tsx`): sections of the other views are `hidden`, so one that is not on screen measures 0. The map stays on the board, but does not go into Edit, and Edit is not pinned. `EditStep` returns `PhoneFilm` instead of the editor, and the shot room brings its own header. In e2e wait for the page before pressing a key, and use the “Views” navigation.

**The shot room and Shots on a phone** (plan in `docs/superpowers/plans/2026-12-30-p8-phone.md`): `RoomLayout` has a wide and a phone form with the same slots (`script`, `picture`, `lists`, `versions`, `badge`, `playBar`, `bar`, `fields`, `texts`, `status`, `action`, and for Camera `scene`, `stage`, `tools`, `corner`); put a new control in a slot, never over the picture by hand. Menus and popovers marked `data-sheet` (`PopoverContent sheet`, every `DropdownMenuContent`) become sheets by CSS in `index.css`. A sheet comes up under the press that opened it, so `DropdownMenuContent` ignores that press being let go; without it, opening a menu could start a paid job. While somebody types, only Plan hides its `fields` (it is written in `texts`): in the other steps the field itself is among them. Shots shows `PhoneCard`, which only opens the shot; a scene's next job is first in its “…” menu. The Views navigation is away while a shot is open. `useKeyboard` marks the room `data-typing` while somebody writes and says in `--view-top`, `--view-height` and `--keyboard` what the keyboard leaves. Fields need 16 px letters, or an iPhone zooms the page.

**The phone as the camera** (`room/camera/PhoneRecorder.tsx`, `phoneCamera.ts`): it feeds the recorder of `VirtualCamera` with `gaze` (how far it turned since the start) and `walk`. `requestPermission` has to follow a press directly. A phone stays one on its side, where it is wider than 640 px, so that turning it never remounts a drawing or a recording: use `usePhone` or the `phone:` classes in the room, not `max-sm:`. A phone shows the rough version of a heavy set (`roughForPhone`) while a camera is set up; approved pictures always show the real one. Motion sensors need `https`: README, “On your phone”.

**Find** (`palette/findItems.ts`): the open page hands its rows over through `findRef`, built only when the box opens. A new kind of thing in the film belongs in `filmFinds`. A chosen row runs after the dialog has closed, so it may set the focus.

**What an export will show** (`export/filmMap.ts`, `exportGaps` in `filmLeft.ts`): the film map tells takes, still frames, sketches and gaps apart by the clip's source, and the export box's ways to fix them come from the page as `exportFixes`.

**Edit lies over the film stage**: `[data-edit-lap]` overlaps the stage's last stretch of scroll, so the box of `[data-section="edit"]` does not say where Edit starts; `[data-step-anchor="edit"]` does. `cutArrival.ts` measures the open editor and shows its parts by `data-arrive`. Keep that attribute, `data-clip-plan` and `data-cut-scene` when changing `EditStep` or `EditTracks`, and give the editor's root no ground of its own: it would cover the map on its way. The stage says when the editor may open (`onNearEdit`), because opening it saves a cut.

**Clicks on the film stage in e2e**: use `clickOnStage` (`e2e/steps.ts`) for buttons that may still be moving. A retried Playwright click force-scrolls the button to an edge, which moves the pinned stage under the pointer. The script and the stage each hold a copy of a scene's card, so reach the stage's one through its lane: `[data-lane-index="0"] [data-scene-card]`.

**Voices are not part of the script draft**: `ScriptEditor` compares and saves scenes through `withoutVoices`. Read a line's voice from the project, by the line's id.

**One thing sounds at a time** (`audioAudition.ts`, `soleSound.ts`): a plain `<audio>` or `<video>` is covered by `watchMediaSound`. A player made of several parts uses `useSoleSound` and marks its root `data-sound-part`. Play in Linear's tools only plays what exists; a control that generates a voice or sound shows its cost beside it (`CostNote`).

**E2E**: each Playwright worker starts its own API server and Vite client (`e2e/fixtures.ts`): worker N uses ports 3131/3100 + 1000×N, its own `STUDIO_HOME` under `.tmp-e2e/worker-N/`, and mock providers on the `ports.comfy` / `ports.voice` fixture (never hard-code 3198/3199/3100 in a spec). 2 workers by default, so the machine stays usable; `STUDIO_E2E_WORKERS=4` is faster, `=1` runs serially. Still run one e2e command at a time and don't edit `client/` files during a run (Vite picks up edits).
- While working, and at the end of a slice or phase, run only the specs the change touches: `npx playwright test e2e/<name>.spec.ts …`. A run that names no spec is refused.
- The whole suite (about 5 min with 4 workers, longer with 2) runs once, on the branch, right before it is merged to main: `npm run test:e2e:full`. Run it in the background, from the branch's own worktree with `STUDIO_E2E_PORT_SHIFT=10000`, so the main folder stays free to use. After fixing what it found, rerun only the failed specs.
- Known failures live in `e2e/known-failures.txt`, each marked `test.fixme` with its owner. Diff a run instead of re-running a baseline worktree: `npm run --silent test:e2e:full -- --reporter=json > <scratch>/r.json; node scripts/e2e-diff.mjs <scratch>/r.json` (exits 1 on a new failure). When a phase fixes a quarantined test, remove its `test.fixme` and its line.
- Keep your own servers off the workers' ports (3100/3131, 4100/4131, 5100/5131, 6100/6131): a worker uses whatever already answers there, and its tests then run against your server and its data. 5700/5731 are free.
- Two sessions in this folder share the e2e ports and `.tmp-e2e`: before a run, check `ps` for another `playwright test`. Collisions look like random timeouts, or a page from the other session's branch.
- Worktrees have their own `.tmp-e2e` but share the ports: run with `STUDIO_E2E_PORT_SHIFT=10000` beside another worktree's run.
- Prose fields (Premise, Synopsis, Pitch…) are CodeMirror editors, not text boxes: `fill` works, but use `expectProse` from `e2e/prose.ts` instead of `toHaveValue`.
- A spec filter is matched against the whole path, worktree folder included: in a worktree called `cast-and-places`, pass `e2e/cast-and-places.spec.ts`, or the entire suite runs.
- A field that opens a dialog on Enter must `preventDefault()` that key, or the same press lands on the dialog's focused Cancel button.
- Never assert on things that depend on this machine's services (the footer's GlitchTip/Langfuse health probes a real local stack and times out under parallel load): stub them with `page.route`, as `project-history-save-as` does for `/api/monitoring`.

## Token efficiency

- Read only relevant functions and file ranges.
- Avoid rereading unchanged files within a task.
- Batch independent inspections where practical.
- Limit exploratory command output to 1,500 tokens per command.
- Redirect test output to temporary logs.
- Report test summaries and investigate failures only.
- Prefer longer command waits over frequent polling.
- Run targeted tests during implementation.
- Run full verification once per milestone.
- Use Graphify for codebase navigation and dependency discovery.
- Query relevant portions of the graph instead of loading the full report.
- Refresh the graph after significant structural changes with `graphify update .`.
- Document only non-obvious architectural decisions and rationale.
- Avoid maintaining documentation that duplicates the codebase graph.
- Provide a short handoff at major milestones.
- Keep plans and progress updates brief.

@RTK.md
