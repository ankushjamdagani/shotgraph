# Shotgraph filmmaking readiness review

25 November 2026 · reviewed worktree at `86a918f`, including existing uncommitted changes.

## Verdict

**Shotgraph is useful for short visual experiments, motion graphics, rough previs and assembling imported/generated clips. It is not yet a dependable filmmaking system across genres.** Its graph, media handling, history and delivery foundations are substantially stronger than its creative model. The central problem is that the interface speaks filmmaking while much of the generation still speaks creator advertising: hooks, narration, cards, preset optics and rhythmic montage.

Do not solve this by adding more mood cards. First make every existing choice affect the actual execution, then introduce screenplay, continuity, camera, sound and delivery contracts that can express a film without forcing a house style.

## Scope and confidence

This is one reviewer applying directing, screenwriting, cinematography, production design, script supervision, editing, VFX, sound and post-production perspectives. It is not an independent panel of working professionals or a formal Impeccable multi-agent critique.

Evidence combines current source inspection, live desktop inspection of Projects, creation and an existing sci-fi studio, executable deterministic probes, all unit tests and selected browser/API regressions. No application implementation was changed. Existing user-authored changes were retained. Test projects used the existing disposable fixtures. Opening the existing project can update its recent-opened record; its creative content was not edited.

**Limits:** no new live LLM quality benchmark, installed ComfyUI model comparison, native Resolve/Blender session, surround mix, feature-length stress test, exhaustive accessibility/performance audit or independent validation of every provider/model combination. Mocked provider tests establish orchestration, not generated artistic quality. Earlier birthday/sci-fi audits are historical context; findings repaired in current code are not repeated as current defects.

## 1. App flow suitability

| Stage | Present capability | Filmmaking assessment |
| --- | --- | --- |
| Brief and development | Guided concepts, custom input, mood/look selection, manual fallback | Good low-friction starting point. Missing project intent, genre/subgenre, form, audience/rating, language and production constraints as canonical fields. |
| Story | Dedicated narrative arc skill, structure/pacing, variants | Useful treatment scratchpad. No structured character objectives, dramatic beats, theme tracking or continuity bible. |
| Script | Dialogue and visual action, timed generated beats | Narration-first. Cannot reliably represent a dramatic screenplay with multiple speakers, performance, silence and scene headings as typed data. |
| Scene and coverage | Assigned/placed/ready shot distinctions, duration, storyboard, assets | Useful foundation. Coverage is a count, not evidence of matching eyelines, actions, geography or editable performance coverage. |
| Shot and takes | Optics, movement, local direction, references, imported or generated media, variants | Useful controls, but parallel prompt paths disagree and several settings are decorative or contradictory. |
| Previs and motion | Three.js/Blender bridge, editable web/Remotion source, rendering | Useful blocking/motion sandbox. Rendering a composition is not proof of photographic realism, correct action or continuity. |
| Edit | Canonical frame-based timeline, trims, splits, transitions, audio/overlay/text lanes | Good rough-cut base. Not a full editorial environment for picture/sound finishing. |
| Delivery | Real-media preflight, MP4, source bundle, FCPXML/EDL/SRT | Useful NLE handoff. Not a verified cinema/broadcast mastering pipeline. |

### Workflow changes to prioritize

1. Offer **Narrative film / Documentary / Animation / Music video / Commercial / Motion graphics** intent before AI expansion. Keep manual screenplay/media entry available without an engine.
2. Capture runtime, rational frame rate, frame shape, language, output intent and constraints before story generation. Creation currently offers 15/30/60 seconds and three aspect ratios; broader backend support is not a usable creation flow.
3. Separate Story development, Scene/coverage, Takes and Edit/finish workspaces, with the graph available as a relationship view. In the inspected 1600×900 studio, graph, preview and timeline compete for space; cards become tiny while much of the timeline inspector remains empty.
4. Provide one next-action/readiness list: missing screenplay, missing coverage, missing sources, stale takes, audio gaps and delivery blockers. Avoid asking the filmmaker to infer completion from graph topology.
5. Provide a resolved shot plan with provenance: show exactly which project/scene/shot values won and what the generator will receive.

Sources: `client/src/components/project/NewProjectWizard.tsx`, `client/src/components/ui/project-settings-fields.tsx`, `client/src/components/canvas/SpatialDirectorCanvas.tsx`, `server/src/services/directorSequence.ts`.

## 2. Taste settings, mood and visual options

**Mood options are reasonable starting vocabulary. Taste and visual options are too narrow and inconsistently connected for filmmaking.**

The six moods cover calm, warmth, energy, tension, playfulness and atmosphere, plus custom text and AI suggestions. Keep them. A film also needs mood progression: a scene can move from safety to dread, and an uplifting ending does not require warm light throughout.

The four look choices—Liquid Glass, Editorial 35mm, Pop Kinetic and Cyber Noir—mix UI materials, film texture, graphic design and a genre-coded environment. They are useful examples, not an adequate visual system. The Taste HUD introduces another list, including Analog 16mm and Hyper-Clean Tech, while the analyzer/mixer schemas permit only four different archetypes.

| Finding | Impact | Required correction |
| --- | --- | --- |
| **F01 · P1 · Grain and lighting overrides disappear during resolution** | HUD saves `grainIntensity` and `lightingMood`; `resolveCompositeStyle` merges neither. Changing them produces identical resolved tokens. | Give these fields typed units and downstream consumers, or remove the controls until supported. Use `??` for zero-valued defaults; the HUD's `grainIntensity || 45` also turns saved zero into 45. |
| **F02 · P1 · Mood/look are omitted from external synthesized prompts** | The external prompt route appends effective direction to `styleGuideMd`, but the synthesizer reads only `styleTokensJson`. Different mood/look instructions can produce identical prompts. | Use one resolved creative plan in the HUD, external synthesis, ComfyUI and Motion paths. Preserve actual scene/shot overrides. |
| **F03 · P2 · Preset IDs and schema vocabulary disagree** | HUD IDs `analog_16mm`/`hyper_clean` are not built-in registry presets; absent a custom preset file, lookup returns null and resolution uses the first default preset. A chosen label can silently mean Liquid Glass. | One catalog with stable IDs; reject unavailable presets instead of silently substituting another look. |
| **F04 · P1 · No coherent cinematic look contract** | Palette is background/card/accent/text, motion is easing/overshoot, and typography is mandatory. Light motivation, contrast, exposure, lens/sensor, texture and grade intent remain prose or presets. | Separate photographed image, art direction, titles/graphics and sound. Allow monochrome, deep focus, naturalism, stylization and deliberate imperfections. |

Sources: `client/src/components/canvas/hud/TasteFloatingHud.tsx:25`, `server/src/services/projectRegistry.ts:465`, `server/src/services/projectRegistry.ts:500`, `server/src/skills/taste/skillTasteAnalyzer.ts:17`, `server/src/index.ts:2014`, `server/src/skills/prompt/skillPromptSynthesizer.ts:79`.

### Proposed creative controls

Use progressive disclosure, not a giant preset menu:

- **Dramatic intent:** genre and subgenre, tone, POV, realism level, emotional start/end, scene objective and tension. Genre suggests defaults; it must not forbid other treatments.
- **Cinematography:** frame shape, shot size, lens and sensor context, aperture/focus, shutter, camera support/path, blocking, eyeline, screen direction and motivated lighting. Distinguish camera movement from subject movement.
- **Production design:** era/place, architecture, palette by set/wardrobe/props, weather/time, character costume and state.
- **Image treatment:** contrast, saturation, grain/halation, exposure and highlight intent; declared working/output color handling when implemented.
- **Sound:** point of audition, dialogue/ambience/Foley/score intent, silence and dynamic range. Delivery loudness belongs to a destination profile.
- **Scope:** project → sequence/scene → shot overrides, with visible provenance and a reset/inherit action. Approval should freeze a version of the plan used for a take.

## 3. Configuration, logic and genre versatility

### Confirmed logic defects and contract mismatches

P1 means likely to invalidate creative intent or block a required film workflow. P2 means significant limitation or misleading behavior with a workaround. These are filmmaking priorities, not security vulnerability ratings.

| ID | Priority | Evidence and consequence | Fix and acceptance check |
| --- | --- | --- | --- |
| F05 | P1 | Default creative enrichment injects Alexa 65, anamorphic lenses, f/1.8, volumetric atmosphere, 4:1 lighting and “60fps” into a selected 24-FPS f/8 static shot. Prompt contradicts its own technical metadata. | User intent wins. Resolve conflicts before emitting a prompt. A 24-FPS, f/8, no-haze test must contain no unsolicited 60fps/f/1.8/haze directive. |
| F06 | P1 | `normalizeMotionMove('none')` returns `pop`; unknown visual types become `motion_card`. Silence/stillness and narrative scenes are coerced into motion graphics. | Explicit `none` support; preserve valid values and reject unknowns. Test locked-off drama and a completely silent beat. |
| F07 | P1 | Script schema accepts negative start/duration and has no aggregate timing/word-count consistency check. “Millisecond-timed” skill is an assertion, not a validated schedule. | Enforce finite positive durations, ordering/overlap policy, runtime totals and speech feasibility; permit intended pauses and overlaps. |
| F08 | P1 | FCPXML accepts 24/25/29.97/30/60; 23.976 is rejected. Timeline rate helper special-cases only 29.97. Settings similarly omit 23.976. | Carry a rational timebase through project, render and interchange; test 24000/1001 plus long-duration sync. Current 29.97 NDF output is explicitly NDF, not evidence of drop-frame support. |
| F09 | P1 | ComfyUI import maps prompt/reference/seed/output only. Duration, FPS, dimensions and negative prompt have no declared binding. Shot plan enters job identity, but requested timing/optics are not thereby applied to graph parameters. | Add optional typed bindings with workflow capabilities and preflight. A saved 48-frame/24-FPS request must set supported workflow inputs or clearly report unsupported settings. |
| F10 | P2 | External synthesis always passes `shotType: 'medium_shot'`; shutter/elevation/lighting HUD values are not passed to its schema. HUD copyable prompt uses a separate template. | Generate all presentation strings from one plan; compare same-shot outputs across HUD/external/ComfyUI. |
| F11 | P2 | `creativeSkills: []` auto-selects three skills rather than disabling enrichment. Catalog selection can imply directives not actually appended. | Distinguish unspecified auto selection from explicit empty selection. Report only directives actually used. |
| F12 | P2 | Taste mixer permits an empty references array, then crashes dereferencing a missing reference. Unknown reference IDs silently fall back. Only palette/motion negatives are merged. | Require references, validate IDs and define constraint conflict/merge rules across every chosen source. |
| F13 | P2 | Asset generator accepts Flux/ComfyUI/generic but emits Midjourney flags in `fullString`; environment/prop categories receive “Character turnaround portrait.” | Separate platform adapters and category-specific framing. A Flux environment must contain neither portrait anatomy instructions nor Midjourney flags. |
| F14 | P2 | Duration metadata says four seconds while the default Runway prompt requests five; generic platform falls back to Runway. | Show requested versus supported duration and adapter selection explicitly. Do not silently substitute a platform. |

Sources: `server/src/skills/external/creativeSuite.ts:184`, `server/src/skills/script/skillBeatScriptwriter.ts:5`, `server/src/skills/export/skillFCPXMLBuilder.ts:5`, `server/src/domain/timeline.ts:20`, `client/src/components/project/ProjectSettingsModal.tsx:58`, `server/src/services/comfyWorkflows.ts:13`, `server/src/index.ts:2016`, `server/src/skills/taste/skillTasteMixer.ts:5`, `server/src/skills/asset/skillAssetGenerator.ts:125`.

### Genre assessment

These are source-based suitability judgments, not newly generated and screened films. Imported footage can support any subject; that does not establish genre-aware generation.

| Genre/form | Current suitability | Main missing capability | Acceptance scene |
| --- | --- | --- | --- |
| Motion graphics / branded explainer | Closest fit | Resolve prompt/config inconsistencies and explicit delivery intent | Narration and graphics match timing without unwanted effects. |
| Personal tribute | Usable with manual direction | Preserve facts, personal intent, ending and custom music/pauses | Birthday wish survives; no invented history or promotional CTA. |
| Drama / romance | Weak generation fit | Character-specific dialogue, subtext, performance, coverage and silence | Two-person conversation with OTS/reverse coverage and reaction holds. |
| Thriller / horror | Weak | Controlled withholding, negative space, sound perspective and tension arc | Locked shot with deep shadows and silence; no forced pop/boom/beauty rim. |
| Comedy | Weak | Setup/payoff, performance timing, reaction cuts, pauses | Awkward two-shot holds long enough for a joke to land. |
| Action | Previs foundation only | Spatial geography, stunts, cause/effect, impact and motion continuity | Pursuit preserves axis, character positions and exit/entry direction. |
| Sci-fi / fantasy | Visual experimentation fit | World/prop consistency, character state, plates and VFX turnover | Same character, costume and prop survive three angles and different lighting. |
| Historical / period | Weak | Era-specific design bible and anachronism constraints | Wardrobe, signage, architecture and props remain in the chosen period. |
| Documentary | Imported assembly fit; generation weak | Source attribution, verified claims, transcript-led edit and interview logs | Every factual statement traces to approved source material. |
| Animation | Motion graphics fit; character filmmaking weak | Character rigs/model sheets, acting, lip-sync and intentional non-realism | Stylized/nonhuman cast is allowed without photorealism/anatomy guards fighting it. |
| Musical / music video | Basic montage sketch | Score structure, exact musical sync, choreography and performance | Edit follows an irregular cue/tempo map rather than a fixed 120-BPM pattern. |
| Experimental / slow cinema | Poor default fit | Non-narrative structure, long takes, silence and unrestricted form | A 90-second still shot requires no hook, narration, cards or compulsory resolution. |

## 4. Prompts and skills

### F15 · P1 · Scriptwriter models spoken content rather than a screenplay

The persona is “elite short-form video editor”; its vocabulary is talking heads/cards/kinetic text/B-roll/3D objects. Beats have one `spokenVoiceover`, not typed character dialogue, slugline, action, parenthetical, simultaneous speech or performance objectives. Speaking rate stays approximately 2.4 words/sec even when the input changes WPM. Current Script HUD supplies parent context truncated to 4,000 characters and runtime, without a structured cast/scene/genre plan. This is especially restrictive for longer stories and ensembles.

**Fix:** retain this skill for narration/explainers; add a screenplay contract and film-specific writer/editor skills. Validate a silent scene, ensemble dialogue and a non-English scene independently of the voiceover path. Source: `server/src/skills/script/skillBeatScriptwriter.ts:64`, `client/src/components/canvas/hud/ScriptFloatingHud.tsx:74`.

### F16 · P1 · Skill names overstate implementation

The external catalog contains repository URLs, summaries and local directive strings. This code does not load or execute those upstream skills. “Facial geometry locked,” “strict seed consistency across models,” “100% aesthetic harmony” and “two-layer defense” are prompt prose, not measured guarantees. Asset identity is described/referenced, not verified across shots.

**Fix:** label these as local prompt recipes; record versions/provenance and actual applied directives. Add continuity review and reproducibility metadata. Use “reference supplied” rather than “identity locked.” Source: `server/src/skills/external/creativeSuite.ts`, `server/src/skills/asset/skillAssetGenerator.ts:122`.

### F17 · P2 · Reference analysis can imply unseen evidence

Taste analyzer passes title, URL/path and optional notes/transcript to a text runner. It does not itself decode video, sample frames, inspect a waveform or measure cuts. Without notes it invents a creator-video framing in the prompt. A path string is not evidence that the model watched the reference.

**Fix:** mark analysis as notes-only unless media was actually inspected. Store sampled frames/timecodes and extracted evidence, or request observations instead of claiming analysis. Source: `server/src/skills/taste/skillTasteAnalyzer.ts:56`.

### F18 · P1 · Negative guards suppress valid artistic choices

Blanket prohibitions include cartoonish rendering, floating objects, warped perspective, missing limbs and text overlays. Depending on genre and character design, these can be intended. “Editorial” also conflates 35mm/anamorphic/16mm looks. A style preset must not silently veto a fantasy character, disabled character, title card or animation treatment.

**Fix:** split technical defect prevention from creative exclusions; make each scope-aware and overridable. Author intent wins. Source: `server/src/skills/prompt/skillPromptSynthesizer.ts:137`, `server/src/skills/asset/skillAssetGenerator.ts:77`.

### Prompt architecture to adopt

Use one typed plan: brief and canon → scene objective and blocking → shot/coverage plan → resolved image/sound treatment → model-capability adapter → generation request → technical and human creative review. Keep reference material separate from executable instructions. Store the plan, prompt, model/workflow/version, seed where supported, reference hashes and output metadata with each take.

Add specialist skills for screenplay development, coverage/continuity review, production design, VFX turnover, sound spotting and delivery QC. Each needs explicit inputs, outputs and failure behavior. The current registry's Zod input/output checks are a good foundation; extend them with semantic checks and creative acceptance cases rather than more adjective-rich templates.

Provider names and model versions in prompts are hardcoded historical labels. This audit does not certify their current external capabilities. Capability claims should come from maintained, versioned adapters and verified local workflow metadata.

## 5. Department reviews and remaining production gaps

| ID | Department | Finding | Required development |
| --- | --- | --- | --- |
| F19 · P1 | Director / script supervisor | No canonical continuity ledger for character states, handedness, props, wardrobe, geography, story time or performance intent. Textual asset anchors cannot enforce matching action. | Scene/shot state snapshots; continuity checklist and approval; intended versus accidental discontinuity. |
| F20 · P2 | Cinematographer / previs | Blender bridge uses an approximate FOV-to-lens formula and hardcodes a three-second scene end even with later camera keyframes. Fixed three-point lights are a demo rig. | Sensor-aware projection, coordinate/scale tests, duration from plan/keyframes and explicit lighting/blocking export. Native Blender verification remains necessary. |
| F21 · P1 | VFX artist | VFX controls are chiefly graphic overlays. Blend mode is stored on VFX metadata but absent from the canonical timeline layer schema; no demonstrated end-to-end screen/multiply/additive behavior. | Implement/render/test blend modes or mark them planning-only. For film VFX add plate/camera/lens data, handles, masks/track data, color/alpha conventions and shot/version turnover. |
| F22 · P1 | Sound designer | Earshot cue helper ignores its script and returns the same drone, boom, click and whoosh. These are cue descriptions, not generated Foley audio. | Timecoded spotting from action and environment; editable sources, point of audition, ambience beds, silence and cue approval. |
| F23 · P1 | Re-recording mixer | Taste LUFS/ducking values are not wired into the active timeline export path. A separate `duckAndMasterAudio` helper has no call sites and lowers music by a fixed amount, not speech-triggered ducking. Timeline supports gain/fades, not a full mixer. | Meter actual rendered audio; destination-specific loudness/peak checks, dynamics, panning, buses/stems and QC. Keep film dynamics distinct from social presets. |
| F24 · P2 | Dialogue / performance | Voice controller/takes are robust, but the contract is one voice/settings and one text source per request. It is not a typed multi-character performance, ADR or lip-sync system. | Speaker/cast mapping, line takes, pronunciation and performance notes, alignment and scene timing. Existing language/direction fields are useful. |
| F25 · P1 | Editor / post supervisor | Canonical timeline has a single primary sequence plus layers, only dissolve/fade-black transitions and no typed retime curve/source timecode/color pipeline. Motion/web output uses H.264; media import often transcodes to H.264 4:2:0. Source originals are retained, but that does not establish a source-accurate conform. | Define offline versus master intent; proxies/relink to originals, rational timebases, source timecode/reel identity, handles and verified interchange. Add managed color and higher-fidelity output when required. |
| F26 · P2 | Producer / assistant editor | No demonstrated feature-scale validation, shot approval roles/notes, production breakdown/schedule, media-rights ledger or collaborative locking. Timeline caps 1,000 placements; Motion config caps one hour. | Publish supported scale and local-single-user scope. Add search/filter/shot lists and measured long-project tests before promising feature production. |

Sources: `server/src/services/projectService.ts:55`, `server/src/bridges/blenderBridge.ts:23`, `server/src/domain/timeline.ts:3`, `client/src/components/canvas/hud/VfxFloatingHud.tsx:45`, `server/src/skills/external/creativeSuite.ts:229`, `server/src/runners/mediaRunner.ts:141`, `server/src/domain/voiceContracts.ts:59`, `server/src/services/mediaService.ts:54`, `server/src/services/motionRuntime.ts:222`, `server/src/domain/motionComposition.ts:7`.

### What is already worth keeping

- Canonical frame-based timeline shared by preview, rendering and handoff; independent Video and editable Motion outputs.
- Version families, project history, atomic/revision-guarded saves and input-aware result attachment that protects concurrent edits.
- Actual media probing, validated references, stale-take tracking, loopback/provider checks and real-source export preflight.
- Dedicated immutable Voice takes with fingerprints, normalized audio and persisted performance settings.
- Explicit generation errors and budgets; current Story failure preserves authored text. These are meaningful improvements over the earlier audit snapshots.

The engineering is not uniformly “vibe coded.” Creative contracts and truthful control behavior are the largest remaining weaknesses.

## 6. Validation evidence

| Check | Result | Meaning |
| --- | --- | --- |
| `npm run check` | Passed, server and client | Types compile. |
| `npm test` | 165 server + 26 client tests passed | Initial restricted run failed one local-listen test with EPERM; rerun with loopback permission passed all 191. |
| Selected Playwright suites | 17 passed in approximately 1.4 minutes | Creation/recovery, selected Story/Script fixes, shot aspect/reference propagation, real Motion render placement, audio export and mocked-provider Voice orchestration. |
| `npm run build` | Passed | Bundles build; Vite warns about >500-kB chunks, including ~1.37-MB main JS before gzip. This is a measurement, not a runtime performance verdict. |
| Deterministic probes | Defects reproduced | Results below and in `probe-results.json`. |
| Live desktop inspection | Projects, creation and existing sci-fi studio inspected | Confirms actual presentation and information density, not fresh generation quality. |

### Probe results

1. Changing only `styleGuideMd` between bleak drama and joyful musical leaves the external prompt unchanged.
2. Changing grain 0→100 and lighting Night→Day leaves resolved tokens unchanged.
3. Selected f/8 / 24 FPS produces a prompt also containing f/1.8 / 60fps.
4. Explicit `none` motion becomes `pop`; unknown dramatic visual becomes `motion_card`.
5. Negative script start/duration values are accepted by the output schema.
6. Empty references pass mixer input validation then throw a TypeError.
7. Funeral and car-chase Foley cue arrays are identical.
8. Explicit empty skill selection applies three recipes.
9. 23.976-FPS FCPXML input is rejected.
10. Flux environment asset gets character portrait language and Midjourney flags.

Run `node --import tsx audits/2026-11-25-filmmaking/probes.ts` to reproduce. The probes do not call paid models or edit project content. Logs and source are retained alongside this report.

Selected suites: `genesis-wizard`, `scifi-audit-fixes`, `shot-aspect-ratio`, `prompt-references`, `timeline-audio-export`, `voice-generation`. These are selected regressions, not a run of every E2E file.

## 7. Recommended implementation order

### First: make the controls truthful

Fix F01/F02/F03/F05/F06/F09/F10/F11/F13/F14. Deliver one resolved creative plan and shared adapters. Eliminate silent fallback and contradictory optics. Every exposed field must be applied, explicitly planning-only, or visibly unsupported.

**Exit check:** the same shot agrees across saved data, HUD, copied prompt, workflow inputs and rendered metadata. Changing mood, light, framing or duration changes the supported execution fields. “None” really means none.

### Next: support actual film grammar

Introduce typed screenplay, cast/character bible, scene objectives, blocking, coverage and continuity. Keep narration and motion graphics as separate supported modes. Add genre-specific acceptance scenes from section 3, including mixed genres and deliberately unconventional treatment.

**Exit check:** a three-scene dialogue short can preserve cast, props, geography, silence and performance coverage without converting everything to narration/cards.

### Then: strengthen editorial and departmental handoff

Add rational frame rates, source identity/conform, VFX handles/plates and sound spotting/stems. Define the exact fidelity supported by MP4 and FCPXML exports. Verify a real Resolve round trip and native Blender camera export with measured frame/time/transform comparisons.

**Exit check:** original-to-cut relink is exact; audio remains aligned; selected effects survive or are explicitly baked; the bundle states output color/audio intent and limitations.

### Finally: qualify scale and artistic quality

Run fixed briefs across the genre matrix with real providers and human screening. Measure constraint adherence, identity/continuity, dramatic intent, editability and sound—not just render success. Test 10-minute and feature-scale projects with realistic media counts, missing files, interrupted jobs and history restoration.

**Product decision:** position the current app as a short-form development/previs/rough-cut studio until these gates pass. More presets alone will not make it a film production system.
