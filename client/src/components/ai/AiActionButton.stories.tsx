import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { AiActionButton } from './AiActionButton';
import type { AiActionState, AiModelOption } from './useAiAction';

const sampleOptions: AiModelOption[] = [
  {
    id: 'workflow:flux-dev',
    label: 'Flux Dev · ComfyUI',
    output: 'Image',
    location: 'local',
    available: true,
  },
  {
    id: 'provider:bonsai/default',
    label: 'Bonsai Image 4B · MLX 1-bit',
    output: 'Image',
    location: 'local',
    available: false,
    reason: 'Local runtime is not running',
  },
  {
    id: 'provider:gemini/gemini-2.5-flash-image',
    label: 'Nano Banana',
    output: 'Image',
    location: 'hosted',
    available: true,
    cost: '$0.02',
  },
];

function makeAction(overrides: Partial<AiActionState> = {}): AiActionState {
  return {
    action: 'keyframe.generate',
    output: 'Image',
    model: sampleOptions[0],
    options: sampleOptions,
    defaultId: 'workflow:flux-dev',
    loading: false,
    ready: true,
    choosing: false,
    isOverridden: false,
    choose: fn(async () => {}),
    ...overrides,
  };
}

const meta = {
  title: 'AI/AiActionButton',
  component: AiActionButton,
  args: {
    label: 'Generate keyframe',
    size: 'md',
    variant: 'secondary',
    onClick: fn(),
  },
} satisfies Meta<typeof AiActionButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    action: makeAction(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Generate keyframe' }));
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};

export const Overridden: Story = {
  args: {
    action: makeAction({
      model: sampleOptions[2],
      isOverridden: true,
    }),
  },
};

export const Unavailable: Story = {
  args: {
    action: makeAction({
      model: sampleOptions[1],
      unavailableReason: 'Local runtime is not running — choose a model',
    }),
  },
};

export const Busy: Story = {
  args: {
    action: makeAction(),
    busy: true,
    busyLabel: 'Generating…',
  },
};

export const CompactSizes: Story = {
  args: {
    action: makeAction(),
  },
  render: () => (
    <div className="flex flex-wrap items-center gap-4">
      <AiActionButton
        size="sm"
        label="Generate keyframe"
        action={makeAction()}
        onClick={fn()}
      />
      <AiActionButton
        size="md"
        variant="primary"
        label="Generate keyframe"
        action={makeAction({ model: sampleOptions[2], isOverridden: true })}
        onClick={fn()}
      />
    </div>
  ),
};
