import type { Meta, StoryObj } from '@storybook/react-vite';
import type { GenerationRow } from '../../services/generations';
import { ProjectSaveControls } from '../ui/project-save-controls';
import { ActivityView } from './ActivityChip';
import type { ProjectJob } from './projectJobs';

const NOW = Date.parse('2026-12-16T12:00:00Z');

const NODE_TITLES: Record<string, string> = {
  'shot-3': 'Shot 3 · Station arrival',
  'shot-4': 'Shot 4 · Platform wide',
  'scene-1': 'Scene 1 · Morning train',
  'voice-1': 'Voice · Conductor',
};

const activeJobs: ProjectJob[] = [
  {
    id: 'job-1',
    registry: 'comfy',
    nodeId: 'shot-3',
    status: 'waiting',
    phase: 'running',
    startedAt: NOW - 95_000,
    canCancel: true,
  },
  {
    id: 'job-2',
    registry: 'motion',
    nodeId: 'shot-4',
    status: 'waiting',
    phase: 'queued',
    startedAt: NOW - 18_000,
    canCancel: true,
  },
];

const failedJobs: ProjectJob[] = [
  {
    id: 'job-3',
    registry: 'comfy',
    nodeId: 'shot-4',
    status: 'failed',
    startedAt: NOW - 320_000,
    error: 'ComfyUI workflow timed out after 300s waiting for Wan 2.1 sampler output on node KSampler.',
    traceId: 'tr_94f1a0c8b2e74d12',
  },
];

const recentResults: GenerationRow[] = [
  {
    id: 'gen-1',
    kind: 'frame',
    status: 'complete',
    recorded: true,
    exists: false,
    bytes: 420_000,
    mime: 'image/png',
    createdAt: new Date(NOW - 35_000).toISOString(),
    owner: { nodeId: 'shot-3', title: 'Shot 3 · Station arrival', stage: 'shot' },
    inUse: [],
    current: true,
    canUse: true,
  },
  {
    id: 'gen-2',
    kind: 'shotVideo',
    status: 'complete',
    recorded: true,
    exists: false,
    bytes: 8_450_000,
    mime: 'video/mp4',
    createdAt: new Date(NOW - 5 * 60_000).toISOString(),
    owner: { nodeId: 'shot-4', title: 'Shot 4 · Platform wide', stage: 'shot' },
    inUse: [],
    current: false,
    canUse: true,
  },
  {
    id: 'gen-3',
    kind: 'voiceTake',
    status: 'complete',
    recorded: true,
    exists: true,
    path: 'audio/conductor-take-1.wav',
    bytes: 192_000,
    mime: 'audio/wav',
    createdAt: new Date(NOW - 3 * 60 * 60_000).toISOString(),
    owner: { nodeId: 'voice-1', title: 'Voice · Conductor', stage: 'voice' },
    inUse: [],
    current: true,
    canUse: false,
  },
  {
    id: 'gen-4',
    kind: 'motionSource',
    status: 'complete',
    recorded: true,
    exists: true,
    path: 'motion/title-card',
    bytes: 64_000,
    mime: 'inode/directory',
    createdAt: new Date(NOW - 2 * 24 * 60 * 60_000).toISOString(),
    owner: { nodeId: 'scene-1', title: 'Scene 1 · Morning train', stage: 'scene' },
    inUse: [],
    current: false,
    canUse: false,
  },
];

const renderBar = (props: {
  jobs: ProjectJob[];
  recentResults: GenerationRow[];
  jobsError?: string;
  defaultOpen?: boolean;
}) => (
  <div className="flex min-h-[260px] w-full flex-col justify-end bg-app">
    <ProjectSaveControls
      state={{ status: 'saved', pending: 0, dirty: 0, retryable: false, lastSavedAt: '2026-12-16T11:55:00Z' }}
      projectRoot="/Projects/Station arrival"
      onHistoryChange={() => {}}
      onReviewLatest={() => {}}
      onRetry={() => {}}
      activityControl={
        <ActivityView
          projectId="story-project"
          jobs={props.jobs}
          jobsError={props.jobsError}
          recentResults={props.recentResults}
          resolveLabel={job => NODE_TITLES[job.nodeId] ?? job.title ?? 'Removed node'}
          hasNode={nodeId => Boolean(NODE_TITLES[nodeId])}
          defaultOpen={props.defaultOpen ?? true}
          onCancel={() => {}}
          onOpenNode={() => {}}
          onOpenGenerations={() => {}}
          now={NOW}
        />
      }
    />
  </div>
);

const meta = {
  title: 'Project/Activity chip',
  component: ActivityView,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof ActivityView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Idle: Story = {
  args: {
    projectId: 'story-project',
    jobs: [],
    recentResults: [],
    resolveLabel: () => 'Node',
    hasNode: () => true,
    onCancel: () => {},
    onOpenNode: () => {},
    onOpenGenerations: () => {},
    now: NOW,
  },
  render: () => renderBar({ jobs: [], recentResults: [] }),
};

export const Running: Story = {
  ...Idle,
  render: () => renderBar({ jobs: activeJobs, recentResults: [] }),
};

export const Failed: Story = {
  ...Idle,
  render: () => renderBar({ jobs: failedJobs, recentResults: [], defaultOpen: false }),
};

export const MixedWithRecentResults: Story = {
  ...Idle,
  render: () => renderBar({ jobs: [...activeJobs, ...failedJobs], recentResults }),
};
