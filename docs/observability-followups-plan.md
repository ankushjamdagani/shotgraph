# Observability follow-ups: eval dataset, usage totals, lineage snapshots — Implementation Plan

> Status: planned 2026-12-09; revised after Codex review rounds 1–3; not started.
>
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. One reviewer per round (Claude or Codex, not both).

**Goal:** Close the three observability gaps accepted on 2026-12-09: (A) "Needs work" ratings become Langfuse eval-dataset items, (B) every project shows its observed model usage and a post-run spend estimate, (C) storyboard frames and skill-generated text keep a frozen copy of the graph context they were generated from.

**Architecture:** Task 0 (safe file reads) first. Then three independent parts, in order B → C → A. B: best-effort local accounting in `.studio/usage.jsonl`, written by the local trace sink. C: a content-addressed lineage snapshot captured inside the generation callback, linked to the producing trace through a durable per-project draft map, and stored on the output; no snapshot garbage collection. A: each output's latest persisted rating is reconciled against a Langfuse dataset item with a stable id, through a target-scoped intent log, independent of score delivery.

**Tech Stack:** Node/TypeScript server (Fastify, zod, OpenTelemetry spans, vitest), React client (vitest + Storybook), self-hosted Langfuse 4.86.0 (`docker/langfuse`).

## Global Constraints

- Pre-release: no backward compatibility, no migrations. Outputs/traces that predate a feature lack its fields; readers show "not recorded", never fabricate.
- Correctness over speed. Unknown usage or price is **unknown**, never 0 (`docs/shotgraph-requirements.md:61`).
- No in-app trace viewer. Trace inspection stays in Langfuse.
- Anything sent to Langfuse is built from an **allowlist**. Every free-text field goes through `sanitizeOutbound(text, projectRoot)` = `redactText()` then `scrubPaths()` (Task A1), then, when `STUDIO_TRACE_PAYLOADS=hashes`, a `sha256:` hash. No raw reference objects. No `{ $blob }` reads for remote export.
- Safe local reads (Task 0 helper `readContainedFile`) for every file whose name comes from data: canonical (realpath) containment of both directory and file under the canonical project root, regular file only, size cap enforced on the opened handle.
- All new files under `<project>/.studio/` (git-ignored). Appends go through `serialized()` (`server/src/services/fileSafety.ts`) and first ensure the file ends with `\n`. Whole-file writes are atomic (temp file in the same dir, then `rename`).
- Observability bookkeeping never fails a generation: catch, `log.warn`, continue.
- Interface blocks below are **declaration sketches** (names, parameters, return types), not literal code.
- Verify: `cd server && npx vitest run <path>`; `cd client && npx vitest run <path>`; `npm run check` (root: `tsc --noEmit` in both workspaces) before each commit. One commit per task. Update `docs/observability.md` in the task that changes what it describes.

## Facts the implementer needs

- Span keys: `ATTR` in `server/src/observability/trace.ts:19-46` (`ATTR.kind` = `studio.kind`: `llm`/`image`/`voice`/`stage`/…, `ATTR.provider`, `ATTR.model`, `ATTR.prompt`, `ATTR.negativePrompt`, `ATTR.references`, `ATTR.input`, `ATTR.output`, `ATTR.voiceText`, `ATTR.voiceDirection`, `ATTR.inputTokens`, `ATTR.outputTokens`). LLM prompts are recorded with `recordPrompt` → `ATTR.prompt` (`modelRunner.ts:21-27`). Always use the constants.
- Text engines emitted as `ATTR.provider` on `llm` spans: `codex-cli`, `claude-cli`, `antigravity-cli` (subscriptions), `ollama` (local) (`modelRunner.ts:10-21`). Image provider ids come from the registry wrapper (`imageProviders.ts:89`), e.g. Gemini (`imagen-3.0-generate-002`, `gemini-2.5-flash-image`), the CLI image agent, and `comfyui`. Voice spans: `voice.call` in `voiceGenerationService.ts:145-168`.
- `image.call` wraps a whole invocation; Gemini Flash Image may make several HTTP requests inside one span (`imageProviders.ts:204-259`). Voice cache hits and in-flight reuse skip `voice.call` (`voiceGenerationService.ts:410-434`).
- Local sink: `LocalTraceExporter.write` (`localSink.ts:119-138`), late project binding in `exportAsync` (`:66-98`). `STUDIO_TRACE_LOCAL=off` removes it (`otel.ts:70`).
- `inlineBlobs` (`traceStore.ts:66-78`) joins an unvalidated `$blob` into a path; `containedPath` is lexical only (`fileSafety.ts:29-35`). Fixed in Task 0.
- Skill route (`server/src/index.ts:~2265-2322`): `SkillRegistry.execute` wrapped by `generationCache.run` for cacheable skills; `draftId = currentTraceId()`; `autoAttach` stamps through `skillAttachment.ts:90` (`stampTrace`). Previs draft route (`index.ts:~1691-1707`) bypasses the registry and returns `draftId`. Save routes resolving drafts: `index.ts:1209`, `:1559`, `:2644` via `resolveAppliedDraftEntries` → `applyNodeSaveAttribution` (`lineage.ts:79-131`).
- Generation cache entries store the producer trace: `{ value, traceId }`; hits emit `cache.hit { sourceTraceId }` (`generationCache.ts:46-63`).
- Storyboard: `storyboardFrameSchema` and `storyboardPanelSchema` are `.strict()` (`server/src/domain/storyboard.ts:20-68`); panel authoring fields: `label`, `aspectRatio`, `beat`, `shotSize`, `lens`, `movement`, `dialogueCue`, `transition`, `eyeline`, `notes`, `duration`, `reference`, `referenceAssetId`, `referenceVariantId`, `subjectAssetIds`. Gallery restore parses frames through the schema (`generationGallery.ts:182`). `FilmProject.revision` may be absent (`projectService.ts:228-229`).
- Ratings: `ratings.ts`; `resolveProjectOutput` (`:80-142`) treats `take` as a footage **node** with generated `traceHistory`; frames are looked up inside storyboard panels.
- Langfuse 4.86.0 (verified against tagged source by Codex): `GET /api/public/v2/datasets/{name}`, `POST /api/public/v2/datasets`, `POST /api/public/dataset-items` (upsert by `id`, `status: 'ACTIVE' | 'ARCHIVED'`). Item ids are unique per Langfuse project across datasets. `expectedOutput: null` = absent. `409` concurrent update, `429` rate limit. Basic auth via `langfuseTarget(env)` (`otel.ts:32-40`).

---

## Task 0: Safe reads for data-named files

**Files:** Modify `server/src/services/fileSafety.ts` (add `readContainedFile`), `localSink.ts` (`isBlobRef`), `traceStore.ts` (`inlineBlobs`). Test `server/test/services/fileSafety.test.ts`, `server/test/observability/traceStore.test.ts`.

**Interface:** `readContainedFile(root: string, relPath: string, opts: { maxBytes: number }): Promise<string | undefined>` — realpath `root` and the target's parent dir and the target; both must be inside the canonical root; `open` the file, `fstat` on the handle: regular file and `size <= maxBytes`, else `undefined`. Never throws for missing/invalid; logs at debug.

**Blob layout (from `localSink.ts:26-31,146-152`):** project blobs at `<project>/.studio/runs/blobs/<sha>.txt`; shared blobs at `<global-runs>/blobs/<sha>.txt`. `inlineBlobs(spans, runsRoot)` takes the **trusted runs root** from its caller (not derived from the trace file path). For a project, first verify `realpath(runsRoot(projectRoot))` is inside `realpath(projectRoot)`; then read `readContainedFile(runsRoot, 'blobs/<sha>.txt', { maxBytes: 8 MB })`.

- [ ] **Step 1: Failing tests:** traversal `$blob: '../../project.json'` not read; non-64-hex `$blob` not a blob ref; blob file symlinked outside → not read; **`blobs/` directory symlinked outside** → not read; **project `.studio/runs` symlinked outside the project** → not read; blob > 8 MB → not read; normal blob inlined from **both** the project layout and the global layout.
- [ ] **Step 2:** Implement; `isBlobRef` requires `/^[0-9a-f]{64}$/`; update `inlineBlobs` callers (`loadTrace`, debug bundle) to pass the runs root.
- [ ] **Step 2b:** Add `readTraceSpans(runsRoot, traceFileRel, { maxBytes: 32 MB })` built on `readContainedFile` and use it wherever span data leaves the machine (debug bundle, A1). A trace file symlinked outside the runs root yields no spans.
- [ ] **Step 3:** Tests (incl. `debugBundle.test.ts`), `npm run check`. **Commit** `Read trace blobs only through canonical containment checks`.

---

## Part B — Observed model usage and post-run spend estimate

**Accounting boundary (decided):** count spans the local exporter assigns to a project, including late-bound ones; global draft-time spans are unattributed; subscription CLIs show calls and reported tokens, no dollars; no backfill ("Counted since <date>"). One row = one observed model invocation (`llm`/`image`/`voice` span), not one provider HTTP request; cache hits and in-flight reuse are not invocations.

### Task B1: Usage ledger

**Files:** Create `server/src/observability/usageLedger.ts`; modify `localSink.ts` (`write()`); test `server/test/observability/usageLedger.test.ts`, plus provider-boundary tests beside existing image/voice tests.

**Interface sketch:**
```ts
interface UsageRow {
  traceId: string; spanId: string;
  kind: 'llm' | 'image' | 'voice';
  provider?: string; model?: string;
  inputTokens?: number; outputTokens?: number;   // each absent independently when not reported
  durationMs: number; status: 'unset' | 'ok' | 'error';
  nodeId?: string; at: string;
}
usageFile(projectRoot): string                       // <root>/.studio/usage.jsonl
usageRowFromSpan(span: ReadableSpan): UsageRow | undefined
appendUsage(projectRoot, row): Promise<void>         // serialized; ensures trailing newline before appending
readUsage(projectRoot): Promise<UsageRow[]>          // skips malformed lines; dedups by `${traceId}:${spanId}`
```

- [ ] **Step 1: Failing tests:** row from `llm` span; `undefined` for `stage`; only-input-tokens span → `inputTokens` set, `outputTokens` absent; status mapping; duplicate rows deduped on read; file ending in an unterminated record → next `appendUsage` row still parses; failed append (read-only dir) logs and does not throw; concurrent appends produce whole lines.
- [ ] **Step 2:** Implement; in `LocalTraceExporter.write`, after persisting a project-scoped span, append its row (warning on failure, no retry).
- [ ] **Step 3: Provider-boundary tests:** Gemini Flash Image call with two HTTP responses inside one `image.call` → exactly one row; voice cache hit → no row; two concurrent identical voice requests (in-flight reuse) → one row; late-bound span lands in its project.
- [ ] **Step 4:** Tests, `npm run check`. **Commit** `Record observed model usage per project`.

### Task B2: Prices and usage summary endpoint

**Files:** Create `server/src/observability/pricing.ts`; modify `usageLedger.ts` (`summarizeUsage`), `server/src/routes/generationRoutes.ts`; tests `pricing.test.ts`, `usageLedger.test.ts`, route test.

**Interface sketch:**
```ts
type PriceEntry =
  | { billing: 'tokens'; inputPerMTokUsd: number; outputPerMTokUsd: number; asOf: string; source: string }
  | { billing: 'local' } | { billing: 'subscription' };
priceFor(kind, provider?, model?): PriceEntry | undefined      // undefined = no price
interface UsageSummary {
  since: string | null; localTracing: boolean; calls: number;
  inputTokens: number | null;  inputReportedCalls: number;     // null when no row reported input tokens
  outputTokens: number | null; outputReportedCalls: number;
  estimateUsd: number | null;  pricedCalls: number;            // null when nothing priced
  unpriced: { noPrice: number; missingUsage: number };         // partial estimate iff either > 0
  subscription: { calls: number; inputTokens: number | null; outputTokens: number | null };
  localCalls: number; localDurationMs: number;
}
summarizeUsage(rows, { localTracing }): UsageSummary
```
Route `GET /api/projects/:id/usage` → `{ success: true, usage: UsageSummary }`.

- [ ] **Step 1: Classification and prices.** Two layers:
  - **Provider rules** (any kind, any model, since model names are caller-supplied): `codex-cli`, `claude-cli`, `antigravity-cli`, `chatgpt` → subscription (covers `image/antigravity-cli` and `image/chatgpt`, `imageProviders.ts:288,489-497`); `ollama`, `comfyui` and the local voice runtimes → local.
  - **Dollar prices**: an exact `(kind, provider, model)` allowlist, only where the provider's official pricing page lists per-token input **and** output rates for that model (fill `asOf` + `source` at implementation). Everything else → `noPrice`. Per-image billing (Imagen `:predict`, Flash Image output images) stays unpriced. No override file. Prices apply at read time (editing the table reprices history; docs + tooltip).
- [ ] **Step 2: Failing tests:** representative emissions for every provider id the code uses today (one row each) classify as expected; each allowlisted priced tuple prices correctly; an unlisted model of a priced provider → `noPrice`; empty → nulls and `since: null`; subscription-only → `subscription.calls` and nullable token sums; local-only (duration summed, `estimateUsd: null`); token-priced row missing either direction → `missingUsage`; subscription/local never count as unpriced; `localTracing: false` passes through.
- [ ] **Step 3:** Implement; route next to `/storage` (404 missing project) + route test.
- [ ] **Step 4:** Tests, `npm run check`. **Commit** `Summarize project usage and post-run spend estimate`.

### Task B3: Usage summary in the project size popover

**Files:** Modify `ProjectSizeChip.tsx` + story; test `client/src/components/generations/ProjectSizeChip.test.tsx` (create if absent).

- [ ] **Step 1: Failing tests:** "$1.23 (partial — 4 calls without a price, 1 without usage)"; `estimateUsd: null` → "unknown", never `$0.00`; subscription line "120 subscription calls · 1.2M tokens · not priced"; `localTracing: false` → "Usage isn't collected while local tracing is off"; switching project **while the popover stays open** refetches and drops the stale response; storage failure still shows usage and vice versa.
- [ ] **Step 2:** Fetch `/usage` when the popover opens and when `projectId` changes while open (request-sequence guard). Summary only (estimate, calls, tokens, local runtime, counted since); no per-model list in this release. Chip label unchanged.
- [ ] **Step 3:** Story; client tests; `npm run check`; check in the running app (both themes, laptop width).
- [ ] **Step 4:** Docs "Usage and spend" in `docs/observability.md`. **Commit** `Show observed usage and spend estimate in the project size popover`.

---

## Part C — Graph context captured at generation time (frames and skill text)

**Scope (first release):** output kinds `frame` (storyboard frame generation) and `node` (skill-generated text: registry skills incl. cached results and auto-attach, and previs drafts). Takes, voice/sound takes and ledger-only kinds (exports, overlays, motion renders, …) are deferred until they have a consumer and acceptance test. **Claim:** a snapshot records the *graph context* — upstream chain node inputs, effective direction, and for frames the panel's authoring fields — as it was in the project object the generation ran against. Request-specific inputs stay in the trace (`ATTR.input` / `ATTR.prompt`).

### Task C1: Snapshot type, canonical hashing, safe store

**Files:** Create `server/src/observability/lineageSnapshot.ts`; modify `traceStore.ts` (extract pure `lineageChain`); test `server/test/observability/lineageSnapshot.test.ts`.

**Interface sketch:**
```ts
lineageChain(project, nodeId): { chain: VersionNode[]; direction; directionNodes: VersionNode[] } | undefined  // lineage() reuses it, response unchanged
interface SnapshotNode { nodeId: string; stage: string; title?: string; lastTraceId?: string;
  inputs: { prompt?: string; textContent?: string; direction?: unknown } }
interface PanelInputs { label?; aspectRatio?; beat; shotSize?; lens?; movement?; dialogueCue?; transition?; eyeline?;
  notes; duration?; reference?; referenceAssetId?; referenceVariantId?; subjectAssetIds? }   // exactly storyboardPanelSchema minus id/frame/frameTakes
interface LineageSnapshot { version: 1; projectRevision: number | null; targetNodeId: string; panelId?: string;
  panel?: PanelInputs; chain: SnapshotNode[]; direction; directionNodes: SnapshotNode[] }
lineageSnapshotSchema (zod, strict)
LINEAGE_DIGEST = /^[0-9a-f]{64}$/
lineageRefSchema = z.object({ snapshot: z.string().regex(LINEAGE_DIGEST), capturedAt: z.string() }).strict();  type LineageRef
buildLineageSnapshot(project, nodeId, panelId?): LineageSnapshot | undefined
saveLineageSnapshot(projectRoot, snapshot): Promise<string>                 // sha256 of canonical JSON
readLineageSnapshot(projectRoot, sha): Promise<LineageSnapshot | undefined> // invalid digest → undefined
```
- `projectRevision` is part of the hashed content (identical inputs at different revisions are different files; acceptable — files are small). No timestamp inside; capture time lives on `LineageRef`.
- Canonical JSON: recursively sorted keys, no whitespace. Write: skip if file exists; else temp + `rename`.
- Read: digest regex → `readContainedFile(root, '.studio/lineage/<sha>.json', { maxBytes: 1 MB })` → parse with schema → recompute digest; any failure → `undefined` + `log.warn`.

- [ ] **Step 1: Failing tests:** idea → story → script → scene → storyboard fixture gives 5 chain nodes; `panel` holds `beat`/`notes`/`dialogueCue`/reference fields and never the selected frame's prompt; missing `project.revision` → `projectRevision: null`; editing scene prompt changes digest; double save → one file; invalid digest, symlink, symlinked `lineage/` dir, oversized, malformed and mismatched files → `undefined`; existing `lineage()` tests green.
- [ ] **Step 2:** Implement. **Step 3:** Tests, `npm run check`. **Commit** `Build and store lineage snapshots`.

### Task C2: Capture inside the generation callback; durable draft map

**Files:** `server/src/index.ts` (skill route ~2265, previs route ~1691, storyboard frame route, save routes 1209/1559/2644), `server/src/services/generationCache.ts` (`producerTraceId`), `server/src/services/storyboardFrames.ts`, `server/src/domain/storyboard.ts` (frame schema), `server/src/services/skillAttachment.ts`, `server/src/observability/lineage.ts`, create `server/src/observability/draftLineage.ts`, `generationGallery.ts` (restore). Tests: lineage, draftLineage, storyboard frame, gallery restore, save-route tests.

**Interface sketch:**
```ts
// trace.ts ATTR: + lineageSnapshot: 'studio.lineage.snapshot'  (informational, for Langfuse/trace readers)
captureLineageSafely(projectRoot, project, nodeId, panelId?): Promise<LineageRef | undefined>
// draftLineage.ts — <root>/.studio/runs/draft-lineage.jsonl, append-only, serialized
recordDraftLineage(projectRoot, traceId: string, ref: LineageRef): Promise<void>
draftLineageFor(projectRoot, traceId: string): Promise<LineageRef | undefined>
// storyboardFrameSchema: + lineage: lineageRefSchema.optional()
// TraceHistoryEntry: + lineage?: LineageRef
// StampTraceOptions: + lineage?: LineageRef
// ResolvedDraftAttribution: + lineage?: LineageRef   (filled from draftLineageFor, not from the trace file)
```

**Rules:**
- Capture in the route, inside the generation callback, from the project object and target that callback uses (skill: `targetNodeId`; previs: `nodeId`; frame: `nodeId` + `panelId`). Record the digest on the active span and `recordDraftLineage(root, currentTraceId(), ref)` **before** the response returns the `draftId`.
- **Cache producer handoff** (`generationCache.ts`): `run()` result gains `producerTraceId?: string` — fresh: the trace active inside `generate()`; disk hit: the stored `entry.traceId`; shared in-flight: the pending result's `producerTraceId`. The fresh producer calls `recordDraftLineage` **inside** its `generate()` callback, before the value is returned/written, so the mapping exists before any waiter or disk reader sees the result. Callers (skill route **and** previs route) then: if `producerTraceId` differs from `currentTraceId()`, copy `draftLineageFor(root, producerTraceId)` under the current trace id; if not found, record nothing.
- Auto-attach: `skillAttachment` receives the ref and passes it to `stampTrace` as `lineage`.
- Save routes: `resolveAppliedDraftEntries` adds `lineage` from `draftLineageFor` per draft; `applyNodeSaveAttribution` stamps it on each `generated` entry. Manual edits get none.
- Frames: `frame.lineage = ref` at creation; gallery restore keeps it (strict schema updated).

- [ ] **Step 1: Failing tests:**
  - Skill draft → upstream edit → save → entry carries the generation-time ref.
  - Immediate save right after the draft returns (trace file not flushed yet) → ref still found (draft map, not trace).
  - Two drafts from different revisions in one save → distinct refs.
  - Cache paths, for both skill and previs: cold (own ref), disk hit (producer's ref copied), shared in-flight waiter (producer's ref copied, mapping already present when the waiter resumes); producer without a ref → none.
  - Auto-attach → `traceHistory[0].lineage` set.
  - Previs draft → save → ref set.
  - Frame generation → `frame.lineage` set; two frames sharing one media file keep distinct refs; gallery restore round-trips it.
- [ ] **Step 2:** Implement. **Step 3:** Tests, `npm run check`. **Commit** `Capture lineage at generation time for frames and skill text`.

### Task C3: Serve lineage-at-generation

**Files:** `server/src/index.ts` (`/lineage/:nodeId`), `debugBundle.ts`, `ratings.ts` (`resolveProjectOutput` → `lineage?: LineageRef`, optional `traceId` selector for `node`), `docs/observability.md`. Tests: route, `debugBundle.test.ts`.

**Contract:**
- `GET /lineage/:nodeId` without `output` → unchanged.
- `?output=frame:<id>` or `?output=node:<id>[&traceId=<t>]` → existing fields plus `atGeneration: { ref, snapshot } | null` and `atGenerationMissing?: 'not_recorded' | 'unreadable'`. Output must belong to `nodeId` (and `panelId` if given) → else 422. `traceId` not in the node's generated history → 422. Other output kinds → `atGeneration: null, atGenerationMissing: 'not_recorded'`.
- The API returns the snapshot unredacted, like the existing `/lineage`, `/traces` and `GET /api/projects/:id` responses, which already expose full prompts and node text. **Known pre-existing exposure:** the server binds `0.0.0.0` (`index.ts:118`) and GETs need no session token (`index.ts:153-159`), so any of these is readable from the LAN. C3 adds no new class of exposure; the fix (loopback default and/or token on GETs) is tracked as a separate task and should land before or with this plan. The debug bundle (exportable) uses one shared projection `sanitizeLineageForExport(value, mode)` for **both** `lineage` and `lineageAtGeneration` (field names, node ids, sources kept; creative text hashed in hashes mode).
- Bundle budget: assemble the base payload, traces and the `missing` manifest first; then admit the sanitized `lineageAtGeneration` only if the **final serialized bundle**, including the manifest entry that admission would remove or add, stays within the limit. Otherwise omit it with `missing: [{ kind: 'lineageAtGeneration', reason: 'over_budget' | 'not_recorded' | 'unreadable' }]` (bytes for that entry reserved up front). Bundle accepts the same `traceId` selector for `node` outputs.

- [ ] **Step 1: Failing tests:** unchanged response without `output`; frame output → snapshot; mismatched output → 422; unknown `traceId` → 422; historical `traceId` selects that entry's ref; unreadable snapshot → `atGenerationMissing: 'unreadable'`; bundle hashes mode hashes creative text in both lineage fields; valid snapshot exceeding remaining budget → omitted with `over_budget`; with both a snapshot and several missing traces, `Buffer.byteLength(JSON.stringify(bundle))` ≤ limit.
- [ ] **Step 2:** Implement. **Step 3:** Docs: replace the "current graph only" caveat (scope: frames + skill text). Tests, `npm run check`. **Commit** `Expose lineage at generation time in lineage API and debug bundle`.

---

## Part A — "Needs work" ratings → Langfuse eval dataset

### Task A1: Reconciled dataset sync

**Files:** Create `server/src/observability/evalDataset.ts`; modify `ratings.ts`, `redact.ts` (add `scrubPaths`), `server/src/index.ts` (startup + retry wiring), `docs/observability.md`. Tests `evalDataset.test.ts`, extend `ratings.test.ts`, `redact.test.ts`.

**Interface sketch:**
```ts
DEFAULT_EVAL_DATASET = 'studio-needs-work'                // env STUDIO_LANGFUSE_EVAL_DATASET
evalTargetKey(target, datasetName): string                // `${host}|${publicKey}|${datasetName}`
evalItemId(datasetName, projectId, output): string        // sha256 hex
scrubPaths(text, projectRoot?): string                    // projectRoot, os.homedir(), absolute POSIX paths under /Users|/home|/private|/tmp|/var, Windows drive paths → '[PATH]'
interface EvalItemPayload {                               // allowlist; nothing else is sent
  id; datasetName; status: 'ACTIVE' | 'ARCHIVED'; sourceTraceId; sourceObservationId?;
  input?: { prompt?; negativePrompt?; voiceText?; voiceDirection? };
  metadata: { projectId; outputKind; outputId; provider?; model?; note?; ratedAt; observedOutput? };
}
producerSpan(spans: StoredSpan[]): StoredSpan | undefined  // exactly one llm|image|voice span with status ≠ error, else undefined
buildEvalItem({ datasetName, projectId, projectRoot, record, span?, status, env }): EvalItemPayload
reconcileEvalItem(projectRoot, projectId, output, options?): Promise<'sent' | 'skipped' | 'failed' | 'noop'>
reconcilePending(): Promise<void>                         // retry sweep for pending intents
```
Intent log: `<root>/.studio/runs/eval-sync.json` → `{ [targetKey]: { [itemId]: { desired: 'ACTIVE' | 'ARCHIVED'; pending: boolean; everSent: boolean; ratingAt: string; producer?: { sourceTraceId: string; sourceObservationId?: string }; updatedAt } } }`, atomic writes under `serialized()`. `ratingAt` = the `at` of the rating record this intent reconciles.

**Protocol:**
1. Desired state from the latest persisted rating: `down` → ACTIVE; `up` → ARCHIVED if `everSent` or a prior ACTIVE intent exists for this target (sent or pending — a lost acknowledgment may have created it); else `noop` (never create an archive-only item for an output that was never synced).
2. Write `{ desired, pending: true, ratingAt }` **before** sending. For ACTIVE also store `producer` (the trace/observation the item is built from).
3. ACTIVE sends the full allowlisted payload. **ARCHIVED sends only `{ id, datasetName, status: 'ARCHIVED', sourceTraceId: intent.producer.sourceTraceId }`**, never rebuilt from the `up` vote's trace, so archiving can't replace the producer of the item being archived (a node can be rated against several generation traces). One item per output: a later `down` on another generation of the same output replaces the active item's producer, by design.
4. On `2xx`: `pending: false, everSent: true`. On failure: stay pending.
5. ACTIVE requires the trace to be read from the project's own runs directory via `readTraceSpans` (Task 0 Step 2b; canonical containment, size cap); a symlinked or out-of-tree trace file → no ACTIVE send (`skipped`). ARCHIVED needs no trace.
6. Per-output in-memory chain, separate from score mirroring (score failure doesn't block it and vice versa).
7. Retry and crash recovery: `reconcilePending()` runs at startup for opened projects and reconciles every output whose latest rating is **newer than its intent's `ratingAt`** (or has no intent while being `down`), plus every `pending` intent — this covers a crash between the ratings append and the intent write. Then a timer with backoff 1 min → 5 min → 15 min (cap) runs while any intent is pending; stops when none are. Target change (host/key/dataset) → new namespace; old entries untouched.
8. Producer: `producerSpan(spans)`; none or ambiguous or failed-only → no `input`, no `sourceObservationId`. Input from inline string `ATTR.prompt` (llm and image), `ATTR.negativePrompt`, `ATTR.voiceText`, `ATTR.voiceDirection`; `{ $blob }` values omitted; no `ATTR.references`. `observedOutput` = inline `ATTR.output` truncated to 2 000 chars. All text incl. `note` through `sanitizeOutbound`. No `expectedOutput`.
9. Dataset ensure per target key: `GET /api/public/v2/datasets/{name}` → 404 → `POST /api/public/v2/datasets`.
10. HTTP: retry 5xx/429/409 with the bounded delays used by `mirrorRatingToLangfuse`; other 4xx → failed (stays pending, retried by the sweep). Never throws. Span event `rating.dataset_sync` with outcome.

- [ ] **Step 1: Failing tests** (stub `fetchFn`; assert the **final HTTP body** each time; producer tests use a stored-span fixture copied from a real trace file shape):
  - down → ACTIVE, body has only allowlisted keys.
  - down → up → ARCHIVED (full DTO), same id; up with no prior intent → no request.
  - Lost ack: ACTIVE sent, crash before log update (pending stays true) → restart → up → ARCHIVED sent.
  - Outage: down while Langfuse returns 503 → later healthy → sweep sends ACTIVE without a new vote or restart.
  - down → restart → trace file deleted → up → ARCHIVED metadata-only sent.
  - Score mirror fails, dataset sync still sent. Rapid down → up → down ends ACTIVE.
  - Crash right after the ratings append of an `up` (no intent written) with a prior synced ACTIVE → startup sweep sends ARCHIVED.
  - `down` on generation A → `up` on generation B of the same node → ARCHIVED body carries A's `sourceTraceId` and no input/metadata.
  - Project trace file symlinked outside `.studio/runs` → no ACTIVE request.
  - Unchanged startup sweep (nothing pending, all intents current) → no requests.
  - Target change → separate namespace; no cross-target archive.
  - Secret in prompt and note redacted; `/Users/x/project/...` and home paths → `[PATH]`; hashes mode → `sha256:` values.
  - `$blob` input omitted; traversal `$blob` never read.
  - Two image spans → metadata only; one failed + zero ok → metadata only; LLM prompt read from `ATTR.prompt`; voice text from `ATTR.voiceText`.
  - 409/429 retried, 400 not; unconfigured → `skipped`, no request; dataset missing → created once per target key.
- [ ] **Step 2:** Implement. **Step 3:** Tests, `npm run check`.
- [ ] **Step 4: Acceptance gate — smoke test against local Langfuse 4.86.0** (results in commit message): item in `studio-needs-work` linked to its trace (and observation when known); up archives it; metadata-only ARCHIVED keeps prior input; down re-activates.
- [ ] **Step 5:** Docs "Eval dataset" under Langfuse in `docs/observability.md`. **Commit** `Add Needs work outputs to a Langfuse eval dataset`.

---

## Deferred (out of scope)

- Snapshot garbage collection.
- Lineage snapshots for takes, voice/sound takes and ledger-only kinds.
- Pricing override file; per-image/modality pricing; provider HTTP-request counts; per-model usage list in the UI.
- Usage backfill; trace CLI lineage-at-generation output.
- Pre-run spend preview and duplicate-job acceptance criteria (`docs/shotgraph-requirements.md:59-62`, tracked separately).
- Persisting producer span ids on outputs (A1 uses the unambiguous-producer rule instead).
- **Separate task (security, pre-existing):** server binds `0.0.0.0` and unauthenticated GETs expose project JSON, traces and lineage on the LAN. Should land before or with C3.

## Decisions (user accepted Codex's recommendations, 2026-12-09)

1. **Spend scope:** count project-assigned spans including late-bound ones; global draft-time spans stay unattributed.
2. **Subscription CLIs:** show calls and reported tokens, no API-equivalent dollar estimate.
3. **Backfill:** skip; show "Counted since <date>".

## Review log

- Round 1 (Codex): 4 blockers, 7 major, 2 minor — addressed in revision 1.
- Round 2 (Codex): round-1 items 2, 5, 12, 13 resolved; 1, 3, 4, 6–11 partial; 7 new issues; 2 over-scope notes. Revision 2: capture inside route callbacks with a durable draft map (incl. previs, cache hits, auto-attach, immediate save); Part C narrowed to frames + skill text with real panel fields and nullable revision; canonical-containment reads (Task 0 `readContainedFile`, symlinked parents); unambiguous non-failed producer rule, `ATTR.prompt` for LLM; `scrubPaths` in outbound sanitizing; target-scoped intent log with pending/everSent, lost-ack recovery and timed retry sweep; per-direction token nullability, `missingUsage` vs `noPrice`, real provider ids, tuple test table; provider-boundary, append-failure and unterminated-line tests; explicit C3 selector, 422s and budget-aware bundle omission; one export sanitizer for both lineage fields (local API stays unredacted like today); declaration-sketch note, `lineageRefSchema`, `npm run check`; B3 summary only with open-popover project-switch test.
- Round 3 (Codex): 12 of the 16 round-2 items resolved; 4 open (cache handoff, usage contracts, bundle budget, local-only lineage claim) + 5 new. Revision 3: `producerTraceId` from `generationCache.run` with mapping recorded inside the producer's callback, copied by skill and previs callers (cold/disk/shared tests); subscription token sums + provider-rule classification (incl. `image/chatgpt`, `image/antigravity-cli`) + exact dollar allowlist; bundle admits the snapshot against the final serialized size; trusted runs root and both blob layouts in Task 0, plus contained `readTraceSpans` for outbound span data; intent `ratingAt` + startup comparison closes the crash window after the ratings append; ARCHIVED is status-only with the stored producer; LAN exposure recorded as a pre-existing separate task.
