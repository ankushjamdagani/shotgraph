# Observability: traces, prompt provenance and lineage

Every generation in the studio is recorded as a **trace**. When a frame, take or plan looks wrong, the trace tells you what each stage received, which upstream node put which words into the final prompt, what the model actually returned, and the real reason behind a failure.

## What gets recorded

A trace is a tree of spans. One HTTP request (or one background job it started) is one trace:

```
request  POST /api/projects/:id/nodes/:nodeId/storyboard-panels/:panelId/frames
└─ stage  storyboard.frame                 node, panel, provider
   ├─ prompt  prompt.assemble storyboard-frame   input panel, prompt sections with sources, reference choice
   ├─ image   image.call gemini              exact prompt, negative prompt, references, model, output summary
   └─ persist persist storyboard-frame
```

| Span kind | Where it comes from | What it holds |
|---|---|---|
| `request` | every non-GET `/api/*` call (GETs only with `x-studio-trace: 1`) | route, project, node, panel, UI action (`x-studio-action`), HTTP status |
| `stage` | `SkillRegistry.execute` (every skill), storyboard frames | skill id, validated input, output, client `contextSources` |
| `context` | previs layout, motion planning | the resolved context and the direction provenance |
| `prompt` | storyboard frame prompt, media (Comfy/video) job prompt | final prompt, **sections with sources**, references |
| `llm` | `runModelJson` (all text generation) | engine, resolved model, full prompt, parsed output, token usage (`gen_ai.usage.*`), raw response (Ollama) |
| `process` | `executeProcess` (codex, claude, agy, ollama CLI) and timeline `ffmpeg` encode | command, args (long args clipped), exit code, stdout/stderr tail |
| `image` | every image provider, via the registry | provider, model, prompt, negative prompt, references, seed, output size, token usage (Gemini) |
| `voice` | `VoiceGenerationService` (`voice.call`) | provider, model, voice id, text, direction, normalized path & duration, token usage (Gemini TTS) |
| `parse` | skill input/output validation | Zod failures with issues |
| `job` / `step` | motion/voice jobs, timeline export, motion source check | export profile, fps, frames, colour space; page/console errors from headless browser |

Events on spans mark notable moments: `cache.hit` (with the trace that produced the cached value), `cache.miss`, `image.fallback` (quota fallback to another provider), `references.capped`, `previs.layout.retry`, `lineage.applies_skill_trace`, `motion.page_error`.

Errors keep their full detail on the span that threw: message, stack, `cause` chain, `code`, and the process stdout/stderr. Users still see the short friendly message; `diagnostics.cause` and `diagnostics.traceId` are added to it.

## Prompt provenance

`buildStoryboardFramePrompt` builds the prompt from **sections**. Each section records its owner:

```json
{ "key": "lighting", "text": "Lighting: hard sodium streetlight from frame left.",
  "source": { "stage": "scene", "nodeId": "node_scene_ab12", "path": "artifacts.environment.lightingSetup" },
  "offset": 412, "length": 51 }
```

Direction fields also say which layer won: `via: "look:edge_look@node_look_9x mood:root_mood@node_mood_2"`. Layers, in merge order: `genesis` (story setup), `root_mood` / `root_look`, `edge_mood` / `edge_look` (direction nodes linked to a node in the chain), `own` (a node's own direction). `effectiveDirectionTrace()` in `server/src/domain/direction.ts` returns the same result as `effectiveDirection()` plus every field's winner and what it overrode.

The reference image choice is recorded too: every candidate (explicit, cast, pool, continuity), whether it was used, and why not (`over the 4-image budget`).

Sections joined together are byte-identical to the prompt that was sent; the existing prompt tests guard this.

## Lineage: from an asset back to the idea

Generated content is stamped with the trace that produced it:

- storyboard frames: `frame.traceId`
- voice takes: `take.traceId` (line takes) and `voiceTake.traceId` / `artifacts.metadata.lastTraceId` (full-take voice nodes; cache hits keep the original producer trace)
- sound takes: `take.traceId` (procedural Foley takes)
- skill results (attached or applied later through the HUD): `node.artifacts.metadata.lastTraceId`, `lastSkillId`
- previs blocking suggested by the model and then saved: `lastTraceId`
- motion takes: `lastTraceId` (not set when the result came from the cache; the cache event points at the original trace)
- footage takes: `artifacts.metadata.lastTraceId` (the job's trace) and `attachedTraceId`
- media jobs: `.studio/comfy/job-*.json` → `traceId`
- motion jobs: `.studio/motion-runtime/jobs/<id>.json` → `traceId` (kept across restarts)
- history snapshots: `.studio/history/<sha>.meta.json` → `traceId` of the save

Walking back: frame → its trace (prompt sections name the scene node, direction nodes, assets) → those nodes' `lastTraceId` → their traces (skill input, `contextSources`) → … → idea.

The HUDs usually run a skill with `autoAttach: false` and return a `draftId` (the execution trace id). When the user saves or closes the HUD (including history restores), the save payload carries `appliedDrafts: string[]` and the server appends `kind: 'generated'` entries to `artifacts.metadata.traceHistory` (newest first, capped at 20). Direct content edits without `appliedDrafts` record `kind: 'manual-edit'`, while `lastTraceId` always tracks the newest `generated` entry.

## Where traces live

- `<project>/.studio/runs/<YYYY-MM-DD>/<traceId>.jsonl`: one JSON line per finished span (git-ignored with `.studio/`).
- `<project>/.studio/runs/blobs/<sha256>.txt`: values over 32 KB (long prompts, motion source), referenced as `{ "$blob": "<sha>" }`.
- `~/.studio/runs/`: traces with no project (draft-time mood, idea and story suggestions).
- `<project>/.studio/lineage/<sha256>.json` (content-addressed graph-context snapshots that storyboard frames and skill/previs drafts point to via `lineage: { snapshot, capturedAt }`) and `<project>/.studio/runs/draft-lineage.jsonl` (append-only `draftId` → lineage ref map, read by saves that apply drafts). A cached draft result reused by another request copies the producer's ref only when it was produced for the same node; reused for a different node, it records no lineage.
- Retention: dated folders older than `STUDIO_TRACE_RETENTION_DAYS` (default 180, about 6 months) are deleted on first write after startup.
- Ledger and snapshot retention (`server/src/observability/storeMaintenance.ts`), run for recent projects at startup and then daily:
  - `usage.jsonl`: rows older than the trace retention are folded into rollup lines, one per kind, provider, model and which token counts were reported, holding call count, token sums, runtime and the oldest and newest row time. Prices are linear in tokens, so the summary, its "Counted since" date and read-time repricing are unchanged.
  - `draft-lineage.jsonl`: rewritten with only the latest entry per draft, dropping entries captured before the trace retention.
  - `.studio/lineage/`: a snapshot is deleted when nothing references it (the project file, any saved history version under `.studio/history/`, or the draft map) and it is older than 24 hours. Saving a snapshot that already exists refreshes its age, and the delete runs under the same lock as saves. If any of those files cannot be read, nothing is deleted.
  - Rewrites are atomic and happen under the append lock; ledgers are streamed, so a file of any size can be compacted. Failures are logged and never affect a generation.
- Size caps on whole-file reads: `usage.jsonl` 64 MB and `ratings.jsonl` 64 MB fail the read (the usage summary and ratings API return an error rather than an empty result); `eval-sync.json` over 16 MB is treated like a corrupt log (moved aside on the next write, intents re-derived from ratings by the sweep).

Secrets are scrubbed before anything is written: secret-named keys (`…token`, `…api_key`, `authorization`, `cookie`…), values of secret-named environment variables, and common key formats.

### Full HTTP bodies (opt-in)

By default, `request` spans record only route metadata (`http.request.method`, `http.route`, `http.response.status_code`) — HTTP request and response bodies are not captured. Set `STUDIO_TRACE_HTTP_BODIES=1` to record full HTTP bodies on traced requests (`shouldTrace`):

- **What is recorded:** JSON and text (`text/*`, excluding `text/event-stream`) request bodies are recorded on `studio.payload.http.request_body` (in `preHandler`), and string/Buffer JSON or text response bodies are recorded on `studio.payload.http.response_body` (in `onSend`).
- **What is skipped:** Multipart uploads, binary/media payloads, Node/Web streams, SSE (`text/event-stream`), and hijacked replies are skipped and instead record `studio.http.request_body_skipped` / `studio.http.response_body_skipped` with the content-type and byte size (when known).
- **Size cap and blobs:** Each body is capped at 256 KB by default (override with `STUDIO_TRACE_HTTP_BODY_MAX_BYTES`); larger bodies are cut and suffixed with `…[truncated, <N> bytes total]`. The local sink still spills values over 32 KB to `.studio/runs/blobs/`.
- **Secrets and `hashes` mode:** Parsed JSON bodies pass through `redact()` before stringifying and text bodies pass through `redactText()`, so secret-named keys and known secret patterns remain masked. Because both attributes use the `studio.payload.*` prefix, `STUDIO_TRACE_PAYLOADS=hashes` exports their SHA-256 hashes (not the bodies) in remote OTLP exports and debug bundles.
- **Trace size warning:** Enabling `STUDIO_TRACE_HTTP_BODIES=1` significantly grows `.studio/runs/` (especially saves returning full project JSON); keep it for local debugging and leave it unset in normal use.

## Reading traces

Every traced response carries an `x-trace-id` header. Failures also return `traceId` in the body and `diagnostics.traceId`; the **Failure details** panel shows it with a copy button.

```bash
npm run trace -- <project id or path> --list
```

```bash
npm run trace -- <project id or path> --list --errors
```

```bash
npm run trace -- <project id or path> <traceId>
```

```bash
npm run trace -- <project id or path> <storyboardNodeId> <panelId>
```

Add `--json` for machine-readable output. The same data is served at:

- `GET /api/projects/:id/traces?nodeId=&panelId=&status=error&includeCancelled=&rating=&limit=`
- `GET /api/projects/:id/traces/:traceId` (span tree, blobs inlined)
- `GET /api/projects/:id/lineage/:nodeId?panelId=` (chain to the idea, each node's last trace, direction winners). Add `&output=frame:<id>` or `&output=node:<id>[&traceId=<t>]` to also get the [lineage at generation](#lineage-at-generation)
- `GET /api/projects/:id/ratings` and `POST /api/projects/:id/ratings` (output-scoped thumbs votes stored in `.studio/runs/ratings.jsonl` and mirrored to Langfuse)
- `GET /api/projects/:id/debug-bundle?output=<kind:id>[&traceId=<t>]` (self-contained redacted JSON bundle for remote debugging)

Server logs are JSON (pino) and every line inside a request carries `traceId` and `spanId`. Set `STUDIO_LOG_LEVEL=debug` for more.

## Langfuse (optional)

Traces are also exported over OTLP when configured. Langfuse renders `llm` and `image` spans as generations with input, output and model; the project id becomes the Langfuse session, so one project's runs group together.

1. Start Langfuse locally (UI on http://localhost:3300; ports avoid the studio's 3000/3030):

   ```bash
   cp docker/langfuse/.env.example docker/langfuse/.env
   ```

   Replace every `CHANGEME` (`openssl rand -hex 32` gives a good value). `ENCRYPTION_KEY` must be exactly 64 hex characters and `LANGFUSE_INIT_USER_PASSWORD` at least 8, or `langfuse-web` will not start. Then:

   ```bash
   docker compose -f docker/langfuse/docker-compose.yml --env-file docker/langfuse/.env up -d
   ```

2. Add the same keys to `server/.env`:

   ```
   LANGFUSE_PUBLIC_KEY=pk-lf-...
   LANGFUSE_SECRET_KEY=sk-lf-...
   LANGFUSE_HOST=http://localhost:3300
   ```

3. Restart the server. The startup log line says `traces: langfuse http://localhost:3300`.

Langfuse 4 runs in events-only mode: the old read API (`/api/public/traces/<id>`) answers with an error. Read traces in the UI, or from scripts via `GET /api/public/v2/observations?traceId=<id>` with the same Basic auth keys.

Any other OTLP backend works with `OTEL_EXPORTER_OTLP_ENDPOINT` (and `OTEL_EXPORTER_OTLP_HEADERS`).

Prompts contain your story. The default target is a Langfuse on your own machine. Pointing `LANGFUSE_HOST` at Langfuse Cloud sends prompts there; set `STUDIO_TRACE_PAYLOADS=hashes` to export only hashes of prompts and payloads (both span attributes and span events, covering any `studio.payload.*` or registered payload attribute; local traces stay complete).

### Replaying local traces to Langfuse

Spans recorded while Langfuse was down, or before its keys were set, exist only in the local store. Send them with:

```bash
npm run trace:replay                                  # last 24h: every recent project + ~/.studio/runs
npm run trace:replay -- --since 7d                    # also 90m, 2026-12-01, or an ISO time; --until works the same way
npm run trace:replay -- --project <id|path>           # one project (repeatable); --no-global skips ~/.studio/runs
npm run trace:replay -- --trace <traceId>             # specific traces (repeatable), ignoring the time window
npm run trace:replay -- --dry-run                     # list what would be sent
```

It reads the keys from `server/.env`, uses the same Langfuse mapping and `STUDIO_TRACE_PAYLOADS` setting as live export, and puts spilled blobs back inline. Spans keep their trace and span ids, so re-sending traces Langfuse already has does not duplicate them. Replaying a whole window is safe. A trace that fails to send is listed with a ready-made `--trace` command for a retry, and the command exits with code 1.

### Token usage and cost

When a runner or provider reports token counts, spans record standard OTel GenAI attributes `gen_ai.usage.input_tokens` and `gen_ai.usage.output_tokens` alongside the resolved `gen_ai.request.model`:
- Text runners: Ollama (`prompt_eval_count` / `eval_count`), Codex JSONL usage events, and Claude CLI `--output-format json` usage when available.
- Direct Gemini providers: `GeminiImageProvider` and `GeminiVoiceProvider` record `usageMetadata` (`promptTokenCount` / `candidatesTokenCount`) on their `image.call` / `voice.call` spans.

If a provider or CLI does not report usage, those attributes are omitted (no trace-wide totals are aggregated). Cost calculation in Langfuse depends on Langfuse having matching model price definitions for the reported `gen_ai.request.model` values.

### Eval dataset ("Needs work")

Every output rated **Needs work** (`down`) becomes an item in the Langfuse dataset `studio-needs-work` (override with `STUDIO_LANGFUSE_EVAL_DATASET`), linked to the trace that generated it and, when one generation span can be identified, to that observation. Flipping the vote to `up` archives the item; a later `down` re-activates it. The dataset is created on first use. Nothing is sent unless the Langfuse keys are set (and `STUDIO_TRACE_REMOTE` is not `off`).

- **One item per output.** The item id is a SHA-256 of dataset name, project id and output `(kind, id)`, so re-rating updates the same item. A `down` on a newer generation of the same output replaces the item's producer trace. Langfuse's upsert keeps fields that are omitted and ignores explicit `null`s (checked on 4.86.0), so the item moves to a new generation only when that generation's prompt (or voice text) is available inline. A "Needs work" vote on a newer generation whose prompt is not available inline (no single producer span, or the prompt spilled to a `{ $blob }`) is not mirrored: it is `skipped` and logged, and the older example stays in the dataset with whatever status it had: if an earlier "Up" archived it, it stays archived. If the older example's own send was still pending (Langfuse was unreachable), that send is retried from the older generation's trace and rating (or the status-only archive is resent); if that trace can no longer be read, the pending send is dropped and logged. Either way the skipped vote is marked handled, so the retry sweep does not revisit it.
- **What is sent (allowlist only).** `input`: `prompt` and `negativePrompt` (llm and image spans) or `voiceText` and `voiceDirection` (voice spans), only when the trace has exactly one non-failed `llm`/`image`/`voice` span and the value is inline (spilled `{ $blob }` values are never read for export). `metadata`: project id, output kind and id, provider, model, the rating note, `ratedAt`, and `observedOutput` (the span's inline output, cut to 2,000 characters). Reference images and `expectedOutput` are never sent. Every free-text field passes through `sanitizeOutbound`: secrets are redacted, local paths (the project root, your home folder, `/Users`, `/home`, `/private`, `/tmp`, `/var`, Windows drive paths) become `[PATH]`, and with `STUDIO_TRACE_PAYLOADS=hashes` each value is sent as a `sha256:` hash. `provider` and `model` are identifiers, not creative text: they are redacted and path-scrubbed but stay in plain text in hashes mode.
- **Archiving** sends only `{ id, datasetName, status: 'ARCHIVED', sourceTraceId }`, with the producer recorded when the item was activated, so the item keeps its input and metadata and never picks up the trace of the `up` vote.
- **Only project traces.** The trace must be in the project's own `.studio/runs`, read through canonical containment with a 32 MB cap. A missing, symlinked or out-of-tree trace file means no item is created (`skipped`). If an older send for the same output is still pending, it is retried (or dropped) as for a skipped newer generation above, so the retry sweep stops; the vote itself is not marked handled and is checked again by the next sweep. Archiving needs no trace.
- **Crash- and outage-safe.** Before each send, the intent (`desired`, `pending: true`, `ratingAt`, producer) is written atomically to `<project>/.studio/runs/eval-sync.json`, namespaced by `host|publicKey|dataset`; a success sets `pending: false, everSent: true`. Entries that fail validation are dropped with a warning; an unparseable file is renamed to `eval-sync.json.corrupt-<timestamp>` before a new log is started. An item `404` makes the next attempt re-check (and recreate) the dataset. 5xx, 429 and 409 are retried twice (50 ms, 150 ms); other failures leave the intent pending. At startup, and then on a timer (1 min, 5 min, then every 15 min while anything is pending), the server reconciles every pending intent and every output whose latest rating is newer than its intent. An `up` with no earlier `down` synced to the current target sends nothing. Changing host, key or dataset starts a fresh namespace and leaves the old one untouched.
- Dataset sync runs on its own per-output queue, independent of score mirroring: a failed score never blocks the dataset item, and the reverse holds too. Each attempt records a `rating.dataset_sync` event with its outcome (`sent`, `skipped`, `failed`, `noop`) on the active span, if one is still open when the sync settles.

## Client errors (GlitchTip)

Browser errors and failed API calls can be sent to a self-hosted [GlitchTip](https://glitchtip.com/) instance running on your own machine (`http://localhost:3400`). Client monitoring is **off by default** until `VITE_GLITCHTIP_DSN` is set.

### Setup

1. Configure and start GlitchTip (`docker/glitchtip` binds only to `127.0.0.1:3400`; `docker/glitchtip/.env.example` sets `GLITCHTIP_ENABLE_LOGS=False` and `GLITCHTIP_ENABLE_UPTIME=False` to disable unused features and reduce RAM usage):

   ```bash
   cp docker/glitchtip/.env.example docker/glitchtip/.env
   # Replace SECRET_KEY (e.g. openssl rand -hex 32) and POSTGRES_PASSWORD
   docker compose -f docker/glitchtip/docker-compose.yml up -d
   ```

2. Open `http://localhost:3400`, register your account, and create an organization and project. Once your account exists, set `ENABLE_USER_REGISTRATION=false` in `docker/glitchtip/.env` and restart the container (`docker compose -f docker/glitchtip/docker-compose.yml up -d`).

3. Copy the project DSN into `client/.env.local` (see `client/.env.example`):

   ```bash
   VITE_GLITCHTIP_DSN=http://<key>@localhost:3400/<project-id>
   ```

4. Restart the client dev server (`npm run dev:client`).

### What is captured and what is never captured

- **Captured:**
  - React render crashes caught by `StudioErrorBoundary` (including the React `componentStack`).
  - Uncaught browser errors and unhandled promise rejections.
  - API network failures (when `fetch` throws) and server HTTP 5xx / SSE `event: error` failures, tagged with `studio.trace_id`, `studio.action`, `studio.project_id` (when available), `http.method`, `url` path, and `status`.
  - Release SHA (`__STUDIO_RELEASE__`) and environment (`import.meta.env.MODE`).
- **Never captured:**
  - `4xx` responses (including `409` save conflicts), aborted requests (`AbortError`), and `502`/`503`/`504` responses without a JSON body (Vite dev proxy responses while the server restarts).
  - Request/response bodies, cookies, headers, and URL query strings or fragments (`event.request.*`, breadcrumb `data.url`, fetch/XHR breadcrumb bodies).
  - Console breadcrumb `data` / arguments (they can contain prompt text); console breadcrumb messages, `event.message`, exception values (`event.exception.values[].value`), and all strings in `event.extra`, `event.contexts` (except `studio` context IDs), and breadcrumb `data` are truncated to 200 characters.
  - Session replay (`replayIntegration` is not enabled) and browser performance/trace propagation headers (`tracesSampleRate: 0`, `tracePropagationTargets: []`, so polling `GET` requests never trigger server traces).

### Full payloads (`VITE_GLITCHTIP_FULL_PAYLOADS=true`)

For local debugging against a GlitchTip instance running on this machine, set `VITE_GLITCHTIP_FULL_PAYLOADS=true` in `client/.env.local`. When enabled:
- `scrubEvent` and `scrubBreadcrumb` skip the 200-character truncation and keep fetch/XHR breadcrumb bodies, console breadcrumb `data`/`arguments`, and URL query strings (`event.request.query_string`, `event.request.url`, breadcrumb `url`/`url.query`).
- `captureApiFailure` attaches `contexts.http_body = { request, response }` from `apiFetch` and `postSse` failures; bodies are stored as pretty-printed JSON strings (or plain text for non-JSON), each capped at 256 KB with `…[truncated, <N> bytes total]` (and Sentry `normalizeDepth: 12` / `normalizeMaxBreadth: 2000` preserve nested breadcrumb/extra structure).
- **Still always removed:** cookies, HTTP headers (`x-studio-token`, `authorization`, etc.), and values of secret-named keys (`*token`, `*secret`, `*password`, `*api_key`, `*authorization`, `*cookie`, `*credential*`, `*private_key`), which are recursively masked to `[REDACTED]`. Only enable this flag against a local GlitchTip instance, never a shared/remote error tracker.

### Trace link to Langfuse and retention

- API failure events attach `studio.trace_id` (from `ApiError.traceId`) and `contexts.studio.traceUrl` (absolute `<studio origin>/api/traces/<traceId>/open`), which redirects to the matching trace in Langfuse (when configured) or opens the local trace JSON.
- Other events without an explicit `studio.trace_id` (such as render crashes) attach `studio.last_trace_id` from the most recent `x-trace-id` header (`lastTraceId()`) as a fallback hint instead of `studio.trace_id`, since the last API call may be unrelated to the crash.
- GlitchTip retention defaults to **180 days** (`GLITCHTIP_RETENTION_DAYS=180` in `docker/glitchtip/.env.example`), matching `STUDIO_TRACE_RETENTION_DAYS`.

### Source maps

Production builds emit hidden source maps (`build.sourcemap = 'hidden'`). When all four settings below are present, `npm --workspace=client run build` uploads them to GlitchTip under the release (git short sha) and deletes the `.map` files from `dist`. Put them in `client/.env.local` (git-ignored) or the shell. Vite only exposes `VITE_*` variables to the bundle, so the token never ships.

```bash
GLITCHTIP_AUTH_TOKEN=...            # GlitchTip → Profile → Auth Tokens; scopes project:releases, project:read, org:read
GLITCHTIP_URL=http://localhost:3400
GLITCHTIP_ORG=<organisation slug>
GLITCHTIP_PROJECT=<project slug>
```

Verified against self-hosted GlitchTip 6 with `@sentry/vite-plugin` 11: errors from the production build show original file, function, line and source context (e.g. `src/services/api.ts:115 send`). Events from `npm run dev` need no upload: the dev server serves unminified modules.

## Status bar: Langfuse and GlitchTip

The status bar shows a dot for each monitoring stack, refreshed every 15 seconds (every 2 seconds while one is starting or stopping):

- green: running; amber: starting or stopping; red: down while the app sends to it (data piles up locally until it is back); grey: down and nothing is sent to it.
- Click a dot to open its dashboard, or to **Start** / **Stop** its `docker/<service>` compose project (`docker compose up -d` / `stop`; containers and data are kept). Stop asks first, and for Langfuse flushes queued spans before stopping.
- Start and Stop only work on a local dev server, for a service on `localhost`, once `docker/<service>/.env` exists, and only for requests from this machine. The popover says which condition is missing.

While a service is down:

- **Langfuse**: server spans still go to the local store; Langfuse only gets them once you replay them (see [Replaying local traces to Langfuse](#replaying-local-traces-to-langfuse)).
- **GlitchTip**: client errors that fail to send are kept in the browser (IndexedDB, up to 100 envelopes, oldest dropped first). They are retried while the tab is open, and sent again on the next page load. Only events that `beforeSend` has already scrubbed are stored.

Nothing starts by itself. To bring stacks up with the server, set `STUDIO_MONITORING_AUTOSTART=langfuse`, `glitchtip`, or `all` in `server/.env`. Autostart skips a service that is already up, or that the status bar could not start.

## Ratings, Generations list, and Debug bundles

### Output ratings
- Votes are tied to a specific output identity `{ kind: 'node' | 'frame' | 'take' | 'voiceTake' | 'soundTake', id, traceId }` rather than just a trace id, and appear next to trace links in the node HUD footer, `Generations` popover, storyboard frame corner, Shot take row, and Voice line take rows.
- `POST /api/projects/:id/ratings` validates that the output belongs to the project and appends the vote (`up` / `down` + optional `"What was wrong?"` note) to `<project>/.studio/runs/ratings.jsonl` (latest vote per `(kind, id)` replaces earlier votes).
- Ratings are mirrored asynchronously per output to Langfuse `/api/public/scores` using a stable `{ id, name, timestamp }` when the producer trace exists in `<project>/.studio/runs` (traces from `~/.studio/runs` or unverified ids stay local and log `rating.mirror_skipped`). The score comment goes through the same outbound gate as the eval dataset note (secrets redacted, local paths replaced by `[PATH]`). In `STUDIO_TRACE_PAYLOADS=hashes` mode, both the Langfuse score comment and the span `studio.payload.rating.note` attribute are hashed.
- `down` votes also become Langfuse eval-dataset items; see [Eval dataset](#eval-dataset-needs-work).
- Filter down-voted runs with `GET /api/projects/:id/traces?rating=down`.

### Lineage at generation
The current-graph `lineage` shows the graph as it is now. Generations also record the graph context they ran against: upstream chain node inputs (prompt, text, direction), the effective direction with its field sources, and for frames the panel's authoring fields, stored as a snapshot under `<project>/.studio/lineage/`. Request-specific inputs stay in the trace.

- Scope: storyboard frames (`frame.lineage`) and skill-generated node text (`lineage` on `generated` entries of `traceHistory`: registry skills, cached results, auto-attach and previs drafts). Takes, voice and sound takes and other output kinds do not record it yet.
- A cached result reused for a different node records no lineage (it was produced against another node's context), so that generation shows `not_recorded`.
- `GET /api/projects/:id/lineage/:nodeId?output=frame:<id>` or `?output=node:<id>[&traceId=<t>]` adds `atGeneration: { ref, snapshot } | null` and, when null, `atGenerationMissing: 'not_recorded' | 'unreadable'`. Without `output` the response is unchanged. The output must belong to `nodeId` (and to `panelId` when given), and `traceId` to the node's generated history, else `422`. `traceId` without `output` is a `400`. Unknown is never shown as a value: an output without a ref, or a kind that does not record one, is `not_recorded`; a missing, corrupt or mismatched snapshot is `unreadable`.
- Like `/lineage`, `/traces` and the project itself, this API response is not redacted. The [debug bundle](#debug-bundle) applies the export projection.

### Generations list (`Generations (n)`)
- Every node HUD footer displays a `Generations (n)` popover combining `artifacts.metadata.traceHistory` (`Generated`, `Edited by hand`) with failed or cancelled runs from `GET /api/projects/:id/traces?nodeId=...&status=error&includeCancelled=true` (`Failed`, `Cancelled`).
- Each row shows the action, relative timestamp, kind badge, `Open trace` link, and thumbs rating controls on `Generated` rows.

### Debug bundle
- `GET /api/projects/:id/debug-bundle?output=<kind:id>[&traceId=<t>]` exports a self-contained `debug-bundle-<output>.json` attachment containing `{ generatedAt, project, output, note, lineage, lineageAtGeneration, traces, ratings, missing }`. For `node` outputs `traceId` picks one generation from the node's generated history (default: the newest); a trace not stamped on the output is a `422`.
- `lineage` is the current graph; `lineageAtGeneration` is `{ ref, snapshot }` recorded when the output was made (see [Lineage at generation](#lineage-at-generation)), or `null` with a `missing` entry `{ kind: 'lineageAtGeneration', reason: 'not_recorded' | 'unreadable' | 'over_budget' }`. `note` says the same.
- Both lineage fields go through one export projection (`sanitizeLineageForExport` in `debugBundle.ts`): every string is redacted and path-scrubbed; with `STUDIO_TRACE_PAYLOADS=hashes`, node ids, stages, field names, direction sources (`via`), trace ids and panel enums (`shotSize`, `lens`, `transition`, `aspectRatio`) are kept and all other text (prompts, node text, direction values, panel beats and notes, titles, error messages) becomes a `sha256:` hash.
- `traces` inlines referenced blobs from `<project>/.studio/runs` only (never `~/.studio/runs`), scrubs secrets via `redact.ts`, and replaces payload attributes with hashes when `STUDIO_TRACE_PAYLOADS=hashes`. In hashes mode every other string in a trace (the summary's `file`, `studio.project.root` and any other span or event attribute) is path-scrubbed to `[PATH]`, and summary error messages become `sha256:` hashes. The bundle is capped at 200 traces and 20 MB; unfound traces appear under `missing` as `reason: 'missing'` and overflow as `reason: 'limit'`. Bytes for every possible `missing` entry are reserved before traces are admitted, and the snapshot is admitted last, only if the final serialized bundle still fits (else `over_budget`), so the bundle never exceeds the limit. If even the base payload and manifest cannot fit, the request fails with `413`.
- Click **Export debug bundle** inside the `Generations` popover (node), storyboard frame corner (`frame`), or Shot take row (`take`).

## Debugging a weak shot

1. **Open take trace**: On the weak Shot take (or storyboard frame / voice take / node HUD), click **Open take trace** (`Open trace`) to inspect the exact prompt, direction winners, references, model/provider, and raw output or error detail.
2. **Check `Generations (n)`**: Open the node's `Generations (n)` popover to see recent retries, failures, cancellations, or `Edited by hand` overrides alongside the active generation.
3. **Walk upstream lineage**: Fetch `GET /api/projects/:id/lineage/<nodeId>` (or `npm run trace -- <project> <nodeId>`) to follow `lastTraceId` back through Shot → Previs → Storyboard → Scene → Script → Story → Idea and spot the first weak upstream stage or direction override (`direction.fields`).
4. **Surface weak runs across the project**: Filter downvoted generations via `GET /api/projects/:id/traces?rating=down`.
5. **Hand off from another machine**: When traces live on someone else's machine, click **Export debug bundle** (or call `GET /api/projects/:id/debug-bundle?output=take:<takeId>`) and inspect the returned `lineage`, `traces`, `ratings`, and `missing` manifest locally.

These API routes, like the rest of the studio API, need the session token (the `x-studio-token` header from `GET /api/session`) and answer only clients on the same machine. The server binds to `127.0.0.1`; `HOST=0.0.0.0` opts in to access from other machines, which can then read prompts, traces and debug bundles. See [Local API](../README.md#local-api).

## Settings

| Variable | Default | Effect |
|---|---|---|
| `STUDIO_TRACE_LOCAL` | on | `off` stops writing `.studio/runs` |
| `STUDIO_TRACE_RETENTION_DAYS` | 180 | days of local traces to keep |
| `STUDIO_TRACE_REMOTE` | on when configured | `off` disables OTLP export |
| `STUDIO_TRACE_PAYLOADS` | `full` | `hashes` replaces prompt/input/output bodies in the remote export |
| `STUDIO_TRACE_HTTP_BODIES` | unset (off) | `1` captures JSON/text HTTP request and response bodies on `request` spans |
| `STUDIO_TRACE_HTTP_BODY_MAX_BYTES` | `262144` (256 KB) | per-body byte cap when `STUDIO_TRACE_HTTP_BODIES=1` |
| `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `LANGFUSE_HOST` | unset, unset, `http://localhost:3300` | export to Langfuse |
| `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_HEADERS` | unset | export to another OTLP collector |
| `STUDIO_MONITORING_AUTOSTART` | unset (off) | `langfuse`, `glitchtip` or `all`: start those docker stacks when the server starts |
| `GLITCHTIP_URL` | `http://localhost:3400` | GlitchTip address for the status bar dot |
| `STUDIO_LOG_LEVEL` | `info` (`silent` in tests) | server log level |
| `HOST` | `127.0.0.1` | address the server binds; a non-loopback value such as `0.0.0.0` lets other machines open the studio and read traces |

## Usage and spend

The project size popover (status bar, bottom right) ends with a **Model usage** summary: estimated spend, calls, tokens, local runtime and a "Counted since" date. It reads `GET /api/projects/:id/usage`, which aggregates `<project>/.studio/usage.jsonl`.

- **Best-effort accounting.** The local trace sink appends one row per finished model span after the run. A row that cannot be written is logged and skipped; it never fails a generation.
- **What counts as a call.** One observed model invocation (`llm`, `image` or `voice` span). A cache hit, or a request that reuses an identical in-flight generation, makes no model call and is not counted (covered for voice generation by `server/test/observability/usageProviderBoundary.test.ts`).
- **Counted since.** The timestamp of the oldest row. Work done before collection started, or while `STUDIO_TRACE_LOCAL=off`, is not included.
- **Prices apply at read time.** Spend is computed from the price table in `server/src/observability/pricing.ts` (an exact allowlist of models with published per-token rates) every time the summary is read, so editing the table reprices all history.
- **Unknown is not zero.** A call without a price or without reported token usage is left out of the estimate and the popover marks it "partial" with the number of calls missing each. When calls exist but none could be priced the estimate reads "unknown — no priced calls", and when every call is subscription or local it reads "nothing to price"; it is never `$0.00`. Token totals that some calls did not report are qualified, for example "131K out (4 of 6 calls)".
- **Subscription CLIs are not priced.** `codex-cli`, `claude-cli` and `antigravity-cli` calls are shown as "N subscription calls · tokens · not priced". They are included in the call and token totals but not in spend. Local engines (for example Ollama, ComfyUI) show call count and runtime.
- **Global draft-time calls are not attributed.** Calls made outside a project (for example drafting before a project is open) have no project to write to and appear in no project's totals.
- **Disabling.** `STUDIO_TRACE_LOCAL=off` stops collection; the popover then says usage isn't collected while local tracing is off.

## Adding tracing to new code

- New LLM or image work goes through `runModelJson` or a registered image provider: it is traced automatically.
- Wrap a new pipeline stage in `withSpan(name, kind, attrs, fn)` from `server/src/observability/trace.ts`; record what it consumed with `recordInput`, what it built with `recordPrompt({ prompt, sections, references })`, and what it produced with `recordOutput`.
- When a prompt is assembled from several sources, build it from `PromptSection`s (`server/src/domain/promptProvenance.ts`) instead of a bare string array.
- Stamp generated content with `stampTrace(node)` (`server/src/observability/lineage.ts`).
- When the client assembles a skill input, pass `contextSources` (field → `{ stage, nodeId, path }`) to `/api/skills/execute`, as the storyboard planner does.
