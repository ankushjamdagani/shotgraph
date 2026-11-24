import type { Meta, StoryObj } from '@storybook/react-vite';
import type {
  VoiceCatalogEntry,
  VoiceProviderDescriptor,
} from '../../../../../server/src/domain/voiceContracts';
import type { FilmProject, VersionNode } from '../../../types';
import { VoiceFloatingHud } from './VoiceFloatingHud';

const readyProviders: VoiceProviderDescriptor[] = [
  {
    id: 'gemini',
    label: 'Google Gemini Speech',
    defaultModelId: 'gemini-2.5-flash-preview-tts',
    models: [
      {
        id: 'gemini-2.5-flash-preview-tts',
        label: 'Gemini 2.5 Flash Preview TTS',
        freeTierEligible: true,
      },
    ],
    capabilities: {
      direction: true,
      preview: true,
      cloning: false,
      streaming: false,
      multiSpeaker: false,
      supportedLanguages: ['en-US', 'en-GB'],
      maxInputChars: 8000,
      previewMaxChars: 280,
    },
    availability: { status: 'ready' },
    setupNote:
      'Configure GEMINI_API_KEY on the server. Free-tier requests are quota-limited and subject to Google Unpaid Services data-use terms.',
  },
];

const missingKeyProviders: VoiceProviderDescriptor[] = [
  {
    ...readyProviders[0],
    availability: {
      status: 'missing_credentials',
      reason: 'Set GEMINI_API_KEY on the server to enable Gemini speech generation.',
    },
  },
];

const noDirectionProviders: VoiceProviderDescriptor[] = [
  {
    ...readyProviders[0],
    id: 'plain',
    label: 'Basic Speech Adapter',
    capabilities: { ...readyProviders[0].capabilities, direction: false },
  },
];

const sampleVoices: VoiceCatalogEntry[] = [
  { id: 'Kore', name: 'Kore', description: 'Firm, balanced' },
  { id: 'Zephyr', name: 'Zephyr', description: 'Bright, clear' },
  { id: 'Achernar', name: 'Achernar', description: 'Soft, warm' },
];

const scriptNode: VersionNode = {
  id: 'script_1',
  stage: 'script',
  title: 'Opening Beat',
  parentId: null,
  versionLabel: 'v1.0',
  modelEngine: 'external',
  position: { x: 0, y: 0 },
  prompt: 'Every frame remembers what the city tried to forget. Keep watching.',
  direction: { mood: 'Quiet awe', look: '35mm anamorphic neon' },
  artifacts: {},
  metadata: { createdAt: '2026-11-25T00:00:00.000Z', status: 'ready' },
};

const baseController: VersionNode = {
  id: 'voice_1',
  type: 'gen.voice',
  stage: 'voice',
  title: 'Voice — Opening Beat',
  parentId: null,
  versionLabel: 'v1.0',
  modelEngine: 'external',
  position: { x: 380, y: 0 },
  prompt: '',
  voiceController: {
    schemaVersion: 1,
    source: { mode: 'linked-script', scriptNodeId: 'script_1' },
    settings: {
      providerId: 'gemini',
      modelId: 'gemini-2.5-flash-preview-tts',
      voiceId: 'Kore',
      language: 'en-US',
      deliveryPreset: 'warm',
      directionText: 'Pause briefly before the final sentence.',
    },
  },
  artifacts: {},
  metadata: { createdAt: '2026-11-25T00:00:00.000Z', status: 'idle' },
};

const take1: VersionNode = {
  id: 'take_1',
  type: 'source.voice',
  stage: 'voice_take',
  title: 'Voice — Opening Beat · Take 1',
  parentId: 'voice_1',
  versionLabel: 'Take 1',
  modelEngine: 'external',
  position: { x: 760, y: 0 },
  prompt: '',
  voiceTake: {
    controllerId: 'voice_1',
    requestId: 'req_1',
    providerId: 'gemini',
    modelId: 'gemini-2.5-flash-preview-tts',
    voiceId: 'Kore',
    effectiveSettings: baseController.voiceController!.settings,
    transcriptSnapshot: scriptNode.prompt,
    inputFingerprint: 'fp1',
    adapterVersion: 'gemini-tts-v1',
    durationSec: 3.42,
    sampleRate: 24000,
    channels: 1,
    contentHash: 'abc',
    createdAt: '2026-11-25T00:00:00.000Z',
  },
  artifacts: { audioUrl: 'assets/voice/takes/take_1.wav' },
  metadata: { createdAt: '2026-11-25T00:00:00.000Z', status: 'ready' },
};

const take2Stale: VersionNode = {
  ...take1,
  id: 'take_2',
  title: 'Voice — Opening Beat · Take 2',
  versionLabel: 'Take 2',
  voiceTake: {
    ...take1.voiceTake!,
    voiceId: 'Zephyr',
    effectiveSettings: { ...baseController.voiceController!.settings, voiceId: 'Zephyr' },
    durationSec: 3.18,
  },
};

const baseProject: FilmProject = {
  id: 'story_demo',
  name: 'Story Demo',
  projectRoot: '/tmp/demo',
  fps: 30,
  targetDurationSec: 30,
  aspectRatio: '16:9',
  scenes: [],
  timelines: {},
  nodes: { script_1: scriptNode, voice_1: baseController },
  styleMarkdown: '',
  styleTokens: {},
};

const meta = {
  title: 'Canvas/Voice HUD',
  component: VoiceFloatingHud,
  args: {
    node: baseController,
    project: baseProject,
    onClose: () => {},
    onUpdateProject: () => {},
    initialProviders: readyProviders,
    initialVoices: sampleVoices,
  },
  decorators: [
    (Story) => (
      <div className="bg-app p-6">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof VoiceFloatingHud>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EmptyReadyPaper: Story = { globals: { theme: 'light' } };
export const EmptyReadyFilmLab: Story = { globals: { theme: 'dark' } };

export const UnavailableProviderPaper: Story = {
  globals: { theme: 'light' },
  args: { initialProviders: missingKeyProviders },
};
export const UnavailableProviderFilmLab: Story = {
  globals: { theme: 'dark' },
  args: { initialProviders: missingKeyProviders },
};

export const UnsupportedDirectionFilmLab: Story = {
  globals: { theme: 'dark' },
  args: {
    initialProviders: noDirectionProviders,
    node: {
      ...baseController,
      voiceController: {
        ...baseController.voiceController!,
        settings: { ...baseController.voiceController!.settings, providerId: 'plain' },
      },
    },
  },
};

export const TakesAndStalePaper: Story = {
  globals: { theme: 'light' },
  args: {
    node: {
      ...baseController,
      voiceController: { ...baseController.voiceController!, selectedTakeId: 'take_1' },
    },
    project: {
      ...baseProject,
      nodes: {
        script_1: scriptNode,
        voice_1: {
          ...baseController,
          voiceController: { ...baseController.voiceController!, selectedTakeId: 'take_1' },
        },
        take_1: take1,
        take_2: take2Stale,
      },
    },
  },
};
export const TakesAndStaleFilmLab: Story = {
  ...TakesAndStalePaper,
  globals: { theme: 'dark' },
};

export const BrokenSourceFilmLab: Story = {
  globals: { theme: 'dark' },
  args: {
    project: {
      ...baseProject,
      nodes: { voice_1: baseController },
    },
  },
};
