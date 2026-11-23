import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  Background, Handle, MiniMap, NodeResizer, Position, ReactFlow, ReactFlowProvider,
  useEdgesState, useNodesState, useReactFlow, type Edge, type Node, type NodeProps,
} from '@xyflow/react';
import { GraphOutputHandle } from './GraphOutputHandle';
import { GraphLayoutActions } from './GraphLayoutActions';
import { GraphNodeCard, graphNodeTypes, type GraphNodeKind } from './GraphNodeCard';
import { arrangeGraphNodes, type GraphPosition } from './arrangeGraphNodes';

const meta = { title: 'Graph/Auto-arrange', component: GraphLayoutActions, parameters: { layout: 'fullscreen' }, globals: { theme: 'dark' } } satisfies Meta<typeof GraphLayoutActions>;
export default meta;
type Story = StoryObj;

type DemoNode = Node<{ kind: GraphNodeKind; title: string; column: number; parentId?: string; sceneCode?: string }, 'graphCard'>;
const node = (id: string, kind: GraphNodeKind, title: string, column: number, x: number, y: number, parentId?: string, sceneCode?: string): DemoNode => ({
  id, type: 'graphCard', position: { x, y },
  data: { kind, title, column, parentId, sceneCode },
});

const initialNodes = [
  node('story', 'story', 'Night Courier', 0, 0, 105),
  node('draft-a', 'script', 'The Long Way', 1, 340, 20, 'story'),
  node('scene-a', 'scene', 'Station Arrival', 2, 740, 155, 'draft-a', 'LW · 01'),
  node('shot-a', 'shot', 'Platform wide', 3, 1080, 290, 'scene-a', 'LW · 01'),
  node('draft-b', 'script', 'The Shortcut', 1, 375, 380, 'story'),
  node('scene-b', 'scene', 'Station Arrival', 2, 725, 465, 'draft-b', 'SC · 01'),
  node('shot-b', 'shot', 'Tunnel reveal', 3, 1080, 440, 'scene-b', 'SC · 01'),
];
const initialEdges: Edge[] = [
  ['story', 'draft-a'], ['draft-a', 'scene-a'], ['scene-a', 'shot-a'],
  ['story', 'draft-b'], ['draft-b', 'scene-b'], ['scene-b', 'shot-b'],
].map(([source, target]) => ({ id: source + '-' + target, source, target, style: { stroke: 'var(--text-muted)' } }));

function DemoCard({ data, selected, width }: NodeProps<DemoNode>) {
  return (
    <>
      <NodeResizer isVisible={selected} minWidth={156} minHeight={60} maxWidth={420} color="var(--border-focus)" />
      <Handle type="target" position={Position.Left} isConnectable={false} className="!bg-text-muted" />
      <GraphNodeCard kind={data.kind} title={data.title} sceneCode={data.sceneCode} width={width}
        selected={selected}
      />
      <GraphOutputHandle isConnectable={false} />
    </>
  );
}
const nodeTypes = { graphCard: DemoCard };

function LayoutDemo() {
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, , onEdgesChange] = useEdgesState(initialEdges);
  const [previous, setPrevious] = useState<Record<string, GraphPosition>>();
  const [status, setStatus] = useState('');
  const { fitView } = useReactFlow();

  const arrange = () => {
    const selected = nodes.filter(node => node.selected);
    const moving = selected.length ? selected : nodes;
    const positions = arrangeGraphNodes(moving.map(({ id, data, measured, width, height }) => ({
      id, column: data.column, parentId: data.parentId,
      width: width ?? measured?.width ?? graphNodeTypes[data.kind].width,
      height: Math.max(height ?? 0, measured?.height ?? 60),
    })), nodes.filter(node => !moving.includes(node)).map(node => ({ ...node.position,
      width: node.measured?.width ?? graphNodeTypes[node.data.kind].width, height: node.measured?.height ?? 60,
    })), selected.length ? {
      x: Math.min(...selected.map(node => node.position.x)),
      y: Math.min(...selected.map(node => node.position.y)),
    } : undefined);
    setPrevious(Object.fromEntries(moving.map(({ id, position }) => [id, position])));
    setNodes((items) => items.map((item) => ({ ...item, position: positions[item.id] ?? item.position })));
    setStatus('Graph arranged');
  };

  return (
    <section aria-label="Graph layout demo" className="flex h-[min(72vh,650px)] min-h-96 flex-col rounded-lg border border-subtle bg-app">
      <div className="flex items-center gap-3 border-b border-subtle px-3 py-2">
        <GraphLayoutActions onArrange={arrange} canUndo={Boolean(previous)} onFit={() => { void fitView({ padding: 0.15 }); }} onUndo={() => {
          if (!previous) return;
          setNodes((items) => items.map((item) => ({ ...item, position: previous[item.id] ?? item.position })));
          setPrevious(undefined);
          setStatus('Placement restored');
        }} />
        <span role="status" className="text-xs text-text-muted">{status}</span>
      </div>
      <div className="min-h-0 flex-1">
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
          nodesConnectable={false} fitView minZoom={0.2} maxZoom={1.7}>
          <Background gap={24} size={1} color="var(--dot-color)" />
          <MiniMap pannable zoomable bgColor="var(--bg-surface)" nodeColor="var(--text-muted)" maskColor="var(--row-hover)" />
        </ReactFlow>
      </div>
    </section>
  );
}

export const BranchRows: Story = {
  render: () => <ReactFlowProvider><LayoutDemo /></ReactFlowProvider>,
};
