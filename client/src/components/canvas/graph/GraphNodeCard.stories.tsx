import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Play, Plus } from 'lucide-react';
import { GraphNodeActions } from './GraphNodeActions';
import { GraphNodeCard, graphNodeTypes, type GraphNodeKind } from './GraphNodeCard';
import { Button } from '../../ui/button';
import { GraphNodeHud } from './GraphNodeHud';
import { Input } from '../../ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';

const meta = {
  title: 'Graph/Node card',
  component: GraphNodeCard,
  globals: { theme: 'dark' },
  args: { kind: 'shot', title: 'Platform wide', sceneCode: 'LW · 01', summary: 'Wide framing · 3s planned' },
  argTypes: { kind: { control: 'select', options: Object.keys(graphNodeTypes) } },
} satisfies Meta<typeof GraphNodeCard>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Card: Story = {
  args: { children: <p>Video take: Rain on platform</p> },
  decorators: [(Story) => <div className="min-h-56 p-6"><Story /></div>],
};

const sampleTitles: Record<GraphNodeKind, string> = {
  idea: 'The last delivery', story: 'Night Courier', script: 'The Long Way',
  scene: 'Station Arrival', storyboard: 'Arrival boards', shot: 'Platform wide',
  motionTake: 'Reveal source', motion: 'Product reveal', previs: 'Camera blocking', take: 'Rain on platform', asset: 'Courier jacket',
  mood: 'Quiet dread', look: 'Warm tungsten', sound: 'Platform hum', effect: 'Departure board',
  workingCut: 'The Long Way Cut',
};

export const NodeTypes: Story = {
  render: () => (
    <div className="flex flex-wrap items-start gap-5 p-6">
      {(Object.keys(graphNodeTypes) as GraphNodeKind[]).map((kind) => (
        <GraphNodeCard key={kind} kind={kind} title={sampleTitles[kind]}
          sceneCode={['scene', 'storyboard', 'shot', 'previs', 'take'].includes(kind) ? 'LW · 01' : undefined} />
      ))}
    </div>
  ),
};

export const HoverActions: Story = {
  render: function HoverActions(args) {
    const [selected, setSelected] = useState(false);
    const [editing, setEditing] = useState(false);
    const [sceneOpen, setSceneOpen] = useState(false);
    const [title, setTitle] = useState(args.title);
    const [draftTitle, setDraftTitle] = useState(args.title);
    const [version, setVersion] = useState('Rain on platform');
    const [takes, setTakes] = useState(['Rain on platform', 'Flickering sign']);
    const [shotVersions, setShotVersions] = useState([args.title]);
    const [feedback, setFeedback] = useState('');
    return (
      <div className="min-h-96 min-w-[min(100%,640px)] p-6">
        <div className="relative w-fit">
        <GraphNodeCard {...args} title={title} selected={selected}
          onSelect={() => setSelected(true)}
          onEdit={() => { if (!editing) setDraftTitle(title); setEditing(true); }}
          actions={<GraphNodeActions
            versions={shotVersions.map((item) => ({ id: item, label: item, status: item === title ? 'Viewing' : undefined }))}
            onSelectVersion={setTitle}
            onCreateVariant={() => {
              const name = args.title + ' v' + (shotVersions.length + 1);
              setShotVersions([...shotVersions, name]);
              setFeedback(name + ' added as an alternate');
            }}
            actions={[
              { label: 'Preview take', icon: Play, run: () => setFeedback('Preview: ' + version) },
              { label: 'Add take', icon: Plus, run: () => {
                const name = 'Take ' + (takes.length + 1);
                setTakes([...takes, name]);
                setFeedback(name + ' added');
              } },
            ]}
          />}
        >
          <p>Video take: {version}</p>
          <Select value={version} onValueChange={setVersion}>
            <SelectTrigger aria-label="Scene placement" className="mt-2"><SelectValue /></SelectTrigger>
            <SelectContent>{takes.map((take) => <SelectItem key={take} value={take}>{take}</SelectItem>)}</SelectContent>
          </Select>
        </GraphNodeCard>
        {editing && (
          <GraphNodeHud title="Edit shot"
            onClose={() => setEditing(false)}
            className="relative mt-2 sm:absolute sm:left-[calc(100%+3rem)] sm:top-0 sm:mt-0">
            <label className="grid gap-1 text-sm">Title<Input value={draftTitle} onChange={(event) => setDraftTitle(event.target.value)} /></label>
            <Button className="mt-3" onClick={() => { setTitle(draftTitle.trim()); setEditing(false); }} disabled={!draftTitle.trim()}>Save</Button>
          </GraphNodeHud>
        )}
        </div>
        <div className="relative mt-20 w-fit">
          <GraphNodeCard kind="scene" title="Station Arrival" sceneCode="LW · 01" summary="2 shots"
            selected={selected} onSelect={() => setSelected(true)}
            onEdit={() => setSceneOpen(!sceneOpen)}>
            <p>Platform wide and Courier turns</p>
          </GraphNodeCard>
          {sceneOpen && (
            <GraphNodeHud title="Station Arrival" onClose={() => setSceneOpen(false)}
              className="relative mt-2 sm:absolute sm:left-[calc(100%+3rem)] sm:top-0 sm:mt-0">
              <p className="text-xs text-text-muted">Platform wide · 3s</p>
              <p className="mt-1 text-xs text-text-muted">Courier turns · 2s</p>
            </GraphNodeHud>
          )}
        </div>
        <p role="status" className="mt-3 text-xs text-text-muted">{feedback}</p>
      </div>
    );
  },
};


export const MotionPaper: Story = { args: { kind: 'motion', title: 'Product reveal', summary: '2 Motion Takes · Complete composition' }, globals: { theme: 'light' } };
export const MotionFilmLab: Story = { args: { kind: 'motion', title: 'Product reveal', summary: '2 Motion Takes · Complete composition' }, globals: { theme: 'dark' } };
