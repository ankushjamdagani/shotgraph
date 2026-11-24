import { availableVideoSource } from '../../../../../server/src/domain/videoSources';
import type { Edge } from '@xyflow/react';
import type { FilmProject, TypedPortDefinition, VersionNode } from '../../../types';
import { arePortsCompatible, getDefaultPortsForType, wouldCreateCycle } from '../../../utils/graphTopology';
import { graphChildren } from './graphCreation';
import type { GraphPort } from './GraphNodePorts';

export function declaredPorts(node: VersionNode) {
  const defaults = getDefaultPortsForType(node.type || node.stage);
  const isDirection = node.type === 'direction.mood' || node.type === 'direction.look';
  const ports = isDirection ? getDefaultPortsForType('taste').outputPorts : { ...defaults.outputPorts, ...node.outputPorts };
  const inputs = isDirection ? {} : { ...defaults.inputPorts, ...node.inputPorts };
  if (node.stage === 'script' && inputs.in_style) {
    inputs.in_mood = { ...inputs.in_style, id: 'in_mood', name: 'Mood' };
    inputs.in_look = { ...inputs.in_style, id: 'in_look', name: 'Visual Look' };
  }
  return {
    inputs: Object.values(inputs),
    outputs: Object.values(ports).filter(port => !isDirection || port.id === 'out_style'),
  };
}

function directionKind(node: VersionNode) {
  return node.type === 'direction.mood' ? 'in_mood' : node.type === 'direction.look' ? 'in_look' : undefined;
}

function allowsReference(source: VersionNode, target: VersionNode, output: TypedPortDefinition, input: TypedPortDefinition) {
  const kind = directionKind(source);
  if (kind) return target.stage === 'script' && output.id === 'out_style' && input.id === kind;
  if (input.id === 'in_mood' || input.id === 'in_look' || !arePortsCompatible(output, input)) return false;
  return (source.type === 'source.motion' && target.type === 'editor.motion' && output.type === 'code_spec' && input.id === 'in_code')
    || (source.stage === 'assets' && input.id === 'in_asset')
    || (output.id === 'out_asset_cascade' && (input.id === 'in_asset' || input.type === 'spatial_3d'))
    || (source.stage === 'script' && target.type === 'gen.voice' && output.type === 'story' && input.id === 'in_story')
    || (output.type === 'style' && input.id === 'in_style')
    || (output.type==='audio'&&input.type==='audio')
    || ((target.type==='editor.video'||target.type==='editor.motion')&&source.type==='assembly.text'&&input.id==='in_text')
    || ((target.type==='editor.video'||target.type==='editor.motion')&&source.type==='assembly.overlay'&&input.type==='media')
    || (source.stage === 'previs' && target.stage === 'footage' && ['in_spatial', 'in_animatic'].includes(input.id))
    || (source.stage === 'shot' && target.shotId === source.id && input.id === 'in_spatial')
    || (output.type === 'media' && target.type === 'editor.video' && availableVideoSource(source))
    || (output.type === 'media' && target.stage === 'vfx' && input.type === 'media')
    || (target.stage === 'export' && (source.stage === 'assembly' || source.stage === 'motion'));
}

export function isGraphConnectionValid(project: FilmProject, connection: Pick<Edge, 'source' | 'target' | 'sourceHandle' | 'targetHandle'>) {
  if (connection.source === 'frame_asset_group_main') {
    const target = project.nodes[connection.target];
    return Boolean(target && (target.stage === 'scene' || target.stage === 'shot'));
  }
  const source = project.nodes[connection.source], target = project.nodes[connection.target];
  if (!source || !target || source.id === target.id) return false;
  const output = declaredPorts(source).outputs.find(port => port.id === connection.sourceHandle);
  const input = declaredPorts(target).inputs.find(port => port.id === connection.targetHandle);
  if (!output || !input || !allowsReference(source, target, output, input)) return false;
  const edges = project.edges ?? {};
  if (wouldCreateCycle(source.id, target.id, edges)) return false;
  return !Object.values(edges).some(edge =>
    (edge.sourceNodeId === source.id && edge.targetNodeId === target.id && edge.targetPortId === input.id)
    || (!directionKind(source) && !input.allowMultiple && edge.targetNodeId === target.id && edge.targetPortId === input.id));
}

export function graphPorts(project: FilmProject, edges: Edge[]) {
  const definitions = Object.values(project.nodes).map(node => ({ node, ...declaredPorts(node) }));
  const assigned = new Map<string, GraphPort[]>();
  const used = new Map<string, { input: Set<string>; output: Set<string> }>();
  const connected = (id: string) => {
    let ports = used.get(id);
    if (!ports) { ports = { input: new Set(), output: new Set() }; used.set(id, ports); }
    return ports;
  };
  const byId = new Map(definitions.map(value => [value.node.id, value]));
  for (const edge of edges) {
    const source = byId.get(edge.source), target = byId.get(edge.target);
    if (!source || !target) continue;
    edge.sourceHandle ??= source.outputs.find(port => port.type === 'story')?.id ?? source.outputs[0]?.id ?? 'ownership-out';
    edge.targetHandle ??= target.inputs.find(port => port.type === 'story')?.id ?? target.inputs[0]?.id ?? 'ownership-in';
    connected(edge.source).output.add(edge.sourceHandle);
    connected(edge.target).input.add(edge.targetHandle);
  }
  for (const { node, inputs, outputs } of definitions) {
    const ports: GraphPort[] = [];
    const declared = [...inputs, ...outputs];
    const { input, output } = connected(node.id);
    const growth = graphChildren[node.stage]?.length ? outputs.find(port => port.type === 'story' || node.stage === 'motion_take' && port.type === 'code_spec') : undefined;
    for (const port of declared) {
      const usedHere = (port.direction === 'input' ? input : output).has(port.id);
      const connectable = port === growth || definitions.some(({ node: other, inputs, outputs }) => {
        if (node.id === other.id) return false;
        return port.direction === 'input'
          ? outputs.some(out => allowsReference(other, node, out, port) && isGraphConnectionValid(project,
            { source: other.id, target: node.id, sourceHandle: out.id, targetHandle: port.id }))
          : inputs.some(inPort => allowsReference(node, other, port, inPort) && isGraphConnectionValid(project,
            { source: node.id, target: other.id, sourceHandle: port.id, targetHandle: inPort.id }));
      });
      if (connectable || usedHere) ports.push({ ...port, connectable, growth: port === growth });
    }
    for (const direction of ['input', 'output'] as const) {
      for (const id of direction === 'input' ? input : output) {
        if (!ports.some(port => port.id === id && port.direction === direction)) ports.push({ id, direction, name: 'Existing connection', connectable: false });
      }
    }
    assigned.set(node.id, ports);
  }
  return assigned;
}
