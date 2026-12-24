import type { FilmProject } from '../../types';
import { apiJson, projectRevision } from '../../services/api';
import { switchVariant } from '../../services/switchVariant';
import { VariantPill } from '../variants/VariantPill';

/** The cuts of the active Script. A new one is assembled afresh from the shot lists; a duplicate keeps the edit. */
export function CutVersionMenu({ project, cutId, flush, onUpdateProject }: {
  project: FilmProject;
  cutId: string;
  /** Saves pending timeline edits; resolves false when they could not be saved. */
  flush: () => Promise<boolean>;
  onUpdateProject: (project: FilmProject) => void;
}) {
  const scriptId = project.timelines[cutId]?.filmScriptId;
  const cuts = Object.keys(project.timelines).filter((id) => project.timelines[id].filmScriptId === scriptId)
    .map((id) => ({ id, name: project.nodes[id]?.title ?? 'Cut' }));
  const names = new Set(cuts.map((cut) => cut.name.toLowerCase()));
  const free = (name: (n: number) => string, from: number) => {
    let n = from;
    while (names.has(name(n).toLowerCase())) n += 1;
    return name(n);
  };
  const base = `/api/projects/${project.id}/timelines`;
  const change = async (work: (revision: number) => Promise<FilmProject | undefined>) => {
    if (!(await flush())) return;
    const next = await work(projectRevision(project.id) || project.revision || 0);
    if (next) onUpdateProject(next);
  };
  const send = async (method: string, url: string, body?: object) => (await apiJson<{ project: FilmProject }>(url, {
    method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined,
  })).project;
  const at = cuts.findIndex((cut) => cut.id === cutId);
  const next = cuts[at + 1] ?? cuts[at - 1];
  const current = cuts[at]?.name ?? 'Cut';

  return (
    <VariantPill
      kind="cut"
      variants={cuts}
      currentId={cutId}
      onPick={(id) => change(() => switchVariant(project.id, id))}
      onCreate={() => change((revision) => send('POST', base, { revision, title: free((n) => `Cut ${n}`, cuts.length + 1), start: 'assembly' }))}
      onDuplicate={() => change((revision) => send('POST', base, {
        revision, title: free((n) => `${current.slice(0, 70)} copy${n > 1 ? ` ${n}` : ''}`, 1), start: 'copy',
      }))}
      onRename={(id, title) => change((revision) => send('PATCH', `${base}/${id}`, { revision, title: title.slice(0, 80) }))}
      onPreviewDelete={next && (async () => ({
        text: `Its edits are removed. The film will switch to “${next.name}”. Takes and shots stay. You can restore it from the project’s history.`,
      }))}
      onDelete={next && ((id) => change((revision) => send('DELETE', `${base}/${id}?revision=${revision}`)))}
    />
  );
}
