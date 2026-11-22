import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProjectHistoryList } from './ProjectHistoryPanel';
const meta = {
  title: 'Project/History list', component: ProjectHistoryList,
  decorators: [Story => <div className="w-80 bg-surface text-text-primary"><Story /></div>],
  args: { onSelect: () => {}, onCopy: () => {}, revision: 3, currentId: '3', entries: [
    { id: '3', revision: 3, savedAt: new Date(Date.now() - 30000).toISOString(), label: 'Updated opening scene', kind: 'manual' },
    { id: '2', revision: 2, savedAt: new Date(Date.now() - 120000).toISOString(), label: 'Renamed project', detail: 'Untitled film → Station arrival', kind: 'automatic' },
    { id: '1', revision: 1, savedAt: new Date(Date.now() - 3600000).toISOString(), label: 'Added a scene with a long descriptive name that wraps across several lines', kind: 'automatic' },
  ] },
} satisfies Meta<typeof ProjectHistoryList>;
export default meta;
type Story = StoryObj<typeof meta>;
export const SavedStates: Story = {};
export const Empty: Story = { args: { entries: [] } };
