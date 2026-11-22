import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  type NodeProps,
} from '@xyflow/react';
import { GraphNodeCard } from './GraphNodeCard';
import { GraphNodePorts } from './GraphNodePorts';
import { GraphNodeActions } from './GraphNodeActions';

function VariantCard({ data }: NodeProps) {
  const idea = data.idea === true;
  return (
    <div className="relative">
      <GraphNodeCard
        kind={idea ? 'idea' : 'story'}
        title={String(data.title)}
        actions={
          <GraphNodeActions
            versions={
              (data.versions ?? []) as {
                id: string;
                label: string;
                status?: string;
              }[]
            }
            onSelectVersion={data.select as (id: string) => void}
            onCreateVariant={idea ? undefined : (data.create as () => void)}
          />
        }
      >
        <p>
          {idea ? 'One premise, developed over time.' : String(data.status)}
        </p>
      </GraphNodeCard>
      <GraphNodePorts
        variants={!idea}
        ports={[
          ...(!idea
            ? [
                {
                  id: 'in',
                  name: 'Story context',
                  direction: 'input' as const,
                  connectable: true,
                },
              ]
            : []),
          {
            id: 'out',
            name: 'Develop',
            direction: 'output',
            connectable: true,
          },
        ]}
      />
    </div>
  );
}
const nodeTypes = { variant: VariantCard };
function VariantFamilies() {
  const [active, setActive] = useState('a');
  const [options, setOptions] = useState([
    { id: 'a', title: 'The letter' },
    { id: 'b', title: 'The visitor' },
  ]);
  const versions = options.map((n, i) => ({
    id: n.id,
    label: `Variant ${String.fromCharCode(65 + i)} · ${n.title}`,
    status: n.id === active ? 'Active' : undefined,
  }));
  const nodes = [
    {
      id: 'idea',
      type: 'variant',
      position: { x: 40, y: 70 },
      data: { idea: true, title: 'An unexpected arrival' },
    },
    ...options.map((n, i) => ({
      id: n.id,
      type: 'variant',
      position: { x: 390, y: 40 + i * 180 },
      data: {
        title: n.title,
        status: versions[i].label + (active === n.id ? ' · Active' : ''),
        versions,
        select: setActive,
        create: () =>
          setOptions((current) => [
            ...current,
            { id: String(current.length), title: 'Another treatment' },
          ]),
      },
    })),
  ];
  const edges = [
    {
      id: 'chosen',
      source: 'idea',
      target: active,
      sourceHandle: 'out',
      targetHandle: 'in',
    },
    ...options
      .slice(1)
      .map((n, i) => ({
        id: 'variant:' + n.id,
        source: options[i].id,
        target: n.id,
        sourceHandle: 'variant-out',
        targetHandle: 'variant-in',
        style: { strokeDasharray: '4 4' },
        reconnectable: false,
      })),
  ];
  return (
    <div className="h-[650px] w-full bg-app">
      <ReactFlowProvider>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          nodesConnectable={false}
        >
          <Background />
        </ReactFlow>
      </ReactFlowProvider>
    </div>
  );
}
const meta = {
  title: 'Graph/Variant families',
  component: VariantFamilies,
} satisfies Meta<typeof VariantFamilies>;
export default meta;
type Story = StoryObj<typeof meta>;
export const FilmLab: Story = { globals: { theme: 'dark' } };
export const Paper: Story = { globals: { theme: 'light' } };
