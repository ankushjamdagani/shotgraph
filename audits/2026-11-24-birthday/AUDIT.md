# Birthday video: real API and browser audit

Status: audit completed on 24 November 2026 (Asia/Kolkata). The uninterrupted guided/generation path fails; manual recovery through real import, playback, rendering, assembly and delivery succeeds. Fifteen findings are documented below (B01–B14 and R01), with observed evidence, supported causes or explicit uncertainty, and proposed fixes. Application fixes were not part of this audit.

Brief entered verbatim: `Wife's birthday. Friends of 10 years and wife of 2 years`.

Environment: current worktree at `e5c93f7`; Vite on 127.0.0.1:3000 and real backend on 3030, started with `npm run dev`. The wizard selected its default Antigravity CLI engine. No model response or media is mocked. Existing user projects are left untouched.

## Execution evidence

1. Opened Projects in the in-app browser; clicked New Project.
2. Entered the exact brief and clicked Generate story directions.
3. Observed Checking the creative engine, then Generating story directions.
4. Generation ended with “Your story directions aren’t available yet.” Continue was disabled; Retry story directions and Create empty project were available.
5. Retried twice in the browser; all three browser attempts ended in the empty-story error state. Independently submitted the same brief to the real story API: HTTP 200 after 55,206 ms, with three generated directions (`story-api.json`). This does not establish the reason for the browser failures.
6. Used Create empty project to continue testing downstream without claiming guided creation passed. Created project `xa8Bngjj`, renamed it to “Birthday — Ten Years Friends, Two Years Married (Audit)”. The app created it at `/Users/ankushjamdagani/Movies/VS_Projects/untitled_video_project`.
7. Added an Idea through the browser, entered the exact original brief, then added an explicit thesis interpreting the wife as the friend of ten years and spouse of two. Selected Casual & Authentic and clicked Generate Hooks. Real project API checkpoint confirms revision 4 and both texts persisted (`project-checkpoint.json`).
8. Generated real hooks, story alternatives and a script. Recovered the revision conflicts by reopening saved data, manually corrected the story/script intent and canonical fields, synthesized and played real narration, and created Scene, Shot, Video Take and Motion Take records.
9. Both real Motion generators timed out. Imported an authored birthday composition plus the real voice WAV through the app's source-folder UI. Prepare preview completed with both files present (`motion-import-preview.json`).
10. Motion preview playback advanced in the browser. Render output completed. `output-evidence.json` verifies a 30-second 720×1280 30-FPS H.264/AAC MP4, 637,492 bytes. `birthday-frame.png` is an extracted frame at 19 seconds, not a mockup. A fresh browser tab confirmed the source, narration and rendered output persisted.
11. Compose Motion created `node_motion_6m63k` with a real 900-frame placement of the rendered Motion Take. Assembly preview prepared and its Play control worked. Export MP4 rendered the actual frames and mixed the actual audio; the completed output is verified below.
12. Motion assembly MP4 export completed with H.264 video and AAC audio at 48 kHz, 30 seconds, 720×1280/30 FPS (`motion-assembly-output.json`). Export sources produced a real editable bundle with `timeline.json`, README, `index.html`, and the real voice WAV; its source paths are relative to the bundle.
13. Created an independent Video timeline from the empty Video Take. The rendered Motion source was unavailable in its source menus (B14), so used the exported Motion movie as actual input to the Take's browser upload/trim path. The first chooser attempt stalled; retrying the actual file input reached the trim dialog. Confirmed Import and attach. The API then acknowledged a real imported MP4 (`video-import.json`); browser video elements reported duration 30, readyState 4 and no media error. No API import mutation was used as a substitute for this successful browser confirmation.
14. Prepared and played the Video assembly preview, exported its MP4, and exported the DaVinci bundle through browser controls. Final Video is 30 seconds, 720×1280, 30 FPS, H.264/AAC (`video-assembly-output.json`). DaVinci modal showed Export Complete. FCPXML parses and references an existing bundled video; manifest preserves the matching dimensions, frame rate and duration (`davinci-evidence.json`). Native DaVinci import was not tested.
15. Duplicated the finished project through the UI and reproduced the Previs crash on the copy. Returned the browser to the intact original project, reopened its Video preview, and sought to 22.5 seconds; the rendered birthday closing frame was visible. The working project tab was kept open.

## Failures observed in this run

### B01 — Story directions fail before project creation

- Observed: no concepts returned on the first browser attempt. The page falls back to a generic unavailable message.
- Impact: the intended guided birthday workflow cannot proceed to Mood, Look, or Review through Continue.
- Cause: not yet established. A real API reproduction succeeded after 55 seconds; the server gives story generation a 60-second process budget. Timeout/latency is a plausible hypothesis, not a confirmed reason for the three browser failures. Reaching story generation is evidence that the preceding engine readiness check completed, not evidence that generation itself succeeded.
- Suggested fix: capture the actual provider failure first, then distinguish provider unavailability, timeout, and JSON/schema rejection. Avoid substituting sample stories.

### B02 — Failure details and manual recovery disappear in the empty-story state

- Observed: after failure the visible page only says directions are unavailable. The subtitle offers “write your own,” but no custom story input is visible.
- Source evidence: NewProjectWizard.tsx renders an extra retry control when `allVariations.length > 0`, but does not render the actual `errorMsg` inline. The custom-story controls are inside the nonempty variation branch. `errorMsg` is sent to an ephemeral toast.
- Impact: a user arriving after the toast expires cannot understand the failure or follow the promised manual recovery without abandoning guided setup.
- Suggested fix: show persistent actionable error details in the empty state and expose the custom-story editor regardless of whether AI concepts exist. Preserve the brief, mood/look choices, and retry state.

### B03 — Generation races the HUD autosave and reports a false external-edit conflict

- Browser reproduction: type premise and thesis, select Casual & Authentic, immediately click Generate Hooks. The status says Unsaved changes while generation starts. Generation later reports “This project changed in another session. Reload before saving.” There was no other editor modifying this audit project.
- Recovery: wait for All changes saved, then retry Generate Hooks; three real hooks return immediately from the generation cache.
- Cause supported by source: IdeaFloatingHud.tsx does not await a HUD draft flush before `/api/skills/execute`. The server loads a project before the long model call, then saves that same snapshot afterward. An intervening autosave increments the revision, so the output-attachment save rejects the stale snapshot. Cache reuse explains why retry can recover the generated output.
- Suggested fix: flush/await the relevant HUD draft before starting generation. On completion, reload and reconcile only generated fields against a captured input fingerprint and current target; preserve unrelated edits and reject genuine conflicting edits with an actionable comparison. Do not blindly overwrite the current project or weaken revision checks. Surface a recoverable generated result even if attachment conflicts.

### B04 — Casual & Authentic produces contrarian marketing hooks and drops the narrative thesis

- Observed real output: “Never marry your best friend. It completely ruins the contract.” and “Ten years of friendship was just unpaid client onboarding.” These do not match the intimate, sincere birthday thesis entered in the HUD.
- Cause supported by source: IdeaFloatingHud.tsx maps `conversational` to `contrarian`; its generation payload sends `promptText` but omits `thesisText`. Target audience choices are marketing categories, with Creative Pros & Innovators as the default. The default style guide also contributes dark-glass/fast-cut visual language.
- Suggested fix: send the saved narrative thesis, audience intent, and actual project format to the generator; map conversational to a supported conversational tone rather than contrarian. Offer a personal/family audience and make style/mood overrides explicit. Verify the exact birthday case produces sincere relationship-focused options without inventing facts.

### B05 — A successful skill leaves the client on an obsolete revision

- Reproduction: after hooks successfully return, use Idea → Story → Write story. The create mutation fails with “Project changed in another session. Reload before trying again.” The saved project is otherwise idle and no other editor wrote to it.
- Source evidence: `/api/skills/execute` changes target-node status and calls `saveProject`, but responds with `{ success, result, cached }` and no saved project/revision. `apiFetch` updates its revision map only when a response contains a project. The Idea HUD also does not fetch/acknowledge the saved project. This is distinct from the during-generation autosave race in B03.
- Recovery tested: open this saved project in a fresh browser tab; the brief and thesis persist, the conflict state clears, and Write story succeeds. A reload call in the original in-app tab did not visibly reset its local state; browser tooling behavior is not attributed to the app.
- Suggested fix: return and acknowledge the committed project/revision on skill completion; update the UI through the same acknowledged-save path used by other writes. Add a regression flow: save Idea → generate hooks → add Story without reload, and verify status and revisions stay synchronized.
- Later observation: after a successful Motion Take render, Compose Motion also reported a revision conflict and succeeded after reopening in a fresh tab. This shares the symptom but its exact cause is not yet proven: MotionWorkspace already contains a completion-time GET/acknowledgement path, so do not assume the skill-response omission alone explains this case. Instrument render completion, GET acknowledgement, and the next mutation's revision to distinguish a race from another stale writer.

### B06 — Script injects an unrequested social-media call to action

- Real generated final line: “Follow for more love stories.” The story treatment requested an intimate birthday tribute and a final birthday wish.
- Source: ScriptFloatingHud sends no `callToAction` to `skill-beat-scriptwriter`; ScriptwriterInputSchema defaults it to `Follow for more`. The prompt then explicitly requires that call to action.
- Suggested fix: make CTA optional/empty by default, expose it as an author choice, and derive personal-video intent from the story. Preserve the birthday wish as the ending. Test this exact brief against a non-promotional output contract.

### B07 — Reopening a generated Script moves dialogue into Scene Visual Action

- Reproduction: real Draft with AI returned a full script and showed it in Spoken Dialogue. Opened the saved audit project in a fresh tab and reopened Script HUD. Spoken Dialogue was empty (0 chars), while Scene Visual Action contained the entire spoken script including the CTA. The card still showed dialogue from the artifact.
- Source: server skill attachment writes `fullSpokenScript` to `node.artifacts.textContent`, whereas ScriptFloatingHud initializes dialogue from `node.prompt` and visual action from `node.artifacts.textContent`. Its local generation callback temporarily shows the right text, masking the persistence mismatch. The success response also triggers B05.
- Suggested fix: define distinct canonical fields for spoken script and visual action, use them consistently for generation attachment, HUD hydration/save, cards, TTS and downstream scene context; migrate existing generated scripts without discarding script beats. Verify generation → reopen → edit → voice synthesis → scene expansion preserves both fields.
- Manual audit recovery: replaced the empty dialogue with a sincere 30-second birthday narration and replaced visual action with explicit three-part typography direction. This is manual authoring through the real browser/API, not a mocked model pass.

### B08 — Shot/Take cards report hard-coded format and runtime information

- Observed: the 9:16, 30-FPS project showed 2.39:1 in Shot and Take cards. The new empty Video Take reported 4K PRORES / 24 FPS before any video existed. A Motion Take card reported REMOTION TSX / 60 FPS while the real Motion editor said Web / Three.js, 30 FPS, 720×1280, with no source yet.
- Source evidence: CustomVersionNode.tsx contains literal 2.39:1, 4K PRORES and 60 FPS labels. ShotFloatingHud initializes aspect from the canonical project value `9:16`, but option values include display labels; the native select initially displayed its first 2.39:1 option. Selecting Vertical saved `9:16 Vertical` as the override (verified in the API checkpoint), while the card continued to show 2.39:1.
- Suggested fix: separate canonical ratio values from labels and derive card telemetry from the actual composition/probed media metadata. Show “No source” instead of unverified codec/resolution/runtime claims. Test project settings → Shot override → Take/editor/card → export consistency.
- Additional browser evidence: Video HUD listed `SC 01: EXTERIOR`, `SC 02: BIOMETRIC`, `SC 03: BULKHEAD`, fixed 18.5/32/34-second durations, and “100% Pipeline Coverage” for this one-scene birthday project. VideoFloatingHud.tsx contains those literal sample scenes and simulates its Play Sequence time with a local interval; its HUD playback is not proof of actual timeline playback. The real assembly workspace was separately exercised. Replace this sample scene ribbon and readiness claim with actual placements and preflight results.

### B09 — Shot prompt advertises a nonexistent default style reference

- Observed: Prompt & Skills showed `--sref assets/library/anya/three_quarter.png` although this new birthday project had no assets, no Anya character, and no master style reference.
- Source: ShotFloatingHud.tsx falls back to that literal path and always appends `--sref`; it also appends fixed lens/grain/palette language. Similar fallback exists in TakeFloatingHud.
- Suggested fix: omit the reference flag when no real reference is bound, derive prompt constraints from effective direction, and resolve/validate asset paths before advertising a copyable generation prompt. A hard-coded path is not a real continuity reference.

### B10 — Real Motion generation is killed at the CLI time limit

- Browser: Motion Take → Generate from Shot using Antigravity failed, leaving Prepare preview and Render output disabled and no source files.
- Authoritative job: `ad14880d-377c-49af-8061-f3e52b5da014`, status `failed`, error ends `timed out after 120000ms`. Full API evidence is in `motion-generation.json`.
- Cause: the Antigravity runner enforces a 120-second default and terminates the real complete-composition request before it returns. This is confirmed for this job; it does not prove why earlier wizard attempts failed.
- Suggested fix: extend the existing asynchronous Motion jobs with task-specific configurable provider budgets and resumability, retaining the existing cancellation and progress controls; minimize duplicate/irrelevant planning fields in the prompt. Preserve existing source/output on failure. Validate realistic provider latency against supported budgets instead of assuming readiness implies generation will fit.
- Recovery retry: switched Motion model to Codex CLI and submitted a real Generate from Shot retry. Job `3457ca35-d9a2-4750-bd3c-f04525e411d1` also failed after 120000ms, with no source files (`motion-codex-generation.json`). Both model-generation paths remain failed.
- Further recovery passed: authored an actual 30-second birthday typography composition exposing deterministic `window.render(t)`, copied the real synthesized voice WAV into its source folder, and used the browser's Import source folder path. Real import, preview playback, Motion Take rendering, Motion assembly export, ordinary Video import, Video assembly playback/export and DaVinci bundle export succeeded. This must not be counted as model-generated output.

### B11 — Timeout errors dump the entire generation prompt into the UI

- Observed: the failed Motion job displayed the complete serialized production plan, ancestor narration, node IDs, ports, positions, and generation instructions both inline and in a toast. The error dwarfed useful recovery controls.
- Source: `executeProcess` constructs the timeout error from `command` plus `args.join(' ')`; callers display the raw error message.
- Suggested fix: return a structured error code, provider, elapsed time and job ID; show a short actionable timeout message. Keep redacted technical diagnostics behind an explicit details control. Do not put complete prompts into ordinary errors or routine logs.

### B12 — DaVinci preflight gives the wrong recovery instruction before assembly

- Browser reproduction: project has a saved Scene, Shot, Script voice, Video Take and Motion Take, but no Video timeline yet. Header Export → Export DaVinci Bundle returns “Add at least one scene before exporting.”
- Cause supported by source: `/api/export/davinci` uses that generic message when `resolveVideoSequence(project)` returns no placements. This conflates absent assembly/sequence with absent production Scenes.
- Suggested fix: distinguish no Video assembly, no placements, no selected Take, and missing source media; name the actual missing step and provide a link to create/open the Video editor. Blocking delivery is correct; asking for a duplicate Scene is not.

### B13 — Web Motion preview reflows differently from its rendered output

- Observed at the same birthday closing chapter: the small Motion preview overlapped the top labels and footer, while a frame extracted from the real 720×1280 MP4 had clean spacing (`birthday-frame.png`). This composition uses responsive CSS with minimum font sizes, so a smaller viewport changes its layout.
- Source: MotionWorkspace.tsx sets the preview wrapper to a small aspect-ratio box and gives the iframe `size-full`; it does not keep a 720×1280 internal viewport and scale that viewport to the available preview area. Rendering captures at the composition's declared dimensions.
- Suggested fix: give web previews the configured composition viewport, scale/letterbox the outer surface, and forward the same deterministic time/render contract. Verify min-font-size, CSS breakpoints, canvas size, and pixel-based positions match exported frames at several preview dock sizes. The authored source is valid at its declared output size; do not conflate responsive preview reflow with a failed MP4 render.

### B14 — Rendered Motion Take is absent from the direct Video source path

- Browser: Video timeline Add listed the empty Video Take and Scene, but not the real rendered Motion Take. The placement Take chooser also listed only the Video Take.
- Source and executable check: the saved Motion Take has a real MP4 and an `out_media` “Rendered Motion Take” port; Video has `in_media`. Running the actual `isGraphConnectionValid` implementation on those saved nodes returns false (`motion-video-port-check.json`). `allowsReference` only permits footage or media overlays in this media-to-Video branch, excluding `source.motion` and rendered Motion masters. No browser drag rejection is claimed; the actual client validator and menu availability are the evidence.
- Impact: the documented direct rendered-Motion-to-Video path is blocked. Recovery: export the real Motion movie and import it as ordinary footage through the supported Take upload/trim UI.
- Suggested fix: expose real rendered Motion Takes/masters in Video source selection and permit their media ports after validating render freshness and media existence. Ensure the backend creates the intended timeline placement/usage edge rather than an unrelated reference edge. Add real rendered-source → Video placement → reload → preview/export coverage.

## Previs failure: regression evidence and birthday-data reproduction

### R01 — A Previs node crashes the entire canvas

- Prior command: `npm run test:e2e -- e2e/review-fixes.spec.ts`; 7 passed, 2 failed. Both failed while waiting for Find node because the app had rendered its error boundary.
- Error screen: `Cannot read properties of undefined (reading 'storyboardPanels')`.
- Cause supported by source: SpatialDirectorCanvas.tsx now maps Previs nodes to `customVersion` but still supplies the legacy Previs data shape, without `data.node`. CustomVersionNode.tsx destructures `node` and unconditionally reads `node.storyboardPanels`.
- Suggested fix: build the same complete CustomVersionNode data contract for Previs as for other stages, including node, project, callbacks, and version data. Keep Previs-specific callbacks as optional additions. Add a type-checked discriminated contract so a component mapping change cannot leave stale props. Verify both Previs HUD and card Add Take paths after reload.
- Birthday-data reproduction completed: duplicated the finished audit project through the UI, named the copy “Birthday Previs Crash Audit” (`project_qvLLZmQpLrSm`), then clicked Shot → Add Previs. The browser immediately rendered Studio Exception Caught with the same `storyboardPanels` error. Console stack identifies CustomVersionNodeComponent. `previs-crash.json` preserves the saved Previs record and reproduction metadata. The original birthday project and exports remain intact.

## Coverage and practical limits

| Flow stage | Outcome | Evidence |
| --- | --- | --- |
| Exact initial brief → guided story setup | Failed in browser on three attempts | B01/B02; independent real story API succeeded after 55.2 s |
| Studio Idea/Story/Script generation | Real responses returned, with content/persistence/revision defects | B03–B07; saved checkpoints and browser reopen |
| Manual Story → Script → Scene → Shot → Takes | Passed through browser/API writes | Original project `xa8Bngjj` and saved checkpoint |
| Voice synthesis and audio playback | Passed | Real 20.120499-second PCM WAV, 44.1 kHz stereo, browser readyState 4 / paused=false |
| Antigravity/Codex Motion generation | Both failed at 120 s | B10 and both saved job responses |
| Manual birthday source import, preview and Motion Take render | Passed | Two real source files, real playback, probed H.264/AAC output and extracted frame |
| Motion assembly playback, MP4 and editable-source export | Passed | 900-frame placement, real MP4 and portable source bundle |
| Direct rendered Motion → Video source path | Blocked | B14, real saved-node validator result and menu inspection |
| Ordinary Video upload/trim, assembly playback and MP4 export | Passed after chooser recovery | Confirmed browser trimmer and imported media; probed final Video MP4 |
| DaVinci bundle creation | Passed | Browser Export Complete, parsed FCPXML, existing relative media and matching manifest |
| Previs creation | Fatal canvas crash on isolated copy | R01 and `previs-crash.json` |
| Persisted output after reopening | Passed for the recovered project | Original project reopened and closing birthday frame visible at 22.5 s |

This is not a clean automated end-to-end pass: the successful delivery required explicit manual story/script corrections, source authoring/import, and reopening after conflicts. The guided Mood/Look steps were not reached after their upstream failure. ComfyUI image/video generation was unavailable because the configured real provider was offline. Asset binding was not exercised in this typography-only recovery. Native Resolve import, personal-photo likeness/continuity, and every alternate graph branch are not claimed as tested.

Outputs are recorded in `output-evidence.json`, `motion-assembly-output.json`, `video-assembly-output.json` and `davinci-evidence.json`. The editable source bundle is `/Users/ankushjamdagani/Movies/VS_Projects/untitled_video_project/exports/composition/72f9902a-0bb8-4830-9152-42faf6198bf9`. The isolated crash project is clearly named Birthday Previs Crash Audit; the original project contains no Previs node.

`final-verification.json` records live completed jobs, the original project's revision and lack of Previs nodes, hashes of the three real MP4s, and all four nonempty agy review artifacts. Progress-poll JSON files are historical observations; the last Video job became a successful cached prepare after its already-verified MP4 export. The cached prepare retained a “Starting…” message despite status complete and a functioning preview; this is an additional status-copy inconsistency, not an unfinished render.

## Environment and content observations

- Configured ComfyUI endpoint is `http://127.0.0.1:8188`; a real connection attempt could not reach it. Do not count generated images/video as tested until a real provider is available. Suggested recovery: connect an existing provider through AI Providers and verify installed workflow/model requirements, or deliberately import real source media. Installing a new runtime is outside this audit.
- The three independently generated concepts interpret “friends of 10 years” as a separate friend group. The brief is ambiguous; this is a content-fidelity risk rather than proof of a parsing bug. Suggested improvement: confirm the relationship history or make assumptions visible before generating detailed concepts.
- Rename produced two identical success toasts in the browser. Low-impact observation; root cause not yet traced.

## agy review

The requested read-only agy review completed successfully; the raw review is in `agy-review.md`. It independently checked B01, B02, B03, B04 and R01 against source and confirmed the empty-state recovery defect, autosave race, tone mapping/context omission, and Previs data-contract mismatch.

Supplemental review completed in `agy-supplemental-review.md`: agy assessed supplied runtime/source evidence for B01–B09 and R01, agreed with the diagnoses and suggested fixes, and explicitly reclassified B01's timeout explanation as a hypothesis. It also required field-level conflict protection after generation and migration safeguards for existing mixed dialogue/action data. Preserve ambiguous existing data instead of guessing based only on text heuristics.

`agy-final-review.md` covers B10–B13 and the uncertain post-render conflict. `agy-delivery-review.md` covers B14 and the additional fictional Video HUD scene/readiness/playback evidence under B08. All four review processes completed successfully. Later reviews were constrained to the supplied evidence and made no source edits. The reviewer agrees with the proposed fixes; source-menu omissions and graph-validation restrictions are separate UI implementations and both need correction, rather than assuming the menu necessarily delegates to the validator.

Review reconciliation:

- Retain uncertainty for B01. The reviewer calls timeout inevitable from a 55.2-second success against a 60-second limit, but that is not proof of the individual browser failures. Capture request-level errors/elapsed time before declaring an exact root cause. A configurable longer budget or async job flow is a reasonable mitigation; cache in-flight deduplication already exists.
- Do not treat `node?.storyboardPanels` alone as a Previs fix: many later node accesses remain. Repair the full data contract and use a typed union for all canvas node kinds, including frames.
- The review's `-g "Previs"` validation command will not run all nine tests, so “9 passed” cannot be its expected result. Run the complete review-fixes spec, or explicitly match both upper- and lowercase Previs tests.
- An ideation-only initial graph is an intentional project shape according to current README; it is not itself an implementation bug. Test the documented incremental creation path instead. Empty timelines require an explicit assembly; validate discoverability and creation rather than assuming that no initial timeline means a defect.

Suggested repair order: restore the Previs data contract (R01); fix revision acknowledgement/races and Script storage (B03/B05/B07); unblock honest wizard recovery (B02) and realistic generation budgets (B01/B10); then correct context/tone/CTA, factual telemetry, reference validation, delivery guidance, preview scaling and direct rendered-source use (B04/B06/B08/B09/B11–B14). Validate the full recovered birthday scenario again after fixes, without substituting cached or manually authored output for failed generation.
