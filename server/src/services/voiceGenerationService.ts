import { castScratchVoice } from './sceneVoice.js';
import { resolveLineVoiceSettings, type VoiceLineCue, type VoiceSettings } from '../domain/voiceContracts.js';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { nanoid } from 'nanoid';
import {
  VOICE_CONTROLLER_NODE_TYPE,
  VOICE_TAKE_NODE_TYPE,
  type VoiceError,
  type VoiceJob,
  type VoiceJobMode,
  type VoiceTake,
  compileVoiceDirection,
  computeVoiceInputFingerprint,
  extractPreviewExcerpt,
  listControllerTakes,
  resolveVoiceControllerTranscript,
  voiceControllerSchema,
  voiceJobSchema,
  voiceTakeSchema,
} from '../domain/voice.js';
import { atomicWrite, containedPath, serialized } from './fileSafety.js';
import { recordGenerationSafely } from './generationLedger.js';
import { getDefaultPortsForType } from './graphEngine.js';
import { computeAudioWaveform, probeMedia } from './mediaService.js';
import { ProjectService, type FilmProject, type VersionNode } from './projectService.js';
import {
  VoicePipelineError,
  normalizeAndWriteVoiceAudio,
} from './voiceAudioPipeline.js';
import {
  type VoiceProvider,
  type VoiceProviderRegistry,
  createProductionVoiceRegistry,
  defaultVoiceTimeoutMs,
} from './voiceProviders.js';
import { redactProviderSecrets } from './geminiVoiceProvider.js';
import { syncVoiceControllerStaleness } from './voiceRelationships.js';
import { stampTrace } from '../observability/lineage.js';
import { ATTR, currentTraceId, recordError, recordEvent, recordOutput, setAttrs, withSpan } from '../observability/trace.js';

interface CachedVoiceMediaEntry {
  inputFingerprint: string;
  mode: VoiceJobMode;
  audioRelPath: string;
  contentHash: string;
  durationSec: number;
  sampleRate: number;
  channels: number;
  adapterVersion: string;
  waveform: number[];
  createdAt: string;
  traceId?: string;
}

const PREVIEW_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_PREVIEW_FILES = 25;

export class VoiceGenerationService {
  private readonly activeWorkers = new Map<
    string,
    { controller: AbortController; promise: Promise<void> }
  >();
  private readonly inflightCache = new Map<string, Promise<CachedVoiceMediaEntry>>();

  constructor(
    private readonly registry: VoiceProviderRegistry = createProductionVoiceRegistry(),
    private readonly timeoutMs: () => number = defaultVoiceTimeoutMs,
  ) {}

  getProviderRegistry(): VoiceProviderRegistry {
    return this.registry;
  }

  async sceneDefaults(fallback: VoiceSettings): Promise<VoiceSettings> {
    if (process.platform !== 'darwin' || !this.registry.has('system') || !this.registry.has(fallback.providerId) ||
        (await this.registry.get(fallback.providerId).availability()).status === 'ready') return fallback;
    const scratch = this.registry.get('system');
    if ((await scratch.availability()).status !== 'ready') return fallback;
    const voices = await scratch.listVoices(scratch.defaultModelId);
    const voice = voices.find(entry => entry.languages?.includes(fallback.language)) ?? voices[0];
    return voice ? { ...fallback, providerId: scratch.id, modelId: scratch.defaultModelId, voiceId: voice.id } : fallback;
  }

  async lineSettings(project: FilmProject, voiceId: string, line: VoiceLineCue, fallback: VoiceSettings) {
    const settings = resolveLineVoiceSettings(fallback, line, project.assets);
    if (settings.providerId !== 'system' || line.scratchVoiceId || line.settingsOverride?.voiceId) return settings;
    const voices = await this.registry.listVoices('system', settings.modelId);
    const fresh = await ProjectService.mutateProject(project.projectRoot, current => {
      const controller = current.nodes[voiceId]?.voiceController;
      const target = controller?.lines?.find(entry => entry.id === line.id);
      if (!controller || !target || target.characterName !== line.characterName ||
          target.characterAssetId !== line.characterAssetId ||
          resolveLineVoiceSettings(controller.settings, target, current.assets).providerId !== 'system') {
        throw new VoicePipelineError('ATTACHMENT_CONFLICT', 'Dialogue casting changed. Try again.', 409);
      }
      return castScratchVoice(current, target, voices.map(voice => voice.id));
    }, { historyLabel: 'Cast scratch voice' });
    const controller = fresh.nodes[voiceId].voiceController!;
    return resolveLineVoiceSettings(controller.settings, controller.lines!.find(entry => entry.id === line.id)!, fresh.assets);
  }

  async synthesizeInlineTake(input: {
    projectRoot: string;
    transcript: string;
    settings: import('../domain/voice.js').VoiceSettings;
    targetRelPath: string;
  }): Promise<{
    scratch?: true;
    audioUrl: string;
    durationSec: number;
    sampleRate: number;
    channels: number;
    waveform: number[];
    contentHash: string;
    inputFingerprint: string;
    createdAt: string;
    traceId?: string;
  }> {
    const provider = this.registry.get(input.settings.providerId);
    const compiledDirection = compileVoiceDirection(
      input.settings,
      provider.capabilities.direction,
    );
    const inputFingerprint = computeVoiceInputFingerprint({
      transcript: input.transcript,
      providerId: input.settings.providerId,
      modelId: input.settings.modelId,
      voiceId: input.settings.voiceId,
      language: input.settings.language,
      compiledDirection,
      adapterVersion: provider.adapterVersion,
      mode: 'full',
    });

    const controller = new AbortController();
    const { normalized, traceId } = await this.synthesizeAndNormalize({
      projectRoot: input.projectRoot,
      provider,
      transcript: input.transcript,
      compiledDirection,
      modelId: input.settings.modelId,
      voiceId: input.settings.voiceId,
      language: input.settings.language,
      mode: 'full',
      targetRelPath: input.targetRelPath,
      signal: controller.signal,
    });
    const waveform = await computeAudioWaveform(normalized.audioAbsPath).catch(() => []);
    return {
      ...(provider.id === 'system' ? { scratch: true as const } : {}),
      audioUrl: normalized.audioRelPath,
      durationSec: normalized.durationSec,
      sampleRate: normalized.sampleRate,
      channels: normalized.channels,
      waveform,
      contentHash: normalized.contentHash,
      inputFingerprint,
      createdAt: new Date().toISOString(),
      ...(traceId ? { traceId } : {}),
    };
  }

  private async synthesizeAndNormalize(input: {
    projectRoot: string;
    provider: VoiceProvider;
    transcript: string;
    compiledDirection: string;
    modelId: string;
    voiceId: string;
    language: string;
    mode: VoiceJobMode;
    targetRelPath: string;
    signal: AbortSignal;
  }) {
    return withSpan(
      'voice.call',
      'voice',
      {
        [ATTR.provider]: input.provider.id,
        [ATTR.model]: input.modelId,
        [ATTR.voiceId]: input.voiceId,
        [ATTR.voiceText]: input.transcript,
        ...(input.compiledDirection ? { [ATTR.voiceDirection]: input.compiledDirection } : {}),
        'studio.voice.mode': input.mode,
      },
      async (span) => {
        const synth = await input.provider.synthesize(
          {
            transcript: input.transcript,
            compiledDirection: input.compiledDirection,
            modelId: input.modelId,
            voiceId: input.voiceId,
            language: input.language,
            mode: input.mode,
            timeoutMs: this.timeoutMs(),
          },
          input.signal,
        );
        const normalized = await normalizeAndWriteVoiceAudio({
          projectRoot: input.projectRoot,
          targetRelPath: input.targetRelPath,
          audioBytes: synth.audioBytes,
          mimeType: synth.mimeType,
          sampleRate: synth.sampleRate,
          channels: synth.channels,
        });
        setAttrs(
          {
            'studio.voice.path': normalized.audioRelPath,
            'studio.voice.duration_sec': normalized.durationSec,
          },
          span,
        );
        recordOutput(
          {
            path: normalized.audioRelPath,
            durationSec: normalized.durationSec,
            sampleRate: normalized.sampleRate,
            channels: normalized.channels,
            contentHash: normalized.contentHash,
          },
          span,
        );
        return { synth, normalized, traceId: currentTraceId() };
      },
    );
  }

  private jobsDir(projectRoot: string): string {
    return containedPath(projectRoot, '.studio/voice-jobs');
  }

  private cacheDir(projectRoot: string): string {
    return containedPath(projectRoot, '.studio/voice-cache');
  }

  private previewDir(projectRoot: string): string {
    return containedPath(projectRoot, '.studio/voice-preview');
  }

  private requestKeyFile(projectRoot: string, voiceNodeId: string, requestId: string): string {
    const hash = createHash('sha256').update(`${voiceNodeId}\0${requestId}`).digest('hex');
    return path.join(this.jobsDir(projectRoot), `req_${hash}.json`);
  }

  private jobFile(projectRoot: string, jobId: string): string {
    if (!/^[A-Za-z0-9_-]+$/.test(jobId)) {
      throw Object.assign(new Error('Invalid voice job identifier.'), { statusCode: 400 });
    }
    return path.join(this.jobsDir(projectRoot), `${jobId}.json`);
  }

  private async saveJob(projectRoot: string, job: VoiceJob): Promise<VoiceJob> {
    const valid = voiceJobSchema.parse(job);
    const dir = this.jobsDir(projectRoot);
    await fs.mkdir(dir, { recursive: true });
    await atomicWrite(this.jobFile(projectRoot, valid.id), JSON.stringify(valid, null, 2));
    return valid;
  }

  async getJob(project: FilmProject, voiceNodeId: string, jobId: string): Promise<VoiceJob> {
    let raw: string;
    try {
      raw = await fs.readFile(this.jobFile(project.projectRoot, jobId), 'utf8');
    } catch (error: any) {
      if (error?.code === 'ENOENT') {
        throw Object.assign(new Error('Voice generation job not found.'), { statusCode: 404 });
      }
      throw error;
    }

    const job = voiceJobSchema.parse(JSON.parse(raw));
    if (job.projectId !== project.id || job.voiceNodeId !== voiceNodeId) {
      throw Object.assign(new Error('Voice generation job not found for this node.'), {
        statusCode: 404,
      });
    }

    // Reconcile unfinished jobs after server restart when no live worker owns the job.
    if (
      (job.status === 'queued' || job.status === 'running') &&
      !this.activeWorkers.has(job.id)
    ) {
      const interrupted: VoiceJob = {
        ...job,
        status: 'interrupted',
        updatedAt: new Date().toISOString(),
        error: {
          code: 'INTERRUPTED',
          message: 'Voice generation was interrupted by a server restart. Retry to generate again.',
          providerId: job.providerId,
          retryable: true,
        },
      };
      return this.saveJob(project.projectRoot, interrupted);
    }

    return job;
  }

  async getLatestJob(project: FilmProject, voiceNodeId: string): Promise<VoiceJob | null> {
    const dir = this.jobsDir(project.projectRoot);
    let entries: string[];
    try {
      entries = await fs.readdir(dir);
    } catch (error: any) {
      if (error?.code === 'ENOENT') return null;
      throw error;
    }

    let latest: VoiceJob | null = null;
    for (const file of entries) {
      if (!file.startsWith('vjob_') || !file.endsWith('.json')) continue;
      try {
        const raw = await fs.readFile(path.join(dir, file), 'utf8');
        const parsed = voiceJobSchema.parse(JSON.parse(raw));
        if (parsed.projectId !== project.id || parsed.voiceNodeId !== voiceNodeId) continue;
        if (!latest || parsed.createdAt > latest.createdAt) {
          latest = parsed;
        }
      } catch {
        // Ignore partial or unrelated job files
      }
    }

    if (!latest) return null;
    return this.getJob(project, voiceNodeId, latest.id);
  }

  private async findExistingJobForRequest(
    project: FilmProject,
    voiceNodeId: string,
    requestId: string,
  ): Promise<VoiceJob | undefined> {
    try {
      const raw = await fs.readFile(
        this.requestKeyFile(project.projectRoot, voiceNodeId, requestId),
        'utf8',
      );
      const { jobId } = JSON.parse(raw) as { jobId?: string };
      if (!jobId) return undefined;
      return await this.getJob(project, voiceNodeId, jobId);
    } catch (error: any) {
      if (error?.code === 'ENOENT') return undefined;
      return undefined;
    }
  }

  private async validateCachedMedia(
    projectRoot: string,
    inputFingerprint: string,
  ): Promise<CachedVoiceMediaEntry | undefined> {
    const entryPath = path.join(this.cacheDir(projectRoot), `${inputFingerprint}.json`);
    let entry: CachedVoiceMediaEntry;
    try {
      entry = JSON.parse(await fs.readFile(entryPath, 'utf8')) as CachedVoiceMediaEntry;
    } catch {
      return undefined;
    }
    if (!entry?.audioRelPath || !entry.contentHash) return undefined;
    try {
      const abs = containedPath(projectRoot, entry.audioRelPath);
      const bytes = await fs.readFile(abs);
      if (bytes.length < 64) return undefined;
      const actualHash = createHash('sha256').update(bytes).digest('hex');
      if (actualHash !== entry.contentHash) return undefined;
      const info = await probeMedia(abs);
      if (!info.hasAudio || !Number.isFinite(info.duration) || info.duration <= 0) {
        return undefined;
      }
      return entry;
    } catch {
      return undefined;
    }
  }

  private async prunePreviewCache(projectRoot: string): Promise<void> {
    const dir = this.previewDir(projectRoot);
    let entries: string[];
    try {
      entries = await fs.readdir(dir);
    } catch {
      return;
    }
    const now = Date.now();
    const files: Array<{ name: string; mtimeMs: number }> = [];
    for (const name of entries) {
      if (!name.endsWith('.wav')) continue;
      const full = path.join(dir, name);
      try {
        const stat = await fs.stat(full);
        if (now - stat.mtimeMs > PREVIEW_TTL_MS) {
          await fs.rm(full, { force: true });
        } else {
          files.push({ name, mtimeMs: stat.mtimeMs });
        }
      } catch {
        // Ignore transient cleanup failure
      }
    }
    if (files.length > MAX_PREVIEW_FILES) {
      files.sort((a, b) => a.mtimeMs - b.mtimeMs);
      for (const stale of files.slice(0, files.length - MAX_PREVIEW_FILES)) {
        await fs.rm(path.join(dir, stale.name), { force: true }).catch(() => {});
      }
    }
  }

  private mapProviderError(error: unknown, providerId: string): VoiceError {
    if (error instanceof VoicePipelineError) {
      return {
        code: error.code,
        message: redactProviderSecrets(error.message),
        providerId,
        retryable: error.retryable,
      };
    }
    const rawMsg = error instanceof Error ? error.message : 'Voice synthesis failed.';
    return {
      code: 'PROVIDER_FAILURE',
      message: redactProviderSecrets(rawMsg),
      providerId,
      retryable: false,
    };
  }

  private async generateOrReuseMedia(input: {
    projectRoot: string;
    provider: VoiceProvider;
    mode: VoiceJobMode;
    fresh: boolean;
    transcript: string;
    compiledDirection: string;
    modelId: string;
    voiceId: string;
    language: string;
    inputFingerprint: string;
    signal: AbortSignal;
    nodeId?: string;
  }): Promise<{ entry: CachedVoiceMediaEntry; cached: boolean }> {
    if (!input.fresh) {
      const hit = await this.validateCachedMedia(input.projectRoot, input.inputFingerprint);
      if (hit) {
        recordEvent('cache.hit', { key: input.inputFingerprint, sourceTraceId: hit.traceId });
        return { entry: hit, cached: true };
      }
    }

    const cacheKey = `${input.projectRoot}:${input.inputFingerprint}:${input.fresh ? randomUUID() : 'shared'}`;
    const existingInflight = !input.fresh ? this.inflightCache.get(cacheKey) : undefined;
    if (existingInflight) {
      recordEvent('cache.shared', { key: input.inputFingerprint });
      return { entry: await existingInflight, cached: true };
    }

    recordEvent('cache.miss', { key: input.inputFingerprint, fresh: input.fresh });
    const task = (async (): Promise<CachedVoiceMediaEntry> => {
      const suffix = randomBytes(6).toString('hex');
      const targetRelPath =
        input.mode === 'preview'
          ? `.studio/voice-preview/${input.inputFingerprint}${suffix}.wav`
          : `assets/voice/cache/${input.inputFingerprint}-${suffix}.wav`;

      const { synth, normalized, traceId } = await this.synthesizeAndNormalize({
        projectRoot: input.projectRoot,
        provider: input.provider,
        transcript: input.transcript,
        compiledDirection: input.compiledDirection,
        modelId: input.modelId,
        voiceId: input.voiceId,
        language: input.language,
        mode: input.mode,
        targetRelPath,
        signal: input.signal,
      });

      const waveform = await computeAudioWaveform(normalized.audioAbsPath).catch(() => []);

      const entry: CachedVoiceMediaEntry = {
        inputFingerprint: input.inputFingerprint,
        mode: input.mode,
        audioRelPath: normalized.audioRelPath,
        contentHash: normalized.contentHash,
        durationSec: normalized.durationSec,
        sampleRate: normalized.sampleRate,
        channels: normalized.channels,
        adapterVersion: synth.adapterVersion,
        waveform,
        createdAt: new Date().toISOString(),
        ...(traceId ? { traceId } : {}),
      };

      const cacheFolder = this.cacheDir(input.projectRoot);
      await fs.mkdir(cacheFolder, { recursive: true });
      await atomicWrite(
        path.join(cacheFolder, `${input.inputFingerprint}.json`),
        JSON.stringify(entry, null, 2),
      );

      if (input.mode === 'preview') {
        await this.prunePreviewCache(input.projectRoot);
      } else {
        await recordGenerationSafely(input.projectRoot, {
          path: normalized.audioRelPath,
          kind: 'voiceCache',
          ...(input.nodeId ? { nodeId: input.nodeId } : {}),
          traceId,
          provider: input.provider.id,
        });
      }

      return entry;
    })();

    if (!input.fresh) {
      this.inflightCache.set(cacheKey, task);
    }
    try {
      const entry = await task;
      return { entry, cached: false };
    } finally {
      this.inflightCache.delete(cacheKey);
    }
  }

  /**
   * Starts (or idempotently returns) an asynchronous Voice generation job.
   * Performs provider synthesis outside the project-write critical section and
   * safely attaches full takes inside `ProjectService.mutateProject`.
   */
  async startGeneration(
    project: FilmProject,
    voiceNodeId: string,
    input: {
      revision: number;
      requestId: string;
      mode: VoiceJobMode;
      fresh?: boolean;
    },
  ): Promise<{ job: VoiceJob; revision: number }> {
    const lockKey = `voice-req:${project.projectRoot}:${voiceNodeId}:${input.requestId}`;
    return serialized(lockKey, async () => {
      const currentRevision = project.revision ?? 0;

      const controllerNode = project.nodes[voiceNodeId];
      if (
        !controllerNode ||
        controllerNode.type !== VOICE_CONTROLLER_NODE_TYPE ||
        controllerNode.stage !== 'voice' ||
        controllerNode.parentId !== null ||
        !controllerNode.voiceController
      ) {
        throw Object.assign(new Error('Voice controller not found.'), { statusCode: 404 });
      }

      const controller = voiceControllerSchema.parse(controllerNode.voiceController);
      const existing = await this.findExistingJobForRequest(project, voiceNodeId, input.requestId);
      if (existing) {
        if (existing.mode !== input.mode || existing.fresh !== Boolean(input.fresh)) {
          throw Object.assign(
            new Error(
              `Request ID "${input.requestId}" was already used with a different generation mode or fresh setting.`,
            ),
            { statusCode: 409 },
          );
        }

        // Validate payload compatibility if the controller still resolves cleanly.
        const resolvedReplaySource = resolveVoiceControllerTranscript(controller, project.nodes);
        if (!resolvedReplaySource.brokenSource && resolvedReplaySource.transcript) {
          const { provider: replayProvider, compiledDirection: replayDirection } =
            await this.registry.validateSettings(controller.settings);
          const replayText =
            input.mode === 'preview'
              ? extractPreviewExcerpt(
                  resolvedReplaySource.transcript,
                  replayProvider.capabilities.previewMaxChars,
                )
              : resolvedReplaySource.transcript;
          const replayFingerprint = computeVoiceInputFingerprint({
            transcript: replayText,
            providerId: replayProvider.id,
            modelId: controller.settings.modelId,
            voiceId: controller.settings.voiceId,
            language: controller.settings.language,
            compiledDirection: replayDirection,
            adapterVersion: replayProvider.adapterVersion,
            mode: input.mode,
          });
          if (replayFingerprint !== existing.inputFingerprint) {
            throw Object.assign(
              new Error(
                `Request ID "${input.requestId}" conflicts with modified Voice settings or dialogue.`,
              ),
              { statusCode: 409 },
            );
          }
        }

        return { job: existing, revision: currentRevision };
      }

      if (input.revision !== currentRevision) {
        throw Object.assign(
          new Error('Project changed before generation started. Reload and retry.'),
          { statusCode: 409 },
        );
      }

      const { provider, compiledDirection } = await this.registry.validateSettings(
        controller.settings,
      );

      if (input.mode === 'preview' && !provider.capabilities.preview) {
        throw new VoicePipelineError(
          'UNSUPPORTED_CONTROL',
          `Provider "${provider.id}" does not support audio previews.`,
          400,
        );
      }

      const resolvedSource = resolveVoiceControllerTranscript(controller, project.nodes);
      if (resolvedSource.brokenSource) {
        throw Object.assign(new Error(resolvedSource.reason ?? 'Linked Script is missing.'), {
          statusCode: 409,
        });
      }
      if (!resolvedSource.transcript) {
        throw new VoicePipelineError(
          'EMPTY_TRANSCRIPT',
          'Enter spoken dialogue in the linked Script or manual text before generating voice.',
          400,
        );
      }

      if (input.mode === 'full' && resolvedSource.transcript.length > provider.capabilities.maxInputChars) {
        throw new VoicePipelineError(
          'INVALID_INPUT',
          `Dialogue exceeds ${provider.capabilities.maxInputChars} characters for ${provider.label}.`,
          400,
        );
      }

      const effectiveText =
        input.mode === 'preview'
          ? extractPreviewExcerpt(resolvedSource.transcript, provider.capabilities.previewMaxChars)
          : resolvedSource.transcript;

      const inputFingerprint = computeVoiceInputFingerprint({
        transcript: effectiveText,
        providerId: provider.id,
        modelId: controller.settings.modelId,
        voiceId: controller.settings.voiceId,
        language: controller.settings.language,
        compiledDirection,
        adapterVersion: provider.adapterVersion,
        mode: input.mode,
      });

      const availability = await provider.availability();
      if (availability.status !== 'ready') {
        throw new VoicePipelineError(
          availability.status === 'missing_credentials'
            ? 'MISSING_CREDENTIALS'
            : 'PROVIDER_FAILURE',
          availability.reason ?? `${provider.label} is not available.`,
          503,
        );
      }

      const jobId = `vjob_${nanoid(12)}`;
      const now = new Date().toISOString();
      const initialJob = voiceJobSchema.parse({
        id: jobId,
        projectId: project.id,
        voiceNodeId,
        requestId: input.requestId,
        mode: input.mode,
        fresh: Boolean(input.fresh),
        status: 'queued',
        inputFingerprint,
        transcriptExcerpt: effectiveText.slice(0, 280),
        providerId: provider.id,
        modelId: controller.settings.modelId,
        voiceId: controller.settings.voiceId,
        createdAt: now,
        updatedAt: now,
      });

      const abortController = new AbortController();
      const startedAt = Date.now();
      let releaseWorker!: () => void;
      let startAborted = false;
      const workerGate = new Promise<void>((resolve) => {
        releaseWorker = resolve;
      });

      const worker = (async () => {
        await workerGate;
        if (startAborted) return;
        await withSpan(
          'voice.job',
          'job',
          { [ATTR.nodeId]: voiceNodeId, 'studio.job.id': jobId, 'studio.voice.mode': input.mode },
          async (jobSpan) => {
            try {
              await this.saveJob(project.projectRoot, {
                ...initialJob,
                status: 'running',
                updatedAt: new Date().toISOString(),
              });

              const { entry, cached } = await this.generateOrReuseMedia({
                projectRoot: project.projectRoot,
                provider,
                mode: input.mode,
                fresh: Boolean(input.fresh),
                transcript: effectiveText,
                compiledDirection,
                modelId: controller.settings.modelId,
                voiceId: controller.settings.voiceId,
                language: controller.settings.language,
                inputFingerprint,
                signal: abortController.signal,
                nodeId: voiceNodeId,
              });

              if (input.mode === 'preview') {
                await this.saveJob(project.projectRoot, {
                  ...initialJob,
                  status: 'complete',
                  updatedAt: new Date().toISOString(),
                  elapsedMs: Date.now() - startedAt,
                  cached,
                  previewUrl: entry.audioRelPath,
                  durationSec: entry.durationSec,
                });
                return;
              }

              // Full take attachment: copy immutable take file so each take owns its bytes independently,
              // then inspect latest persisted project inside the write lock without overwriting concurrent edits.
              const takeNodeId = `node_voicetake_${nanoid(8)}`;
              const takeRelPath = `assets/voice/takes/${takeNodeId}.wav`;
              const takeAbsPath = containedPath(project.projectRoot, takeRelPath);
              await fs.mkdir(path.dirname(takeAbsPath), { recursive: true });
              await fs.copyFile(containedPath(project.projectRoot, entry.audioRelPath), takeAbsPath);

              let attachmentConflictReason: string | undefined;
              await ProjectService.mutateProject(
                project.projectRoot,
                async (freshProject) => {
                  const freshControllerNode = freshProject.nodes[voiceNodeId];
                  if (
                    !freshControllerNode ||
                    freshControllerNode.type !== VOICE_CONTROLLER_NODE_TYPE ||
                    !freshControllerNode.voiceController
                  ) {
                    attachmentConflictReason =
                      'Voice controller was removed while generating. Audio remains cached.';
                    return;
                  }

                  const freshCtrl = freshControllerNode.voiceController;
                  const freshResolved = resolveVoiceControllerTranscript(
                    freshCtrl,
                    freshProject.nodes,
                  );
                  if (freshResolved.brokenSource || !freshResolved.transcript) {
                    attachmentConflictReason =
                      'Linked Script changed or was removed while generating. Audio remains cached.';
                    return;
                  }
                  const freshCompiled = compileVoiceDirection(
                    freshCtrl.settings,
                    provider.capabilities.direction,
                  );
                  const freshFingerprint = computeVoiceInputFingerprint({
                    transcript: freshResolved.transcript,
                    providerId: freshCtrl.settings.providerId,
                    modelId: freshCtrl.settings.modelId,
                    voiceId: freshCtrl.settings.voiceId,
                    language: freshCtrl.settings.language,
                    compiledDirection: freshCompiled,
                    adapterVersion: provider.adapterVersion,
                    mode: 'full',
                  });

                  if (freshFingerprint !== inputFingerprint) {
                    attachmentConflictReason =
                      'Voice settings or Script dialogue changed while generating. Existing work was preserved and completed audio remains cached.';
                    return;
                  }

                  const existingTakes = listControllerTakes(freshProject.nodes, voiceNodeId);
                  const takeIndex = existingTakes.length + 1;
                  const takeData: VoiceTake = voiceTakeSchema.parse({
                    ...(provider.id === 'system' ? { scratch: true } : {}),
                    controllerId: voiceNodeId,
                    requestId: input.requestId,
                    providerId: provider.id,
                    modelId: freshCtrl.settings.modelId,
                    voiceId: freshCtrl.settings.voiceId,
                    effectiveSettings: freshCtrl.settings,
                    transcriptSnapshot: freshResolved.transcript,
                    inputFingerprint,
                    adapterVersion: entry.adapterVersion,
                    durationSec: entry.durationSec,
                    sampleRate: entry.sampleRate,
                    channels: entry.channels,
                    contentHash: entry.contentHash,
                    ...(entry.traceId ? { traceId: entry.traceId } : {}),
                    createdAt: new Date().toISOString(),
                  });

                  const ports = getDefaultPortsForType(VOICE_TAKE_NODE_TYPE);
                  const takeNode: VersionNode = {
                    id: takeNodeId,
                    type: VOICE_TAKE_NODE_TYPE,
                    stage: 'voice_take',
                    parentId: voiceNodeId,
                    versionLabel: `Take ${takeIndex}`,
                    title: provider.id === 'system' ? 'Scratch' : `${freshControllerNode.title} · Take ${takeIndex}`,
                    modelEngine: 'external',
                    prompt: '',
                    position: {
                      x: (freshControllerNode.position?.x ?? 1320) + 380,
                      y: (freshControllerNode.position?.y ?? 120) + existingTakes.length * 160,
                    },
                    inputPorts: ports.inputPorts,
                    outputPorts: ports.outputPorts,
                    voiceTake: takeData,
                    artifacts: {
                      audioUrl: takeRelPath,
                      metadata: {
                        durationSec: entry.durationSec,
                        sampleRate: entry.sampleRate,
                        channels: entry.channels,
                        waveform: entry.waveform,
                      },
                    },
                    metadata: {
                      createdAt: takeData.createdAt,
                      status: 'ready',
                    },
                  };
                  stampTrace(takeNode, entry.traceId, { action: 'voice.generate' });

                  freshProject.nodes[takeNodeId] = takeNode;
                  const nextSelected = freshCtrl.selectedTakeId ?? takeNodeId;
                  freshControllerNode.voiceController = voiceControllerSchema.parse({
                    ...freshCtrl,
                    selectedTakeId: nextSelected,
                    latestJobId: jobId,
                  });
                  freshControllerNode.metadata = {
                    ...freshControllerNode.metadata,
                    status: 'ready',
                  };
                  syncVoiceControllerStaleness(
                    freshProject,
                    voiceNodeId,
                    provider.capabilities.direction,
                  );
                },
                {
                  historyLabel: 'Generated voice take',
                  historyDetail: `${controller.settings.voiceId} (${controller.settings.deliveryPreset})`,
                },
              ).catch(async (err) => {
                await fs.rm(takeAbsPath, { force: true }).catch(() => {});
                throw err;
              });

              if (attachmentConflictReason) {
                await fs.rm(takeAbsPath, { force: true }).catch(() => {});
                await this.saveJob(project.projectRoot, {
                  ...initialJob,
                  status: 'conflict',
                  updatedAt: new Date().toISOString(),
                  elapsedMs: Date.now() - startedAt,
                  cached,
                  error: {
                    code: 'ATTACHMENT_CONFLICT',
                    message: attachmentConflictReason,
                    providerId: provider.id,
                    retryable: true,
                  },
                });
                return;
              }
              await recordGenerationSafely(project.projectRoot, {
                path: takeRelPath,
                kind: 'voiceTake',
                nodeId: voiceNodeId,
                ref: { takeId: takeNodeId },
                traceId: entry.traceId,
                provider: provider.id,
              });

              await this.saveJob(project.projectRoot, {
                ...initialJob,
                status: 'complete',
                updatedAt: new Date().toISOString(),
                elapsedMs: Date.now() - startedAt,
                cached,
                takeNodeId,
                durationSec: entry.durationSec,
              });
            } catch (error) {
              recordError(error, jobSpan);
              const mapped = this.mapProviderError(error, provider.id);
              await this.saveJob(project.projectRoot, {
                ...initialJob,
                status: mapped.code === 'INTERRUPTED' ? 'interrupted' : 'failed',
                updatedAt: new Date().toISOString(),
                elapsedMs: Date.now() - startedAt,
                error: mapped,
              }).catch(() => {});
            } finally {
              this.activeWorkers.delete(jobId);
            }
          },
        );
      })();

      this.activeWorkers.set(jobId, { controller: abortController, promise: worker });
      try {
        await this.saveJob(project.projectRoot, initialJob);
        await fs.mkdir(this.jobsDir(project.projectRoot), { recursive: true });
        await atomicWrite(
          this.requestKeyFile(project.projectRoot, voiceNodeId, input.requestId),
          JSON.stringify({ jobId }),
        );
      } catch (err) {
        startAborted = true;
        releaseWorker();
        this.activeWorkers.delete(jobId);
        throw err;
      }
      releaseWorker();
      return { job: initialJob, revision: currentRevision };
    });
  }

  async waitForJob(project: FilmProject, voiceNodeId: string, jobId: string): Promise<VoiceJob> {
    const active = this.activeWorkers.get(jobId);
    if (active) await active.promise;
    return this.getJob(project, voiceNodeId, jobId);
  }
}
