import { useState } from 'react';
import { ProjectHistoryList } from '../project/ProjectHistoryPanel';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ProjectSaveControls } from './project-save-controls';
import { SystemStatusView } from '../observability/SystemStatusChip';
import { ProjectSizeView } from '../generations/ProjectSizeChip';
import type { ProjectStorage } from '../../services/generations';
import type { ProjectUsage, UsageState } from '../../services/usage';
import type { MonitoringService } from '../../services/monitoringServices';
import type { BackendStatus } from '../../services/systemStatus';

const langfuse: MonitoringService = { id: 'langfuse', label: 'Langfuse', dashboardUrl: 'http://localhost:3300', health: 'up', wired: true, control: { available: true } };
const glitchtip: MonitoringService = { id: 'glitchtip', label: 'GlitchTip', dashboardUrl: 'http://localhost:3400', health: 'down', control: { available: true } };
const status = (backend: BackendStatus, services: MonitoringService[] = [langfuse, glitchtip], defaultOpen = false) =>
  <SystemStatusView backend={backend} services={services} defaultOpen={defaultOpen} wired={service => Boolean(service.wired)}
    onRetryBackend={() => {}} onServiceChange={() => {}} onRefresh={async () => {}} />;
const lastConnectedAt = '2026-11-22T10:00:00Z';
const storage: ProjectStorage = {
  total: 1_853_000_000, imported: 412_000_000, caches: 236_000_000, traces: 18_400_000, history: 6_100_000, other: 2_300_000, computedAt: '2026-11-22T09:58:00Z',
  generated: { total: 1_178_200_000, byKind: { shotVideo: 902_000_000, motionRender: 141_000_000, frame: 96_500_000, voiceTake: 38_700_000 } },
};
const usage: ProjectUsage = {
  since: '2026-11-02T10:00:00Z', localTracing: true, calls: 412, inputTokens: 8_400_000, inputReportedCalls: 412, outputTokens: 1_250_000, outputReportedCalls: 412,
  estimateUsd: 12.47, pricedCalls: 292, unpriced: { noPrice: 0, missingUsage: 0 },
  subscription: { calls: 120, inputTokens: 1_000_000, outputTokens: 200_000 }, localCalls: 18, localDurationMs: 340_000,
};
const ready = (value: ProjectUsage): UsageState => ({ status: 'ready', usage: value });
const size = (value?: ProjectStorage, defaultOpen = false, usageState: UsageState = ready(usage), storageFailed = false) =>
  <ProjectSizeView storage={value} storageFailed={storageFailed} usage={usageState} defaultOpen={defaultOpen} onOpenGallery={() => {}} now={Date.parse('2026-11-22T10:00:00Z')} />;
const meta = {
  title: 'Project/Status bar', component: ProjectSaveControls,
  args: { projectRoot: '/Projects/Short film', statusControl: status({ state: 'connected', attempt: 0 }), storageControl: size(storage), onRetry: () => {}, onHistoryChange: () => {}, onReviewLatest: () => {} },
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
export const Saved: Story = { args: { state: { status: 'saved', pending: 0, dirty: 0, retryable: false, lastSavedAt: '2026-11-22T10:00:00Z' } } };
export const Saving: Story = { args: { state: { status: 'saving', pending: 2, dirty: 0, retryable: false } } };
export const Unsaved: Story = { args: { state: { status: 'dirty', pending: 0, dirty: 1, retryable: false } } };
export const Invalid: Story = { args: { state: { status: 'invalid', pending: 0, dirty: 1, retryable: false } } };
export const Failed: Story = { args: { state: { status: 'error', pending: 0, dirty: 1, retryable: true, error: 'The project folder is unavailable. Reconnect the drive and save again.' } } };
export const Conflict: Story = { args: { state: { status: 'conflict', pending: 0, dirty: 1, retryable: false, error: 'Another editor saved changes.' } } };

export const StatusOpen: Story = { args: { ...Saved.args, statusControl: status({ state: 'connected', attempt: 0 }, undefined, true) } };
export const MonitoringDown: Story = { args: { ...Saved.args, statusControl: status({ state: 'connected', attempt: 0 }, [{ ...langfuse, health: 'down' }, glitchtip], true) } };
export const Reconnecting: Story = { args: { ...Saved.args, statusControl: status({ state: 'reconnecting', attempt: 3, lastConnectedAt }, undefined, true) } };
export const SyncFailed: Story = { args: { ...Saved.args, statusControl: status({ state: 'sync-failed', attempt: 0, lastConnectedAt }, undefined, true) } };
export const Offline: Story = { args: { ...Saved.args, statusControl: status({ state: 'offline', attempt: 2, lastConnectedAt }) } };

export const SizeOpen: Story = { args: { ...Saved.args, storageControl: size(storage, true) } };
export const SizeMeasuring: Story = { args: { ...Saved.args, storageControl: size(undefined, true) } };
export const SizeEmpty: Story = { args: { ...Saved.args, storageControl: size({ ...storage, total: 0, imported: 0, caches: 0, traces: 0, history: 0, other: 0, generated: { total: 0, byKind: {} } }, true) } };
export const HistoryOpen: Story = { args: { ...Saved.args, historyOpen: true } };
export const SizeUsagePartial: Story = { args: { ...Saved.args, storageControl: size(storage, true, ready({ ...usage, unpriced: { noPrice: 4, missingUsage: 1 } })) } };
export const SizeUsageUnknown: Story = { args: { ...Saved.args, storageControl: size(storage, true, ready({ ...usage, estimateUsd: null, pricedCalls: 0, inputTokens: null, outputTokens: null, subscription: { calls: 0, inputTokens: null, outputTokens: null } })) } };
export const SizeUsageOff: Story = { args: { ...Saved.args, storageControl: size(storage, true, ready({ ...usage, localTracing: false })) } };
export const SizeUsageLoading: Story = { args: { ...Saved.args, storageControl: size(storage, true, { status: 'loading' }) } };
export const SizeUsageFailed: Story = { args: { ...Saved.args, storageControl: size(storage, true, { status: 'error' }) } };
export const SizeMeasureFailed: Story = { args: { ...Saved.args, storageControl: size(undefined, true, ready(usage), true) } };
