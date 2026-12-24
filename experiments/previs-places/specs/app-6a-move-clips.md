# App step 6a: capture move clips when a shot is approved

Goal: approving a shot in Previs already saves a start and an end still. It must also save two silent MP4 clips of the whole move, so a video model can later follow it:
- `standIns`: the move with every performer.
- `clean`: the same frames without people and animals (blocking objects of kind `actor` and `bird` hidden; vehicles and everything else stay).

Read first: `client/src/utils/three/previsFrames.ts`, `client/src/services/rehearsalApproval.ts`, `client/src/components/writing/useStageActions.ts` (200-265), `client/src/components/canvas/hud/PrevisFloatingHud.tsx` (400-460, 640-645, 720-745), `server/src/routes/shotRoutes.ts` (1-90), `server/src/services/projectService.ts` (`RehearsalFrames`), `client/src/services/api.ts` (`isAuthoringWrite`), `server/src/services/motionRuntime.ts` (465-485, the ffmpeg call), AGENTS.md.

## Drawing (client, `previsFrames.ts`)
- Refactor the shared scene/camera/post setup out of `renderRehearsalStills` so stills and clips use the same evaluation. Stills must stay pixel-identical.
- Add `renderRehearsalClips(rehearsal, transform, { projectId, signal, onFrames })`. Size: `stillSize` at 1280, both sides rounded to EVEN numbers. fps = `rehearsal.fps`. Frame count = `max(1, round(durationSec * exactFps))` using `rationalFrameRate` from `server/src/domain/timebase`; frame i is drawn at `i / exactFps`. Pure function of i.
- For each i: evaluate once, draw stand-ins, encode; hide actors and birds, draw clean, encode; restore. Subject marker overlays must not show in either clip. JPEG quality 0.92 via `canvas.toBlob`.
- Between frames yield with `setTimeout(0)` (never requestAnimationFrame: it stops in a hidden tab) and check `signal`. Dispose everything and release the place in `finally`, also on abort.

## Queue (client, new `client/src/services/moveClips.ts`)
- Module-level queue, one capture at a time, so approval returns as soon as the stills are saved. Key: project + previs + plan. Queueing the same key again aborts and replaces the older capture.
- Exposes state per key (`waiting | working with progress 0..1 | failed with message`) through `useSyncExternalStore`, plus `captureMoveClips(...)`, which is also the retry. A finished capture leaves no state: the project holds the result.
- Steps: render and send frames in batches of 12 -> encode -> attach. A failed batch or encode is retried twice with a short wait. A 409 saying that the approval was replaced ends silently.
- Queue it after successful approval in BOTH approval paths (`PrevisFloatingHud` and `useStageActions`).
- Leaving the page loses the capture. That is fine: the project then has stills and no clips, and the UI offers "Capture move clip".

## Server (`shotRoutes.ts`, plus a new `server/src/services/moveClips.ts` for the work)
Base path `/api/projects/:id/nodes/:previsId/shots/:planId/move-clips`:
1. `POST /frames` `{ rehearsalId, captureId, variant: 'standIns'|'clean', from, frames: base64 JPEG[] }` (max 12 frames, bodyLimit 34 MB). Writes `.studio/captures/<captureId>/<variant>/<000000>.jpg`. Sending the same index again overwrites it, so retries are safe. `captureId` matches `^[A-Za-z0-9_-]{8,40}$`. Reject anything that is not JPEG (400) and a from+length above 60 * 120 frames.
2. `POST /encode` `{ rehearsalId, captureId, fps, count }`. 400 if any frame of either variant is missing. ffmpeg: libx264, yuv420p, crf 16, `-movflags +faststart`, no audio, frame rate from `rationalFrameRate(fps).ffmpegRate`. Output `assets/rehearsal/<previs>/<rehearsalId>-<variant>-<hash12>.mp4`, same naming helper as the stills, written to a temporary name and renamed. Returns `{ clips }`. Safe to call twice. Does NOT write the project.
3. `POST /attach` `{ rehearsalId, captureId, clips }`. Checks both files exist inside the project under `assets/rehearsal/`, then `mutateProject` sets `approvedRehearsal.clips`, and the same copy on `shot.sourceRehearsal` exactly as `rehearsal-frames` does for stills. Removes the capture folder. History label 'Captured move clips'.
All three return 409 with a clear message when the approved rehearsal is missing or its id differs, checked again inside the mutation. `/frames` also removes capture folders older than a day.

Type next to `RehearsalFrames`:
`RehearsalClips { standInsUrl: string; cleanUrl: string; fps: number; durationSec: number; capturedAt: string }`, optional `clips` on `RehearsalSnapshot`. `durationSec` = count / exact fps.

`/frames` and `/encode` never write the project: exclude them in `isAuthoringWrite` so they never hold up or conflict with saves, and make sure the server's revision check does not refuse them. `/attach` stays an ordinary ordered write.

Saving clips must not make an approval, keyframe or take look out of date. Check `rehearsalChange`, `shotRehearsalState`, `frameFreshness` and `takeFreshness`; add a test.

## UI
- Previs panel, for an approved and current shot: a compact line. Working: "Saving move clip… 42%". Failed: the reason and "Retry move clip". No clips and nothing running: "Capture move clip". Saved: a small muted looping player of the stand-ins clip with a "Without people" switch.
- Use the app's existing components and media URL helper. The line must work in the narrow panel. Do not block other actions while it works.

## Tests
- Server: frames then encode then attach on a real temporary project (ffmpeg is installed; use tiny JPEGs): both files exist, right frame count and fps by ffprobe, both snapshots set. Resent batch. Missing frame 400. Approval replaced before attach gives 409 and leaves the project untouched. Edit to another node between encode and attach is kept. Path escapes refused.
- Client unit: queue order, replace aborts, retry, silent stop on replaced approval; `isAuthoringWrite` behaviour.
- e2e (write, do not run): extend `e2e/previs-handoff.spec.ts` or add `e2e/move-clips.spec.ts`: approve a short shot, change another shot's text while the clip saves, both survive; make the first `/encode` fail with `page.route`, see the retry succeed; make all fail, press "Retry move clip", succeed.

No backward compatibility code. Finish with `npm run check`, `npm run lint` and the tests you touched; report files changed and anything you could not do.
