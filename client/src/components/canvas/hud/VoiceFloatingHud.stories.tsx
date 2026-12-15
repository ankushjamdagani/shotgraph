import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FilmProject, VersionNode } from '../../../types';
import { VoiceFloatingHud } from './VoiceFloatingHud';

const script: VersionNode = {
  id: 'script', stage: 'script', title: 'Screenplay', parentId: null, versionLabel: 'v1',
  modelEngine: 'external', position: { x: 0, y: 0 }, prompt: '',
  artifacts: { scenes: [{ id: 'room', setting: 'INT', locationId: 'loc_room', timeOfDay: 'DAY', slugline: 'INT. ROOM - DAY', objective: 'Keep Mara in the room.',
    elements: [{ id: 'line', kind: 'dialogue', speakerId: 'char_mara', speaker: 'Mara', line: 'Wait here.', channel: 'on_screen' }] }] },
  metadata: { createdAt: '2026-11-25T00:00:00.000Z', status: 'ready' },
};
const scene: VersionNode = { ...script, id: 'scene', stage: 'scene', parentId: script.id, title: 'Room',
  artifacts: { scriptSceneId: 'room' } };
const voice: VersionNode = { ...script, id: 'voice', type: 'gen.voice', stage: 'voice', title: 'Scene Voice',
  artifacts: {},
  voiceController: {
    schemaVersion: 2,
    source: { mode: 'linked-scene', sceneNodeId: scene.id, scriptNodeId: script.id, scriptSceneId: 'room' },
    settings: { providerId: 'gemini', modelId: 'gemini-2.5-flash-preview-tts', voiceId: 'Kore',
      language: 'en-US', deliveryPreset: 'neutral', directionText: '' },
    lines: [{ id: 'voice-line', elementId: 'line', kind: 'dialogue', order: 0, characterName: 'Mara',
      text: 'Wait here.', takes: [] }],
  },
};
const project: FilmProject = {
  id: 'demo', name: 'Demo', projectRoot: '/tmp/demo', fps: 30, aspectRatio: '16:9',
  targetDurationSec: 10, scenes: [], timelines: {}, nodes: { script, scene, voice }, styleMarkdown: '', styleTokens: {},
};
const meta = {
  title: 'Canvas/Voice HUD',
  component: VoiceFloatingHud,
  args: { node: voice, project, onUpdateProject: () => {} },
} satisfies Meta<typeof VoiceFloatingHud>;
export default meta;
type Story = StoryObj<typeof meta>;
export const SceneVoice: Story = {};
export const MissingScreenplay: Story = { args: { project: { ...project, nodes: { scene, voice } } } };
