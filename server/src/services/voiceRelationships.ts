import { getDefaultAudioSpec } from '../domain/audio.js';
import { nanoid } from 'nanoid';
import {
  AUDIO_SOURCE_NODE_TYPE,
  VOICE_CONTROLLER_NODE_TYPE,
  VOICE_TAKE_NODE_TYPE,
  type VoiceController,
  type VoiceSettings,
  type VoiceSource,
  isTakeMatchingCurrentInputs,
  listControllerTakes,
  resolveScriptSpokenDialogue,
  resolveSelectedVoiceTake,
  resolveVoiceControllerTranscript,
  voiceControllerSchema,
  voiceSettingsSchema,
  voiceSourceSchema,
} from '../domain/voice.js';
import { placeDirectorChild, placeDirectorNode } from './directorSequence.js';
import { GEMINI_TTS_DEFAULT_MODEL, resolveGeminiDefaultModel } from './geminiVoiceProvider.js';
import { getDefaultPortsForType, wouldCreateCycle } from './graphEngine.js';
import type { FilmProject, VersionNode } from './projectService.js';

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  providerId: 'gemini',
  modelId: GEMINI_TTS_DEFAULT_MODEL,
  voiceId: 'Kore',
  language: 'en-US',
  deliveryPreset: 'neutral',
  directionText: '',
};

/**
 * Finds the primary Voice controller linked to a given Script node, if one exists.
 */
export function findVoiceControllerForScript(
  project: FilmProject,
  scriptNodeId: string,
): VersionNode | undefined {
  return Object.values(project.nodes).find(
    (node) =>
      node.type === VOICE_CONTROLLER_NODE_TYPE &&
      node.voiceController?.source.mode === 'linked-script' &&
      node.voiceController.source.scriptNodeId === scriptNodeId,
  );
}

/**
 * Synchronizes `isStale` / `staleReason` on a `gen.voice` controller and all of its
 * immutable `source.voice` takes based on current script/manual source & settings.
 */
export function syncVoiceControllerStaleness(
  project: FilmProject,
  controllerId: string,
  supportsDirection = true,
): void {
  const controller = project.nodes[controllerId];
  if (!controller || controller.type !== VOICE_CONTROLLER_NODE_TYPE || !controller.voiceController) {
    return;
  }

  const resolved = resolveVoiceControllerTranscript(controller.voiceController, project.nodes);
  const takes = listControllerTakes(project.nodes, controllerId);
  for (const take of takes) {
    if (!take.voiceTake) continue;
    const matches = isTakeMatchingCurrentInputs(take.voiceTake, {
      transcript: resolved.transcript,
      settings: controller.voiceController.settings,
      supportsDirection,
      brokenSource: resolved.brokenSource,
    });
    if (matches) {
      delete take.isStale;
      delete take.staleReason;
    } else {
      take.isStale = true;
      take.staleReason = resolved.brokenSource
        ? (resolved.reason ?? 'The linked Script node was deleted.')
        : 'Dialogue or voice settings changed since this take was generated.';
    }
  }

  if (resolved.brokenSource) {
    controller.isStale = true;
    controller.staleReason = resolved.reason ?? 'The linked Script node was deleted.';
    return;
  }
  const selectedTake = resolveSelectedVoiceTake(project.nodes, controllerId);
  if (selectedTake?.isStale) {
    controller.isStale = true;
    controller.staleReason = selectedTake.staleReason;
  } else {
    delete controller.isStale;
    delete controller.staleReason;
  }
}

/**
 * Synchronizes the persisted `voiceController.source` and the single explicit
 * `in_story` context edge on a `gen.voice` controller.
 */
export function syncVoiceControllerSourceEdge(
  project: FilmProject,
  controllerId: string,
  options: { allowBrokenSource?: boolean } = {},
): void {
  const controller = project.nodes[controllerId];
  if (!controller || controller.type !== VOICE_CONTROLLER_NODE_TYPE || !controller.voiceController) {
    throw Object.assign(new Error('Voice controller not found.'), { statusCode: 404 });
  }

  project.edges ??= {};
  for (const [edgeId, edge] of Object.entries(project.edges)) {
    if (edge.targetNodeId === controllerId && edge.targetPortId === 'in_story') {
      delete project.edges[edgeId];
    }
  }

  const source = controller.voiceController.source;
  if (source.mode === 'manual') return;

  const sourceStage = source.mode === 'linked-scene' ? 'scene' : 'script';
  const sourceNodeId = source.mode === 'linked-scene' ? source.sceneNodeId : source.scriptNodeId;
  const sourceNode = project.nodes[sourceNodeId];
  if (sourceNode?.stage !== sourceStage) {
    if (options.allowBrokenSource) return;
    throw Object.assign(new Error(`Linked ${sourceStage} node not found.`), { statusCode: 400 });
  }

  if (wouldCreateCycle(sourceNode.id, controllerId, project.edges)) {
    throw Object.assign(new Error('Graph cycles are not allowed.'), { statusCode: 400 });
  }

  const sourcePorts = getDefaultPortsForType(sourceNode.type ?? sourceNode.stage);
  sourceNode.outputPorts = { ...sourcePorts.outputPorts, ...sourceNode.outputPorts };
  const controllerPorts = getDefaultPortsForType(VOICE_CONTROLLER_NODE_TYPE);
  controller.inputPorts = { ...controllerPorts.inputPorts, ...controller.inputPorts };
  controller.outputPorts = { ...controllerPorts.outputPorts, ...controller.outputPorts };

  const edgeId = `edge_voice_ctx_${nanoid(8)}`;
  project.edges[edgeId] = {
    id: edgeId,
    sourceNodeId: sourceNode.id,
    sourcePortId: 'out_story',
    targetNodeId: controllerId,
    targetPortId: 'in_story',
    type: source.mode === 'linked-scene' ? 'audio_sync' : 'primary',
  };
}

/**
 * Creates a `gen.voice` controller (root node, parentId: null) or reuses the
 * existing linked controller for `scriptNodeId` unless `forceNew` is set.
 */
export function createOrOpenVoiceController(
  project: FilmProject,
  options: {
    scriptNodeId?: string;
    manualText?: string;
    title?: string;
    position?: { x: number; y: number };
    settings?: Partial<VoiceSettings>;
    forceNew?: boolean;
  } = {},
): { node: VersionNode; created: boolean } {
  if (options.scriptNodeId && options.manualText !== undefined) {
    throw Object.assign(new Error('Choose either scriptNodeId or manualText, not both.'), {
      statusCode: 400,
    });
  }

  if (options.scriptNodeId) {
    const scriptNode = project.nodes[options.scriptNodeId];
    if (!scriptNode || scriptNode.stage !== 'script') {
      throw Object.assign(new Error('Linked Script node not found.'), { statusCode: 404 });
    }
    if (!options.forceNew) {
      const existing = findVoiceControllerForScript(project, options.scriptNodeId);
      if (existing) {
        syncVoiceControllerSourceEdge(project, existing.id);
        return { node: existing, created: false };
      }
    }
  }

  const source: VoiceSource = options.scriptNodeId
    ? { mode: 'linked-script', scriptNodeId: options.scriptNodeId }
    : { mode: 'manual', text: options.manualText ?? '' };

  const scriptNode = options.scriptNodeId ? project.nodes[options.scriptNodeId] : undefined;
  const resolved = scriptNode ? resolveScriptSpokenDialogue(scriptNode) : undefined;
  const resolvedModelId = options.settings?.modelId ?? resolveGeminiDefaultModel();
  const settings = voiceSettingsSchema.parse({
    ...DEFAULT_VOICE_SETTINGS,
    modelId: resolvedModelId,
    ...options.settings,
  });
  const controllerData: VoiceController = voiceControllerSchema.parse({
    schemaVersion: 1,
    source,
    settings,
  });

  const id = `node_voice_${nanoid(8)}`;
  const ports = getDefaultPortsForType(VOICE_CONTROLLER_NODE_TYPE);
  const position =
    options.position ??
    (scriptNode
      ? placeDirectorChild(project, 'voice', scriptNode)
      : placeDirectorNode(project, 'voice'));

  const node: VersionNode = {
    id,
    type: VOICE_CONTROLLER_NODE_TYPE,
    stage: 'voice',
    parentId: null,
    versionLabel: 'v1.0',
    title:
      options.title?.trim() ||
      (scriptNode ? `Voice — ${scriptNode.title}` : 'Voice Narration'),
    modelEngine: 'external',
    prompt: '',
    position,
    inputPorts: ports.inputPorts,
    outputPorts: ports.outputPorts,
    voiceController: controllerData,
    artifacts: resolved?.suggestedDirection
      ? { metadata: { suggestedDirection: resolved.suggestedDirection } }
      : {},
    metadata: {
      createdAt: new Date().toISOString(),
      status: 'idle',
    },
  };

  project.nodes[id] = node;
  if (source.mode === 'linked-script') {
    syncVoiceControllerSourceEdge(project, id);
  }
  return { node, created: true };
}

/**
 * Updates a Voice controller's source, settings, or title while keeping graph edges synced.
 */
export function updateVoiceController(
  project: FilmProject,
  voiceId: string,
  patch: {
    title?: string;
    source?: VoiceSource;
    settings?: VoiceSettings;
  },
): VersionNode {
  const node = project.nodes[voiceId];
  if (!node || node.type !== VOICE_CONTROLLER_NODE_TYPE || !node.voiceController) {
    throw Object.assign(new Error('Voice controller not found.'), { statusCode: 404 });
  }

  const nextSource = patch.source
    ? voiceSourceSchema.parse(patch.source)
    : node.voiceController.source;
  const nextSettings = patch.settings
    ? voiceSettingsSchema.parse(patch.settings)
    : node.voiceController.settings;

  const nextController = voiceControllerSchema.parse({
    ...node.voiceController,
    source: nextSource,
    settings: nextSettings,
  });

  if (patch.title !== undefined && patch.title.trim()) {
    node.title = patch.title.trim();
  }
  node.voiceController = nextController;
  syncVoiceControllerSourceEdge(project, voiceId, { allowBrokenSource: !patch.source });
  syncVoiceControllerStaleness(project, voiceId);
  return node;
}

/**
 * Selects an immutable take owned by this Voice controller.
 */
export function selectVoiceTake(
  project: FilmProject,
  voiceId: string,
  takeNodeId: string,
): VersionNode {
  const controller = project.nodes[voiceId];
  if (
    !controller ||
    controller.type !== VOICE_CONTROLLER_NODE_TYPE ||
    controller.stage !== 'voice' ||
    controller.parentId !== null ||
    !controller.voiceController
  ) {
    throw Object.assign(new Error('Voice controller not found.'), { statusCode: 404 });
  }
  const take = project.nodes[takeNodeId];
  if (!take || take.type !== VOICE_TAKE_NODE_TYPE || take.stage !== 'voice_take') {
    throw Object.assign(new Error('Voice take not found.'), { statusCode: 404 });
  }
  if (take.voiceTake?.controllerId !== voiceId || take.parentId !== voiceId) {
    throw Object.assign(new Error('That voice take belongs to a different Voice controller.'), {
      statusCode: 403,
    });
  }
  if (!take.artifacts?.audioUrl?.trim()) {
    throw Object.assign(new Error('Voice take must reference a valid audio file.'), {
      statusCode: 422,
    });
  }
  controller.voiceController = voiceControllerSchema.parse({
    ...controller.voiceController,
    selectedTakeId: takeNodeId,
  });
  syncVoiceControllerStaleness(project, voiceId);
  return controller;
}

/**
 * Creates a generic Sound node (`stage: 'sound'`, `type: 'source.audio'`).
 */
export function createSoundSourceNode(
  project: FilmProject,
  options: { id?: string; title?: string; position?: { x: number; y: number } } = {},
): VersionNode {
  const id = options.id ?? `node_sound_${nanoid(8)}`;
  const ports = getDefaultPortsForType(AUDIO_SOURCE_NODE_TYPE);
  const node: VersionNode = {
    id,
    type: AUDIO_SOURCE_NODE_TYPE,
    stage: 'sound',
    parentId: null,
    versionLabel: 'v1.0',
    title: options.title?.trim() || 'Sound Source',
    modelEngine: 'external',
    prompt: '',
    position: options.position ?? placeDirectorNode(project, 'sound'),
    inputPorts: ports.inputPorts,
    outputPorts: ports.outputPorts,
    artifacts: {},
    audioSpec: getDefaultAudioSpec(),
    metadata: {
      createdAt: new Date().toISOString(),
      status: 'ready',
    },
  };
  project.nodes[id] = node;
  return node;
}
