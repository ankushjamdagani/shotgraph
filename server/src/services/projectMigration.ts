import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  AUDIO_SOURCE_NODE_TYPE,
  LEGACY_SOUND_NODE_TYPE,
  VOICE_CONTROLLER_NODE_TYPE,
  VOICE_TAKE_NODE_TYPE,
  voiceControllerSchema,
  voiceSettingsSchema,
  voiceTakeSchema,
} from '../domain/voice.js';
import { recoverLegacyScriptText } from '../domain/scriptText.js';
import { executeProcess } from '../runners/base.js';
import { syncAssemblyUsage } from './assembly.js';
import { atomicWrite, containedPath } from './fileSafety.js';
import { getDefaultPortsForType } from './graphEngine.js';
import { probeMedia } from './mediaService.js';
import { syncMotionUsage } from './motionAssembly.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { validateProject } from './projectValidation.js';

export const CURRENT_PROJECT_SCHEMA_VERSION = 5 as const;

export class ProjectMigrationError extends Error {
  constructor(
    message: string,
    public readonly statusCode = 422,
  ) {
    super(message);
    this.name = 'ProjectMigrationError';
  }
}

export interface InspectedAudioMetadata {
  durationSec: number;
  sampleRate: number;
  channels: number;
  contentHash: string;
}

export type AudioMetadataInspector = (
  projectRoot: string,
  relPath: string,
  nodeTitle: string,
) => Promise<InspectedAudioMetadata>;

export async function inspectAudioFile(
  projectRoot: string,
  relPath: string,
  nodeTitle: string,
): Promise<InspectedAudioMetadata> {
  let absPath: string;
  try {
    absPath = containedPath(projectRoot, relPath);
    const realRoot = await fs.realpath(projectRoot);
    containedPath(realRoot, await fs.realpath(absPath));
  } catch {
    throw new ProjectMigrationError(
      `Migration stopped: audio file "${relPath}" referenced by "${nodeTitle}" is missing or outside the project. Original project files were preserved.`,
    );
  }

  let bytes: Buffer;
  try {
    bytes = await fs.readFile(absPath);
  } catch {
    throw new ProjectMigrationError(
      `Migration stopped: audio file "${relPath}" referenced by "${nodeTitle}" could not be read. Original project files were preserved.`,
    );
  }

  if (bytes.length < 44) {
    throw new ProjectMigrationError(
      `Migration stopped: audio file "${relPath}" referenced by "${nodeTitle}" is empty or corrupt. Original project files were preserved.`,
    );
  }

  const probed = await probeMedia(absPath).catch(() => null);
  if (!probed || !probed.hasAudio || !Number.isFinite(probed.duration) || probed.duration <= 0) {
    throw new ProjectMigrationError(
      `Migration stopped: audio file "${relPath}" referenced by "${nodeTitle}" is unreadable as audio. Original project files were preserved.`,
    );
  }

  let sampleRate = 0;
  let channels = 0;
  try {
    const ffprobe = await executeProcess(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate,channels', '-of', 'json', absPath],
      { timeoutMs: 15000 },
    );
    if (ffprobe.exitCode === 0) {
      const parsed = JSON.parse(ffprobe.stdout) as {
        streams?: Array<{ sample_rate?: string | number; channels?: number }>;
      };
      const stream = parsed.streams?.[0];
      sampleRate = Number(stream?.sample_rate ?? 0);
      channels = Number(stream?.channels ?? 0);
    }
  } catch {
    throw new ProjectMigrationError(
      `Migration stopped: failed to inspect stream metadata for audio file "${relPath}" referenced by "${nodeTitle}". Original project files were preserved.`,
    );
  }

  if (
    !Number.isInteger(sampleRate) ||
    sampleRate < 8000 ||
    sampleRate > 192000 ||
    !Number.isInteger(channels) ||
    channels < 1 ||
    channels > 16
  ) {
    throw new ProjectMigrationError(
      `Migration stopped: audio file "${relPath}" referenced by "${nodeTitle}" is missing valid sample rate or channel metadata. Original project files were preserved.`,
    );
  }

  return {
    durationSec: probed.duration,
    sampleRate,
    channels,
    contentHash: createHash('sha256').update(bytes).digest('hex'),
  };
}

async function resolveVerifiedAudioMetadata(
  inspector: AudioMetadataInspector,
  projectRoot: string | undefined,
  relPath: string,
  nodeTitle: string,
): Promise<InspectedAudioMetadata> {
  if (!projectRoot?.trim()) {
    throw new ProjectMigrationError(
      `Migration stopped: project root is required to inspect audio file "${relPath}" referenced by "${nodeTitle}". Original project files were preserved.`,
    );
  }
  const inspected = await inspector(projectRoot, relPath, nodeTitle);
  if (
    !inspected ||
    !Number.isFinite(inspected.durationSec) ||
    inspected.durationSec <= 0 ||
    !Number.isInteger(inspected.sampleRate) ||
    inspected.sampleRate < 8000 ||
    inspected.sampleRate > 192000 ||
    !Number.isInteger(inspected.channels) ||
    inspected.channels < 1 ||
    inspected.channels > 16 ||
    typeof inspected.contentHash !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(inspected.contentHash)
  ) {
    throw new ProjectMigrationError(
      `Migration stopped: audio inspection returned incomplete or invalid metadata for "${relPath}" referenced by "${nodeTitle}". Original project files were preserved.`,
    );
  }
  return inspected;
}

function normalizeCommonNodeFields(project: FilmProject): void {
  for (const node of Object.values(project.nodes)) {
    recoverLegacyScriptText(node);
    // Scene records own the plan duration; old graph copies could disagree.
    if (node.stage === 'scene' && node.plannedDurationSec !== undefined) {
      const scene = project.scenes.find((item) => item.id === node.sceneId);
      if (scene) node.plannedDurationSec = scene.targetDurationSec;
    }
  }
}

export async function migrateProjectToCanonical(
  raw: unknown,
  options: { projectRoot?: string; inspectAudio?: AudioMetadataInspector } = {},
): Promise<{ project: FilmProject; migrated: boolean }> {
  if (!raw || typeof raw !== 'object') {
    throw new ProjectMigrationError('Project state is invalid.');
  }
  const source = raw as Record<string, any>;
  if (source.schemaVersion === CURRENT_PROJECT_SCHEMA_VERSION) {
    const project = structuredClone(raw) as FilmProject;
    normalizeCommonNodeFields(project);
    validateProject(project);
    return { project, migrated: false };
  }

  if (source.schemaVersion !== 4) {
    throw new ProjectMigrationError(
      `Unsupported project schema version (${String(source.schemaVersion)}). Original project files were preserved.`,
    );
  }

  const project = structuredClone(raw) as FilmProject;
  project.edges ??= {};
  project.timelines ??= {};
  const projectRoot = options.projectRoot ?? project.projectRoot;
  const inspector = options.inspectAudio ?? inspectAudioFile;

  normalizeCommonNodeFields(project);

  const scriptAudioReplacements = new Map<string, string>();
  const unknownVoiceSettings = voiceSettingsSchema.parse({
    providerId: 'unknown',
    modelId: 'unknown',
    voiceId: 'unknown',
    language: 'unknown',
    deliveryPreset: 'neutral',
    directionText: '',
  });

  // Snapshot original node keys before adding migrated controller/take nodes
  const originalNodes = Object.values(project.nodes);
  for (const node of originalNodes) {
    if (node.stage === 'script') {
      const audioRel = node.artifacts?.audioUrl;
      if (audioRel) {
        const inspected = await resolveVerifiedAudioMetadata(
          inspector,
          projectRoot,
          audioRel,
          node.title,
        );
        const { durationSec, sampleRate, channels, contentHash } = inspected;

        const ctrlId = `node_voice_mig_${node.id}`;
        const takeId = `node_voicetake_mig_${node.id}`;
        if (project.nodes[ctrlId] || project.nodes[takeId]) {
          throw new ProjectMigrationError(
            `Migration stopped: node identifier collision for "${node.id}". Original project files were preserved.`,
          );
        }

        const transcriptSnapshot =
          typeof node.artifacts?.metadata?.transcript === 'string'
            ? node.artifacts.metadata.transcript
            : node.prompt ?? '';
        const presetHint =
          typeof node.artifacts?.metadata?.voicePreset === 'string'
            ? node.artifacts.metadata.voicePreset
            : undefined;
        const createdAt = node.metadata?.createdAt || new Date().toISOString();

        const ctrlPorts = getDefaultPortsForType(VOICE_CONTROLLER_NODE_TYPE);
        const controllerNode: VersionNode = {
          id: ctrlId,
          type: VOICE_CONTROLLER_NODE_TYPE,
          stage: 'voice',
          parentId: null,
          versionLabel: 'v1.0',
          title: `Voice — ${node.title}`,
          modelEngine: 'external',
          prompt: '',
          position: {
            x: (node.position?.x ?? 920) + 380,
            y: (node.position?.y ?? 120) + 180,
          },
          inputPorts: ctrlPorts.inputPorts,
          outputPorts: ctrlPorts.outputPorts,
          voiceController: voiceControllerSchema.parse({
            schemaVersion: 1,
            source: { mode: 'linked-script', scriptNodeId: node.id },
            settings: unknownVoiceSettings,
            selectedTakeId: takeId,
          }),
          artifacts: {},
          metadata: { createdAt, status: 'ready' },
        };

        const takePorts = getDefaultPortsForType(VOICE_TAKE_NODE_TYPE);
        const takeNode: VersionNode = {
          id: takeId,
          type: VOICE_TAKE_NODE_TYPE,
          stage: 'voice_take',
          parentId: ctrlId,
          versionLabel: 'Take 1 (migrated)',
          title: `${controllerNode.title} · Take 1`,
          modelEngine: 'external',
          prompt: '',
          position: {
            x: controllerNode.position!.x + 360,
            y: controllerNode.position!.y,
          },
          inputPorts: takePorts.inputPorts,
          outputPorts: takePorts.outputPorts,
          voiceTake: voiceTakeSchema.parse({
            controllerId: ctrlId,
            requestId: `mig_${node.id}`,
            providerId: 'unknown',
            modelId: 'unknown',
            voiceId: 'unknown',
            effectiveSettings: unknownVoiceSettings,
            transcriptSnapshot,
            inputFingerprint: `migrated:${contentHash}`,
            adapterVersion: 'legacy-migrated-v1',
            durationSec,
            sampleRate,
            channels,
            contentHash,
            createdAt,
            migratedFrom: {
              sourceNodeId: node.id,
              ...(presetHint ? { presetHint } : {}),
              legacyAudioPath: audioRel,
            },
          }),
          artifacts: {
            audioUrl: audioRel,
            metadata: {
              durationSec,
              sampleRate,
              channels,
              ...(Array.isArray(node.artifacts?.metadata?.waveform)
                ? { waveform: node.artifacts.metadata.waveform }
                : {}),
            },
          },
          metadata: { createdAt, status: 'ready' },
        };

        project.nodes[ctrlId] = controllerNode;
        project.nodes[takeId] = takeNode;
        scriptAudioReplacements.set(node.id, takeId);

        node.outputPorts = {
          ...getDefaultPortsForType('script').outputPorts,
          ...node.outputPorts,
        };
        const edgeId = `edge_voice_mig_${node.id}`;
        project.edges[edgeId] = {
          id: edgeId,
          sourceNodeId: node.id,
          sourcePortId: 'out_story',
          targetNodeId: ctrlId,
          targetPortId: 'in_story',
          type: 'primary',
        };
      }

      // Remove superseded Script-owned audio fields & port from canonical model
      if (node.artifacts) {
        delete node.artifacts.audioUrl;
        if (node.artifacts.metadata) {
          delete node.artifacts.metadata.voicePreset;
          delete node.artifacts.metadata.transcript;
          delete node.artifacts.metadata.durationSec;
        }
      }
      if (node.outputPorts?.out_audio) {
        delete node.outputPorts.out_audio;
      }
      continue;
    }

    if (node.type === LEGACY_SOUND_NODE_TYPE || node.type === AUDIO_SOURCE_NODE_TYPE) {
      if (node.artifacts?.audioUrl) {
        await resolveVerifiedAudioMetadata(inspector, projectRoot, node.artifacts.audioUrl, node.title);
      }
      node.type = AUDIO_SOURCE_NODE_TYPE;
      node.stage = 'sound';
      const ports = getDefaultPortsForType(AUDIO_SOURCE_NODE_TYPE);
      node.outputPorts = { ...ports.outputPorts, ...node.outputPorts };
      continue;
    }

    if (node.stage === 'voice' && node.type !== VOICE_CONTROLLER_NODE_TYPE) {
      if (node.voiceController) {
        node.type = VOICE_CONTROLLER_NODE_TYPE;
        node.parentId = null;
        const ports = getDefaultPortsForType(VOICE_CONTROLLER_NODE_TYPE);
        node.inputPorts = { ...ports.inputPorts, ...node.inputPorts };
        node.outputPorts = { ...ports.outputPorts, ...node.outputPorts };
      } else {
        const hasAmbiguousVoiceClues = Boolean(
          node.prompt?.trim() || node.artifacts?.metadata?.voicePreset,
        );
        const hasGenericSoundClues = Boolean(
          node.artifacts?.metadata?.sourceFile ||
            node.shotId ||
            (!node.artifacts?.audioUrl && !hasAmbiguousVoiceClues) ||
            (node.artifacts?.audioUrl && !hasAmbiguousVoiceClues),
        );
        if (!hasGenericSoundClues || hasAmbiguousVoiceClues) {
          throw new ProjectMigrationError(
            `Migration stopped: node "${node.title}" (${node.id}) has ambiguous legacy voice/sound intent. Resolve or remove it before upgrading. Original project files were preserved.`,
          );
        }
        if (node.artifacts?.audioUrl) {
          await resolveVerifiedAudioMetadata(inspector, projectRoot, node.artifacts.audioUrl, node.title);
        }
        node.type = AUDIO_SOURCE_NODE_TYPE;
        node.stage = 'sound';
        const ports = getDefaultPortsForType(AUDIO_SOURCE_NODE_TYPE);
        node.outputPorts = { ...ports.outputPorts, ...node.outputPorts };
      }
    }
  }

  // Rewrite timeline layers referencing migrated Script audio -> immutable source.voice takes
  for (const doc of Object.values(project.timelines)) {
    for (const layer of doc.layers) {
      if (layer.kind !== 'sound') continue;
      const replacement = scriptAudioReplacements.get(layer.nodeId);
      if (replacement) {
        layer.nodeId = replacement;
        continue;
      }
      const targetNode = project.nodes[layer.nodeId];
      if (targetNode?.type === VOICE_CONTROLLER_NODE_TYPE) {
        const selected = targetNode.voiceController?.selectedTakeId;
        if (!selected) {
          throw new ProjectMigrationError(
            `Migration stopped: timeline layer "${layer.id}" references Voice controller "${targetNode.title}" without a selected take. Original project files were preserved.`,
          );
        }
        layer.nodeId = selected;
      }
    }
  }

  // Rewrite non-derived graph audio edges from migrated Script nodes -> take nodes,
  // or drop edges targeting timeline editors (which syncAssemblyUsage derives cleanly).
  for (const [edgeId, edge] of Object.entries(project.edges)) {
    if (edgeId.startsWith('assembly_usage:') || edgeId.startsWith('motion_usage:')) continue;
    const replacement = scriptAudioReplacements.get(edge.sourceNodeId);
    if (replacement && edge.sourcePortId === 'out_audio') {
      const targetNode = project.nodes[edge.targetNodeId];
      if (targetNode?.type === 'editor.video' || targetNode?.type === 'editor.motion') {
        delete project.edges[edgeId];
      } else {
        edge.sourceNodeId = replacement;
      }
    }
  }

  project.schemaVersion = CURRENT_PROJECT_SCHEMA_VERSION;
  (project as any).migrationMeta = {
    fromVersion: 4,
    toVersion: CURRENT_PROJECT_SCHEMA_VERSION,
    migratedAt: new Date().toISOString(),
  };

  syncMotionUsage(project);
  syncAssemblyUsage(project);
  validateProject(project);
  return { project, migrated: true };
}

export async function migrateProjectFileOnDisk(
  projectRoot: string,
  raw: unknown,
  options: { inspectAudio?: AudioMetadataInspector } = {},
): Promise<FilmProject> {
  const { project, migrated } = await migrateProjectToCanonical(raw, {
    projectRoot,
    inspectAudio: options.inspectAudio,
  });
  if (!migrated) return project;

  const studioDir = containedPath(projectRoot, '.studio');
  const migrationsDir = path.join(studioDir, 'migrations');
  await fs.mkdir(migrationsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const archiveFile = path.join(migrationsDir, `v4-to-v5-${stamp}.json`);
  const originalText = JSON.stringify(raw, null, 2);

  await atomicWrite(archiveFile, originalText);
  const v4Bak = path.join(studioDir, 'project.json.v4.bak');
  try {
    await fs.access(v4Bak);
  } catch {
    await atomicWrite(v4Bak, originalText);
  }

  await atomicWrite(
    path.join(studioDir, 'project.json'),
    JSON.stringify(project, null, 2),
  );
  return project;
}
