import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { GraphNodeAdd } from './GraphNodeControls';

const meta = { title: 'Graph/Add child', component: GraphNodeAdd,
  args: { options: [{ stage: 'shot', label: 'Add shot' }, { stage: 'storyboard', label: 'Add storyboard' }], onAdd: () => {} },
  parameters: { layout: 'centered' },
  render: function Example(args) {
    const [added, setAdded] = useState('');
    return <div className="space-y-4 p-8 text-text-primary"><div className="relative size-5"><GraphNodeAdd {...args} onAdd={setAdded} /></div><p role="status">{added ? `Added ${added}` : 'Click + to choose a child. On the graph, drag + to place it.'}</p></div>;
  },
} satisfies Meta<typeof GraphNodeAdd>;
export default meta;
type Story = StoryObj<typeof meta>;
export const MultipleChildren: Story = {};
export const SingleChild: Story = { args: { options: [{ stage: 'script', label: 'Add script' }] } };
export const Light: Story = { globals: { theme: 'light' } };
export const Dark: Story = { globals: { theme: 'dark' } };
