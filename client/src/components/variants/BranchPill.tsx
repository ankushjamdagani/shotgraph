import type { FilmProject, VersionNode } from '../../types';
import { activeTake } from '../../../../server/src/domain/activeChoices';
import { isTakeForShot } from '../../../../server/src/domain/videoSources';
import { apiJson } from '../../services/api';
import { saveOpenEdits, switchVariant } from '../../services/switchVariant';
import { branchVariant, canDelete, deleteVariant, describeDeletion, previewDeletion, renameVariant, variantsOf } from '../../services/variants';
import { VariantPill } from './VariantPill';

/** The pill of a scene, a previs or a take. A new scene or previs starts from the one in use. */
export function BranchPill({ project, node, picked = true, of, onUpdateProject, onMakeTake, className }: {
  project: FilmProject;
  /** The one in use. */
  node: VersionNode;
  /** False for a take that shows because the film has picked none. */
  picked?: boolean;
  of: string;
  onUpdateProject: (project: FilmProject) => void;
  /** Leads to where takes are made. */
  onMakeTake?: () => void;
  className?: string;
}) {
  const take = node.stage === 'footage';
  const variants = variantsOf(project, node);
  const saved = async () => {
    if (!(await saveOpenEdits(project.id))) throw new Error('Save the current edit first.');
  };
  const change = async (work: () => Promise<FilmProject | undefined>) => {
    await saved();
    const next = await work();
    if (next) onUpdateProject(next);
  };
  const deletable = canDelete(project, node) && !(take && node.artifacts.mediaUrl);
  return (
    <VariantPill
      small
      className={className}
      kind={take ? 'take' : node.stage}
      of={of}
      variants={variants}
      currentId={picked ? node.id : undefined}
      onPick={(id) => change(() => switchVariant(project.id, id))}
      onCreate={take ? onMakeTake && (async () => onMakeTake()) : () => change(async () => (await branchVariant(project.id, node)).project)}
      onRename={(id, name) => change(() => renameVariant(project.id, project.nodes[id], name))}
      onArchive={take && node.artifacts.mediaUrl ? (id) => change(async () =>
        (await apiJson<{ project: FilmProject }>(`/api/projects/${project.id}/nodes/${id}/archive-video-take`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ archived: true }),
        })).project) : undefined}
      onPreviewDelete={deletable ? async (id) => {
        await saved();
        return describeDeletion(project, id, await previewDeletion(project.id, id), {
          active: !take,
          nameOf: (other) => variants.find((variant) => variant.id === other)?.name ?? '',
        });
      } : undefined}
      onDelete={deletable ? (id) => change(() => deleteVariant(project.id, id)) : undefined}
    />
  );
}

/** The take the film plays for a shot, or its newest one while none is picked. Nothing before there is a take. */
export function TakePill({ project, shot, ...rest }: { project: FilmProject; shot: VersionNode } & Omit<Parameters<typeof BranchPill>[0], 'node' | 'picked'>) {
  const picked = activeTake(project, shot.id);
  const node = picked ?? Object.values(project.nodes).filter((take) => take.stage === 'footage' && isTakeForShot(take, shot.id) && !take.videoTakeArchived).at(-1);
  return node ? <BranchPill project={project} node={node} picked={Boolean(picked)} {...rest} /> : null;
}
