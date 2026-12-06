import type { Meta, StoryObj } from '@storybook/react-vite';
import { NodePrototypesPage } from './NodePrototypesPage';

const meta: Meta<typeof NodePrototypesPage> = {
  title: 'Prototypes/Node prototypes',
  component: NodePrototypesPage,
  parameters: { layout: 'fullscreen' },
  args: { onClose: () => {} },
};
export default meta;

export const Default: StoryObj<typeof NodePrototypesPage> = {};
