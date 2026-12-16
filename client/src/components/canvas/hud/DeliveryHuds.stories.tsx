import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FilmProject, VersionNode } from '../../../types';
import { ExportFloatingHud } from './ExportFloatingHud';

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
  args: { node, project, onUpdateProject: () => {} },
  decorators: [(Story) => <div className="bg-app p-6"><Story /></div>],
} satisfies Meta<typeof ExportFloatingHud>;
export default meta;
type Story = StoryObj<typeof meta>;
export const DisconnectedPaper: Story = { globals: { theme: 'light' } };
export const DisconnectedFilmLab: Story = { globals: { theme: 'dark' } };
