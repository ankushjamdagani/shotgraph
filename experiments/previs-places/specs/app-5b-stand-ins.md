# Step 5b: stand-ins that crouch, kneel, sit, lie, jump or have four legs

Today every person is the same upright walking figure, and an animal is a tiny person. Do not add skeletal models or files: extend the simple parts in `client/src/utils/three/previsAppearance.ts`.

## 1. Data

- `server/src/services/previsLayout.ts`: objects gain `body?: 'person' | 'four_legs'` (only meaningful for `kind: 'actor'`) and `stance?`; motion marks gain `stance?`. Stances: `stand`, `crouch`, `kneel`, `sit`, `lie`. Absent means `stand`.
- **`size` and `position` keep their meaning**: `size[1]` is the standing height and `position` the centre of the standing box, so the feet stay at `position.y - size[1] / 2` in every stance. A stance changes only the drawn figure. Nothing that reads positions (cameras, checks, staging) may need to change.
- `server/src/domain/placePlan.ts`: performers gain `body?`, mark keys gain `stance?`. The planner's prompt, output format and validator accept them; the prompt says when to use them (a boy kneels to stroke a kitten; a kitten has four legs). Old saved plans stay valid.
- `placeStaging.ts` copies both. When a performer has no `body`, infer four legs from its name with a word list (cat, kitten, dog, puppy, fox, horse, cow, goat, sheep, pig, wolf, bear, lion, tiger, rabbit, mouse, rat, deer, squirrel and plurals), whole words only: "Mouse" matches, "Catherine" and "Foxglove Lane" do not. An explicit `body` always wins. The size of a new four-legged stand-in is width 0.35, length 1.4 times its height.

## 2. Motion (pure, `server/src/domain/previs/motion.ts`)

`samplePrevisStance(object, progress, durationSec)` returns weights for the stances (sum 1) and `air` (0 to 1):

- A mark's stance is reached at that mark. The change starts at most 0.5 s before it, eased; before that the previous mark's stance holds.
- `air` is above 0 only while the feet leave a level path: compare the height with the straight line between the marks on either side that are at rest, or use vertical speed above 0.8 m/s. Walking up a slope or a stair must give 0. Standing on a wall gives 0.
- A pure function of progress: seeking backwards gives the same result.

## 3. Figures

- Person: poses for crouch, kneel (one knee down), sit, lie (on its back along its facing) and air (knees tucked, arms out), blended by the weights with the existing idle and walk. The lowest point of the drawn figure touches the feet height within 3% of its height in every stance, and nothing goes more than 3% below it. While the weight of `stand` is under 1 the walking swing fades out.
- Four legs: body, neck, head with a snout and two ears, tail, four jointed legs. It faces its direction like a person. A diagonal walk (opposite legs together), driven by distance travelled as the person's walk is, so feet do not slide. `sit` lowers the hindquarters, `lie` and `crouch` lower the body, `air` stretches the legs. It must read as an animal at 14 cm tall.
- Shared unit geometry, disposal and `rehearsalMotion` as the existing figures. Detail level "Blocking" outside a 3D place keeps its bare shapes.
- `client/src/components/places/standIns.ts` (the place viewer) uses the same figures instead of its capsules; remove the capsule code. Its `PlaceStandInPose` input gains optional `body`, `stance` and `facingDeg`. Name labels stay.

## 4. Editing

In the Stage panel, a selected actor gets "Body" (Person, Four legs) and "Stance" (at the chosen mark when it has motion). Use the panel's existing controls and save path.

## 5. A camera that passes behind something on purpose

A staged shot uses its stored path exactly. Add tests that hold this: with a wall between the camera and the person at mid-path, `createRehearsalTrajectory` returns the stored keys' positions, targets and field of view unchanged, and `applyPrevisCutaways` hides nothing. If either fails, fix it for shots with an explicit path in a 3D place only.

## 6. Tests

- Motion: holding, easing, seeking backwards, a jump, a slope, a stair, standing on a wall.
- Figures: for each body and stance, compute the bounding box of the posed meshes and check the ground rule above, and that heights order as stand > kneel > sit > lie. Check that a four-legged figure is longer than tall.
- Names: the word list, both ways.
- Staging: body and stance copied, old plans still accepted.
- Section 5.

Do not touch `e2e/`. Checks to run and pass: `npm run check`, `npm run lint` (no new warnings: 49 today), `npx vitest run <file>` for your files, then `npm test` once. Wait for it to finish, then report: files changed, decisions the spec left open, anything not done.
