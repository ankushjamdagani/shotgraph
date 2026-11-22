import { z } from 'zod';
import type { FilmProject, VersionNode } from './projectService.js';
import { placeDirectorNode } from './directorSequence.js';
import {
  type WorkingCut,
} from './workingCutSequence.js';
export const textSourceSchema = z.object({
  id: z.string().min(1),
  text: z.string().max(10000),
  font: z.enum(['sans-serif', 'serif', 'monospace']),
  size: z.number().min(8).max(120),
  color: z.string().regex(/^#[a-f\d]{6}$/i),
  align: z.enum(['left', 'center', 'right']),
});
export type TextSource = z.infer<typeof textSourceSchema>;
export function createAssemblyNode(
  project: FilmProject,
  cutId: string,
  id: string,
  kind: 'text' | 'sound' | 'overlay',
  title: string,
  shotId?: string,
): VersionNode {
  const owner = project.nodes[shotId ?? cutId];
  if (!owner || project.nodes[id])
    throw Object.assign(
      new Error('Invalid assembly source identity or owner.'),
      { statusCode: 400 },
    );
  return (project.nodes[id] = {
    id,
    type: `assembly.${kind}`,
    title,
    stage: kind === 'sound' ? 'voice' : 'vfx',
    parentId: owner.id,
    sceneId: owner.sceneId,
    shotId,
    position: placeDirectorNode(project, kind === 'sound' ? 'voice' : 'vfx', {
      x: (owner.position?.x ?? 0) + 400,
      y: owner.position?.y ?? 0,
    }),
    versionLabel: 'v1',
    prompt: '',
    modelEngine: 'external',
    artifacts: {},
    inputPorts: {
      in_owner: {
        id: 'in_owner',
        name: 'Used by',
        direction: 'input',
        type: 'story',
        schemaUri: 'urn:vs:assembly-source:v1',
        allowMultiple: true,
      },
    },
    metadata: { createdAt: new Date().toISOString(), status: 'ready' },
  });
}
export function applyAssemblySources(
  project: FilmProject,
  cutId: string,
  cut: WorkingCut,
  sources: TextSource[],
) {
  for (const source of sources) {
    const placement = cut.scenes
      .flatMap((s) => s.shots)
      .find((p) => p.layers?.some((l) => l.nodeId === source.id));
    const used = placement || cut.layers.some((l) => l.nodeId === source.id);
    if (!used)
      throw Object.assign(
        new Error('Text sources must be placed in this cut.'),
        { statusCode: 400 },
      );
    const existing = project.nodes[source.id];
    if (existing && existing.type !== 'assembly.text')
      throw Object.assign(
        new Error('Only native text sources can be edited here.'),
        { statusCode: 400 },
      );
    const node =
      existing ??
      createAssemblyNode(
        project,
        cutId,
        source.id,
        'text',
        source.text.slice(0, 80) || 'Text',
        placement?.shotId,
      );
    node.title = source.text.slice(0, 80) || 'Text';
    node.artifacts.textContent = source.text;
    node.artifacts.metadata = {
      ...node.artifacts.metadata,
      textStyle: {
        font: source.font,
        size: source.size,
        color: source.color,
        align: source.align,
      },
    };
  }
  project.workingCutSequence!.cuts[cutId] = cut;
  syncAssemblyUsage(project);
}
/** Rendered sources feed independent Videos; planning ownership remains separate. */
export function syncAssemblyUsage(project: FilmProject) {
  project.edges ??= {};
  for (const [id, edge] of Object.entries(project.edges))
    if (id.startsWith('assembly_usage:')) delete project.edges[id];
  for (const [cutId, cut] of Object.entries(
    project.workingCutSequence.cuts ?? {},
  )) {
    for (const placement of cut.scenes.flatMap(scene => scene.shots)) {
      const source = project.nodes[placement.videoTakeId ?? ''], video = project.nodes[cutId];
      if (!source?.artifacts.mediaUrl || !video) continue;
      source.outputPorts = { ...source.outputPorts, out_media: { id: 'out_media', name: 'Rendered output', direction: 'output', type: 'media', schemaUri: 'urn:vs:video-stream:v1', allowMultiple: true } };
      video.inputPorts = { ...video.inputPorts, in_media: { id: 'in_media', name: 'Rendered sources', direction: 'input', type: 'media', schemaUri: 'urn:vs:video-stream:v1', allowMultiple: true } };
      const id = `assembly_usage:${source.id}:${cutId}`;
      project.edges[id] = { id, sourceNodeId: source.id, sourcePortId: 'out_media', targetNodeId: cutId, targetPortId: 'in_media', type: 'primary' };
    }
    const usages = [
      ...cut.layers.map((layer) => ({ ownerId: cutId, layer })),
      ...cut.scenes.flatMap((scene) =>
        scene.shots.flatMap((shot) =>
          (shot.layers ?? []).map((layer) => ({ ownerId: shot.shotId, layer })),
        ),
      ),
    ];
    for (const { ownerId, layer } of usages) {
      const owner = project.nodes[ownerId],
        source = project.nodes[layer.nodeId];
      if (!owner || !source || !source.type?.startsWith('assembly.')) continue;
      owner.outputPorts = {
        ...owner.outputPorts,
        out_assembly: {
          id: 'out_assembly',
          name: 'Assembly content',
          direction: 'output',
          type: 'story',
          schemaUri: 'urn:vs:assembly-source:v1',
          allowMultiple: true,
        },
      };
      source.inputPorts = {
        ...source.inputPorts,
        in_owner: {
          id: 'in_owner',
          name: 'Used by',
          direction: 'input',
          type: 'story',
          schemaUri: 'urn:vs:assembly-source:v1',
          allowMultiple: true,
        },
      };
      const id = `assembly_usage:${ownerId}:${source.id}`;
      project.edges[id] = {
        id,
        sourceNodeId: ownerId,
        targetNodeId: source.id,
        sourcePortId: 'out_assembly',
        targetPortId: 'in_owner',
        type: 'asset_binding',
      };
    }
  }
}
