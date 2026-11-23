# Video and Motion timelines

The production paths are `Shot → Video Take → Video → Export` and `Shot → Motion Take → Motion → Export`. Video and Motion are explicitly created independent roots. Planning comes from each Take’s Shot and Scene. Neither creates a Video child when exported. A rendered file may be imported as ordinary media.

## One saved document

Project schema 4 stores `timelines[nodeId]`. Both editors use the same strict frame-based document: output dimensions/FPS, a linear sequence of stable placement IDs, compatible tracks and independently timed layers. Source trims remain in original source seconds. Scene labels are a derived contiguous view, so A/B/A ordering remains A/B/A. Earlier project formats are unsupported; there are no migration readers.

Main Video placements reference footage or imported visual media. Main Motion placements reference editable Motion Takes. Video Takes can be connected before generation or import; pending placements show a preview message and block export until media exists. Both accept audio, visual layers and native titles; Motion additionally accepts native Motion layers. Sources remain reusable. Derived usage edges point from source to consuming editor. A source can appear more than once without sharing placement timing.

Attached layers follow their placement when reordered. Global layers retain absolute frame positions. Source text and typography are source properties; timing, transform, opacity, clip gain, fades and track mixing belong to the timeline.

## Shared workspace

Both editors mount `TimelineEditorWorkspace` and `AssemblyWorkspace`, with adapters for source choices, inspection and runtime preparation. They share docks, frame trimming, splitting, cross-scene reordering, contiguous scene groups, snapping, tracks, titles, layering, gain/fades, local undo/redo, autosave and project history. Copy/empty Variants retain independent documents. Creating a Variant preserves selection.

Gestures preview locally and save on release. Edits register with the project save coordinator. Switching editors, imports and export flush pending drafts. Failed saves preserve the draft; conflicts require review. Layers extending past an attachment show a timing warning, are clipped in preview and block delivery until resolved.

`PATCH /api/projects/:id/timelines/:nodeId` accepts `{revision, document, sources?}`. Native titles and placements save together. The matching `/import`, `/place-source`, `/prepare`, `/export`, `/source-export` and `/status` endpoints handle shared editor operations.

## Preview and export

One browser compositor evaluates the same saved document for playback and frame capture. It preserves native Motion source rendering and transparency, images, titles, source-time offsets, transforms, layer order, cross-dissolve and fade-through-black. Audio mixing uses the same placement positions, source trims, gains, fades and mute settings. MP4 capture encodes output frames, mixes audio and attaches the result to the same editor node. Cancellation and changes during rendering preserve the previous output. Changed inputs mark previous output stale.

Web/Three.js Takes expose an absolute-time render function; Remotion Takes retain their component runtime. The Take inspector handles generation, import, source editing and source configuration. The shared Motion timeline inspects and composes complete scenes; it does not turn separate source projects into one Three.js object graph or an object/keyframe editor.

Export sources copies complete editable Motion source projects, ordinary media, native titles and the canonical timeline manifest. Dependencies are installed explicitly per source project.

Video retains DaVinci FCPXML/EDL handoff. Ordinary cuts preserve editable clips, tracks and source trims, with materialized title/visual/audio finishing. Transitions use a current composited MP4 master to preserve the visible result; the handoff includes the timeline manifest and explains the baked master. Export the MP4 first and use Export sources to retain the editable inputs. EDL carries only the main video track.

Deleting a Take removes its placements and marks previous exports stale while preserving downstream editor nodes. Script selection and Script Variants do not create, clone or switch these independent editors.
