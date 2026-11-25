# Voice generation and speech architecture

Shotgraph uses a dedicated **Voice controller (`gen.voice`)** and immutable **Voice takes (`source.voice`)** for speech generation, keeping **Script (`script`)** as the source of spoken dialogue and **Sound (`source.audio`)** for generic imported audio.

## Architecture overview

1. **Script (`script`)**: Spoken dialogue lives in `node.prompt` (never `artifacts.textContent` or visual `direction.look`). Clicking **Generate voice** saves pending Script edits and opens or creates the linked `gen.voice` controller.
2. **Voice controller (`gen.voice`, stage `voice`)**: Root node (`parentId: null`) linked to one Script via an explicit `in_story` context edge, or switched explicitly to `manual` text mode. Stores validated `VoiceSettings`, `selectedTakeId`, and `latestJobId`. Never stores authoritative audio bytes or `audioUrl`.
3. **Voice take (`source.voice`, stage `voice_take`)**: Immutable child of its `gen.voice` controller. Holds `artifacts.audioUrl` pointing to a normalized mono `pcm_s16le` WAV file under `assets/voice/takes/<takeId>.wav`, along with provider/model/voice provenance, measured duration, sample rate, SHA-256 content hash, and input fingerprint.
4. **Timeline & Export**: Placing a `gen.voice` controller resolves to its `selectedTakeId` (`source.voice`) before writing the timeline layer. Switching `selectedTakeId` on the controller does not mutate existing timeline placements; use explicit audio take replacement to swap a placed layer.

## Server configuration

Configure the hosted Gemini Speech adapter on the server environment (never in client code, project JSON, or exports):

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | For live Gemini generation | _(unset)_ | Server-side Google Gemini API key sent via `x-goog-api-key` header. |
| `STUDIO_VOICE_GEMINI_MODEL` | No | `gemini-2.5-flash-preview-tts` | Active allowlisted Gemini TTS model (`gemini-2.5-flash-preview-tts` by default; `gemini-2.5-pro-preview-tts` only when opted in). |
| `STUDIO_VOICE_ALLOW_PAID_MODELS` | No | `0` | Opt-in flag (`1`) required before paid-tier Gemini models such as `gemini-2.5-pro-preview-tts` are added to the allowlist or selected. |
| `STUDIO_VOICE_TIMEOUT_MS` | No | `120000` | Request timeout in milliseconds (clamped between `1000` and `1800000`). |

### Free-tier limits and data-use notice

- `gemini-2.5-flash-preview-tts` has a quota-limited Free Tier in Google AI Studio (RPM/TPM/RPD). `gemini-2.5-pro-preview-tts` requires a paid billing tier and is excluded from the runtime allowlist unless `STUDIO_VOICE_ALLOW_PAID_MODELS=1` is set on the server.
- Under Google's Gemini API Additional Terms for **Unpaid Services**, free-tier inputs and generated outputs may be collected and reviewed to improve Google products and models. Projects linked to a paid billing account follow **Paid Services** data governance.
- Shotgraph never upgrades models, switches providers, overrides production endpoints, or retries billable failures automatically.

## Canonical API (breaking replacement)

Legacy `GET /api/voice/presets` and `POST /api/projects/:id/nodes/:nodeId/synthesize-voice` have been removed. First-party callers use:

- `GET /api/voice/providers` — provider descriptors, capabilities, and credential availability (no secrets).
- `GET /api/voice/providers/:providerId/voices?modelId=...` — validated voice catalog.
- `POST /api/projects/:id/voice-nodes` — revision-checked idempotent create/open for a Script or manual text.
- `PATCH /api/projects/:id/voice-nodes/:voiceId` — revision-checked source/settings update.
- `POST /api/projects/:id/voice-nodes/:voiceId/generations` — starts a `preview` or `full` job (`requestId`, `fresh`) with atomic idempotency reservation and replay protection.
- `GET /api/projects/:id/voice-nodes/:voiceId/generations/latest` — fetches the latest persisted job for recovery on HUD reopen/reload.
- `GET /api/projects/:id/voice-nodes/:voiceId/generations/:jobId` — job status (`queued`, `running`, `complete`, `failed`, `conflict`, `interrupted`), error code, and latest project revision.
- `POST /api/projects/:id/voice-nodes/:voiceId/select-take` — selects an owned `source.voice` take.
- `POST /api/projects/:id/timelines/:cutId/replace-audio` — revision-checked explicit replacement of a placed sound layer, rejecting replacements shorter than the placed trim.

## Job recovery, caching, and concurrency

- **Media-aware cache**: Full results are cached under `.studio/voice-cache/` and `assets/voice/cache/`. Cache hits verify WAV existence, SHA-256 content hash, and FFprobe playability before reuse.
- **Preview isolation**: Preview audio (`mode: 'preview'`) synthesizes only a bounded first complete sentence into `.studio/voice-preview/`, never creates `source.voice` takes, and prunes old previews automatically.
- **Restart recovery**: Unfinished `queued`/`running` jobs found after a server restart transition to `interrupted`; completed takes and cache entries survive.
- **Conflict safety**: Synthesis runs outside the project write lock. On completion, the server reloads the latest project and attaches the take only if the controller and input fingerprint still match. Unrelated edits are preserved; matching source changes report `conflict` (`ATTACHMENT_CONFLICT`) while keeping generated audio cached.

## Schema v4 to v5 migration

Opening a schema `v4` project or restoring a `v4` history snapshot runs an atomic migration (`server/src/services/projectMigration.ts`):

- Archives the original `v4` JSON to `.studio/migrations/` and `.studio/project.json.v4.bak`.
- Converts Script-owned `artifacts.audioUrl` into `gen.voice` + `source.voice` with `providerId: 'unknown'` / `voiceId: 'unknown'` (preserving `presetHint` in provenance without guessing which fallback voice spoke).
- Converts `assembly.sound` and unambiguous untyped sound nodes into `source.audio` at stage `sound`.
- Rewrites timeline sound layers and graph references to immutable takes and removes superseded `out_audio` / `audioUrl` fields from Script nodes.
- Rejects missing audio files or ambiguous nodes with a `422` error without overwriting original files.
