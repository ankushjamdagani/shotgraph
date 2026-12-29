# Phase 0: camera controls that do what they say

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Codex implements a task, Claude reviews, checks and commits: see the [roadmap](2026-12-30-shots-and-3d-set-roadmap.md).

**Goal:** every camera choice changes the picture, can be approved, and reaches the video model in the right words.

**Architecture:** the shot plan, the camera and the layout each keep their own lens, size and move today, and they can
disagree. The camera's own choice now wins, in one server function. Words for the model are measured
from the camera that is really drawn, not from its label.

**Tech stack:** TypeScript, Fastify, zod, three.js maths on the server, React, vitest, Playwright.

**Global Constraints:** those of the roadmap. No new controls here: the new Camera screens come in phase 3.

## What is wrong today

| Fault | Where |
|---|---|
| After "Suggest from plan", Lens does nothing and Shot type hardly anything: the layout's own `lensMm` and `fill` win | `server/src/domain/previs/camera.ts` (`focal`, `fill`) |
| Then approval is refused, because the plan still asks for the old lens | `validatePrevisAgainstSpec` in `server/src/services/previsLayout.ts` |
| Height is always "eye level" in the video prompt: nothing sets `overrides.elevation` | `server/src/services/comfyWorkflows.ts:205`, `server/src/index.ts:3459` |
| "Rise" goes down, and is called "Descending Crane" | `camera.ts:694`, `trajectory.ts:107`, `creativePlan.ts:227` |
| "Pan" is always "Pan Right" in words and only follows the subject in 3D | `creativePlan.ts:206`, `camera.ts:548,679` |
| "Tilt" moves the camera instead of turning it | `camera.ts:695` |
| A recorded or drawn move is not put into words | `comfyWorkflows.ts:206` sends only the label |
| Preview quality changes whether an approval still counts, and the approved pictures | `shotRehearsal.ts` (`detailLevel`), `index.ts` approve route |
| "Without people" only swaps a preview clip, but looks like a setting | `PrevisFloatingHud.tsx:768-783` |

## Task 1: Moves with a direction

**Files:**
- Modify: `server/src/domain/rehearsalIntent.ts`, `server/src/domain/shotSpec.ts`, `server/src/domain/previs/camera.ts`, `server/src/domain/previs/trajectory.ts`, `server/src/domain/creativePlan.ts`, `server/src/services/shotBundleBuilder.ts`, `server/src/services/previsLayout.ts`, `server/src/services/videoAdapters/capabilities.ts` and its Kling adapter, `client/src/components/canvas/hud/previs/SimpleCamera.tsx`, `client/src/components/canvas/hud/PrevisFloatingHud.tsx:949`
- Test: `server/test/domain/cameraMoves.test.ts` (new), `client/src/components/canvas/hud/previs/previs.test.ts`

**Interfaces — produces:** `REHEARSAL_MOVES` and `SPEC_MOVES` hold `pan_left`, `pan_right`, `tilt_up`, `tilt_down`,
`crane_up`, `crane_down` in place of `pan`, `tilt`, `crane`. `parseRehearsalMove(text): RehearsalMove` keeps its signature.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { planPrevisCamera } from '../../src/domain/previs/camera.js';
import { parseRehearsalMove, type RehearsalMove } from '../../src/domain/rehearsalIntent.js';
import { normalizeCameraMovementKey } from '../../src/domain/creativePlan.js';
import { previsLayoutSchema } from '../../src/services/previsLayout.js';

const layout = previsLayoutSchema.parse({
  objects: [{ name: 'Mara', shape: 'box', kind: 'actor', color: '#3366ff', position: [0, 0.9, 0], size: [0.5, 1.8, 0.4] }],
  camera: { subjects: ['Mara'], angle: 'eye', side: 'front' },
});
const ends = (move: RehearsalMove) => {
  const frames = planPrevisCamera(layout, move, 4, '35mm', 16 / 9)!;
  const gaze = (f: (typeof frames)[number]) => new Vector3(...f.target).sub(new Vector3(...f.position)).normalize();
  return { first: frames[0]!, last: frames.at(-1)!, a: gaze(frames[0]!), b: gaze(frames.at(-1)!) };
};

describe('moves with a direction', () => {
  it('rises and sinks', () => {
    const up = ends('crane_up'), down = ends('crane_down');
    expect(up.last.position[1]).toBeGreaterThan(up.first.position[1] + 0.3);
    expect(down.last.position[1]).toBeLessThan(down.first.position[1] - 0.3);
  });
  it('turns on the spot', () => {
    for (const [move, sign] of [['pan_left', 1], ['pan_right', -1]] as const) {
      const { first, last, a, b } = ends(move);
      expect(new Vector3(...first.position).distanceTo(new Vector3(...last.position))).toBeLessThan(0.01);
      expect(Math.sign(a.cross(b).y)).toBe(sign);
    }
  });
  it('looks up and down on the spot', () => {
    for (const [move, sign] of [['tilt_up', 1], ['tilt_down', -1]] as const) {
      const { first, last, a, b } = ends(move);
      expect(new Vector3(...first.position).distanceTo(new Vector3(...last.position))).toBeLessThan(0.01);
      expect(Math.sign(b.y - a.y)).toBe(sign);
    }
  });
  it.each([
    ['Pan left', 'pan_left'], ['slow pan', 'pan_right'], ['Tilt down', 'tilt_down'], ['tilt', 'tilt_up'],
    ['Crane down', 'crane_down'], ['descending crane', 'crane_down'], ['boom up', 'crane_up'], ['crane', 'crane_up'],
  ])('reads "%s" as %s, and says the same to the model', (text, move) => {
    expect(parseRehearsalMove(text)).toBe(move);
    expect(normalizeCameraMovementKey(text)).toBe(move);
  });
});
```

- [ ] **Step 2:** `npm --workspace=server test -- cameraMoves` fails: the moves do not exist.
- [ ] **Step 3: Write it.** In `rehearsalIntent.ts` the direction is read before the plain word:

```ts
  [/\b(crane|jib|boom|pedestal)\b.*\b(down|lower|descend\w*)\b|\bdescend\w*\b.*\b(crane|jib|boom|pedestal)\b/, 'crane_down'],
  [/\b(crane|jib|boom|pedestal)\b/, 'crane_up'],
  [/\bpan\b.*\bleft\b|\bleft\b.*\bpan\b/, 'pan_left'],
  [/\bpan\b/, 'pan_right'],
  [/\btilt\b.*\bdown\b|\bdown\b.*\btilt\b/, 'tilt_down'],
  [/\btilt\b/, 'tilt_up'],
```

In `camera.ts`, inside `pose`, turning is applied to the finished frame, and `elevation` loses its tilt branch:

```ts
const TURN = MathUtils.degToRad(26), NOD = MathUtils.degToRad(16);

/** Turns the gaze around the camera, which stays where it is. Left and up are positive. */
function turnGaze(position: Vector3, target: Vector3, yaw: number, pitch: number) {
  const gaze = target.clone().sub(position).applyAxisAngle(new Vector3(0, 1, 0), yaw);
  const right = gaze.clone().cross(new Vector3(0, 1, 0)).normalize();
  return position.clone().add(gaze.applyAxisAngle(right, pitch));
}
const sweep = (t: number) => t - 0.5;
const yawOf = (move: RehearsalMove, t: number) => move === 'pan_left' ? sweep(t) * TURN : move === 'pan_right' ? -sweep(t) * TURN : 0;
const nodOf = (move: RehearsalMove, t: number) => move === 'tilt_up' ? sweep(t) * NOD : move === 'tilt_down' ? -sweep(t) * NOD : 0;
// elevation:
move === 'crane_up' ? pitch + t * 0.55 : move === 'crane_down' ? pitch + (1 - t) * 0.55 : /* as before */
```

A pan follows its subject only when the subject itself crosses the frame in the chosen direction; otherwise it sweeps
by `TURN`. Decide once per call: compare the bearing from the opening camera to the subject at `t = 0` and `t = 1`.
`tilt` must not change `position` any more. `follow` no longer turns on for every pan, and a pan or tilt keeps its fixed
origin even when the layout says `follow: true`. Add a passing-car pan to `previsActionCamera.test.ts`: there is none today.

Entries for whip pan and dolly moves stay above these. The words on the buttons parse too: Turn left / right, Look up /
down, Rise, Sink, Go around, Follow, Pull back, Still. Add them to the test's table.

In `creativePlan.ts` end up with six descriptors (`crane_up` exists already: reuse it) (`Pan Left` / `Pan Right`, `Tilt Up` / `Tilt Down`,
`Crane Up` / `Crane Down`, each with matching `runwayTag`, `klingTag` and `narrative`), drop `smooth_tracking_pan`'s
claim on "pan", and let `normalizeCameraMovementKey` ask `parseRehearsalMove` for these. In `shotBundleBuilder.ts`,
`cameraDirection` returns the direction the move names. In `capabilities.ts` Kling keeps one
preset for both directions, with left and down negative in its adapter. Higgsfield's `crane_up` is for `crane_up` only;
a move without a preset in its own direction stays in the words.

- [ ] **Step 4:** Buttons in `SimpleCamera.tsx` read Still, Push in, Pull back, Turn left, Turn right, Look up, Look down, Rise, Sink, Go around, Follow, Handheld. Update `previs.test.ts` and the group list at `PrevisFloatingHud.tsx:949`.
- [ ] **Step 5:** `grep -rnE "'(pan|tilt|crane)'" server/src client/src` finds only audio and the providers' own preset names. Run the server and client tests; fix tests that name the old moves. `npm run check`.
- [ ] **Step 6: Commit** "Give turns, tilts and rises a direction, in the picture and in words".

## Task 2: The camera's own choice wins

**Decision:** a camera keeps its own size, lens and move, and code that asks "what does this shot want" gets the plan
with these laid over it. Lens and move are not written into the shared plan: every Previs variant reads the same plan,
and one variant's camera would outdate another's. The writes of shot type and length that exist today stay until
phase 2, which removes them.

**Files:**
- Create: `server/src/domain/reframe.ts`; Test: `server/test/domain/reframe.test.ts`
- Modify: the shot `PATCH` and `approve` routes in `server/src/index.ts` (~1545, ~1740), `server/src/domain/shotRehearsal.ts` (`rehearsalCameraDefaults`), `server/src/services/rehearsalContext.ts`, `client/src/components/canvas/hud/PrevisFloatingHud.tsx`
- Test: `server/test/routes/previsShotSync.test.ts`

**Interfaces — produces:**

```ts
export type ShotCameraSettings = Pick<NonNullable<VersionNode['shotContextOverrides']>, 'shotType' | 'lensFocalLength' | 'cameraMovement'>;
/** The plan as this camera films it. */
export function effectivePlan(plan: ShotPlan, camera: ShotCameraSettings | undefined): ShotPlan;
/** The layout's framing after a camera choice: whatever depends on size, lens or move is worked out again. */
export function reframe(layout: PrevisLayout, plan: ShotPlan, before: ShotCameraSettings, after: ShotCameraSettings): PrevisLayout['camera'];
```

- [ ] **Step 1: Failing tests**

```ts
const wide = { shotType: 'wide_establishing', lensFocalLength: '24mm', cameraMovement: 'static' } as const;
const plan = { id: 'p', action: 'She waits', notes: '', shotType: 'WS', lens: '24mm', movement: 'Static' } as ShotPlan;
const layout = previsLayoutSchema.parse({
  objects: [{ name: 'Mara', shape: 'box', kind: 'actor', color: '#3366ff', position: [0, 0.9, 0], size: [0.5, 1.8, 0.4] }],
  camera: { subjects: ['Mara'], angle: 'eye', side: 'left', anchor: 'center', lensMm: 24, fill: 0.5, follow: false },
});
/** How much of the frame's height Mara takes at the start. */
const cover = (camera: PrevisLayout['camera'], settings: ShotCameraSettings) => {
  const [first] = planPrevisCamera({ ...layout, camera }, 'static', 4, settings.lensFocalLength, 16 / 9, settings.shotType)!;
  const distance = Math.hypot(...first!.position.map((v, i) => v - first!.target[i]!));
  return 1.8 / (2 * distance * Math.tan((first!.fov * Math.PI) / 360));
};
it('each tighter size shows less of the person, whatever the layout asked for', () => {
  const sizes = ['wide_establishing', 'medium_shot', 'medium_close_up', 'close_up', 'extreme_close_up'] as const;
  const covers = sizes.map((shotType) => { const after = { ...wide, shotType }; return cover(reframe(layout, plan, wide, after), after); });
  for (let i = 1; i < covers.length; i++) expect(covers[i]).toBeGreaterThan(covers[i - 1]! * 1.1);
});
it('a new lens replaces the lens of the layout and keeps the side', () => {
  const camera = reframe(layout, plan, wide, { ...wide, lensFocalLength: '85mm' });
  expect(camera).toMatchObject({ side: 'left', lensMm: 85 });
});
it('Follow follows and Still stands, whatever the layout said before', () => {
  expect(reframe(layout, plan, wide, { ...wide, cameraMovement: 'tracking' })?.follow).toBe(true);
  expect(reframe(layout, plan, { ...wide, cameraMovement: 'tracking' }, wide)?.follow).toBe(false);
});
it('no change leaves the framing alone', () => expect(reframe(layout, plan, wide, wide)).toEqual(layout.camera));
it('lays the camera over the plan, and keeps a viewpoint the size already implies', () => {
  expect(effectivePlan(plan, { ...wide, shotType: 'close_up', lensFocalLength: '85mm', cameraMovement: 'push_in' }))
    .toMatchObject({ shotType: 'CU', lens: '85mm', movement: 'push_in' });
  expect(effectivePlan({ ...plan, shotType: 'OTS' }, { ...wide, shotType: 'medium_shot' }).shotType).toBe('OTS');
});
```

- [ ] **Step 2:** `npm --workspace=server test -- reframe` fails: no such module.
- [ ] **Step 3: Write it.** Size, lens and subjects go back through the code that already corrects a model's layout to a
spec, `constrainPrevisToSpec` (`previsLayout.ts:455`):

```ts
export function effectivePlan(plan: ShotPlan, camera: ShotCameraSettings | undefined): ShotPlan {
  if (!camera) return plan;
  return {
    ...plan,
    ...(camera.shotType ? { shotType: planShotTypeForCamera(plan, camera.shotType) } : {}),
    ...(camera.lensFocalLength ? { lens: camera.lensFocalLength } : {}),
    ...(camera.cameraMovement ? { movement: camera.cameraMovement } : {}),
  };
}
```

`reframe` returns `layout.camera` itself when nothing changed. Otherwise it drops `lensMm`, `fill`, `anchor` and `follow`
where they depend on what changed, and runs that correction with `shotSpecFromPanel(effectivePlan(plan, after))`.
`angle`, `side`, `mount`, `shoulder` and `reveal` stay. `follow` becomes true for `tracking` and `chase`, false for the rest.
- [ ] **Step 4:** The PATCH route calls it with the stored camera as `before` (or `seedPrevisShot(plan, …).camera`), and stores the result in this shot's `changes` through `shotChanges(inheritedLayout(...), …)`. The scene's set is never edited. Checking, drawing, `rehearsalCameraDefaults` and `effectiveOptics` read `effectivePlan`. The comparison that says "the plan changed since approval" keeps reading the plan as written: laid under the camera, a changed lens, size or move would go unseen. Route test: a layout with `lensMm: 24` and a plan with `24mm`, PATCH 85 mm, approve: 200, a narrower field of view, `plan.lens` still `24mm`.
- [ ] **Step 5:** The panel applies `reframe` to the draft it draws, so the picture changes at once. No second save path.
- [ ] **Step 6:** Tests, check, commit "Let the camera's size, lens and move win over the layout".

## Task 3: Words measured from the camera

**Files:** Create `server/src/domain/previs/cameraWords.ts`; Test `server/test/domain/cameraWords.test.ts`. Modify `comfyWorkflows.ts` (~205), `index.ts` (~3459), `creativePlan.ts`, `shotBundleBuilder.ts` (motion, locked flag, prompt), `server/src/skills/prompt/skillPromptSynthesizer.ts` (its input schema and mapping), `videoAdapters/kling.ts`, `higgsfield.ts`.

**Interfaces — produces:**

```ts
export function cameraHeightWords(frames: CameraKeyframe[]): 'Low Angle' | 'Eye Level' | 'High Angle' | 'Overhead';
/** "Turns left, then pushes in slowly." No numbers. `lead` is the main person's place at the start and end. */
export function cameraMoveWords(frames: CameraKeyframe[], lead?: { start: Vec3; end: Vec3 }): string;
```

`CreativePlanInput` gains `cameraMoveWords?: string`; when set, it replaces the move's `narrative`, and the provider tags are left out.

- [ ] **Step 1: Failing tests:** the four real settings Low, Eye level, High and Overhead, planned with `planPrevisCamera`, each give their own word, and the finished prompt never says "angle angle"; a path that turns left then moves toward the lead reads "Turns left, then pushes in"; a still path reads "Holds still"; no digit in any result.
- [ ] **Step 2: Write it.** Height: pitch of the first frame's gaze, up more than 4° is low, down more than 20° high, down more than 60° overhead. Low is only 6.9° up today. Move: split the frames where the kind of motion changes; for each part take the largest of: distance along the gaze (pushes in / pulls back), sideways (drifts left / right), up or down (rises / sinks), turning (turns left / right, looks up / down), change of field of view (zooms in / out); ignore parts under 0.15 m, 3° or 10% of the shot; add "slowly" under 0.4 m/s or 8°/s, "fast" over 2 m/s or 45°/s; join at most three with "then".
- [ ] **Step 3:** For an approved camera, both callers pass the height from `rehearsalCameraFrames(rehearsal)`, and the move words when `camera.path` is set. `rehearsalCameraFrames` can be empty for an approved camera: then use the trajectory that was drawn (`createRehearsalTrajectory`). A path wins over the plan's move everywhere: in the bundle's motion, its locked flag, the prompt and the provider's preset, which is left out. Ready moves keep their descriptor. Without an approved camera nothing changes.
- [ ] **Step 4:** A test through `resolveNodeCreativePlan`: a high approved camera gives "high angle", a drawn path gives its words. One through each adapter's output: a moving path on a plan that says Static is not "locked" and sends no preset. Commit "Tell the video model the height and the move that were really set up".

## Task 4: Preview quality stops touching approvals

**Files:** `server/src/domain/shotRehearsal.ts`, approve route in `index.ts`, `client/src/services/rehearsalApproval.ts`, `client/src/utils/three/previsFrames.ts`, `PrevisFloatingHud.tsx`. Test: `server/test/routes/previsShotSync.test.ts`.

- [ ] **Step 1: Failing test:** approve, change `previsDetailLevel`, expect `rehearsalChange(...)` to be `'current'`.
- [ ] **Step 2:** Drop `detailLevel` from `sceneInputs` and from the comparison. Approval always stores and captures `'look'`. The menu stays until phase 3 and says "Preview only".
- [ ] **Step 3:** Remove the "Without people" switch with its state. The clip shown is the one with people; both files are still made, because a workflow can use either.
- [ ] **Step 4:** Commit "Keep approvals when the preview quality changes".

## Phase check

- `npm run check`, `npm run lint`, `npm test`
- `npx playwright test e2e/shoot-and-previs.spec.ts e2e/previs-handoff.spec.ts e2e/comfy-generation.spec.ts e2e/comfy-move-clip.spec.ts`
- In the app: Suggest from plan (fake model), then each of the twelve moves, each size, lens and height; the picture changes each time and Approve works. Read the prompt under "What the model gets" for one high camera and one recorded move.

## Risks to check by hand

| Risk | Check |
|---|---|
| Turning sweeps the person out of a close-up | Close-up with each turn; the person is in frame at the middle of the move |
| A pan on a passing car stops following it | The passing-car tests in `previsActionCamera.test.ts` |
| Autosave writes the old lens back | Change the lens, wait 4 s, reload |
| Undo leaves the camera and its framing apart | Undo a lens change: both go back in one step |
