# Voice nodes and pluggable speech generation

Status: implemented and reviewed 2026-11-25. Automated validation passed. Live Gemini synthesis and qualitative listening remain pending server credentials.

## Purpose and agreed scope

Replace robotic narration with hosted expressive speech, starting with Gemini on its free tier. No local model download is required. Make generation providers pluggable so Groq Orpheus and ElevenLabs can follow. Put performance settings and takes in a dedicated Voice node; Script remains the source of spoken words. Architectural correctness takes priority over backward compatibility. Preserve user media through explicit migration, while replacing obsolete APIs and data representations.

This document is the implementation handoff. A model can resume using the task IDs below without the chat history. Paths are relative to repository root. Check off tasks only after their acceptance criteria pass, and record implementation files, checks, and remaining issues in the handoff log.

## Architectural priority — mandatory for all tasks

The user explicitly requires a correct implementation without compromises for backward compatibility. This overrides compatibility language in earlier chat messages and the original planning baseline.

- Build one canonical voice model, API, and generation path. Remove obsolete routes, aliases, preset contracts, and duplicated caller logic when their replacements land; update all first-party consumers in the same change.
- Historical project formats are migration inputs, not alternate runtime models. Use a versioned, atomic, idempotent migration with recoverable original data. Reject unsupported/ambiguous input with an actionable migration error rather than guessing.
- Preserve recorded media, provenance where known, and the audible timeline edit through conversion. Data preservation does not require retaining Script-owned audio or old placement semantics in the runtime.
- Choose stages, ownership, ports, and audio encoding for their actual meaning and measured requirements. Existing types and 44.1 kHz stereo output are observations, not constraints on the target design.
- Reuse components only where they satisfy the new invariants. Do not keep system speech, HyperFrames TTS, or compatibility adapters solely because they already exist.
- Completion requires removal of superseded first-party flows and tests that enforce the new invariants. Tests for obsolete behavior must be replaced, not used to justify preserving it.

## Current flow: verified source map

| Area | Current behavior | Source |
| --- | --- | --- |
| Script editor | Stores speaker and one of four hard-coded system voice presets. Saves the beat, then posts text and voicePreset. The handler is named handleSynthesizeKokoro despite the actual engine. | client/src/components/canvas/hud/ScriptFloatingHud.tsx |
| Action registry | audio.synthesize_voice posts to the same endpoint. It merges a returned node into a potentially old local project rather than applying the returned canonical project. | client/src/services/actionRegistry.ts |
| Voice API | GET /api/voice/presets returns local presets. POST /api/projects/:id/nodes/:nodeId/synthesize-voice accepts text/voicePreset, synthesizes, then writes audioUrl, transcript, and duration onto the target node. For Script it also assigns prompt. | server/src/index.ts, voice routes near line 1945 at analysis time |
| Actual synthesis | macOS say, with fallback to the default installed voice, then FFmpeg to 44.1 kHz stereo WAV. Preset descriptions do not affect delivery. Same node always writes assets/voice/<nodeId>_voice.wav, overwriting earlier performance. | server/src/services/voiceService.ts |
| Other TTS path | A separate HyperFrames runner exposes a Kokoro CLI helper; the script synthesis route does not call it. | server/src/runners/hyperframesRunner.ts |
| Graph | stage voice is labeled Sound. The root Add menu exposes Sound. Script already has out_audio, but getDefaultPortsForType has no dedicated voice-generation case. | client/src/components/canvas/graph/graphCreation.ts; server/src/services/graphEngine.ts |
| Voice editor | Canvas HUD dispatch has no voice case and falls through to IdeaFloatingHud. Cards group voice and sound together. | client/src/components/canvas/SpatialDirectorCanvas.tsx; client/src/components/canvas/graph/GraphNodeCard.tsx |
| Sound sources | Imported timeline audio creates assembly.sound nodes at stage voice. They are generic media sources, not synthesis controllers. | server/src/services/assembly.ts; server/src/index.ts import routes |
| Timeline | Sound layers reference nodeId and resolve artifacts.audioUrl. Existing evaluation includes source trim, start, duration, layer/lane gain, mute, and explicit fades. Usage edges are derived from timeline documents. | server/src/domain/timeline.ts; server/src/services/workingCutSequence.ts; server/src/services/assembly.ts |
| Playback/export | Runtime resolves audio sources; preview player handles audio; timeline export already renders sound layers. Content identity depends on source files' path, size, and modification time. | server/src/services/timelineRuntime.ts; client/src/components/timeline/timelinePlayer.ts; server/src/services/timelineContentIdentity.ts |
| Persistence | VersionNode types are duplicated on server/client; project schema is v4 with passthrough fields. Project saving already has serialization/history machinery. | server/src/services/projectService.ts; client/src/types.ts; server/src/services/projectValidation.ts; server/src/services/fileSafety.ts; server/src/services/projectFormat.ts |
| Generation utilities | GenerationCache persists JSON results with in-flight deduplication; it does not validate cached media files. GenerationPolicy currently covers story/script/motion, not voice. | server/src/services/generationCache.ts; server/src/services/generationPolicy.ts |
| Tests | Voice unit tests mock processes, so do not establish naturalness. An existing E2E test verifies exported audio and configured fades using a real tone. | server/test/services/voiceService.test.ts; e2e/timeline-audio-export.spec.ts |

Additional risks: a provider call must not attach to a stale project snapshot; generic voice/sound renaming must not relabel imported music as generated narration; script direction includes visual look, which should not be blindly sent as vocal direction.

## Target behavior and decisions

1. Script → Voice performance controller → immutable audio take source → Video/Motion timeline → Export.
2. Use explicit types gen.voice for the controller and source.voice for completed full takes. Generic sound is a separate audio-source type. In T01 choose and document semantically correct stages, updating stage unions and dispatch consistently; do not retain the voice/Sound stage conflation to avoid schema changes. Migrate old untyped nodes into explicit types.
3. Controllers are project-root nodes (parentId null). One explicit Script context edge supplies the transcript. Takes are children of the controller. This preserves documented ownership versus usage semantics; update docs/node-relationships.md accordingly.
4. One linked script per controller in v1; multiple controllers may reference a script. Also allow a standalone, explicitly selected manual-text mode. Do not silently switch into manual mode when a script is deleted.
5. A Voice controller stores selectedTakeId, but timeline placements reference immutable take node IDs. Changing the controller's selected take never changes an existing edit. Provide an explicit replacement action for a placed take.
6. The controller exposes selection through a take reference, not a duplicate authoritative audioUrl. Preview and graph consumers resolve selectedTakeId through one resolver. Timeline placement of a controller must resolve to its selected take before writing the timeline. Reuse derived timeline usage edges; do not use them as script-source relationships.
7. Script's Generate voice action saves edits, creates/reuses its linked controller, and opens the Voice HUD. Migrate direct Script audio into immutable take sources and rewrite references before normal runtime use. Never regenerate recorded performances as part of migration.
8. Use dedicated voice settings, not general modelEngine (which represents existing text/video engines) and not visual direction.look. Resolve vocal direction from an explicit delivery preset plus voice-specific notes. An optional mood-derived suggestion must be visible/editable.
9. Gemini is the initial hosted adapter. System speech is optional follow-up scope, not a first-release requirement or automatic cloud-error fallback. Unknown providers/model IDs fail clearly.
10. Free-tier access is quota-limited, not a guarantee of zero billing on an account with paid billing enabled. No automatic model/provider upgrade, paid fallback, or retry loop. Keep credentials server-side and out of project/history/export files.
11. Full takes survive generation failure, provider changes, and script edits. Staleness is derived from input fingerprints. Existing audio stays usable even when out of date.
12. First full take may become selected automatically. Further takes require explicit selection. Preview results are separate and never become timeline sources accidentally.

## Proposed contracts to implement in T01

Names below are proposed public contracts; freeze them before downstream implementation.

- VoiceSettings: providerId, modelId, voiceId, language, deliveryPreset, directionText. Only expose additional controls through capability declarations. Do not invent numeric emotion controls unsupported by the provider.
- VoiceSource: mode linked-script with scriptNodeId, or manual with text. Linked mode resolves the canonical script dialogue using one documented resolver; no arbitrary prompt fallback. Determine exactly which current script fields contain spoken dialogue before freezing this resolver.
- VoiceController: schemaVersion 1, source, settings, selectedTakeId?, latestJobId?. Validate with Zod rather than arbitrary metadata casts.
- VoiceTake: controllerId, requestId, providerId, modelId, voiceId, effectiveSettings, transcript snapshot, inputFingerprint, adapterVersion, durationSec, sampleRate, channels, contentHash, createdAt. artifacts.audioUrl points to an immutable project-relative WAV.
- VoiceProvider: descriptor/capabilities, availability(), listVoices(modelId), synthesize(request, abortSignal). Return bytes plus explicit MIME/container/sample metadata; the shared audio pipeline validates and normalizes them.
- Capabilities: direction support, supported languages, limits, preview support; cloning/streaming/multi-speaker are false or absent in v1. Availability distinguishes missing credentials, unsupported platform, and ready without making a billable probe.
- Generation fingerprint: stable serialization of effective transcript, provider/model/voice/language, compiled direction, adapter/prompt version, and normalization version. Never include credentials. Preserve punctuation and internal whitespace relevant to speech.
- Request identity: client requestId deduplicates accidental submissions. fresh=true bypasses completed cache for another performance, while retrying the same requestId returns the same job/take.

## Proposed API surface

- GET /api/voice/providers: descriptors, capabilities, configured availability; no secrets.
- GET /api/voice/providers/:providerId/voices?modelId=...: validated catalog.
- POST /api/projects/:id/voice-nodes: revision, optional scriptNodeId or manual text; idempotently create/open from Script via a documented reuse policy.
- PATCH /api/projects/:id/voice-nodes/:voiceId: revision and validated source/settings.
- POST /api/projects/:id/voice-nodes/:voiceId/generations: revision, requestId, mode preview/full, fresh; return jobId and latest revision promptly.
- GET /api/projects/:id/voice-nodes/:voiceId/generations/:jobId: queued/running/complete/failed/conflict/interrupted, structured error, cache status, result reference, current project revision. Follow existing generation-recovery conventions where reusable.
- POST /api/projects/:id/voice-nodes/:voiceId/select-take: revision, takeNodeId; validate ownership.
- Existing timeline placement endpoint resolves controllers to selected full take sources. Explicit replacement takes a placement ID, replacement take ID, and revision.
- Remove /api/voice/presets and the old synthesize-voice endpoint once every first-party caller uses the canonical API. Do not add compatibility shims. Document the breaking API change; never reinterpret an old request silently.

All mutations use existing project write/revision conventions. Schema errors are 400/422, missing entities 404, stale source/revision 409, unavailable configuration 503, upstream quota 429. Async job errors carry codes rather than relying on HTTP status after job creation. Redact provider errors before logging or returning them.

## Work breakdown

### T00 — Verify Gemini model and environment constraints

- [x] Status: done (live smoke test pending credentials). Dependencies: none.
- Verified 2026-11-25 via `ai.google.dev/gemini-api/docs/speech-generation` and `ai.google.dev/gemini-api/docs/pricing`:
  - **Model ID**: `gemini-2.5-flash-preview-tts` (default; free-tier eligible with RPM/TPM/RPD limits, 32K context window, ~32 output audio tokens/sec; `gemini-2.5-pro-preview-tts` is paid-tier only).
  - **Endpoint**: `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` with `x-goog-api-key` header (never in URL query params).
  - **Request format**: `contents: [{ role: "user", parts: [{ text }] }]`, `generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } } }`. Does NOT use the newer Gemini 3.8 Flash TTS `client.voices.list()` API.
  - **Voices**: 30 prebuilt Studio voices (`Zephyr`, `Puck`, `Charon`, `Kore`, `Fenrir`, `Leda`, `Orus`, `Aoede`, `Callirrhoe`, `Autonoe`, `Enceladus`, `Iapetus`, `Umbriel`, `Algieba`, `Despina`, `Erinome`, `Algenib`, `Rasalgethi`, `Laomedeia`, `Achernar`, `Alnilam`, `Schedar`, `Gacrux`, `Pulcherrima`, `Achird`, `Zubenelgenubi`, `Vindemiatrix`, `Sadachbia`, `Sadaltager`, `Sulafat`).
  - **Audio encoding**: Native raw 16-bit signed LE PCM mono 24 kHz (`audio/L16;codec=pcm;rate=24000` / `audio/pcm;rate=24000`) inside `candidates[0].content.parts[].inlineData`.
  - **Free-tier data-use**: Under Gemini API Unpaid Services terms, free-tier inputs/outputs may be used by Google (including human review) to improve models; paid billing projects follow Paid Services terms.
  - **Env vars**: `GEMINI_API_KEY`, `STUDIO_VOICE_GEMINI_MODEL` (allowlisted, default `gemini-2.5-flash-preview-tts`), `STUDIO_VOICE_TIMEOUT_MS` (default 120000).
  - **Credentials check**: `GEMINI_API_KEY` is not set in local env; live smoke test deferred as pending credentials.

### T01 — Domain schemas and shared contracts

- [x] Status: done. Dependencies: T00 for provider specifics.
- Implemented `server/src/domain/voice.ts` and shared `VersionNode` / `ProductionStage` extensions in `server/src/services/projectService.ts` and `client/src/types.ts`.
- **Stage & type taxonomy**: `voice` (`type: 'gen.voice'`, root controller), `voice_take` (`type: 'source.voice'`, controller child), `sound` (`type: 'source.audio'`, generic imported audio source).
- **Canonical audio format**: `pcm_s16le` WAV, 1 channel (mono narration), retaining native supported sample rate (24 kHz for Gemini) with `normalizationVersion: 'wav-pcm16-mono-v1'`.
- **Canonical dialogue source**: `script.prompt` via `resolveScriptSpokenDialogue`; `artifacts.textContent` (visual action) and `direction.look` are excluded from speech synthesis.
- Verified with `npm --workspace=server test -- test/services/voiceDomain.test.ts` (5 passed).

### T02 — Voice graph relationships and node creation

- [x] Status: done. Dependencies: T01.
- Updated `server/src/services/graphEngine.ts`, `client/src/utils/graphTopology.ts`, `server/src/services/projectValidation.ts`, `server/src/services/graphDeletion.ts`, `server/src/services/projectService.ts`, `server/src/services/assembly.ts`, `server/src/services/directorSequence.ts`, `client/src/components/canvas/graph/graphCreation.ts`, `client/src/components/canvas/graph/GraphNodeCard.tsx`, `client/src/components/canvas/SpatialDirectorCanvas.tsx`, `docs/node-relationships.md`, and created `server/src/services/voiceRelationships.ts`.
- Verified with `server/test/services/voiceRelationships.test.ts` + regression suite (38 tests passed across 7 files).

### T03 — Provider registry and canonical generation boundary

- [x] Status: done. Dependencies: T01.
- Implemented `server/src/services/voiceProviders.ts` with `VoiceProviderRegistry`, `createProductionVoiceRegistry()` (Gemini only), and `createDeterministicTestVoiceProvider()` for CI.
- Verified rejection of unknown providers/models/controls and non-billable availability checks in `server/test/services/voiceProvidersAndPipeline.test.ts`.
- Legacy `voiceService.ts` and `HyperFramesRunner.synthesizeTTS` remain temporarily until callers move in T06/T07.

### T04 — Gemini adapter and shared audio normalization

- [x] Status: done. Dependencies: T00, T01, T03.
- Implemented `server/src/services/geminiVoiceProvider.ts` (REST `generateContent`, `x-goog-api-key` header, secret redaction, response size limit, safety/quota/timeout/invalid-audio error mapping) and `server/src/services/voiceAudioPipeline.ts` (raw PCM `s16le` + container FFmpeg normalization to mono `pcm_s16le` WAV, `probeMedia` + `ffprobe` validation, SHA-256 content hash, atomic rename, scratch cleanup).
- Verified in `server/test/services/voiceProvidersAndPipeline.test.ts`.

### T05 — Media-aware cache, jobs, and safe attachment

- [x] Status: done. Dependencies: T01, T04.
- Implemented `server/src/services/voiceGenerationService.ts` and `ProjectService.mutateProject` (`server/src/services/projectService.ts`), extracting shared `computeAudioWaveform` in `server/src/services/mediaService.ts`.
- Verified requestId deduplication, validated media cache checks (healing missing/corrupt WAV files), fresh take branching, concurrent unrelated edits preservation, mid-flight conflict detection (`ATTACHMENT_CONFLICT`), restart interruption reconciliation, and isolated preview cache in `server/test/services/voiceGenerationService.test.ts`.

### T06 — Canonical API integration and obsolete route removal

- [x] Status: done. Dependencies: T02–T05.
- Implemented `server/src/routes/voiceRoutes.ts` and wired it in `server/src/index.ts`; updated `client/src/services/api.ts` revision/write-queue rules.
- Removed obsolete `GET /api/voice/presets`, `POST /api/projects/:id/nodes/:nodeId/synthesize-voice`, `server/src/services/voiceService.ts`, `server/test/services/voiceService.test.ts`, and `HyperFramesRunner.synthesizeTTS`.
- Verified in `server/test/services/voiceRoutes.test.ts` + `npm --workspace=server run check`.

### T07 — Voice HUD and Script entry point

- [x] Status: done. Dependencies: T02, T06.
- Implemented `client/src/components/canvas/hud/VoiceFloatingHud.tsx`, `client/src/components/canvas/hud/SoundFloatingHud.tsx`, and Storybook stories `client/src/components/canvas/hud/VoiceFloatingHud.stories.tsx` (Paper & Ink + Film Lab).
- Wired `SpatialDirectorCanvas.tsx` dispatch (`gen.voice` -> `VoiceFloatingHud`, `source.voice`/`source.audio`/`sound` -> `SoundFloatingHud`), updated `ScriptFloatingHud.tsx` (removed hard-coded presets & `handleSynthesizeKokoro`, added `Generate voice` shortcut opening `gen.voice`), updated `actionRegistry.ts` (`audio.synthesize_voice`), and refreshed `CompositionFloatingHud.tsx`, `ScriptNodePlayground.tsx`, `GraphNodeCard.stories.tsx`, `GraphNodePorts.stories.tsx`.
- Verified with `npm run check && npm run build`.

### T08 — Preview lifecycle

- [x] Status: done. Dependencies: T05–T07.
- Server preview cache isolated in `.studio/voice-preview/` with TTL/max-file pruning; preview jobs never create `source.voice` take nodes.
- Client `VoiceFloatingHud` shows exact bounded first-sentence excerpt before generation, stops prior audition playback when starting another, and disposes `<audio>` elements on unmount.

### T09 — Immutable take placement and export integration

- [x] Status: done. Dependencies: T02, T06, T07.
- Updated `POST /api/projects/:id/timelines/:cutId/place-source` to resolve `gen.voice` controllers to their selected immutable `source.voice` take before writing timeline layers; added `POST /api/projects/:id/timelines/:cutId/replace-audio` with revision guard and explicit trim-fit validation (422 if replacement is shorter).
- Updated `TimelineEditorWorkspace.tsx`, `AssemblyWorkspace.tsx`, and `LayerFields.tsx` to exclude raw `script` nodes, resolve `gen.voice`, and expose explicit audio take replacement.
- Verified placement, take immutability on selection switch, replacement length check, duplication, and portable export in `server/test/services/voiceTimelineIntegration.test.ts`.

### T10 — Versioned migration to the canonical project model

- [x] Status: done. Dependencies: T01, T02, T06, T09.
- Bumped canonical project schema to `schemaVersion: 5` (`projectValidation.ts`, `projectService.ts`) and implemented `server/src/services/projectMigration.ts` wired into `projectFormat.ts`, `projectService.ts`, and `projectHistoryActions.ts`.
- Converts v4 Script-owned audio into root `gen.voice` + child `source.voice` takes with `unknown` provider/voice metadata (`migratedFrom.presetHint` preserved), converts `assembly.sound` and untyped sound nodes into `source.audio` at `stage: 'sound'`, rewrites timeline layers/edges, removes superseded Script audio fields/ports, creates archival backups under `.studio/migrations/` + `.studio/project.json.v4.bak`, and rejects missing media or ambiguous intent without modifying disk.
- Verified all migration, history restore, error preservation, and idempotency cases in `server/test/services/projectMigration.test.ts`.

### T11 — Release checks, documentation, and listening review

- [x] Status: done (live Gemini smoke test pending `GEMINI_API_KEY`). Dependencies: T00–T10.
- Added `e2e/voice-generation.spec.ts` (Script -> Voice -> preview -> two takes -> select -> place -> export + concurrent edit regression), extended `e2e/timeline-audio-export.spec.ts` with generated `source.voice` take export + fades, and updated `e2e/script-persistence.spec.ts` to the canonical `Generate voice` flow.
- Added `docs/voice-generation.md` and refreshed `README.md`, `PROGRESS.md`, `SPATIAL_STUDIO_V2_MASTER_PLAN.md`, and `docs/node-relationships.md`.
- Live Gemini smoke test + listening review remain pending credentials (`GEMINI_API_KEY` not configured in environment).

## Dependency order and delivery milestones

- M1, contracts and skeleton: T00 → T01 → T02/T03. No new user-visible provider claims until verified.
- M2, backend vertical slice: T04 → T05 → T06. Generate and retain a Gemini take through API, with cache and conflict handling.
- M3, usable product: T07 → T08/T09 → T10. Script entry, Voice HUD, preview, immutable timeline placement, and canonical project migration. Do not release the schema transition before T10 passes.
- M4, release: T11. Groq/ElevenLabs are follow-up adapters after this gate.

Tasks with distinct files can be implemented independently after their contracts freeze, but no task should silently change a public DTO relied on by another. This is a dependency map, not an instruction to spawn agents.

## Deferred work

System-speech adapter if independently justified; Groq and ElevenLabs adapters; Whisper/STT/dictation providers (a separate interface); reusable character casting; multi-speaker dialogue; voice cloning; streaming playback; per-word alignment; automatic music ducking; loudness mastering; take deletion/garbage collection beyond safe preview cleanup; advanced emotional curves. None are required for the first release. Do not conflate existing volume/fade support with missing work.

## External references and model drift

Checked 2026-11-25. Recheck in T00 and before enabling a model:

- https://ai.google.dev/gemini-api/docs/speech-generation
- https://ai.google.dev/gemini-api/docs/pricing#gemini-2.5-flash-preview-tts
- https://console.groq.com/docs/text-to-speech (future adapter)

The pricing page lists a free tier for the older Flash Preview TTS model, while the main speech guide now illustrates newer model/API variants. Treat endpoint, model, encoding, and pricing as one verified combination. Do not assume every Gemini TTS model is free. Free-tier data use differs from paid service; expose the applicable setup note.

## Model-switch handoff protocol

1. Read this document and git status; leave unrelated audit artifacts untouched. At analysis time audits/2026-11-24-birthday/ and audits/2026-11-24-scifi/ were already untracked.
2. Read applicable AGENTS.md files and client/DESIGN references before UI work. Reinspect named files because line numbers and code may change.
3. Pick the first unchecked task whose dependencies are complete. Read its source map and acceptance criteria. Do not restart completed tasks or substitute a local model.
4. Update task status to in progress. On completion record files, contract decisions, exact verification commands/results, unresolved limitations, and the next eligible task below.
5. If a task is partial, record the exact next action and known failing check. Preserve previous takes and user edits throughout. A missing API key blocks only live validation, not the rest of the implementation.

## Handoff log

### Planning baseline — 2026-11-25

- Completed: read-only source analysis; current flow and architectural gaps documented; T00–T11 scoped with dependencies and acceptance criteria.
- Changed: this plan only. No application code, schema, provider configuration, or media changed.
- Verification: checked source paths and existing tests by inspection. Application tests were not run for this documentation-only change.
- Next task: T00, then T01. Resolve the model/API pairing and canonical dialogue source before building adapters or UI.

### Correctness-first revision — 2026-11-25

- User requirement: no architectural compromises for backward compatibility.
- Removed planned compatibility shims, mandatory system-speech preservation, legacy synchronous generation contracts, and optional legacy adoption.
- Replaced them with canonical APIs, explicit node types, one selected-take resolver, a versioned migration boundary, and removal of obsolete first-party paths.
- Existing media and audible edits are protected by migration; legacy structures are not retained in normal runtime. Audio encoding and stage taxonomy must be justified by actual requirements in T01.
- Next task remains T00, then T01; all implementation tasks remain pending.

### Implementation completion — 2026-11-25

- Completed: T00–T11 (mocked/CI validation complete; live Gemini smoke test pending `GEMINI_API_KEY`).
- Server files added/updated:
  - `server/src/domain/voiceContracts.ts`, `server/src/domain/voice.ts`
  - `server/src/services/voiceProviders.ts`, `server/src/services/geminiVoiceProvider.ts`, `server/src/services/voiceAudioPipeline.ts`
  - `server/src/services/voiceRelationships.ts`, `server/src/services/voiceGenerationService.ts`
  - `server/src/routes/voiceRoutes.ts`, `server/src/services/projectMigration.ts`
  - `server/src/services/projectService.ts`, `server/src/services/projectFormat.ts`, `server/src/services/projectValidation.ts`, `server/src/services/projectHistoryActions.ts`, `server/src/services/graphEngine.ts`, `server/src/services/graphDeletion.ts`, `server/src/services/assembly.ts`, `server/src/services/directorSequence.ts`, `server/src/services/mediaService.ts`, `server/src/runners/hyperframesRunner.ts`, `server/src/index.ts`
  - Removed obsolete `server/src/services/voiceService.ts` and `server/test/services/voiceService.test.ts`.
- Client files added/updated:
  - `client/src/components/canvas/hud/VoiceFloatingHud.tsx`, `client/src/components/canvas/hud/SoundFloatingHud.tsx`, `client/src/components/canvas/hud/VoiceFloatingHud.stories.tsx`
  - `client/src/components/canvas/hud/ScriptFloatingHud.tsx`, `client/src/components/canvas/hud/CompositionFloatingHud.tsx`, `client/src/components/canvas/hud/LayerFields.tsx`
  - `client/src/components/canvas/SpatialDirectorCanvas.tsx`, `client/src/components/canvas/graph/GraphNodeCard.tsx`, `client/src/components/canvas/graph/GraphNodeCard.stories.tsx`, `client/src/components/canvas/graph/GraphNodePorts.stories.tsx`, `client/src/components/canvas/graph/graphCreation.ts`, `client/src/components/canvas/prototype/ScriptNodePlayground.tsx`
  - `client/src/components/timeline/TimelineEditorWorkspace.tsx`, `client/src/components/timeline/AssemblyWorkspace.tsx`
  - `client/src/services/api.ts`, `client/src/services/actionRegistry.ts`, `client/src/types.ts`, `client/src/utils/graphTopology.ts`
- Tests & docs added/updated:
  - `server/test/services/voiceDomain.test.ts`, `voiceRelationships.test.ts`, `voiceProvidersAndPipeline.test.ts`, `voiceGenerationService.test.ts`, `voiceRoutes.test.ts`, `voiceTimelineIntegration.test.ts`, `projectMigration.test.ts`, `nodeVariants.test.ts`, `projectService.test.ts`
  - `e2e/voice-generation.spec.ts`, `e2e/timeline-audio-export.spec.ts`, `e2e/script-persistence.spec.ts`, `playwright.config.ts`
  - `docs/voice-generation.md`, `docs/node-relationships.md`, `README.md`, `PROGRESS.md`, `SPATIAL_STUDIO_V2_MASTER_PLAN.md`
- Pending limitation: `GEMINI_API_KEY` is not configured in the execution environment, so live Gemini API smoke test and qualitative listening comparison remain pending until a server key is supplied.

### Review & hardening fixes — 2026-11-25

- **Atomic request reservation & worker registration** (`server/src/services/voiceGenerationService.ts`):
  - `startGeneration` now acquires a per-request `serialized` lock (`voice-req:<root>:<voiceId>:<requestId>`) before checking `findExistingJobForRequest` and before registering `activeWorkers` + writing the `queued` job/request key file.
  - Replays of an existing `requestId` succeed across unrelated project `revision` changes while returning `409` on conflicting `mode`, `fresh`, or modified dialogue/settings `inputFingerprint`.
  - Added `getLatestJob` and `GET /api/projects/:id/voice-nodes/:voiceId/generations/latest` (`server/src/routes/voiceRoutes.ts`) for HUD reload/reopen recovery.
- **Strict take ownership** (`server/src/domain/voiceContracts.ts`, `server/src/services/voiceRelationships.ts`, `server/src/services/projectValidation.ts`):
  - `isVoiceTakeOwnedByController` and `isVoiceControllerNode` require `type === 'source.voice'`, `stage === 'voice_take'`, `parentId === controllerId`, `voiceTake.controllerId === controllerId`, and non-empty `artifacts.audioUrl`.
- **Explicit raw PCM metadata & Gemini boundary contract** (`server/src/services/voiceAudioPipeline.ts`, `server/src/services/geminiVoiceProvider.ts`, `server/src/services/voiceProviders.ts`):
  - `parseAudioMimeType` strictly validates and requires explicit `sampleRate` (`8000..192000`) and `channels` (`1..8`) for raw PCM (`audio/l16`, `audio/pcm`).
  - Gemini's 24 kHz mono L16 format defaults are supplied explicitly at the `GeminiVoiceProvider.synthesize` boundary only when omitted in valid Gemini `audio/L16` responses; invalid explicit metadata is rejected.
- **Production endpoint lock & paid model allowlist** (`server/src/services/geminiVoiceProvider.ts`, `server/src/services/voiceProviders.ts`, `server/src/index.ts`, `playwright.config.ts`):
  - Removed `STUDIO_GEMINI_TTS_BASE_URL` env reading from `GeminiVoiceProvider`; production always targets `https://generativelanguage.googleapis.com/v1beta`.
  - E2E loopback mocking in `createRuntimeVoiceRegistry()` is gated strictly behind `STUDIO_VOICE_E2E_MOCK=1` (prohibited when `NODE_ENV=production`, loopback HTTP URL validation, synthetic `'e2e-mock-only'` token).
  - Paid model `gemini-2.5-pro-preview-tts` is excluded unless `STUDIO_VOICE_ALLOW_PAID_MODELS=1`; misconfigured/disallowed `STUDIO_VOICE_GEMINI_MODEL` fails explicitly instead of silently selecting a paid model.
- **Concurrent migration lock, graph input deletion, stale sync & Voice HUD persistence** (`server/src/services/projectService.ts`, `server/src/services/graphDeletion.ts`, `client/src/components/canvas/graph/graphPorts.ts`, `client/src/components/canvas/SpatialDirectorCanvas.tsx`, `client/src/components/canvas/hud/VoiceFloatingHud.tsx`):
  - `ProjectService.loadProject` re-reads `project.json` inside `serialized(projectRoot, ...)` before running `migrateProjectFileOnDisk`.
  - Added `syncVoiceControllerStaleness` across script edits, graph deletion, controller updates, take attachment, and direct `in_story` edge disconnection (`PATCH /api/projects/:id` + canvas `edgeInfo` action).
  - Updated `VoiceFloatingHud` to preserve dirty edits across unrelated updates, attach/recover `/generations/latest` on mount, reset incompatible model/voice/language/direction fields on provider changes, and guard take selection/timeline placement actions with busy/error handling.
- **Post-fix verification**:
  - `npm run check && npm run build`: passed (`0` TS errors, Vite client build succeeded).
  - `npm run test:client`: passed (`7` files, `26` tests).
  - `npm --workspace=server test -- test/services/voiceDomain.test.ts test/services/voiceRelationships.test.ts test/services/voiceProvidersAndPipeline.test.ts test/services/voiceGenerationService.test.ts test/services/voiceRoutes.test.ts test/services/voiceTimelineIntegration.test.ts test/services/projectMigration.test.ts test/services/projectService.test.ts`: passed (`8` files, `31` tests).
  - `npx playwright test e2e/voice-generation.spec.ts e2e/timeline-audio-export.spec.ts e2e/script-persistence.spec.ts`: passed (`4` passed).
  - Pending limitation: `GEMINI_API_KEY` remains unset locally, so live Gemini API smoke testing remains pending credentials.

### Migration provenance & media inspection fix — 2026-11-25

- **Removed guessed metadata & `verifyMediaOnDisk` bypass** (`server/src/services/projectMigration.ts`, `server/src/services/projectFormat.ts`, `server/src/services/projectHistoryActions.ts`, `server/src/services/projectService.ts`):
  - `inspectAudioFile` no longer falls back to default 24 kHz / mono when `ffprobe` fails or omits `sample_rate`/`channels`; throws `ProjectMigrationError` (`422`) when duration, sample rate (`8000..192000`), channel count (`1..16`), or SHA-256 byte hash cannot be established.
  - Eliminated `verifyMediaOnDisk` bypass and all fabricated `durationSec = 1` / path-hash fallbacks across `migrateProjectToCanonical`, `readOrMigrateProjectFormat`, `historyAuthoringState`, and `ProjectService.duplicateProject(..., { historyId })` (inspecting audio under source `projectRoot` before copying managed assets).
  - Pure v4 projects with no audio references skip audio probing cleanly; media-bearing v4 migrations support injectable `inspectAudio` for testing while validating returned metadata strictly.
- **Migration/history regressions & checks**:
  - Updated `server/test/services/projectMigration.test.ts` with real non-24kHz stereo (`48000 Hz`, `2` ch) WAV fixtures for v4 history restore & copy provenance verification, no-probe test for audio-free v4 projects, and `ProjectMigrationError` preservation checks on corrupt media / incomplete `inspectAudio` fields.
  - `npm run check`: passed (`0` TS errors across `server` & `client`).
  - `npm --workspace=server test -- test/services/projectMigration.test.ts test/services/projectHistoryActions.test.ts test/services/projectSavePoints.test.ts test/services/projectService.test.ts test/services/voiceTimelineIntegration.test.ts`: passed (`5` files, `23` tests).

### Independent verification after agy execution — 2026-11-25

- Executor: agy; implementation followed by two correctness-review passes. No commits or deployments.
- Independently reran npm run check: passed.
- Independently reran npm run build after final migration changes: passed (Vite reports bundle-size warnings).
- Independently reran six targeted voice backend files: 19 tests passed, covering domain, ownership, provider/audio pipeline, request concurrency, routes, and timeline integration.
- Independently reran five migration/history/save-point/project/timeline test files after the final fix: 23 tests passed.
- git diff --check passed. Source search found no obsolete synthesize-voice endpoint, /api/voice/presets caller, handleSynthesizeKokoro handler, or verifyMediaOnDisk bypass.
- agy also reported passing Storybook build, contrast checks, all server tests in the initial pass, client tests, and four targeted Playwright tests after the concurrency/UI review. The final backend-only migration adjustment received targeted tests and type checks rather than an unrelated UI rerun.
- Live Gemini API/listening remains pending GEMINI_API_KEY. Start with docs/voice-generation.md for setup. Future providers should implement the existing provider interface; do not reintroduce removed legacy generation paths.
