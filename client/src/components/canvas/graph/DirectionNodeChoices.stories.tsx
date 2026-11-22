import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { DirectionNodeChoices } from './DirectionNodeChoices';
import { GraphNodeCard } from './GraphNodeCard';
const meta = { title: 'Graph/Direction options', component: DirectionNodeChoices } satisfies Meta<typeof DirectionNodeChoices>;
export default meta;
type Story = StoryObj<typeof meta>;
const options = [
  { title: 'Calm & reflective', description: 'Soft daylight, space and a measured rhythm.' },
  { title: 'Bold & energetic', description: 'Confident movement and high contrast.' },
  { title: 'Dreamlike & atmospheric', description: 'Diffused light and drifting motion.' },
];
function Example({kind}: {kind:'mood'|'look'}) {
  const [selected, setSelected] = useState(options[0].title);
  return <div className="p-8"><GraphNodeCard kind={kind} title={kind === 'mood' ? 'Emotional direction' : 'Visual language'} width={264}>
    <DirectionNodeChoices kind={kind} options={options} selected={selected} onChoose={async title => setSelected(title)} />
  </GraphNodeCard></div>;
}
export const Mood: Story = {args:{kind:'mood',options},render:()=> <Example kind="mood"/>};
export const MoodLight: Story = {...Mood,globals:{theme:'light'}};
export const Look: Story = {args:{kind:'look',options},render:()=> <Example kind="look"/>};
export const LookLight: Story = {...Look,globals:{theme:'light'}};
