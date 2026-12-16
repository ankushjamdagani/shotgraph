import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FilmProject } from '../../src/services/projectService.js';
import { buildLineageSnapshot, saveLineageSnapshot, type LineageRef } from '../../src/observability/lineageSnapshot.js';
import { lineageQuerySchema, lineageWithGeneration } from '../../src/observability/lineageAtGeneration.js';
import { lineage } from '../../src/observability/traceStore.js';

const dirs: string[] = [];
async function tmp() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lineage-at-gen-'));
  dirs.push(dir);
  return dir;
}
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true }))); });

const T_NEW = 'a'.repeat(32);
const T_OLD = 'b'.repeat(32);
const T_FRAME = 'c'.repeat(32);

function makeProject(projectRoot: string): FilmProject {
  const base = { versionLabel: 'v1', modelEngine: 'antigravity-cli', metadata: { createdAt: '2026-12-01T00:00:00.000Z', status: 'idle' } };
  return {
    id: 'project_1', name: 'At generation', projectRoot, revision: 4, aspectRatio: '16:9', assets: {}, scenes: [], edges: {}, timelines: {},
    nodes: {
      idea: { ...base, id: 'idea', stage: 'ideation', parentId: null, title: 'Idea', prompt: 'A courier in the rain', artifacts: { textContent: 'Premise text' } },
      story: { ...base, id: 'story', stage: 'story', parentId: 'idea', title: 'Story', prompt: 'Tell it tight', artifacts: { textContent: 'Story text' } },
      script: { ...base, id: 'script', stage: 'script', parentId: 'story', title: 'Script', prompt: '', artifacts: { textContent: 'INT. ALLEY - NIGHT' } },
      scene_1: { ...base, id: 'scene_1', stage: 'scene', parentId: 'script', sceneId: 'prod_1', title: 'Scene', prompt: 'Neon alley', direction: { look: 'noir' }, artifacts: {},
        shotList: [
          { id: 'p1', action: 'Mara enters.', notes: 'Hold on the door', frame: { id: 'fr_1', mediaUrl: '/f.png', source: 'generated', traceId: T_FRAME, createdAt: '2026-12-01T00:00:00.000Z' } },
          { id: 'p2', action: 'Door slams.', notes: '' },
        ],
      },
    },
  } as unknown as FilmProject;
}

async function capture(project: FilmProject, nodeId: string, planId?: string): Promise<LineageRef> {
  const snapshot = await saveLineageSnapshot(project.projectRoot, buildLineageSnapshot(project, nodeId, planId)!);
  return { snapshot, capturedAt: '2026-12-02T00:00:00.000Z' };
}

async function setup() {
  const project = makeProject(await tmp());
  const oldStory = structuredClone(project);
  oldStory.nodes.story.artifacts.textContent = 'OLD STORY TEXT';
  const oldRef = await capture(oldStory, 'story');
  const newRef = await capture(project, 'story');
  project.nodes.story.artifacts.metadata = {
    lastTraceId: T_NEW,
    traceHistory: [
      { traceId: T_NEW, action: 'skill.skill-story-arc', at: '2026-12-02T00:00:00.000Z', kind: 'generated', lineage: newRef },
      { traceId: T_OLD, action: 'skill.skill-story-arc', at: '2026-12-01T00:00:00.000Z', kind: 'generated', lineage: oldRef },
    ],
  };
  const frameRef = await capture(project, 'scene_1', 'p1');
  project.nodes.scene_1.shotList![0]!.frame!.lineage = frameRef;
  return { project, oldRef, newRef, frameRef };
}

const query = (raw: Record<string, string>) => lineageQuerySchema.parse(raw);

describe('lineageWithGeneration (GET /api/projects/:id/lineage/:nodeId)', () => {
  it('returns the current lineage unchanged without output', async () => {
    const { project } = await setup();
    expect(await lineageWithGeneration(project, 'story', query({}))).toEqual(await lineage(project, 'story'));
    expect(await lineageWithGeneration(project, 'scene_1', query({ planId: 'p1' }))).toEqual(await lineage(project, 'scene_1', 'p1'));
    expect(await lineageWithGeneration(project, 'missing', query({}))).toBeUndefined();
  });

  it('adds the frame snapshot for a frame output', async () => {
    const { project, frameRef } = await setup();
    const result = await lineageWithGeneration(project, 'scene_1', query({ planId: 'p1', output: 'frame:fr_1' }));
    expect(result).toMatchObject(await lineage(project, 'scene_1', 'p1') as object);
    expect(result).toMatchObject({ atGeneration: { ref: frameRef, snapshot: { targetNodeId: 'scene_1', planId: 'p1', panel: { action: 'Mara enters.' } } } });
    expect(result).not.toHaveProperty('atGenerationMissing');
  });

  it('defaults a node output to the newest generation and selects a historical one by traceId', async () => {
    const { project, oldRef, newRef } = await setup();
    const newest = await lineageWithGeneration(project, 'story', query({ output: 'node:story' })) as any;
    expect(newest.atGeneration.ref).toEqual(newRef);
    expect(newest.atGeneration.snapshot.chain[0].inputs.textContent).toBe('Story text');
    const historical = await lineageWithGeneration(project, 'story', query({ output: 'node:story', traceId: T_OLD })) as any;
    expect(historical.atGeneration.ref).toEqual(oldRef);
    expect(historical.atGeneration.snapshot.chain[0].inputs.textContent).toBe('OLD STORY TEXT');
  });

  it('rejects an output that does not belong to the node or panel with 422', async () => {
    const { project } = await setup();
    await expect(lineageWithGeneration(project, 'story', query({ output: 'frame:fr_1' }))).rejects.toMatchObject({ statusCode: 422 });
    await expect(lineageWithGeneration(project, 'scene_1', query({ planId: 'p2', output: 'frame:fr_1' }))).rejects.toMatchObject({ statusCode: 422 });
    await expect(lineageWithGeneration(project, 'story', query({ output: 'node:idea' }))).rejects.toMatchObject({ statusCode: 422 });
    await expect(lineageWithGeneration(project, 'story', query({ output: 'frame:nope' }))).rejects.toMatchObject({ statusCode: 422 });
    await expect(lineageWithGeneration(project, 'story', query({ output: 'bogus:story' }))).rejects.toMatchObject({ statusCode: 400 });
  });

  it('rejects a traceId outside the node generated history with 422', async () => {
    const { project } = await setup();
    await expect(lineageWithGeneration(project, 'story', query({ output: 'node:story', traceId: 'd'.repeat(32) }))).rejects.toMatchObject({ statusCode: 422 });
    await expect(lineageWithGeneration(project, 'scene_1', query({ planId: 'p1', output: 'frame:fr_1', traceId: T_NEW }))).rejects.toMatchObject({ statusCode: 422 });
    expect(() => query({ traceId: T_NEW })).toThrow();
    expect(() => query({ output: 'node:story', traceId: 'not-a-trace' })).toThrow();
  });

  it('reports unreadable when the stored snapshot cannot be used', async () => {
    const { project, newRef, frameRef } = await setup();
    await fs.rm(path.join(project.projectRoot, '.studio', 'lineage', `${newRef.snapshot}.json`));
    expect(await lineageWithGeneration(project, 'story', query({ output: 'node:story' }))).toMatchObject({ atGeneration: null, atGenerationMissing: 'unreadable' });
    // A ref pointing at a snapshot captured for another target is not shown as this output's context.
    project.nodes.story.artifacts.metadata!.traceHistory[0].lineage = frameRef;
    expect(await lineageWithGeneration(project, 'story', query({ output: 'node:story' }))).toMatchObject({ atGeneration: null, atGenerationMissing: 'unreadable' });
    project.nodes.story.artifacts.metadata!.traceHistory[0].lineage = { snapshot: '../x', capturedAt: 'now' };
    expect(await lineageWithGeneration(project, 'story', query({ output: 'node:story' }))).toMatchObject({ atGeneration: null, atGenerationMissing: 'unreadable' });
  });

  it('reports not_recorded for a generation without a ref and for kinds that do not capture lineage', async () => {
    const { project } = await setup();
    delete project.nodes.story.artifacts.metadata!.traceHistory[0].lineage;
    expect(await lineageWithGeneration(project, 'story', query({ output: 'node:story' }))).toMatchObject({ atGeneration: null, atGenerationMissing: 'not_recorded' });
    expect(await lineageWithGeneration(project, 'idea', query({ output: 'node:idea' }))).toMatchObject({ atGeneration: null, atGenerationMissing: 'not_recorded' });
    project.nodes.script = {
      ...project.nodes.story,
      id: 'script',
      stage: 'script',
      artifacts: {
        scenes: [{ id: 'sc_1', setting: 'INT', locationId: 'loc', timeOfDay: 'DAY', slugline: 'INT. LOC - DAY', objective: '', elements: [{ id: 'el_1', kind: 'dialogue', speakerId: 'c1', speaker: 'A', line: 'Hi', channel: 'on_screen', voice: { takes: [{ id: 'vt_1', traceId: T_NEW }] } }] }],
      },
    } as any;
    expect(await lineageWithGeneration(project, 'script', query({ output: 'voiceTake:vt_1' }))).toMatchObject({ atGeneration: null, atGenerationMissing: 'not_recorded' });
  });
});
