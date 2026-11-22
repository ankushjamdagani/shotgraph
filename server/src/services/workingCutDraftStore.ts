import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { atomicWrite, serialized } from './fileSafety.js';
import { ProjectService, type FilmProject } from './projectService.js';
import {
  createWorkingCutVariant,
  previewWorkingCutMigration,
  validateWorkingCutSequence,
  workingCutSequenceSchema,
  type WorkingCutIssue,
  type WorkingCutSequence,
} from './workingCutSequence.js';

const draftSchema = z.object({
  projectId: z.string(),
  projectRevision: z.number().int().nonnegative(),
  revision: z.number().int().nonnegative(),
  variantTitles: z.record(z.string().trim().min(1)),
  sequence: workingCutSequenceSchema,
}).strict();

type WorkingCutDraft = z.infer<typeof draftSchema>;

function draftPath(root: string) {
  return join(root, '.studio', 'working-cuts.json');
}

async function readDraft(root: string): Promise<WorkingCutDraft | undefined> {
  try {
    return draftSchema.parse(JSON.parse(await readFile(draftPath(root), 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

function conflict(message: string): never {
  throw Object.assign(new Error(message), { statusCode: 409 });
}

function assertSource(project: FilmProject, draft: WorkingCutDraft) {
  if (draft.projectId !== project.id || draft.projectRevision !== (project.revision ?? 0)) {
    conflict('The source project changed. Review the staged cuts against the latest project before continuing.');
  }
}

function assertValid(project: FilmProject, draft: WorkingCutDraft) {
  const nodes = { ...project.nodes };
  for (const [id, title] of Object.entries(draft.variantTitles)) {
    const cut = draft.sequence.cuts[id];
    if (!cut || nodes[id]) conflict('A staged Working Cut no longer has a valid identity.');
    nodes[id] = {
      id, title, type: 'director.working_cut', stage: 'assembly', parentId: cut.scriptId,
      versionLabel: 'Variant', modelEngine: 'external', prompt: '', artifacts: {},
      metadata: { createdAt: '', status: 'idle' },
    };
  }
  const issues = validateWorkingCutSequence({ ...project, nodes }, draft.sequence);
  if (issues.length) {
    throw Object.assign(new Error('The staged Working Cuts contain invalid placements.'), { statusCode: 422, issues });
  }
}

async function writeDraft(root: string, draft: WorkingCutDraft) {
  await atomicWrite(draftPath(root), JSON.stringify(draft, null, 2));
  return draft;
}

/**
 * Internal staging store for migration QA. Legacy project.json remains the
 * authoritative source until the editor and delivery paths are switched over.
 */
export async function stageWorkingCuts(root: string): Promise<
  { draft: WorkingCutDraft; issues?: never } | { draft?: never; issues: WorkingCutIssue[] }
> {
  return serialized(root, async () => {
    const project = await ProjectService.loadProject(root, { trackOpened: false });
    const existing = await readDraft(root);
    if (existing) {
      assertSource(project, existing);
      assertValid(project, existing);
      return { draft: existing };
    }
    const preview = previewWorkingCutMigration(project);
    if (!preview.sequence) return { issues: preview.issues };
    const draft = {
      projectId: project.id,
      projectRevision: project.revision ?? 0,
      revision: 0,
      variantTitles: {},
      sequence: preview.sequence,
    };
    return { draft: await writeDraft(root, draft) };
  });
}

async function updateDraft(
  root: string,
  revision: number,
  update: (draft: WorkingCutDraft) => void,
): Promise<WorkingCutDraft> {
  return serialized(root, async () => {
    const project = await ProjectService.loadProject(root, { trackOpened: false });
    const draft = await readDraft(root);
    if (!draft || draft.revision !== revision) conflict('The staged Working Cuts changed. Reload before saving.');
    assertSource(project, draft);
    update(draft);
    const validated = draftSchema.parse({ ...draft, revision: draft.revision + 1 });
    assertValid(project, validated);
    return writeDraft(root, validated);
  });
}

export function addStagedWorkingCutVariant(
  root: string,
  revision: number,
  sourceId: string,
  title: string,
  start: 'copy' | 'empty',
) {
  return updateDraft(root, revision, (draft) => {
    const source = Object.hasOwn(draft.sequence.cuts, sourceId) ? draft.sequence.cuts[sourceId] : undefined;
    if (!source) conflict('Choose an existing Working Cut to branch.');
    const id = 'node_' + nanoid(12);
    draft.sequence.cuts[id] = createWorkingCutVariant(source, start);
    draft.variantTitles[id] = title;
  });
}

export function saveStagedWorkingCut(
  root: string,
  revision: number,
  cutId: string,
  cut: WorkingCutSequence['cuts'][string],
) {
  return updateDraft(root, revision, (draft) => {
    const existing = Object.hasOwn(draft.sequence.cuts, cutId) ? draft.sequence.cuts[cutId] : undefined;
    if (!existing || existing.scriptId !== cut.scriptId) conflict('A Working Cut cannot change its owning Script.');
    draft.sequence.cuts[cutId] = cut;
  });
}
