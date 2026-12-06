# Sci-fi real browser audit

24 November 2026. Application source was not changed. Findings and fixes below are proposals awaiting approval.

## Real browser flow

Idea submitted verbatim: **“A scifi scene of a street where a small kid is running in red hat with hist dog”**.

Project: `Wp2bJMvU`, **Sci-fi Red Hat — Browser Audit**. Saved at `/Users/ankushjamdagani/Movies/VS_Projects/sci-fi_red_hat___browser_audit`.

Used Chromium against the actual frontend on port 3000 and backend on 3030. All app/model/media requests were real: no route interception, mocks, fabricated model responses, imported replacement source, or manual repair to generated source. Desktop browser tooling failed to connect initially; local Playwright controlled the browser instead. Audit-script selector/helper mistakes were corrected and are not counted as app failures.

| Step | Actual outcome |
| --- | --- |
| Creative engine check | Antigravity CLI succeeded, HTTP 200, about 13.8 seconds. |
| Wizard directions | HTTP 200, three detailed directions. Selected **Neon Curfew**; its premise retained the child, crimson hat and dog. |
| Mood | Advanced while analysis was pending; review explicitly showed no mood. No mood success is claimed. |
| Project creation | HTTP 200; original idea and three Story variants persisted. |
| Generate Arc | HTTP 500, invalid skill input; HUD silently substituted and saved a generic outline. |
| Script → Draft with AI | Real Antigravity request timed out at 120 seconds; Script remained empty. |
| Scene / Shot / Video Take | Nodes created successfully, but Shot prompt lacked subject context. No installed ComfyUI workflow was available to generate footage. |
| Motion → Generate from Shot | Real Antigravity generation completed in approximately 535 seconds within the 600-second budget. Source validation passed. |
| Motion preview | First prepare returned 409; reload and retry succeeded. Native iframe was 720×1280. |
| Motion render | Untouched generated source rendered successfully: H.264, 720×1280, 30 FPS, 5.000 seconds, 236,951 bytes. The composition was visibly clipped. |
| Server restart | At the user's request, restarted frontend and backend. Saved source/media survived; resumed the same project. Both servers remain running. |
| Motion → Video | Rendered Motion was available in Add menu and placed as a five-second clip. |
| Video prepare / MP4 export | Succeeded. H.264, 720×1280, 30 FPS, 5.000 seconds, 191,055 bytes. Timeline UI stayed empty until reload. |
| Playback | After reload, playback advanced to `00:01:05 / 00:05:00`; clip and timeline were visible. |
| DaVinci | Real export succeeded, HTTP 200, five seconds, one clip. Bundle contains FCPXML, EDL, timeline/manifest JSON and copied MP4. Resolve itself was not launched. |

This is a recovered delivery-path test, **not a clean creative-flow pass**. The requested scene is not visually acceptable because generated content is clipped; the 30-second project target also did not become a complete 30-second film. Script failure was not repaired or substituted. Motion generated independently using ancestor context.

## Failures, reasons and proposed fixes

### S01 · P1 · Generate Arc calls an incompatible Shot skill

**Observed:** HTTP 500 with Zod error: required `shotConcept` was undefined. See `network.json`, `07-generated-arc.png`, `08-script-before.png`.

**Reason, confirmed in source:** `client/src/components/canvas/hud/StoryFloatingHud.tsx` sends `{userIntent, stage}` to `skill-prompt-synthesizer`. `server/src/skills/prompt/skillPromptSynthesizer.ts` requires `shotConcept` and generates platform-specific Shot prompts. Its output defines `finalPrompt`, while the HUD expects `result.prompt`. The invalid input fails before a model request.

**Fix:** Use a dedicated Story arc skill with typed request/response, selected Story premise and synopsis, structure, pacing and duration. Renaming the input alone would leave the wrong task and output contract. Verify a real supported response and an explicit failure response.

### S02 · P1 · Failed generation overwrites the existing synopsis

**Observed:** Existing Neon Curfew synopsis was replaced with `ACT I: Setup - [idea] / ACT II: Conflict escalation… / ACT III: Climax…`. The HUD reported “Drafted story outline” and autosaved it.

**Reason, confirmed:** Story HUD's catch and non-success branches install procedural generic outlines and show success-like notifications rather than retaining prior content.

**Fix:** Preserve existing text and show a persistent error with retry. If a local outline is useful, clearly label it and require an explicit apply action. Test that a failed generation cannot replace saved user content.

### S03 · P1 · Script generation still uses a fixed 120-second runner budget

**Observed:** Draft with AI returned HTTP 500, `agy timed out after 120000ms`. Both Script fields remained empty. Evidence: `09-script-result.png`, `network.json`.

**Reason:** Generic `/api/skills/execute` supplies no `timeoutMs`; Scriptwriter forwards the skill context to the model runner, and `antigravityRunner.ts` defaults to 120,000 ms. `generationBudget` is used for wizard Story and Motion, not this path. This proves the termination mechanism, **not why the provider was slow**.

**Fix:** Pass explicit task/provider budgets through skill execution, with request ID, categorized safe errors, elapsed/budget display, cancel and retry. Preserve drafts. Increasing a timeout alone is not proof that a provider will complete.

### S04 · P2 · Copyable Shot prompt omits the scene subject

**Observed:** Shot Prompt & Skills offered `Cinematic video: Cinematic sequence, 35mm…` with no kid, red hat, dog or sci-fi street. See `13-shot-prompt.png`.

**Reason:** Newly created Scene/Shot prompts are empty. `ShotFloatingHud.tsx` uses `node.prompt || 'Cinematic sequence'` for its copyable prompt rather than resolving the relevant narrative/visual context. Empty planning nodes can be legitimate; presenting their generic optics string as the production prompt is misleading.

**Fix:** Resolve canonical Script visual action and selected Story/Scene context, or require a Shot subject before enriching/copying. Show missing-context feedback. Motion has a separate ancestor-context path and did retain story context; do not generalize this failure to all generation.

### S05 · P2 · Scene coverage hides assigned graph Shots

**Observed:** The Scene said `0/0 COVERED` and “No camera setups assigned yet” despite a persisted child Shot with matching `sceneId`. See `16-motion-generating.png`, `final-project.json`.

**Reason:** `SpatialDirectorCanvas.tsx` supplies `shotRows` solely from active Video placements. `CustomVersionNode.tsx` treats absent placement rows as absent assigned camera setups.

**Fix:** Distinguish graph-assigned Shots, timeline placements and rendered coverage. Count/label each from its correct source. An unplaced Shot should remain visible as assigned and unplaced.

### S06 · P2 · Scene duration has contradictory sources

**Observed:** Scene record `targetDurationSec` was 5; Scene node/card planned duration was 30; new Shot inherited 5. See `final-project.json`.

**Reason:** Scene creation in `server/src/index.ts` inherits `owner.plannedDurationSec` onto the node but hardcodes `targetDurationSec: 5` in the associated Scene record. Shot creation reads the latter.

**Fix:** Define one canonical planned Scene duration and synchronize its consumers. Preserve explicit Shot overrides. Test Scene creation from a 30-second Script and subsequent Shot creation/editing.

### S07 · P2 · Empty export dialog presents the project target as actual duration

**Observed:** Empty Video card correctly showed 0 seconds, while DaVinci dialog said `Duration: 30.0s`. After adding the clip, the dialog correctly showed 5 seconds. See `23-empty-video-preflight.png`, `33-davinci-result.png`.

**Reason:** `App.tsx` falls back from empty `workingCutScenes` to `project.targetDurationSec`; the modal labels this value simply “Duration”.

**Fix:** Derive actual duration from active Video timeline frames/FPS. If useful, show project target separately with an explicit label. Keep the correct NO_VIDEO / NO_PLACEMENTS export guards.

### S08 · P2 · Inspector obstructs the newly created Scene's controls

**Observed:** After + Scene, Script HUD remained open over Scene's Add Shot control. Normal browser clicks were intercepted by the inspector. Closing HUD recovered. See `11-inspector-overlay.png`.

**Reason:** Creating the next node preserves the previous floating inspector while positioning the new child underneath it. This is a layering/navigation issue; the flow has a close-button recovery.

**Fix:** On next-stage creation, focus the new node and close/reposition the previous inspector. Keep intended inspector controls interactive rather than broadly disabling all pointer events. Test normal clicks at common viewport sizes.

### S09 · P1 · Generated composition clips three quarters of the frame

**Observed:** Source passed runtime checks and rendered, but stage bounds were `x:-360, y:-640, width:720, height:1280` in a correct 720×1280 iframe. Native MP4 at two seconds shows the same clipping. See `preview-geometry.json`, `24-real-preview.png`, `render-frame-2s.png`.

**Reason, confirmed:** Generated HTML centers `#stage` using flexbox, then `autoScale()` applies `translate(-50%, -50%) scale(...)` to a relatively positioned stage without matching top/left anchors. This shifts an already centered stage by half its dimensions. The app iframe viewport is correct. Runtime sampling catches JavaScript errors, not visual framing.

**Fix:** Use one centering strategy and stable native canvas coordinates. Add geometric checks for the declared primary composition root and representative visual-frame review before accepting output. Permit intentional offscreen animated elements; do not apply a blanket “all elements must be onscreen” rule. Preserve prior source on rejected output. No source repair was applied in this audit.

### S10 · P1 · Add-source saves a clip but leaves timeline UI empty until reload

**Observed:** Adding real Motion via Video Add menu updated graph/persisted timeline to one five-second placement and exported successfully, yet timeline stayed at 0 seconds and Play remained disabled. Reload restored the clip and playback. See `27-video-placement.png`, `31-stale-timeline.png`, `stale-timeline-ui.txt`, `32-reloaded-playing.png`.

**Reason, supported by source:** `TimelineEditorWorkspace.addMain()` updates parent `view`. `AssemblyWorkspace` initializes internal `doc` once using `useState(initialDoc)` and has no initial-prop synchronization. Its key uses an `epoch` that is not incremented for this local parent update. Parent export/save state and child editing/playback state diverge.

**Fix:** Prefer one controlled document state. Alternatively provide explicit external-document replacement that respects edits, selection and undo history. Do not blindly reset on every prop render. Cover Add source/Scene/layer paths with immediate visibility, duration and playback assertions without reload.

## Qualified observations and environment constraints

- **R01 · Prepare 409 after Motion completion:** The first prepare returned a revision conflict immediately after generation. Reload recovered. This audit used a second tab to create Video while generation ran, so a single-tab root cause is **not proven**. Source enables controls from completed job state before the async project-refresh callback finishes, which is a plausible additional race. Correlate request revisions and completion refresh ordering; consider gating actions until refresh is acknowledged. Expected optimistic-concurrency protection must remain.
- **E01 · No ComfyUI workflow installed:** Selector says “Import a workflow in Settings”; no footage-provider job ran. This is a configuration prerequisite. Improve setup linking and wording: the HUD tooltip “Generate Video Take from this Shot” actually creates an empty Take node. Do not describe this as a failed remote video-generation call.
- **U01 · Optional mood pending:** Continue was enabled while mood analysis ran; review said no mood. This is an optional skip/pending UX observation, not proven data loss. Existing unmount cleanup already aborts the request. Suggested improvement: make pending/skip status clear without requiring an optional mood.
- No browser JavaScript `pageerror` events were captured. That does not negate schema failures, stale state or incorrect output framing.

## agy review

Requested an actual read-only `agy` review of error reasons and proposed fixes. The first source-inspection review timed out after four minutes with no verdict; retained `agy-review.stderr.log` rather than claiming success.

An evidence-only retry completed successfully: `agy-review-retry.md`. It supports S01–S06 and the proposed direction, classifies missing workflow/mood correctly, and treats the obstructing inspector as actionable UX. Its redundant suggestion to add mood AbortController was rejected because cleanup already exists.

Additional successful reviews:

- `agy-supplement.md`: supports S07 and acknowledges the redundant mood suggestion.
- `agy-motion-review.md`: supports S09 and the qualified R01 diagnosis. Its suggested bounds check needs the intentional-offscreen-content caveat described above; blanket element bounds checks would reject legitimate animation.
- `agy-timeline-review.md`: supports S10 and the proposed controlled-document or guarded synchronization fix, including undo/edit safeguards.

These are reviews of supplied evidence/source excerpts, not independent reruns of the full browser flow.

## Preserved results

- Motion source: `compositions/motion/509738e7-e869-4503-b826-8a3a4e71f034/index.html` under the saved project.
- Motion MP4: `assets/motion/b11ce050-36a1-4921-89b0-8e129d9d4d45.mp4`.
- Video MP4: `assets/exports/34aa6d4e-3583-446c-8540-be848a0d11b3.mp4`.
- DaVinci bundle: `exports/davinci_1795532656407_owEu`; one copied video clip, 5 seconds.
- `network.json`: actual response evidence, including errors/job progression; session-token responses excluded.
- `final-project.json`, screenshots and `preview-geometry.json`: persisted state and visual evidence.

No application fixes or commits were made. Existing birthday audit evidence was left untouched. Servers on 3000/3030 were restarted and left running as requested.
