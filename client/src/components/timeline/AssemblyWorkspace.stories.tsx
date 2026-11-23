import type { Meta, StoryObj } from '@storybook/react-vite';
import { AssemblyWorkspace } from './AssemblyWorkspace';
import { emptyAssembly } from './productionAssembly';
import { sampleItems, sampleShots } from './assemblyModel';
const meta = {
  title: 'Editor/Assembly workspace',
  component: AssemblyWorkspace,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <div className="flex h-[780px] min-h-0 flex-col border border-subtle">
        <Story />
        <div className="h-6 shrink-0 border-t border-subtle px-3 text-xs text-text-muted">
          Saved · /Projects/Last train home
        </div>
      </div>
    ),
  ],
} satisfies Meta<typeof AssemblyWorkspace>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Paper: Story = { globals: { theme: 'light' } };
export const FilmLab: Story = { globals: { theme: 'dark' } };
const emptyArgs = {
  production: true,
  initial: emptyAssembly,
  canEdit: false,
  toolbar: <span>Select a script to begin assembly.</span>,
};
export const EmptyPaper: Story = {
  args: emptyArgs,
  globals: { theme: 'light' },
};
export const EmptyFilmLab: Story = {
  args: emptyArgs,
  globals: { theme: 'dark' },
};
const warningArgs = {
  production: true,
  initial: {
    ...emptyAssembly,
    shots: sampleShots,
    items: sampleItems.map((item) =>
      item.id === 'title' ? { ...item, duration: 12 } : item,
    ),
    lanes: ['Text', 'Music', 'Station ambience', 'Overlays'],
  },
  toolbar: <span>Video · Timing review</span>,
};
export const TimingWarningPaper: Story = {
  args: warningArgs,
  globals: { theme: 'light' },
};
export const TimingWarningFilmLab: Story = {
  args: warningArgs,
  globals: { theme: 'dark' },
};

const transitionArgs = {
  production: true,
  initial: {
    ...emptyAssembly,
    shots: sampleShots.map((shot,index)=>({...shot,duration:index===2?.25:2,transition:index===0?{kind:'dissolve' as const,duration:.5}:undefined})),
  },
  toolbar: <span>Video · Transition reorder</span>,
};
export const TransitionsPaper: Story = { args: transitionArgs, globals: { theme: 'light' } };
export const TransitionsFilmLab: Story = { args: transitionArgs, globals: { theme: 'dark' } };
