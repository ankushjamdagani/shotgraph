import type { FilmProject, VersionNode } from '../types';
import { isTakeForShot } from '../../../server/src/domain/videoSources';
import { replacementVariant, variantFamily } from '../../../server/src/domain/variantFamilies';
import { apiJson, projectRevision } from './api';

const json = (method: string, body: unknown) =>
  ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** A name someone gave it, not one the app numbers its variants with. */
export function customLabel(node?: Pick<VersionNode, 'versionLabel'>) {
  const name = node?.versionLabel?.trim();
  return name && !/^(?:v\d+(?:\.\d+)*|Variant [A-Z]+)$/i.test(name) ? name : undefined;
}

/** The variants of a scene, a previs or a take that can be switched to, oldest first. */
export function variantsOf(project: FilmProject, node: VersionNode): { id: string; name: string }[] {
  const family = node.stage === 'footage'
    ? Object.values(project.nodes).filter((other) => isTakeForShot(other, node.parentId ?? '') && other.stage === 'footage' && !other.videoTakeArchived)
    : variantFamily(project.nodes, node.id).filter((other) => other.parentId === node.parentId);
  const kind = { scene: 'Scene', previs: 'Previs' }[node.stage as string] ?? 'Take';
  // A number stays with its variant when another one is deleted.
  const number = (other: VersionNode, index: number) => {
    const letters = /^Variant ([A-Z]+)$/.exec(other.variantLabel ?? '')?.[1];
    return letters ? [...letters].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) : index + 1;
  };
  return family.map((other, index) => ({
    id: other.id,
    name: customLabel(other) ?? (other.stage === 'footage' && other.title ? other.title : `${kind} ${number(other, index)}`),
  }));
}

/** Makes a copy with a branch of its own, and switches to it. */
export async function branchVariant(projectId: string, node: VersionNode, name?: string): Promise<{ node: VersionNode; project: FilmProject }> {
  // The copy and its name are one step to undo.
  const step = crypto.randomUUID();
  const made = await apiJson<{ node: VersionNode; project: FilmProject }>('/api/tree/branch',
    { step, ...json('POST', { projectId, parentNodeId: node.id, versionLabel: name ?? '', prompt: node.prompt ?? '', activate: true }) });
  if (!name || made.node.title === name) return made;
  return { node: made.node, project: await renameVariant(projectId, made.node, name, step) };
}

export async function renameVariant(projectId: string, node: VersionNode, name: string, step?: string): Promise<FilmProject> {
  // A scene is titled by its heading in the script.
  const body = node.stage === 'scene' ? { versionLabel: name }
    : customLabel(node) || ['previs', 'footage'].includes(node.stage) ? { title: name, versionLabel: name } : { title: name };
  return (await apiJson<{ project: FilmProject }>(`/api/projects/${projectId}/nodes/${node.id}`, { step, ...json('PATCH', body) })).project;
}

interface DeletionImpact { nodes: { id: string; title: string }[]; blocker?: string }

/** Says what deleting a variant takes with it and what is used instead. */
export function describeDeletion(project: FilmProject, id: string, impact: DeletionImpact, use: { active: boolean; nameOf: (id: string) => string; note?: string }) {
  if (impact.blocker) return { text: impact.blocker, blocked: true };
  const gone = impact.nodes.map((node) => project.nodes[node.id]).filter((node) => node && node.id !== id);
  const parts = ([['script', 'screenplay'], ['scene', 'scene'], ['shot', 'shot'], ['footage', 'take']] as const).flatMap(([stage, word]) => {
    const n = gone.filter((node) => node.stage === stage).length;
    return n ? [`${n} ${word}${n === 1 ? '' : 's'}`] : [];
  });
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  const next = use.active ? replacementVariant(project.nodes, id, new Set(impact.nodes.map((node) => node.id))) : undefined;
  return {
    text: [
      list && `This also deletes ${list}.`,
      use.note ?? (next && `The film will switch to “${use.nameOf(next.id)}”.`),
      'You can restore it from the project’s history.',
    ].filter(Boolean).join(' '),
  };
}

const deletion = <T>(projectId: string, nodeId: string, action: 'preview' | 'remove') =>
  apiJson<T>(`/api/projects/${projectId}/graph-deletion`, json('POST', { nodeIds: [nodeId], revision: projectRevision(projectId) ?? 0, action }));

export const previewDeletion = async (projectId: string, nodeId: string) =>
  (await deletion<{ impact: DeletionImpact }>(projectId, nodeId, 'preview')).impact;

export const deleteVariant = async (projectId: string, nodeId: string) =>
  (await deletion<{ project: FilmProject }>(projectId, nodeId, 'remove')).project;

/** The version of a scene the film plays has to stay while its script still has the scene. */
export const canDelete = (node: VersionNode, familySize: number) =>
  node.stage === 'footage' ? !node.artifacts.mediaUrl : familySize > 1;

