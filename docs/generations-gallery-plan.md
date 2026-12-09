> Status: implemented 2026-12-09 (saved 2026-12-09).

# Generations ledger, project size, generations gallery

## Context
Generations are expensive, so every generated file must be kept until the user deletes it explicitly; "current
take/frame/render" is only a pointer. Today the files mostly survive but nothing records them:
- Storyboard `panel.frameTakes` capped at 12 (`domain/storyboard.ts:72`, `.slice(-12)` in
  `services/storyboardFrames.ts:136`): older frames drop off the list, files orphaned.
- Motion renders (`assets/motion/<uuid>.mp4`, `motionRuntime.ts:361`) and timeline exports
  (`assets/exports/<uuid>`, `timelineRuntime.ts:273`) overwrite `artifacts.mediaUrl`; previous files orphaned.
- Voice/sound take deletes keep the file but drop the record; per-generation voice cache WAVs unrecorded.
- Build caches (`.studio/motion-runtime/<uuid>`, `.studio/timeline-runtime/<uuid>`, `.studio/assembly-cache`)
  are never removed and grow forever. These are regenerable, not generations.
- No disk-usage code anywhere; no listing of generated media in the client (only `AssetLibraryDrawer`).

User decisions: auto-prune regenerable caches; gallery is a full-screen overlay; agy implements, one reviewer
per round. No backward compatibility (pre-release).

Outcome: a per-project generations ledger; project size in the status bar with a breakdown; a full-screen
gallery grouped by scene → node (or by kind), with preview, in-use state, trace, rating, "Use this", and
explicit delete to Trash.

## Work (in order, one commit each)

### 1. Generations ledger + keep-everything fixes (server)
- New `server/src/services/generationLedger.ts`. Append-only `<project>/.studio/generations.jsonl`:
  `{id, path, kind, nodeId?, ref?: {panelId|takeId|lineId}, traceId?, provider?, bytes, mime, createdAt}` plus
  tombstones `{id, deletedAt}`. `recordGeneration(root, entry)` serialized per project (`serialized()` in
  `services/fileSafety.ts`); `readLedger(root)` folds tombstones. Kinds: `frame`, `shotVideo` (ComfyUI),
  `motionRender`, `motionSource`, `export`, `voiceTake`, `voiceCache`, `soundTake`, `foley`, `overlay`,
  `image` (asset variants).
- Call `recordGeneration` at every generated write (map from exploration): `storyboardFrames.ts:63-79`,
  `comfyWorkflows.ts:666`, `motionRuntime.ts:401`, `motionSources.ts:43`, `timelineRuntime.ts:347`,
  `voiceGenerationService.ts` (cache write + take copy), `voiceRoutes.ts:541`, `soundRoutes.ts:415`,
  foley `index.ts:2444`, overlay `index.ts:1878`, `imageMediaPipeline.ts:113`. Pass the active trace id
  (`trace.ts` current span) so gallery rows link to traces.
- `collectMediaReferences(project): Map<path, Ref[]>`: deep walk of `project.json` strings that resolve to project
  files (robust to new fields); replaces the ad-hoc check in `deleteVersionNode` (`projectService.ts:940-946`).
- Lift the frame-take cap: drop `.max(12)` and `.slice(-12)`; storyboard frame strip scrolls.

### 2. Cache pruning (server)
- `services/cachePruning.ts`: on server start and after each motion/timeline build, remove build roots in
  `.studio/motion-runtime/` and `.studio/timeline-runtime/` that are not in the live `prepared` maps and older
  than 1 h; prune `.studio/assembly-cache` entries unused for 14 days (atime/mtime). Voice previews keep their
  existing 24 h / 25-file rule. Never touches ledger paths.

### 3. Storage endpoint + status bar
- `GET /api/projects/:id/storage` → `{total, generated:{byKind}, imported, caches, traces, history, other}`.
  Walk the project tree with `fs.stat` (generated = ledger paths; imported = `raw_footage`, `references`,
  `assets/video_clips`; caches = `.studio/*-runtime`, `assembly-cache`, `voice-preview`; traces = `.studio/runs`;
  history = `.studio/history`). Cache result in memory per project; invalidate on watcher events
  (`ensureProjectWatcher`, `index.ts:237`), `projectEvents 'saved'`, and ledger writes; 60 s max staleness for
  `.studio` (not watched).
- Client `client/src/components/ui/project-save-controls.tsx`: size chip ("4.2 GB") with popover breakdown and
  "Open gallery". Refetch on `project:updated`, `project:file_changed` (now handled in `App.tsx:349`) and on
  popover open.

### 4. Gallery API
- `GET /api/projects/:id/generations` → ledger rows joined with: file exists + current bytes, `inUse` refs from
  `collectMediaReferences`, owner node title/stage/`sceneId`, current rating (`observability/ratings.ts`), plus
  `unrecorded` rows for files under generated roots with no ledger entry (kind inferred from path).
- `POST /api/projects/:id/generations/use {id}`: repoint per kind — frame → `panel.frame` (re-add to
  `frameTakes` if missing); motion render / export → node `artifacts.mediaUrl`; shot video → existing
  `prefer-video-take`; voice/sound take still in records → existing select-take logic. Other kinds: no "Use".
  Goes through `mutateProject` (revision-checked), stamps `traceHistory` `manual-edit`.
- `DELETE /api/projects/:id/generations {ids[]}`: inside the project lock, re-check `inUse`; in-use → 409 with
  referrers; else `moveToTrash` (`fileSafety.ts:37`, macOS; other platforms error and keep files), then tombstone.

### 5. Gallery UI (full-screen overlay)
- `client/src/components/generations/GenerationsGallery.tsx`, lazy-loaded in `<Suspense>` like other modals;
  opened from status-bar chip, header button, command palette item (`CommandPalette.tsx`, wired `App.tsx:823`),
  and "See all" in `GenerationsPopover` (pre-filtered to that node). Escape closes.
- Grouping switch: Scene → node (default, by `sceneId` then stage), Kind, Date. Filters: in use / unused,
  rating, kind, older than N days. Sort by date or size.
- Cards: preview (img `loading="lazy"`, `<video preload="metadata">`, audio player), owner node, in-use badge,
  size, date, `TraceLink`, `OutputRating` (where output kind maps to `RATING_OUTPUT_KINDS`), "Use this", delete.
- Bulk: select filtered → "Move to Trash" with confirm dialog listing count + size; in-use items excluded and
  shown as skipped.

## Execution workflow
Three rounds: R1 = steps 1–2, R2 = steps 3–4, R3 = step 5. Per round:
1. agy implements + writes tests: `agy -p "<brief>" --mode=accept-edits --effort=high --settings '<allow list>'`
   (same allow list as phase 1.5), background. Brief = round section + constraints (no commits, no backward-compat
   code, follow `AGENTS.md`, run `npm test` + both typechecks).
2. One reviewer per round: Codex R1 and R3 (`codex exec --sandbox read-only`), Claude R2.
   Claude always runs tests, typechecks and relevant e2e itself.
3. Fixes via `agy -c -p "<fixes>"`, max 3 loops, then surface remaining issues.
4. Commit the round on a branch `generations-gallery`; report to user before next round.

## Out of scope
Auto-deleting generations; cross-project storage view; thumbnails/transcoded previews; restoring deleted voice/sound
take records from the gallery (shown as unused files, deletable, not "Use"-able).

## Verification
- Unit (`server/test/`): ledger append/tombstone/fold and concurrency; every generator records a row (mocked
  providers, as in existing route tests); frame takes beyond 12 kept; `collectMediaReferences` finds nested refs;
  cache pruning skips live roots and ledger paths; storage totals on a fixture tree and invalidation;
  generations join (inUse, unrecorded, rating); use per kind; delete refuses in-use (409), trashes unused, tombstones.
- E2E (`e2e/generations-gallery.spec.ts`, mocked Gemini like `voice-generation.spec.ts`): generate two voice takes
  → gallery shows both grouped under the scene; status bar size grows; "Use this" on the older frame switches the
  panel frame; delete an unused take → gone from gallery, in-use delete blocked.
- `npm test`, both typechecks, lint, full `npx playwright test` (canvas-graph:87 known flaky).
- Manual: open gallery in the preview server, screenshot grouping and status-bar breakdown.

## Implementation notes
- Ledger rows also carry `restore` (pointer state for "Use this": the full storyboard frame, render/export
  signatures), and `variantId` in `ref`. Extra kind `voiceSample` (asset voice auditions).
- Ledger-recorded files are never auto-trashed (asset variant replace kept them; `trashIfUnshared` now skips them).
- Hidden files (`.DS_Store`) under generated roots are not generations.
- Gallery deletes trash all files in one Finder call; gallery DELETE is exempt from the whole-project revision
  header (it re-checks references in the lock) and is not a client authoring write (an in-use 409 is not a save conflict).
- Storyboard take picker already scrolled (`max-h-[60vh]`), so lifting the 12-frame cap needed no UI change.
- Implemented in one session without agy/Codex rounds or per-round commits; nothing committed.
