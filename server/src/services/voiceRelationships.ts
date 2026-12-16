import { nanoid } from 'nanoid';
import { getDefaultAudioSpec } from '../domain/audio.js';
import { AUDIO_SOURCE_NODE_TYPE, type VoiceSettings } from '../domain/voice.js';
import { placeDirectorNode } from './directorSequence.js';
import { GEMINI_TTS_DEFAULT_MODEL } from './geminiVoiceProvider.js';
import { getDefaultPortsForType } from './graphEngine.js';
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
