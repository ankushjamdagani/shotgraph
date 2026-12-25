# Voice generation and speech architecture

Voices belong to the dialogue lines of the Script. Each line keeps its takes in `beat.voice`: normalized mono WAV files with the words, settings and engine they were made from, and `preferredTakeId` for the one in use. A take whose words or settings no longer fit its line stays, and is shown as old.

- `POST /scripts/:scriptId/lines/:elementId/voice` makes a take. With `prefer` the new take is put in use.
- In Linear, voices are made and heard beside the lines. Play in the side tools only plays what exists; it never makes anything.
- In the node workspace, Read also makes the voices that are missing.
- Sounds and music belong to the Scene, and are tied to a cue of the script by its id.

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

## Project schema

Projects use schema version 5. Pre-release builds do not migrate older projects: opening a project or history snapshot with another version fails with `422` and leaves the files untouched.
