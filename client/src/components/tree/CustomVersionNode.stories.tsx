import type { Meta, StoryObj } from '@storybook/react-vite';
import { ReactFlow, ReactFlowProvider } from '@xyflow/react';
import { CustomVersionNode } from './CustomVersionNode';

const meta = {
  title: 'Canvas/Script field separation',
  component: CustomVersionNode,
  args: {
    data: {
      node: {
        id: 'birthday-script', parentId: null, stage: 'script', title: 'Birthday narration',
        versionLabel: 'Variant A', modelEngine: 'external', position: { x: 0, y: 0 },
        prompt: 'Ten years as friends. Two years married. Happy birthday.',
        artifacts: { textContent: 'A candle glows beside a handwritten birthday card.' },
        metadata: { createdAt: '2026-11-24T00:00:00Z', status: 'ready' },
      },
      projectId: 'birthday', isActiveCut: false, isSelected: false,
      onSelect: () => {}, onBranch: () => {}, onMediaDrop: () => {},
    },
  },
  render: args => <ReactFlowProvider><div style={{ width: 600, height: 360 }}>
    <ReactFlow nodes={[{ id: 'birthday-script', type: 'script', position: { x: 0, y: 0 }, data: args.data }]}
      nodeTypes={{ script: CustomVersionNode }} fitView fitViewOptions={{ maxZoom: 1 }} />
  </div></ReactFlowProvider>,
} satisfies Meta<typeof CustomVersionNode>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Light: Story = { globals: { theme: 'light' } };
export const Dark: Story = { globals: { theme: 'dark' } };

const shotData = {
  ...meta.args.data,
  projectAspectRatio: '9:16',
  node: { ...meta.args.data.node, stage: 'shot' as const, title: 'Portrait shot', prompt: '', artifacts: {} },
};
export const ShotProjectRatio: Story = { args: { data: shotData }, globals: { theme: 'light' } };
export const ShotProjectRatioDark: Story = { args: { data: shotData }, globals: { theme: 'dark' } };
export const ShotLegacyOverride: Story = { args: { data: { ...shotData, node: { ...shotData.node, title: 'Academy shot', shotContextOverrides: { aspectRatio: '4:3 Academy' } } } } };

const takeData = {
  ...meta.args.data,
  node: { ...meta.args.data.node, stage: 'footage' as const, title: 'Video Take', prompt: '', artifacts: {} },
};
export const EmptyTake: Story = { args: { data: takeData }, globals: { theme: 'light' } };
export const EmptyTakeDark: Story = { args: { data: takeData }, globals: { theme: 'dark' } };
export const TakeMeasuredFormat: Story = { args: { data: { ...takeData, node: {
  ...takeData.node, artifacts: { mediaUrl: 'example.mp4', metadata: { video: { mediaUrl: 'example.mp4', codec: 'h264', width: 320, height: 240, fps: 25, durationSec: 1.2 } } },
} } } };

const motionData = {
  ...meta.args.data,
  node: { ...meta.args.data.node, stage: 'motion_take' as const, type: 'source.motion', title: 'Motion Take', prompt: '', artifacts: { metadata: { motion: { runtime: 'web', entry: 'index.html', durationSec: 5, fps: 30, width: 720, height: 1280 } } } },
};
export const MotionWithoutSource: Story = { args: { data: motionData }, globals: { theme: 'light' } };
export const MotionWithoutSourceDark: Story = { args: { data: motionData }, globals: { theme: 'dark' } };
export const MotionRemotionSource: Story = { args: { data: { ...motionData, node: { ...motionData.node, artifacts: { metadata: { motion: { runtime: 'remotion', entry: 'Scene.tsx', exportName: 'Scene', durationSec: 2, fps: 24, width: 1280, height: 720 }, motionSourceRoot: 'compositions/motion/example' } } } } } };

const actualTimeline = {
  kind: 'video' as const, width: 720, height: 1280, fps: 30, durationSec: 5,
  rows: [{ id: 'birthday-placement', title: 'Birthday wish', source: 'Choose a Take', durationSec: 5, attached: false, stale: false }],
  layerCount: 0, missingCount: 1, staleCount: 0,
};
const videoData = { ...meta.args.data, timelineSummary: actualTimeline,
  node: { ...meta.args.data.node, stage: 'assembly' as const, type: 'editor.video', title: 'Birthday Video' } };
export const VideoWithMissingMedia: Story = { args: { data: videoData }, globals: { theme: 'light' } };
export const VideoWithMissingMediaDark: Story = { args: { data: videoData }, globals: { theme: 'dark' } };
export const DeliveryTimelineSettings: Story = { args: { data: { ...videoData, node: { ...videoData.node, stage: 'export', type: 'sink.export', title: 'Birthday delivery' } } } };
