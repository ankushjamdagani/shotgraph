import { editedPlacementIds } from './filmPlacementEdits.js';
import { z } from 'zod';
import { AUDIO_SOURCE_NODE_TYPE } from '../domain/voice.js';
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
    type: kind === 'sound' ? AUDIO_SOURCE_NODE_TYPE : `assembly.${kind}`,
    title,
    stage: kind === 'sound' ? 'sound' : 'assembly',
    parentId: shotId ? owner.id : null,
    sceneId: owner.sceneId,
    shotId,
    position: placeDirectorNode(project, kind === 'sound' ? 'sound' : 'assembly', {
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
    const placement = cut.layers.find(l=>l.nodeId===source.id)?.attachmentId;
    const used = cut.layers.some(l=>l.nodeId===source.id);
    if(!used)throw Object.assign(new Error('Text sources must be placed in this timeline.'),{statusCode:400});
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
        cut.sequence.find(c=>c.id===placement)?.shotId,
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
  const before = project.timelines[cutId];
  if (before?.filmSources) {
    // Keep the original board binding even when a take replaces the picture.
    const previous = new Map(before.sequence.map(clip => [clip.id, clip]));
    for (const clip of cut.sequence) {
      const original = previous.get(clip.id);
      if (original) {
        clip.panelOrigin = original.panelOrigin;
        clip.angle = original.angle;
      } else if (clip.angle && clip.angle !== clip.panelOrigin?.itemId) {
        throw Object.assign(new Error('Unknown shot list angle.'), { statusCode: 400 });
      } else if (clip.panelOrigin && !before.sequence.some(entry =>
        entry.panelOrigin?.ownerId === clip.panelOrigin?.ownerId && entry.panelOrigin?.itemId === clip.panelOrigin?.itemId)) {
        throw Object.assign(new Error('Unknown shot list placement.'), { statusCode: 400 });
      }
    }
    const tracked = new Set(before.filmSources);
    const edited = editedPlacementIds(before, cut);
    // The other half of a split, or a copy, was placed by hand: a new take is offered there, never put in.
    const placed = cut.sequence.filter(clip => clip.shotId && !tracked.has(clip.id) &&
      (previous.has(clip.id) ? edited.has(clip.id) : before.sequence.some(entry => entry.shotId === clip.shotId)));
    cut.filmEdited = [...new Set([...before.filmEdited ?? [], ...[...edited].filter(id => tracked.has(id)), ...placed.map(clip => clip.id)])];
    cut.filmScriptId = before.filmScriptId;
    cut.takes = before.takes;
    cut.filmSources = before.filmSources;
    cut.filmAlternatives = before.filmAlternatives;
  }
  project.timelines[cutId] = cut;
}
