# Step 5a: light and time of day for a shot staged in a 3D place

The app already stores a `LightRig` per scene and per location (`previsAt(node, locationId).lightRig`) with an editor and presets (`LightRigEditor.tsx`). A 3D place ignores it: `setupPrevisScene(..., { place })` always uses the light saved with the place. Make a place obey the rig, so two scenes can use one place at different times of day without changing the place.

## 1. `server/src/domain/placeLight.ts` (pure)

`relightPlace(environment: PlaceEnvironment, rig: LightRig | undefined): PlaceEnvironment` returns a new, valid environment and never changes its input. The keys and limits are those of `validateEnvironment` in `server/places-runtime/loadPlace.js`; read it first.

- No rig: returns the place's own light, unchanged.
- **Sun direction**: `from` uses the rig's azimuth and elevation in the same convention as `previsRenderConfig` in `lightingRig.ts`; reuse it, do not write a second conversion. Keep the length of `from`, and keep `center` and `size` (they fit the shadow area to the place).
- **Mood**, chosen in this order: *night* when `key.source` contains the word moon or night, or the elevation is below -4; *overcast* when there is no `sun`; otherwise *day*, blended continuously into *golden* as the elevation falls from 25 to 6 degrees, and into *dusk* from 6 to -4. No jumps: a change of 0.5 degrees never changes a colour channel by more than 0.08 or an intensity by more than 10%.
- Each mood sets the sky gradient, `skyLight`, `ambient`, sun colour and intensity, fog colour and exposure. Day starts from the place's own sky and values, so a midday rig looks like the place as built. Sun colour comes from `kelvinToRgb(key.colorK)` when given. Fog distances stay the place's own. Fog colour matches the horizon colour of the sky.
- `keyToFill` scales `ambient` and `skyLight` against the sun: 4 is neutral, higher is darker shadow. Limit the factor to 0.25 to 2.
- Night must stay readable: moonlight from above the horizon (at least 20 degrees), cool, with silhouettes and ground visible. It is a stand-in for lighting, not a black frame.
- Overcast: no visible sun shadow (sun intensity at most 0.4), a flat bright sky.
- `key.hardness` 'soft' is passed on as `shadowRadius` only if `applyPlaceEnvironment` can already use it; do not change `places-runtime/`.

## 2. Lamps

A place can contain light fixtures (`manifest.lights`). Add `lamps?: 'on' | 'off'` to `lightRigSchema`. When absent: on at night, dusk and overcast, and in a place whose own sun intensity is under 1 (an interior); otherwise as the place was built. `lamps: 'off'` hides the place's lights in this scene only.

The place's objects are shared through `placeCache.ts`, which gives each user a clone. Lights must be switched on the clone only: two viewports showing one place with different rigs must not affect each other. Prove this in a test. Glowing materials are shared by clones; do not change them.

`describeLightRig` mentions lamps when set. Show a "Lamps" choice (As built, On, Off) in `LightRigEditor.tsx` only when the current shot is staged in a place that has lights; pass that in as a prop.

## 3. Drawing

- `setupPrevisScene`'s `place` option gains the relit environment. The caller passes the rig; do the mapping in one shared function used by `PrevisViewport3D.tsx` and `previsFrames.ts`, so approved stills and the live view cannot differ.
- The viewport already receives `renderConfig` made from the rig. Add the rig itself beside it (`placeLight?: LightRig`) at every caller that passes `place`: `PrevisFloatingHud.tsx` (including the unsaved light preview), `CustomVersionNode.tsx`, `ShotFramesPanel.tsx`, `ShootPicture.tsx`. The last two show an approved snapshot, so they use the rig stored in the snapshot (`context.scene.environment.lightRig`), not today's.
- Changing the light must not reload the place or rebuild its objects. Dragging the sun must stay smooth: update the environment of the existing scene and dispose the previous sky, environment texture and lights.
- "Look around" from a staged shot (`PlaceViewer` `shot` prop) uses the shot's light too. From a location it keeps the place's own light.
- Approval already compares the rig. Check that changing the light of one scene marks only that scene's approved shots as changed.

## 4. Tests

- `server/test/placeLight.test.ts`: no rig, input unchanged, midday close to the place's own light, sweep of the elevation from 90 to -10 in 0.5 degree steps for jumps, each preset in `LightRigEditor.tsx` gives a valid environment, night brighter than a set minimum, lamps rules.
- `client/src/utils/three/placeScene.test.ts`: two scenes from one place with different rigs; changing or disposing one leaves the other's lights, sky and geometry intact; ordinary previs is unchanged.
- `e2e/places.spec.ts`: two scenes at one location, both staged. Set one to Night. Its approved still is clearly darker than the other's (decode both PNGs and compare mean brightness), the other scene's stored data is untouched, and after a reload the rig and the stored camera are the same. **Write it but do not run it**: Claude runs browser tests.

Checks to run and pass: `npm run check`, `npm run lint` (no new warnings: 49 today), `npx vitest run <file>` for your files, then `npm test` once. Wait for it to finish, then report: files changed, decisions the spec left open, anything not done.
