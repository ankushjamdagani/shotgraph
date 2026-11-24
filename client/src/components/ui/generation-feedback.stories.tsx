import type { Meta, StoryObj } from '@storybook/react-vite';
import { GenerationFeedback } from './generation-feedback';
const meta = { title: 'Authoring/Generation feedback', component: GenerationFeedback,
  args: { running: false, error: '', elapsedSec: 0, timeoutMs: 300000, onStop: () => {} },
  decorators: [Story => <div className="max-w-md rounded-xl bg-card p-4"><Story /></div>],
} satisfies Meta<typeof GenerationFeedback>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Waiting: Story = { args: { running: true, elapsedSec: 123 }, globals: { theme: 'dark' } };
export const Failed: Story = { args: { error: 'The engine exceeded its generation time budget. Your draft was preserved. Retry or choose another engine.', diagnostics: { code: 'TIMEOUT', requestId: 'example-request', provider: 'antigravity-cli', elapsedMs: 300001, timeoutMs: 300000 } } };
export const WaitingLight: Story = { ...Waiting, globals: { theme: 'light' } };
export const FailedLight: Story = { ...Failed, globals: { theme: 'light' } };
