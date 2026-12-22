# Slice 3: Shot room layout, Plan and scene strip

**Goal:** The shot room gets its fixed layout and new Plan step, and a scene's settings and whole-shot-list tools move to one scene strip that opens in place.

**Design:** `docs/linear-direction-and-shot-room.md`, sections "Shot room", "Plan", "Scene strip", "States and failures". Mockup: `prototypes/linear-direction/shot-room-agreed.html`.

## Global constraints

- No modals. Edits save by themselves (`useHudDraft` with a `signature`). A failed save keeps the text on screen, with Retry.
- Client only, no schema or route changes. (One exception, found while checking: the schematic's captions overlapped in portrait.)
- Leave alone: timeline, preview, `PrevisFloatingHud`, `ShotFloatingHud` (slices 4 and 5), and the Nodes panels that use `ShotPlanEditor`, `ShotListStrip` and `SceneFloatingHud`.
- Where a shot takes place (slice 6) is not in this slice.
- Reuse existing components and Tailwind tokens. Works in light and dark, and from 700 px wide.
- Icon-only buttons have an `aria-label`. Everything works from the keyboard.

## Known limits of this slice

Previs and Shoot keep their own panels inside the new frame until slices 5 and 4, so the picture still moves when switching to them. Previs keeps its own shot strip until slice 5.

---

### Task 1: Shot room model (Codex)

**Files:** create `client/src/components/writing/shotRoomModel.ts` and `shotRoomModel.test.ts`.

```ts
export type StepDot = 'empty' | 'done' | 'review';
export function stepDot(step: SceneRailStation, shot: SceneShotEntry | undefined, plan: ShotPlan | undefined): StepDot;
/** Shots with a place in the film, in order, across scene ends. Scenes with no shots are skipped. */
export function filmStops(scenes: SceneFlowEntry[]): Array<{ sceneIndex: number; planId: string }>;
/** Every version of one shot, the one in the film first. */
export function shotAngles(plans: ShotPlan[], planId: string): ShotPlan[];
export function addShotAfter(plans: ShotPlan[], planId: string, id: string): ShotPlan[];
export function duplicateShot(plans: ShotPlan[], planId: string, id: string): ShotPlan[];
/** The plans without this one, and the shot to show next. Undefined when it is the only plan or has a linked Shot. */
export function deleteShot(plans: ShotPlan[], planId: string): { plans: ShotPlan[]; next: string } | undefined;
/** The script lines a plan covers, as readable text. */
export function coveredLines(elements: ScriptBeat[], beatIds: string[] | undefined): Array<{ id: string; speaker?: string; text: string }>;
```

- Plan: done when the plan has a shot type and says what we see.
- Previs: done when `rehearsalState` is `approved`, review when `stale`.
- Shoot: review when its status is failed or out of date, done when it has a take.
- A new shot goes after the whole stack of angles, never between them. Use `coverageStacks`, `addAngle`, `makeDefault` and `validateCoverage` from `storyboard.ts`. A duplicate drops coverage, `linkedShotId`, frames and `frameError`, as `useShotListDraft.duplicatePlan` does.

### Task 2: Save while a sketch is generating (Codex)

**Files:** `client/src/components/canvas/hud/shotList/useShotListDraft.ts`, `useShotListController.ts`.

`saveShotList` refuses while a sketch job runs, which would trap the user in the shot. The server keeps frames on every save (`mergeAndNormalizePlans`), so remove that check and the parameter that feeds it. Nothing else in Nodes changes.

### Task 3: Shot room frame, title menu and Plan (Codex)

**Files:** modify `ShotRoom.tsx`; create `client/src/components/writing/room/{RoomPlan.tsx,ShotTitleMenu.tsx,SketchTray.tsx,SketchPad.tsx,RoomLayout.tsx}`.

**Interfaces**

```tsx
// ShotRoom gains (WritingWorkspace is wired after both halves are combined; make them optional):
sceneStrip?: React.ReactNode;              // shown under the header while the scene name is open
onPlanScene?: (sceneIndex: number) => void; // leaves the room and opens that scene on the film page

// RoomLayout: slices 4 and 5 will reuse it.
<RoomLayout picture={…} tray={…} fields={…} action={…} />
```

**Header:** "Back to film"; the scene name, a button with `aria-expanded` that opens `sceneStrip` between the header and the body; the shot title with its menu; the Plan, Previs and Shoot tabs, each with one dot; Ask AI. The dot's meaning is part of the tab's accessible description ("Done", "Needs a look", "Not done"), leaving its name as "Plan", "Previs" or "Shoot". Remove the previous and next buttons.

**Arrow keys:** Left and Right move through `filmStops`, without Alt. They do nothing while focus is in a text field, select, slider, tab list, menu, `canvas` or the Previs viewport, or while the scene strip or sketch pad has focus. Escape closes, in order: an open sketch pad, the scene strip, the room.

**Shot list state:** one `useShotListController` per scene, mounted for all three steps and keyed by the scene node, so the title menu works everywhere. Autosave it with a signature made from the plans themselves, not from a dirty flag. The menu's structural actions flush first, save at once with `saveShotList({ shotList })`, then select the resulting shot.

**Title menu:** Rename (in place in the header), Add a shot after, Add an alternate angle (submenu of coverage roles), Duplicate, Delete. Below them the shot's angles; the one in the film is marked and the others open on click and offer "Use in film". Delete asks again inside the menu ("Delete this shot?"). When the shot has a linked Shot, Delete is disabled and says "Delete its Shot in Nodes first".

**Plan body** (`RoomLayout`): picture on the left with the tray under it, fields about 360 px wide on the right with the main button at the bottom. Under 900 px the fields move below the picture.

- Picture: the chosen sketch, else the plan's reference, else the schematic. Label a schematic "Schematic". Say "Out of date" when `frameIsOutdated`. Keep the rating and trace links on a generated sketch.
- Fields: What we see (16 px, grows with its text) with the covered script lines beneath; Shot type; Seconds with `PanelTimingBadge`; In this shot, as chips of the scene's people, places and props, where none chosen means "Everyone in the scene"; Notes.
- Main button: "Set up the camera". It flushes, builds the scene's Previs when there is none, and goes to the Previs step. While building it is disabled and says "Building the set…"; a failure shows its reason above the button.
- Tray: sketch versions, then Draw, Import, and Generate sketch with its model and style menu. Generating shows on the picture and does not block the fields. A failure shows the reason and Retry.
- A scene with no shots shows "This scene has no shots yet" and "Plan the shots", which calls `onPlanScene`.

**SketchPad:** draws on the picture area, in place. Pointer events, one pen with two widths, Undo, Clear, "Trace over the current picture", Cancel, "Save sketch". Paper is white and ink is black in both themes. It exports a PNG at the shot's ratio, 1280 px on the long side, without the traced picture, and saves it with `handleImportFrame`. A failed save keeps the drawing. Leaving with an unsaved drawing asks inline: "Discard this drawing?".

### Task 4: Scene strip (agy)

**Files:** create `client/src/components/writing/scene/{useSceneFields.ts,SceneStrip.tsx,sceneFields.ts,sceneFields.test.ts}`.

```tsx
export function SceneStrip(props: {
  project: FilmProject;
  scriptNode?: VersionNode;
  scriptScenes: ScreenplayScene[];
  scene: SceneFlowEntry;
  onUpdateProject: (project: FilmProject) => void;
  onEditInScript: (index: number) => void;
  onOpenAsset?: (assetId: string) => void;
}): JSX.Element; // role="region" aria-label="Scene settings"
```

- `useSceneFields` holds what `BoundSceneEditor` in `SceneSectionEditor.tsx` holds today: weather, practicals, continuity, notes, target length, look changes. Same stored fields and the same PATCH body. It reads the newest node through a ref when saving, uses `useSyncedDraft`, and autosaves with `useHudDraft` and `draftSignature`.
- Three columns, two under 1100 px, one under 700 px: Place and time (from the script, with "Edit in script"); Starts with (with "Use from previous scene" as today); Ends with; Weather and lamps (one label over the weather text and the lamp chips); Sound; Look changes (`LookShiftSection`); Target length; Notes.
- Sound shows a one-line summary of the scene's sounds and unfolds `SceneSoundSection` in place, across the full width.
- `sceneFields.ts` has `approvedShotCount(scene: SceneFlowEntry): number` (shots whose `rehearsalState` is `approved`) and `soundSummary(items)`. When the count is not zero, the strip starts with "Changing the weather, lamps, start or end marks 3 approved shots for review."

### Task 5: Whole-scene shot tools (agy)

**Files:** create `client/src/components/writing/scene/SceneShotTools.tsx`.

The controls `SceneSectionEditor` has for a whole shot list, over one `useShotListController`: with no shots, "Draft shots from the scene" with an optional direction, an aspect ratio, and "Add a blank shot"; with shots, "Refine the shot list" and "Set up all cameras" (`handlePrevisAll`). It shows the proposal with Accept and Discard (`ShotListProposal`), progress with Stop, and errors with Dismiss. After the first shots are saved it stays open and says how many there are.

### Task 6: Scene strip on the film page (agy)

**Files:** modify `FilmStage.tsx`, `FilmStrip.tsx`, `WritingWorkspace.tsx`.

- A scene card keeps opening onto its script. It gains a "Scene settings" action beside "Edit script", named "Scene settings for scene N", with `aria-expanded`.
- Opening it brings the scene into focus and shows a panel beside the cards, over the frames: top of the pinned stage, full width of the shots, at most the stage's height, scrolling inside. It holds `SceneShotTools` then `SceneStrip`, with a "Close" button. Escape closes it and returns focus to the action. It closes when the stage reaches the cut.
- "Plan the shots" on an empty scene, on the stage and in the film strip, opens this panel with focus in the direction field, instead of the shot room.
- `FilmStageHandle` gains `openScene(index: number): void`.
- `WritingWorkspace` renders the panel through a `renderScene={(scene) => …}` prop, so `FilmStage` stays free of editors. Do not touch the `<ShotRoom>` element.
- Unsaved edits are flushed before the panel closes; if that fails it stays open.

### Task 7: Combine, tests and docs (Claude)

- Pass `sceneStrip` and `onPlanScene` to `ShotRoom`. Delete `SceneSectionEditor.tsx`.
- E2E, `e2e/shot-room.spec.ts`: plan a shot (fields save, sketch import and drawing, title menu, arrow keys, dots); edit the scene from the film page and from the room; plan an empty scene. Update `write-continuous-pipeline.spec.ts`.
- Update `docs/flow-redesign.md` and mark slice 3 built in the design.
