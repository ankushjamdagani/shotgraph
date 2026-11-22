import { useState } from 'react';
import { ProjectHistoryList } from '../project/ProjectHistoryPanel';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProjectSaveControls } from './project-save-controls';
const meta = {
  title: 'Project/Status bar', component: ProjectSaveControls,
  args: { projectRoot: '/Projects/Short film', onRetry: () => {}, onHistoryChange: () => {}, onReviewLatest: () => {} },
  render: function StatusBar(args) {
    const [open, setOpen] = useState(args.historyOpen ?? false);
    return <ProjectSaveControls {...args} historyOpen={open} onHistoryChange={setOpen}
      historyContent={<ProjectHistoryList onSelect={() => {}} revision={1} entries={[
        { id: '1', revision: 1, label: 'Renamed project', detail: 'Untitled → Station arrival', kind: 'automatic', savedAt: '2026-11-22T10:00:00Z' },
      ]} />} />;
  },
  decorators: [Story => <div className="w-full bg-surface"><Story /></div>],
} satisfies Meta<typeof ProjectSaveControls>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Saved: Story = { args: { state: { status: 'saved', pending: 0, dirty: 0, lastSavedAt: '2026-11-22T10:00:00Z' } } };
export const Saving: Story = { args: { state: { status: 'saving', pending: 2, dirty: 0 } } };
export const Unsaved: Story = { args: { state: { status: 'dirty', pending: 0, dirty: 1 } } };
export const Invalid: Story = { args: { state: { status: 'invalid', pending: 0, dirty: 1 } } };
export const Failed: Story = { args: { state: { status: 'error', pending: 0, dirty: 1, error: 'The project folder is unavailable. Reconnect the drive and save again.' } } };
export const Conflict: Story = { args: { state: { status: 'conflict', pending: 0, dirty: 1, error: 'Another editor saved changes.' } } };

export const Reconnecting: Story = { args: { ...Saved.args, connection: 'Reconnecting' } };
export const Offline: Story = { args: { ...Saved.args, connection: 'Offline' } };

export const HistoryOpen: Story = { args: { ...Saved.args, historyOpen: true } };
