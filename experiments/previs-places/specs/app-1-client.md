# Spec: see a location's 3D place (client)

Phase 4, step 1, second half. The server can already save built places: read `server/src/domain/builtPlace.ts`, `server/src/routes/builtPlaceRoutes.ts`, `server/places-runtime/loadPlace.js` and `.d.ts`. In the client read `components/cast/CastEditor.tsx`, `castApi.ts`, `castModel.ts`, `AssetFace.tsx`, `CastCard.tsx`, `components/canvas/graph/PrevisViewport3D.tsx` (how it creates and frees a renderer), `components/ui` and `mediaUrl`. Use the existing UI components, colour classes and writing style (short, plain, no jargon). Change only `client/`, and `server/src/domain/builtPlace.ts` for the one function below. No new dependencies.

## In the location editor

For a Place, a section **3D place** directly after Looks.

- **Linked:** the version's `still.jpg` at 16:9 as a button that opens the viewer, named `Look around <place name>`; below it the place's name, and "Also used by A and B" when other locations share it. A menu "3D place options": Rename; Earlier versions (date, note, the current one marked; choosing one switches to it); Use another 3D place; Remove from this location. Removing only unlinks.
- **Not linked, others exist:** "Use a 3D place from this project", a list with still, name and who uses it. One that nobody uses can be deleted there, after a confirmation that says it goes to the Trash.
- **Not linked, none exist:** one line: "No 3D place yet."
- While a `place` job runs for the project, show its phase in the section of the locations it is for if known, else nothing. Do not invent a way to start one; that comes in the next step.
- Every write goes through the cast action queue in `castApi.ts` like the others there, with its busy, conflict and error handling.

`AssetFace` shows the still when a Place has no picture of its own. Display only: never use it as a reference or count it as a picture.

## The viewer

`client/src/components/places/PlaceViewer.tsx`, loaded on demand (`React.lazy`), so three.js and the loader do not grow the first page load. A large dialog with the place filling it.

- Loads `manifest.json` and zones through `mediaUrl`, uncompressing with `DecompressionStream('gzip')`; `loadPlace`, `applyPlaceEnvironment` and `configurePlaceRenderer` do the rest. Never repeat their settings. Show progress as "Loading 12 of 39 parts".
- Starts at the first saved view. Saved views are buttons along the bottom: readable names (`shot-3` becomes "Shot 3", `high` "From above", `reverse` "Reverse"). Choosing one moves there and is marked until the user moves away.
- Drag to look around the target, scroll to move closer, right-drag or two fingers to pan (OrbitControls), never below ground level. Arrow keys and WASD are for a later step.
- Saved views use the lens: `placeFov(mm, aspect)` in `builtPlace.ts` gives the vertical field of view for a 36 mm wide sensor at 16:9. The whole 16:9 frame stays visible: a viewer narrower than 16:9 shows more above and below, a wider one more at the sides.
- Draw only when something changes. Pixel ratio at most 2. Follow size changes.
- Closing it, switching version, or leaving while it loads stops the loading and frees everything: loader `dispose`, environment, controls, renderer. Opening and closing ten times must not leak WebGL contexts.
- Failure to load, a damaged file, or no WebGL: a plain message with Try again, and the still behind it. The rest of the app keeps working.
- Escape closes. Buttons are reachable by keyboard and labelled. `prefers-reduced-motion`: jump instead of glide between views.

## Tests

- Unit (vitest, client): view names; who else uses a place; `placeFov` at 16:9, wider and narrower; the zone fetcher (uncompresses, passes errors on, stops on abort).
- Extend an existing `castApi` test for linking, unlinking, switching version, rename and delete, including the refused delete.

Run at the end, after the last edit: `npm run check`, `npm run lint`, `npm --workspace=client test`, `npm --workspace=client run build`. Report real output, the size of the first chunk before and after if shown, and anything left out.
