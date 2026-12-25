# The Edit step

Design: board "Levels" (timeline E). Built in `client/src/components/timeline/edit/`.

**One rule:** Edit can add or choose a version of a shot; it cannot change what a version was made from. Cameras and frames are changed in the shot room, words in the script. Each level says what it holds and links there.

- The step fills the page: preview and shot panel above, one row of actions, the timeline below. Export stays in the app header.
- Edit opens around the frames of Takes: they land on their clips in its timeline, last scene first, and the preview grows out of the shot in hand. There is one timeline and the page never slides (`landAt`, `arrivalAt` in `stageLayout.ts`; `cutArrival.ts`). Design: variant A on https://claude.ai/artifact/4Juvv36R96yc8CVHEYSCgf.
- The shot in hand is the one under the playhead. There is no separate selection, so the preview, the panel and the action row always agree. An edit that moves a shot takes the playhead along.
- Levels run Script, Camera, Frame, Take. A shot opens on the furthest level that has something to do in it. Camera and Frame put that picture in the preview, beside the take in the cut.
- A take is tried in the preview first and changes nothing. "Use take N" makes it the shot's ★ take, as in the shot room, and also places it in this clip if the clip was edited by hand (`prefer-video-take` with `placement`).
- "Make another take" says its cost before it starts. The note goes into that one prompt and is not kept on the shot (`take-batch` with `another`).
- While an edge is trimmed the preview shows both sides of the cut, and the timeline's scale holds still.

`TimelineEditorWorkspace` loads and saves the cut for both editors. The node workspace keeps `AssemblyWorkspace`; the two share `assemblyState.ts` (history, playback), `assemblyModel.ts` (edits) and `ItemFields.tsx`.
