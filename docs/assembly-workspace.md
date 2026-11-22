# Video and Motion editors

Preview and Timeline edit the active Video. Graph nodes own source content; cut placements own timing, take references, transforms and mixing. Source shots and imported files are never rewritten by timeline edits. Sample data is restricted to Storybook.

## Saved model

- `SceneShot.placementId` identifies a placement independently of `shotId`. A source can appear multiple times after splitting. Placements remain grouped under their owning scene; scene groups can be reordered.
- Videos have ordered `lanes` with stable IDs, names, kind, mute and volume. Each `ShotLayer` identifies its lane, source, start, duration, source trim, transform, opacity, clip volume and fades.
- Layers nested under a placement use shot-relative offsets. Cut layers use absolute sequence offsets. Shot trims ripple later shots; shot-attached layers follow reorder, while cut layers retain their start time.
- Editing a native text source updates every placement referencing that source; placement timing and transforms stay independent.
- Native `assembly.text` sources store text and typography in graph artifacts. Imported sources use `assembly.sound` / `assembly.overlay`. Usage edges point from the owner to the source and are deduplicated. Removing a placement leaves its reusable source intact.
- New cuts use the current placement and lane model from creation. Project backup and history remain active.

## Editing and saving

Videos and variants are always available. Videos are explicitly created independent roots, with no Script parent or automatic creation. Older project formats are unsupported.

Drag shot blocks to reorder within a scene; drag scene labels to reorder groups. Hover or focus a shot for move arrows, take selection, removal and split-at-playhead. Edge handles trim at the project frame rate. Keyboard arrows trim by one frame; Alt+Left/Right reorders focused shots and scene groups. Layer bodies move items; edge handles trim them. Layer controls select attachment/lane and edit source text, appearance, audio and timing.

A split creates two placements of the same shot/take. Crossing layers are partitioned into placements of their original source, with source offsets preserved. Undo/redo is local to the open cut and independent of canvas layout history; restored cut states are persisted normally. Changing cuts or importing media starts a fresh local edit history.

The timeline controller registers with the project save coordinator. Gesture updates preview locally and commit after release. Ordinary edits autosave after a short debounce. Cut switches, imports and delivery flush pending drafts. Failed writes retain the draft; revision conflicts require reviewing the latest project and never overwrite it automatically.

`PATCH /api/projects/:id/working-cuts/:cutId` accepts the cut plus optional typed native-text sources and revision, saving sources and placements together. `POST /api/projects/:id/working-cuts/:cutId/import` accepts binary media with filename/duration and optional placement/lane query parameters. It creates a managed source and placement in one project revision. Original media is retained if conversion or a revision check fails.

Structural invalidity blocks saving. Content extending beyond its attachment is saved with a timing warning; preview clips it at the attachment boundary and delivery is blocked until resolved. Known source duration limits trims. Audio fades must fit within their clip.

## Preview and delivery

The preview follows cut time, translates to each selected take's source time, synchronizes dialogue/layer media, applies lane mute/volume and fades, and renders native text/images/transparent video. It supports safe-area guides and selected-shot looping. Missing/undecodable media stops playback with visible feedback. Preview framing uses project aspect ratio and frame rate.

DaVinci delivery resolves the same active sequence, preserving repeated shot placements and source trims. Titles are rasterized locally, visual layers become transparent full-frame clips, and audio gain/fades are rendered into delivery stems. Lane order is retained in FCPXML. Source files remain untouched. Generated delivery media is cached under `.studio/assembly-cache` and can be regenerated. EDL contains the main video track only; FCPXML carries the complete assembly.

## Motion composition inspector

`source.motion` nodes belong to a planned Shot, alongside Video Takes. A Motion node holds a complete source project and its rendered MP4. It inherits Shot, Scene, storyboard and Script direction. Rendering never creates a separate Take.

Motion supports exported Remotion composition components and HTML/web scenes, including Three.js. Web compositions expose deterministic `window.SIM.render(t)`, `window.renderFrame(t)` or `window.render(t)` at absolute seconds. The preview enables capture mode and drives that transport; arbitrary code is not converted into native object tracks. Remotion uses its Player and renderer at the chosen duration, FPS and dimensions. Import the project folder, choose its HTML entry or component module/export, and configure its timing. Optional audio and JSON parameters belong to the same composition. Named times from `timeline.json` become seek controls.

Generate from Shot uses the selected language engine and inherited production plan to create a whole web composition. Import copies source into managed storage, excluding dependencies, caches and credentials. Dependency installation is explicit and disables install scripts. Source inspection/editing, settings, preview preparation, rendering, cancellation and source export live in the Motion inspector. Source edits use new snapshots, preserving project history. Variants copy source independently and retain existing output until re-rendered. Creation keeps selection; choosing a Variant is explicit.

The preview runs in an opaque, script-only iframe on a separate read-only local server. Rendering uses a headless browser and FFmpeg for web scenes, or Remotion for React compositions. Source changes during rendering reject attachment. Editing source or inherited direction marks existing output stale; it does not erase it.

Video nodes consume rendered Takes and Motion nodes directly. A media connection to Video creates a timeline placement. Scene and Shot labels come from the source’s ownership chain, across Script branches. Script selection and Script Variants do not create, clone or switch Videos.
