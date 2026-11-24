import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FilmProject, VersionNode } from '../../../types';
import { ExportFloatingHud } from './ExportFloatingHud';
import { MotionFloatingHud } from './MotionFloatingHud';
import { VideoFloatingHud } from './VideoFloatingHud';
import { emptyTimeline } from '../../../../../server/src/domain/timeline';

const node: VersionNode = {
  id: 'delivery', type: 'sink.export', stage: 'export', title: 'Film delivery',
  parentId: null, versionLabel: 'Variant A', modelEngine: 'external',
  position: { x: 0, y: 0 }, prompt: '', artifacts: {},
  metadata: { createdAt: '', status: 'idle' },
};
const project: FilmProject = {
  id: 'example', name: 'Film', projectRoot: '/example', fps: 30,
  aspectRatio: '16:9', targetDurationSec: 5, scenes: [],
  nodes: { delivery: node }, timelines: {}, edges: {}, styleMarkdown: '', styleTokens: {},
};
const meta = {
  title: 'Canvas/Delivery HUDs', component: ExportFloatingHud,
  args: { node, project, onClose: () => {}, onUpdateProject: () => {} },
  decorators: [(Story) => <div className="bg-app p-6"><Story /></div>],
} satisfies Meta<typeof ExportFloatingHud>;
export default meta;
type Story = StoryObj<typeof meta>;
export const DisconnectedPaper: Story = { globals: { theme: 'light' } };
export const DisconnectedFilmLab: Story = { globals: { theme: 'dark' } };
const motion = { ...node, id: 'take', stage: 'motion_take' as const, type: 'source.motion', title: 'Product reveal' };
export const MotionTakePaper: Story = {
  globals: { theme: 'light' },
  render: () => <MotionFloatingHud node={motion} project={project} onClose={() => {}} onUpdateProject={() => {}} onOpenEditor={() => {}} onAutoAddNextStage={() => {}} />,
};
export const MotionTakeFilmLab: Story = { ...MotionTakePaper, globals: { theme: 'dark' } };

const video = { ...node, id: 'video', stage: 'assembly' as const, type: 'editor.video', title: 'Birthday Video' };
const videoProject: FilmProject = { ...project, nodes: { ...project.nodes, video }, activeWorkingCutId: video.id,
  timelines: { video: emptyTimeline('video', 30, 720, 1280) } };
export const VideoEmptyPaper: Story = { globals: { theme: 'light' },
  render: () => <VideoFloatingHud node={video} project={videoProject} onClose={() => {}} onOpenTimeline={() => {}} /> };
export const VideoEmptyFilmLab: Story = { ...VideoEmptyPaper, globals: { theme: 'dark' } };
