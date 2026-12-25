import { createHash } from 'node:crypto';
import { constants as fsConstants } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { nanoid } from 'nanoid';
import {
  MAX_DIALOGUE_VOICE_TAKES,
  type VoiceError,
  type VoiceJob,
  type VoiceJobMode,
  type VoiceSettings,
  type VoiceTakeRecord,
  compileVoiceDirection,
  computeDialogueLineFingerprint,
  computeVoiceInputFingerprint,
  isVoiceTakeStale,
  preferredDialogueTake,
  resolveDialogueLineVoiceSettings,
  voiceJobSchema,
} from '../domain/voice.js';
import type { ScriptDialogueBeat, ScreenplayScene } from '../domain/screenplay.js';
import { atomicWrite, containedPath, moveToTrash } from './fileSafety.js';
import {
  isMediaLedgerEntry,
  normalizeProjectPath,
  readLedger,
  recordGenerationSafely,
  tombstoneGenerations,
} from './generationLedger.js';
import { emitJobChange } from './jobEvents.js';
import { collectMediaReferences, hardReferences } from './mediaReferences.js';
import { computeAudioWaveform, probeMedia } from './mediaService.js';
import { ProjectService, type FilmProject } from './projectService.js';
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
import { DEFAULT_VOICE_SETTINGS } from './voiceRelationships.js';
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

export type TableReadPlaylistItem =
  | {
      kind: 'dialogue';
      sceneId: string;
      elementId: string;
      speaker: string;
      line: string;
      takeId?: string;
      audioUrl?: string;
      durationSec?: number;
    }
  | {
      kind: 'action';
      sceneId: string;
      elementId: string;
      pauseSec: number;
    }
  | {
      kind: 'silence';
      sceneId: string;
      elementId: string;
      pauseSec: number;
    };

const MANAGED_TAKES_PREFIX = 'assets/voice/takes/';

// Shared job registry for Activity chip (`projectJobs.ts`)
const voiceJobsByProject = new Map<string, Map<string, VoiceJob>>();
const activeVoiceWorkers = new Map<string, { controller: AbortController; promise: Promise<void> }>();
const activeReadByScript = new Map<string, string>();

function trackVoiceJob(job: VoiceJob): void {
  let map = voiceJobsByProject.get(job.projectId);
  if (!map) {
    map = new Map();
    voiceJobsByProject.set(job.projectId, map);
  }
  map.set(job.id, job);
  emitJobChange(job.projectId);
}

export function listVoiceJobs(projectId: string): VoiceJob[] {
  const map = voiceJobsByProject.get(projectId);
  return map ? Array.from(map.values()) : [];
}

export function cancelVoiceJob(projectId: string, jobId: string): VoiceJob | undefined {
  const map = voiceJobsByProject.get(projectId);
  const job = map?.get(jobId);
  if (!job || (job.status !== 'queued' && job.status !== 'running')) return undefined;
  const worker = activeVoiceWorkers.get(jobId);
  worker?.controller.abort();
  const cancelled: VoiceJob = {
    ...job,
    status: 'cancelled',
    updatedAt: new Date().toISOString(),
  };
  map!.set(jobId, cancelled);
  emitJobChange(projectId);
  return cancelled;
}

export async function isReadableManagedTakeFile(
  projectRoot: string,
  relPath: string | undefined,
): Promise<boolean> {
  if (!relPath) return false;
  const normalized = normalizeProjectPath(relPath);
  if (
    !normalized.startsWith(MANAGED_TAKES_PREFIX) ||
    !normalized.endsWith('.wav') ||
    normalized.includes('..') ||
    normalized.includes('\\')
  ) {
    return false;
  }
  try {
    const takesRootAbs = await fs.realpath(containedPath(projectRoot, MANAGED_TAKES_PREFIX));
    const candidateAbs = containedPath(projectRoot, normalized);
    const stat = await fs.lstat(candidateAbs);
    if (!stat.isFile() || stat.isSymbolicLink()) return false;
    const realAbs = await fs.realpath(candidateAbs);
    if (!realAbs.startsWith(takesRootAbs + path.sep)) return false;
    await fs.access(realAbs, fsConstants.R_OK);
    return true;
  } catch {
    return false;
  }
}

export async function trashManagedVoiceTakeFile(
  projectRoot: string,
  project: FilmProject,
  relPath: string | undefined,
): Promise<boolean> {
  if (!relPath) return false;
  const normalized = normalizeProjectPath(relPath);
  if (
    !normalized.startsWith(MANAGED_TAKES_PREFIX) ||
    !normalized.endsWith('.wav') ||
    normalized.includes('..') ||
    normalized.includes('\\')
  ) {
    return false;
  }
  const refs = collectMediaReferences(project);
  if (hardReferences(refs, normalized).length > 0) return false;

  try {
    const takesRootAbs = await fs.realpath(containedPath(projectRoot, MANAGED_TAKES_PREFIX));
    const candidateAbs = containedPath(projectRoot, normalized);
    const stat = await fs.lstat(candidateAbs);
    if (!stat.isFile() || stat.isSymbolicLink()) return false;
    const realAbs = await fs.realpath(candidateAbs);
    if (!realAbs.startsWith(takesRootAbs + path.sep)) return false;

    await moveToTrash(realAbs);
    const ledger = await readLedger(projectRoot);
    await tombstoneGenerations(
      projectRoot,
      ledger
        .filter((entry) => isMediaLedgerEntry(entry) && entry.path === normalized)
        .map((entry) => entry.id),
    );
    return true;
  } catch {
    return false;
  }
}

function parseVoiceActionModelId(raw?: string): { providerId: string; modelId: string } | undefined {
  if (!raw?.startsWith('voice:')) return undefined;
  const rest = raw.slice('voice:'.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) return undefined;
  return { providerId: rest.slice(0, slash), modelId: rest.slice(slash + 1) };
}

function findDialogueBeat(
  project: FilmProject,
  scriptId: string,
  elementId: string,
  sceneId?: string,
): { script: NonNullable<FilmProject['nodes'][string]>; scene: ScreenplayScene; beat: ScriptDialogueBeat } {
  const script = project.nodes[scriptId];
  if (!script || script.stage !== 'script') {
    throw Object.assign(new Error('Script node not found.'), { statusCode: 404 });
  }
  const matches: Array<{ scene: ScreenplayScene; beat: ScriptDialogueBeat }> = [];
  for (const scene of (script.artifacts?.scenes ?? []) as ScreenplayScene[]) {
    if (sceneId && scene.id !== sceneId) continue;
    for (const el of scene.elements ?? []) {
      if (el.id === elementId && el.kind === 'dialogue') {
        matches.push({ scene, beat: el });
      }
    }
  }
  if (matches.length === 0) {
    throw Object.assign(new Error('Dialogue line not found.'), { statusCode: 404 });
  }
  if (matches.length > 1) {
    throw Object.assign(new Error(`Duplicate dialogue element id "${elementId}".`), { statusCode: 409 });
  }
  return { script, scene: matches[0].scene, beat: matches[0].beat };
}

export class VoiceGenerationService {
  private readonly inflightCache = new Map<string, Promise<CachedVoiceMediaEntry>>();

  constructor(
    private readonly registry: VoiceProviderRegistry = createProductionVoiceRegistry(),
    private readonly timeoutMs: () => number = defaultVoiceTimeoutMs,
  ) {}

  getProviderRegistry(): VoiceProviderRegistry {
    return this.registry;
  }

  async sceneDefaults(fallback: VoiceSettings): Promise<VoiceSettings> {
    if (
      process.platform !== 'darwin' ||
      !this.registry.has('system') ||
      !this.registry.has(fallback.providerId) ||
      (await this.registry.get(fallback.providerId).availability()).status === 'ready'
    ) {
      return fallback;
    }
    const scratch = this.registry.get('system');
    if ((await scratch.availability()).status !== 'ready') return fallback;
    const voices = await scratch.listVoices(scratch.defaultModelId);
    const voice = voices.find((entry) => entry.languages?.includes(fallback.language)) ?? voices[0];
    return voice
      ? { ...fallback, providerId: scratch.id, modelId: scratch.defaultModelId, voiceId: voice.id }
      : fallback;
  }

  async resolveProjectVoiceDefaults(
    project: FilmProject,
    override?: { providerId?: string; modelId?: string },
  ): Promise<VoiceSettings> {
    const actionModel = parseVoiceActionModelId(project.aiActionModels?.['voice.generate']);
    const base: VoiceSettings = {
      ...DEFAULT_VOICE_SETTINGS,
      ...(actionModel ?? {}),
      ...(override?.providerId ? { providerId: override.providerId } : {}),
      ...(override?.modelId ? { modelId: override.modelId } : {}),
    };
    if (override?.providerId || actionModel?.providerId) {
      if (this.registry.has(base.providerId)) {
        const provider = this.registry.get(base.providerId);
        if (!override?.modelId && !actionModel?.modelId) {
          base.modelId = provider.defaultModelId;
        }
        const voices = await provider.listVoices(base.modelId).catch(() => []);
        if (voices.length > 0 && !voices.some((v) => v.id === base.voiceId)) {
          base.voiceId = voices[0].id;
        }
      }
      return base;
    }
    const resolved = await this.sceneDefaults(base);
    if (this.registry.has(resolved.providerId)) {
      const provider = this.registry.get(resolved.providerId);
      if (
        !override?.modelId &&
        !actionModel?.modelId &&
        !provider.models.some((m) => m.id === resolved.modelId)
      ) {
        resolved.modelId = provider.defaultModelId;
      }
    }
    return resolved;
  }

  async synthesizeInlineTake(input: {
    projectRoot: string;
    transcript: string;
    settings: VoiceSettings;
    targetRelPath: string;
    speakerId?: string;
    deliveryNote?: string;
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
      ...(input.speakerId !== undefined ? { speakerId: input.speakerId } : {}),
      ...(input.deliveryNote !== undefined ? { deliveryNote: input.deliveryNote } : {}),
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
    trackVoiceJob(valid);
    return valid;
  }

  async getJob(project: FilmProject, scriptId: string, jobId: string): Promise<VoiceJob> {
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
    if (job.projectId !== project.id || job.scriptId !== scriptId) {
      throw Object.assign(new Error('Voice generation job not found for this script.'), {
        statusCode: 404,
      });
    }

    if ((job.status === 'queued' || job.status === 'running') && !activeVoiceWorkers.has(job.id)) {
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
      const existing = await this.validateCachedMedia(input.projectRoot, input.inputFingerprint);
      if (existing) {
        recordEvent('voice.cache_hit', { provider: input.provider.id, mode: input.mode });
        return { entry: existing, cached: true };
      }
    }

    const inflightKey = `${input.projectRoot}:${input.inputFingerprint}:${input.fresh ? 'fresh' : 'cached'}`;
    const existingInflight = this.inflightCache.get(inflightKey);
    if (existingInflight) {
      const entry = await existingInflight;
      return { entry, cached: true };
    }

    const runPromise = (async (): Promise<CachedVoiceMediaEntry> => {
      const targetRelPath = `.studio/voice-cache/${input.inputFingerprint}.wav`;
      const { normalized, traceId } = await this.synthesizeAndNormalize({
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
        adapterVersion: input.provider.adapterVersion,
        waveform,
        createdAt: new Date().toISOString(),
        ...(traceId ? { traceId } : {}),
      };
      const metaDir = this.cacheDir(input.projectRoot);
      await fs.mkdir(metaDir, { recursive: true });
      await atomicWrite(
        path.join(metaDir, `${input.inputFingerprint}.json`),
        JSON.stringify(entry, null, 2),
      );
      return entry;
    })();

    this.inflightCache.set(inflightKey, runPromise);
    try {
      const entry = await runPromise;
      return { entry, cached: false };
    } finally {
      this.inflightCache.delete(inflightKey);
    }
  }

  private normalizeVoiceError(error: unknown, providerId: string): VoiceError {
    if (error instanceof VoicePipelineError) {
      return {
        code: error.code,
        message: redactProviderSecrets(error.message),
        providerId,
        retryable: error.code === 'TIMEOUT' || error.code === 'PROVIDER_FAILURE',
      };
    }
    if ((error as any)?.name === 'AbortError') {
      return {
        code: 'INTERRUPTED',
        message: 'Voice generation was cancelled.',
        providerId,
        retryable: true,
      };
    }
    return {
      code: 'PROVIDER_FAILURE',
      message: redactProviderSecrets(
        error instanceof Error ? error.message : 'Voice generation failed.',
      ),
      providerId,
      retryable: true,
    };
  }

  private async synthesizeBeatTake(input: {
    project: FilmProject;
    scriptId: string;
    beat: ScriptDialogueBeat;
    settings: VoiceSettings;
    fresh: boolean;
    signal: AbortSignal;
    label?: string;
  }): Promise<{ take: VoiceTakeRecord; cached: boolean }> {
    const { provider, compiledDirection } = await this.registry.validateSettings(input.settings);
    const transcript = input.beat.line.trim();
    if (!transcript) {
      throw new VoicePipelineError('EMPTY_TRANSCRIPT', 'Dialogue line has no text to synthesize.', 400);
    }
    if (transcript.length > provider.capabilities.maxInputChars) {
      throw new VoicePipelineError(
        'INVALID_INPUT',
        `Dialogue exceeds ${provider.capabilities.maxInputChars} characters for ${provider.label}.`,
        400,
      );
    }
    const availability = await provider.availability();
    if (availability.status !== 'ready') {
      throw new VoicePipelineError(
        availability.status === 'missing_credentials' ? 'MISSING_CREDENTIALS' : 'PROVIDER_FAILURE',
        availability.reason ?? `${provider.label} is not available.`,
        503,
      );
    }

    const inputFingerprint = computeDialogueLineFingerprint({
      beat: input.beat,
      settings: input.settings,
      supportsDirection: provider.capabilities.direction,
      adapterVersion: provider.adapterVersion,
    });

    const { entry, cached } = await this.generateOrReuseMedia({
      projectRoot: input.project.projectRoot,
      provider,
      mode: 'full',
      fresh: input.fresh,
      transcript,
      compiledDirection,
      modelId: input.settings.modelId,
      voiceId: input.settings.voiceId,
      language: input.settings.language,
      inputFingerprint,
      signal: input.signal,
      nodeId: input.scriptId,
    });

    const takeId = `vt_${nanoid(8)}`;
    const takeRelPath = `${MANAGED_TAKES_PREFIX}${takeId}.wav`;
    const takeAbsPath = containedPath(input.project.projectRoot, takeRelPath);
    await fs.mkdir(path.dirname(takeAbsPath), { recursive: true });
    await fs.copyFile(containedPath(input.project.projectRoot, entry.audioRelPath), takeAbsPath);

    const deliveryNote =
      input.beat.voice?.deliveryNote !== undefined
        ? input.beat.voice.deliveryNote.trim()
        : input.beat.delivery?.trim() ?? '';

    const existingCount = input.beat.voice?.takes.length ?? 0;
    const take: VoiceTakeRecord = {
      id: takeId,
      label: provider.id === 'system' ? 'Scratch' : input.label ?? `Take ${existingCount + 1}`,
      ...(provider.id === 'system' ? { scratch: true as const } : {}),
      audioUrl: takeRelPath,
      durationSec: entry.durationSec,
      sampleRate: entry.sampleRate,
      channels: entry.channels,
      waveform: entry.waveform,
      contentHash: entry.contentHash,
      transcriptSnapshot: transcript,
      inputFingerprint,
      settingsSnapshot: input.settings,
      speakerSnapshot: input.beat.speaker,
      characterAssetIdSnapshot: input.beat.speakerId,
      ...(deliveryNote ? { deliveryNoteSnapshot: deliveryNote } : {}),
      ...(entry.traceId ? { traceId: entry.traceId } : {}),
      createdAt: new Date().toISOString(),
    };

    return { take, cached };
  }

  private async attachTakeToLine(
    projectRoot: string,
    scriptId: string,
    elementId: string,
    take: VoiceTakeRecord,
    expected: {
      sceneId?: string;
      transcript: string;
      speakerId: string;
      inputFingerprint: string;
      supportsDirection: boolean;
      adapterVersion: string;
      defaults: VoiceSettings;
      originalPreferredTakeId?: string;
      signal?: AbortSignal;
      skipIfFreshPreferredExists?: boolean;
    },
    options: { jobId?: string; makePreferredIfStaleOrEmpty?: boolean } = {},
  ): Promise<{ project: FilmProject; usedTake: VoiceTakeRecord; attached: boolean }> {
    const evictedPaths: string[] = [];
    let usedTake = take;
    let attached = false;

    const updated = await ProjectService.mutateProject(
      projectRoot,
      async (fresh) => {
        if (expected.signal?.aborted) {
          throw new VoicePipelineError('INTERRUPTED', 'Voice generation was cancelled.', 499);
        }
        const { script, beat } = findDialogueBeat(fresh, scriptId, elementId, expected.sceneId);
        const freshSettings = resolveDialogueLineVoiceSettings(expected.defaults, beat, fresh.assets);
        const freshFingerprint = computeDialogueLineFingerprint({
          beat,
          settings: freshSettings,
          supportsDirection: expected.supportsDirection,
          adapterVersion: expected.adapterVersion,
        });

        if (
          beat.line.trim() !== expected.transcript ||
          beat.speakerId !== expected.speakerId ||
          freshFingerprint !== expected.inputFingerprint
        ) {
          throw new VoicePipelineError(
            'ATTACHMENT_CONFLICT',
            'Dialogue inputs changed while generating. Try again.',
            409,
          );
        }

        if (expected.skipIfFreshPreferredExists) {
          const freshPref = preferredDialogueTake(beat);
          if (
            freshPref &&
            !isVoiceTakeStale(freshPref, freshFingerprint) &&
            (await isReadableManagedTakeFile(projectRoot, freshPref.audioUrl))
          ) {
            usedTake = freshPref;
            attached = false;
            return;
          }
        }

        const voice = beat.voice ?? { takes: [] };
        voice.takes.push(take);
        if (!voice.preferredTakeId) {
          voice.preferredTakeId = take.id;
        } else if (
          options.makePreferredIfStaleOrEmpty &&
          voice.preferredTakeId === expected.originalPreferredTakeId
        ) {
          voice.preferredTakeId = take.id;
        }

        while (voice.takes.length > MAX_DIALOGUE_VOICE_TAKES) {
          const idx = voice.takes.findIndex((t) => t.id !== voice.preferredTakeId);
          if (idx < 0) break;
          const [evicted] = voice.takes.splice(idx, 1);
          if (evicted?.audioUrl) evictedPaths.push(evicted.audioUrl);
        }
        if (options.jobId) voice.latestJobId = options.jobId;
        beat.voice = voice;
        script.metadata.status = 'ready';
        stampTrace(script, take.traceId, { action: 'voice.line.generate' });
        attached = true;
      },
      { historyLabel: 'Generated voice take' },
    ).catch(async (error) => {
      await moveToTrash(containedPath(projectRoot, take.audioUrl)).catch(() => {});
      throw error;
    });

    if (!attached) {
      await moveToTrash(containedPath(projectRoot, take.audioUrl)).catch(() => {});
      return { project: updated, usedTake, attached: false };
    }

    for (const relPath of evictedPaths) {
      await trashManagedVoiceTakeFile(projectRoot, updated, relPath);
    }

    await recordGenerationSafely(projectRoot, {
      path: take.audioUrl,
      kind: 'voiceTake',
      nodeId: scriptId,
      ref: { scriptId, elementId, takeId: take.id },
      traceId: take.traceId,
      provider: take.settingsSnapshot.providerId,
    });

    return { project: updated, usedTake, attached: true };
  }

  async startLineVoiceGeneration(
    project: FilmProject,
    scriptId: string,
    elementId: string,
    input: {
      revision: number;
      requestId?: string;
      fresh?: boolean;
      providerId?: string;
      modelId?: string;
      label?: string;
      /** Puts the new take in use, unless another was chosen meanwhile. */
      prefer?: boolean;
    },
  ): Promise<{ job: VoiceJob; revision: number }> {
    const readKey = `${project.id}:${scriptId}`;
    if (activeReadByScript.has(readKey)) {
      throw Object.assign(new Error('A table read is currently running for this Script.'), {
        statusCode: 409,
      });
    }

    const currentRevision = project.revision ?? 0;
    if (input.revision !== currentRevision) {
      throw Object.assign(new Error('Project changed before generation started. Reload and retry.'), {
        statusCode: 409,
      });
    }

    const { scene, beat } = findDialogueBeat(project, scriptId, elementId);
    const defaults = await this.resolveProjectVoiceDefaults(project, {
      providerId: input.providerId,
      modelId: input.modelId,
    });
    const settings = resolveDialogueLineVoiceSettings(defaults, beat, project.assets);
    const { provider } = await this.registry.validateSettings(settings);
    const availability = await provider.availability();
    if (availability.status !== 'ready') {
      throw new VoicePipelineError(
        availability.status === 'missing_credentials' ? 'MISSING_CREDENTIALS' : 'PROVIDER_FAILURE',
        availability.reason ?? `${provider.label} is not available.`,
        503,
      );
    }

    const inputFingerprint = computeDialogueLineFingerprint({
      beat,
      settings,
      supportsDirection: provider.capabilities.direction,
      adapterVersion: provider.adapterVersion,
    });

    const jobId = `vjob_${nanoid(12)}`;
    const now = new Date().toISOString();
    const initialJob = voiceJobSchema.parse({
      id: jobId,
      projectId: project.id,
      scriptId,
      elementId,
      sceneId: scene.id,
      kind: 'line',
      requestId: input.requestId ?? `req_${nanoid(8)}`,
      mode: 'full',
      fresh: Boolean(input.fresh),
      status: 'queued',
      inputFingerprint,
      transcriptExcerpt: beat.line.trim().slice(0, 280),
      providerId: provider.id,
      modelId: settings.modelId,
      voiceId: settings.voiceId,
      createdAt: now,
      updatedAt: now,
    });

    const abortController = new AbortController();
    const startedAt = Date.now();
    let releaseWorker!: () => void;
    const workerGate = new Promise<void>((resolve) => {
      releaseWorker = resolve;
    });

    const worker = (async () => {
      await workerGate;
      await withSpan(
        'voice.job',
        'job',
        { [ATTR.nodeId]: scriptId, 'studio.job.id': jobId, 'studio.voice.elementId': elementId },
        async (jobSpan) => {
          try {
            await this.saveJob(project.projectRoot, {
              ...initialJob,
              status: 'running',
              updatedAt: new Date().toISOString(),
            });

            const { take, cached } = await this.synthesizeBeatTake({
              project,
              scriptId,
              beat,
              settings,
              fresh: Boolean(input.fresh),
              signal: abortController.signal,
              label: input.label,
            });

            await this.attachTakeToLine(
              project.projectRoot,
              scriptId,
              elementId,
              take,
              {
                sceneId: scene.id,
                transcript: beat.line.trim(),
                speakerId: beat.speakerId,
                inputFingerprint,
                supportsDirection: provider.capabilities.direction,
                adapterVersion: provider.adapterVersion,
                defaults,
                originalPreferredTakeId: beat.voice?.preferredTakeId,
                signal: abortController.signal,
              },
              { jobId, makePreferredIfStaleOrEmpty: input.prefer },
            );

            await this.saveJob(project.projectRoot, {
              ...initialJob,
              status: 'complete',
              updatedAt: new Date().toISOString(),
              elapsedMs: Date.now() - startedAt,
              cached,
              takeId: take.id,
              durationSec: take.durationSec,
            });
          } catch (error) {
            recordError(error, jobSpan);
            const normalized = this.normalizeVoiceError(error, provider.id);
            const status =
              normalized.code === 'ATTACHMENT_CONFLICT'
                ? 'conflict'
                : normalized.code === 'INTERRUPTED'
                  ? 'cancelled'
                  : 'failed';
            await this.saveJob(project.projectRoot, {
              ...initialJob,
              status,
              updatedAt: new Date().toISOString(),
              elapsedMs: Date.now() - startedAt,
              error: normalized,
            });
          } finally {
            activeVoiceWorkers.delete(jobId);
          }
        },
      );
    })();

    activeVoiceWorkers.set(jobId, { controller: abortController, promise: worker });
    await this.saveJob(project.projectRoot, initialJob);
    releaseWorker();

    return { job: initialJob, revision: currentRevision };
  }

  async runReadJob(
    project: FilmProject,
    scriptId: string,
    input: {
      revision: number;
      sceneId?: string;
      providerId?: string;
      modelId?: string;
    },
    externalSignal?: AbortSignal,
  ): Promise<{ job: VoiceJob; playlist: TableReadPlaylistItem[]; project: FilmProject }> {
    const readKey = `${project.id}:${scriptId}`;
    if (activeReadByScript.has(readKey)) {
      throw Object.assign(new Error('A table read is already running for this Script.'), {
        statusCode: 409,
      });
    }

    const currentRevision = project.revision ?? 0;
    if (input.revision !== currentRevision) {
      throw Object.assign(new Error('Project changed before table read started. Reload and retry.'), {
        statusCode: 409,
      });
    }

    const script = project.nodes[scriptId];
    if (!script || script.stage !== 'script') {
      throw Object.assign(new Error('Script node not found.'), { statusCode: 404 });
    }
    const allScenes = (script.artifacts?.scenes ?? []) as ScreenplayScene[];
    const targetScenes = input.sceneId
      ? allScenes.filter((s) => s.id === input.sceneId)
      : allScenes;
    if (input.sceneId && targetScenes.length === 0) {
      throw Object.assign(new Error('Scene not found in Script.'), { statusCode: 404 });
    }

    const defaults = await this.resolveProjectVoiceDefaults(project, {
      providerId: input.providerId,
      modelId: input.modelId,
    });

    const jobId = `vjob_${nanoid(12)}`;
    const now = new Date().toISOString();
    const initialJob = voiceJobSchema.parse({
      id: jobId,
      projectId: project.id,
      scriptId,
      ...(input.sceneId ? { sceneId: input.sceneId } : {}),
      kind: 'read',
      requestId: `read_${nanoid(8)}`,
      mode: 'full',
      fresh: false,
      status: 'running',
      transcriptExcerpt: `Table read (${targetScenes.length} scene${targetScenes.length === 1 ? '' : 's'})`,
      providerId: defaults.providerId,
      modelId: defaults.modelId,
      voiceId: defaults.voiceId,
      createdAt: now,
      updatedAt: now,
    });

    const abortController = new AbortController();
    const onExternalAbort = () => abortController.abort();
    if (externalSignal) {
      if (externalSignal.aborted) abortController.abort();
      else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }

    activeReadByScript.set(readKey, jobId);
    const startedAt = Date.now();
    await this.saveJob(project.projectRoot, initialJob);

    const runPromise = withSpan(
      'voice.read',
      'job',
      { [ATTR.nodeId]: scriptId, 'studio.job.id': jobId },
      async (jobSpan) => {
        try {
          let latestProject = project;
          const playlist: TableReadPlaylistItem[] = [];

          for (const targetScene of targetScenes) {
            for (const targetElement of targetScene.elements ?? []) {
              if (abortController.signal.aborted) {
                throw new VoicePipelineError('INTERRUPTED', 'Table read cancelled.', 499);
              }
              if (targetElement.kind === 'action') {
                playlist.push({
                  kind: 'action',
                  sceneId: targetScene.id,
                  elementId: targetElement.id,
                  pauseSec: 0.6,
                });
                continue;
              }
              if (targetElement.kind === 'silence') {
                playlist.push({
                  kind: 'silence',
                  sceneId: targetScene.id,
                  elementId: targetElement.id,
                  pauseSec: 1.5,
                });
                continue;
              }
              if (targetElement.kind !== 'dialogue') continue;

              // Reload current line state before checking freshness or synthesizing
              latestProject = await ProjectService.loadProject(project.projectRoot, {
                trackOpened: false,
              });
              const { beat: currentBeat } = findDialogueBeat(
                latestProject,
                scriptId,
                targetElement.id,
                targetScene.id,
              );

              const settings = resolveDialogueLineVoiceSettings(
                defaults,
                currentBeat,
                latestProject.assets,
              );
              const provider = this.registry.get(settings.providerId);
              const fingerprint = computeDialogueLineFingerprint({
                beat: currentBeat,
                settings,
                supportsDirection: provider.capabilities.direction,
                adapterVersion: provider.adapterVersion,
              });
              const preferred = preferredDialogueTake(currentBeat);
              let activeTake =
                preferred &&
                !isVoiceTakeStale(preferred, fingerprint) &&
                (await isReadableManagedTakeFile(latestProject.projectRoot, preferred.audioUrl))
                  ? preferred
                  : undefined;

              if (!activeTake) {
                const { take } = await this.synthesizeBeatTake({
                  project: latestProject,
                  scriptId,
                  beat: currentBeat,
                  settings,
                  fresh: false,
                  signal: abortController.signal,
                });
                const attachRes = await this.attachTakeToLine(
                  latestProject.projectRoot,
                  scriptId,
                  currentBeat.id,
                  take,
                  {
                    sceneId: targetScene.id,
                    transcript: currentBeat.line.trim(),
                    speakerId: currentBeat.speakerId,
                    inputFingerprint: fingerprint,
                    supportsDirection: provider.capabilities.direction,
                    adapterVersion: provider.adapterVersion,
                    defaults,
                    originalPreferredTakeId: currentBeat.voice?.preferredTakeId,
                    signal: abortController.signal,
                    skipIfFreshPreferredExists: true,
                  },
                  { jobId, makePreferredIfStaleOrEmpty: true },
                );
                latestProject = attachRes.project;
                activeTake = attachRes.usedTake;
              }

              playlist.push({
                kind: 'dialogue',
                sceneId: targetScene.id,
                elementId: currentBeat.id,
                speaker: currentBeat.speaker,
                line: currentBeat.line,
                takeId: activeTake.id,
                audioUrl: activeTake.audioUrl,
                durationSec: activeTake.durationSec,
              });
            }
          }

          const doneJob = await this.saveJob(latestProject.projectRoot, {
            ...initialJob,
            status: 'complete',
            updatedAt: new Date().toISOString(),
            elapsedMs: Date.now() - startedAt,
          });
          return { job: doneJob, playlist, project: latestProject };
        } catch (error) {
          recordError(error, jobSpan);
          const normalized = this.normalizeVoiceError(error, defaults.providerId);
          await this.saveJob(project.projectRoot, {
            ...initialJob,
            status: normalized.code === 'INTERRUPTED' ? 'cancelled' : 'failed',
            updatedAt: new Date().toISOString(),
            elapsedMs: Date.now() - startedAt,
            error: normalized,
          });
          throw error;
        } finally {
          if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
          activeReadByScript.delete(readKey);
          activeVoiceWorkers.delete(jobId);
        }
      },
    );

    activeVoiceWorkers.set(jobId, {
      controller: abortController,
      promise: runPromise.then(() => undefined, () => undefined),
    });

    return runPromise;
  }

  async waitForAllWorkers(): Promise<void> {
    await Promise.allSettled(
      Array.from(activeVoiceWorkers.values()).map((entry) => entry.promise),
    );
  }
}
