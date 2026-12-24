# App step 6b: send the move clip to a video provider

Depends on 6a (`approvedRehearsal.clips`, `sourceRehearsal.clips`: `standInsUrl`, `cleanUrl`, `fps`, `durationSec`). NEVER call a real video provider. Tests use mocks only.

Read first: `server/src/domain/shotBundle.ts`, `server/src/services/shotBundleBuilder.ts`, `server/src/services/videoAdapters/*`, `server/src/services/comfyWorkflows.ts`, `server/src/services/comfyClient.ts`, `client/src/components/canvas/hud/ShotBundlePanel.tsx`, `client/src/utils/shotBundleView.ts`, the client form that maps workflow inputs (search `outputNodeId` in `client/src`), `e2e/comfy-generation.spec.ts`, `e2e/editFilm.ts`.

## Bundle
- `motion.reference` (optional): `{ standInsUrl, cleanUrl, rehearsalId, durationSec, fps }`, from `shot.sourceRehearsal.clips` only. Provenance entry. Include both clips in the `video.bundle` trace media list.
- When the shot has a rehearsal but no clips, add the warning "This shot has no move clip yet. Capture it in Previs so a video model can follow the move."

## Capabilities and adapters
- `AdapterCapabilities.motionReference: boolean`. ComfyUI true; Kling, Higgsfield and Veo false, because the image-to-video requests built here have no field for a video. Do not invent parameter names.
- An adapter that cannot use it adds a `dropped` note, field `motion.reference`: "<Label> cannot follow a move clip in this request; the move is described in words only".
- If the generated length differs from the clip's, an adapter that can use it adds a `degraded` note that says which seconds the clip covers.

## ComfyUI workflows (the path that really generates)
- New optional bindings, same shape as `reference`: `endReference` (approved end keyframe), `motionReference` (stand-ins clip), `cleanMotionReference` (clip without people). Add them to `parameterBindings`, `COMFY_BINDINGS`, `bindingField`, `describeWorkflowCapabilities` and the client's mapping form ("End frame", "Move clip", "Move clip without people"; video workflows only).
- `renderComfyUI` sends each one that is bound. End frame unbound: keep today's dropped note, reworded to say this workflow has no end-frame input.
- `prepareMediaJob` for video: read each bound file from the shot (`approvedKeyframes(target)?.end`, `target.sourceRehearsal.clips`). Same containment, realpath and type checks as `reference`; `.mp4` only and 64 MB at most for clips. A bound clip that is missing: 409 "Capture this shot's move clip in Previs first." A bound end frame that is missing: 409 "Approve an end keyframe first, or use a workflow without an end frame."
- Their hashes join the `intent` list, so a changed clip makes a reviewed request out of date. Record the paths and hashes on `MediaJob`.
- `startMediaJob` uploads each file through the client's `/upload/image` (ComfyUI takes videos there too) under distinct names and sets the binding. Rename `uploadImage` to `uploadInput`.
- When the workflow has no move clip input but the shot has a clip, `unsupportedReasons` says "This workflow has no move clip input; the model gets the move in words only." It must be visible where the user reviews a take before generating; check that the review shows `unsupportedReasons`, and add it if not.

## Bundle panel
- "Move clip" section: small muted looping players for both clips, or the missing-clip text.
- Per provider: one line, "Follows the move clip" or "Cannot follow the move clip".

## Tests
- Unit: bundle with and without clips; hash changes with the clip; each adapter's notes; ComfyUI bindings; both 409s; review id changes when the clip bytes change.
- Server with a mock ComfyUI on a loopback port: uploaded bytes of start, end and stand-ins equal the project's files (compare hashes), and the submitted graph has each returned name in its own bound input.
- e2e (write, do not run): in `e2e/comfy-generation.spec.ts` or a new spec with the fake provider on `ports.comfy`: map the inputs, generate, assert the right files arrive; a workflow without the input shows the "in words only" sentence.

No backward compatibility code. Finish with `npm run check`, `npm run lint` and the tests you touched; report files changed and anything you could not do.
