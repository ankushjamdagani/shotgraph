# Project saving and history

## Agreed behavior

Shotgraph uses continuous project saving with an explicit Save command. Save flushes registered authoring drafts, waits for ordinary mutations, and records the acknowledged revision as an immutable explicit save point. It does not start or wait for generation, rendering, or export. Repeated saves of unchanged content reuse the snapshot.

Session Undo/Redo and durable Saved versions are separate features. Saving must preserve undo; restoring a version must preserve later versions and commit a new revision. Historical jobs must never replay external work. Source media remains distinct from project state.

## Implementation progress

### Increment 1: saving foundation

- Command-palette Save project and Cmd/Ctrl+S, including inside inspectors and settings. Save as is in the project dropdown; persistence status and History access are in the thin footer.
- Shared project draft registry, validation, pending-write queue, and save status.
- Automatic saving for Idea/Script content, direction, shot plans, storyboards, scene placements, cut layers, visual direction, project settings, and notes.
- Ordinary authoring mutations serialize against acknowledged revisions. Generation and export are outside this queue.
- Failed PATCH requests can be retried explicitly with their original revision guard. Failed mutations retain local fields and do not reload the project over them. Conflicts stop automatic saving and offer the latest project in another tab for comparison.
- In-app navigation and inspector closing flush drafts or require an explicit discard. Browser unload warns while unresolved changes remain.
- Explicit saves use `POST /api/projects/:id/save` with `{ revision }`. Automatic commits and explicit saves retain immutable snapshots and timestamped metadata in `.studio/history`. The History popover lists these states through `GET /api/projects/:id/history`.
- Project duplication uses the existing duplication endpoint; failed project renames retain the entered title.

This increment does not provide crash recovery of browser drafts, retry/idempotency for arbitrary direct mutations, a recoverable multi-file transaction journal, full session undo. Failed operations without a safe PATCH replay contract remain errors until reviewed or explicitly discarded. Existing layout-only Undo/Redo remains labeled as such.

### Actionable saved versions

History rows directly select a saved project state. Moving backward or forward first flushes current drafts, preserves the state being left, and applies the chosen snapshot as a new internal revision. The selected row is marked Current, stays selected after reload, and later entries remain selectable. Internal navigation transactions are hidden from the edit list. There are no revision labels or detail screens in the main flow; recent edits show live relative times with an exact timestamp tooltip. The secondary row menu opens an independent copy. Active generation blocks moves, and historical generating flags do not restart jobs. Snapshot hashes and project identity are checked before actions.

APIs: `GET /api/projects/:id/history/:historyId` previews; `POST .../:historyId/restore` and `POST .../:historyId/copy` require `{ revision }`.

### Increment 2: durable drafts and transaction safety

- Store serializable drafts and unacknowledged edits in IndexedDB, with stable entity keys and base revisions; add explicit recovery review.
- Add operation/session identity, server idempotency, and a journal that reconciles interrupted project/history commits.
- Preserve and review conflicting fields against the latest project without silently rebasing them.
- Distinguish committed project state from registry and derived-file failures.

### Increment 3: session actions

- Record meaningful actions with affected fields and before/after values; replace layout-only undo with one project session stack, capped at 200 actions.
- Group text and gestures, preserve native text undo, restore coupled graph/cut references, and detect conflicting inverse edits.
- Undo accepted generation outputs without deleting files or rerunning jobs.

### Increment 4: saved versions

- Extend the existing saved-state list with named milestones, Recent actions / Saved versions views, named milestone management, retention, and media-reference protection. Preview, safe restore, and open-as-new are already implemented.
- Use five-minute automatic versions for one hour, hourly for seven days, daily for thirty days; keep named and explicit-save versions until deleted.
- Restore authoring content as a new revision after saving the current state. Keep runtime job lifecycle separate.

## Verification

Server tests cover immutable save points, repeated-save deduplication, and stale revisions. Client tests cover serialization, validation, edits during saving, conflict/error persistence, revision headers, and job exclusion. Browser tests cover global Save, automatic settings, an open Idea inspector, failed writes, invalid navigation, conflicts, and both themes at laptop width. Existing graph and working-cut tests exercise the new save-on-close behavior.
