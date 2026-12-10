import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { FilmProject } from '../../src/services/projectService.js';
import {
  LINEAGE_DIGEST,
  MAX_SNAPSHOT_BYTES,
  buildLineageSnapshot,
  captureLineageSafely,
  canonicalJson,
  lineageRefSchema,
  readLineageSnapshot,
  saveLineageSnapshot,
  type LineageSnapshot,
} from '../../src/observability/lineageSnapshot.js';
import { lineage, lineageChain } from '../../src/observability/traceStore.js';

const dirs: string[] = [];
async function tmp(prefix = 'lineage-snapshot-') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => fs.rm(dir, { recursive: true, force: true }))); });

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const lineageDir = (root: string) => path.join(root, '.studio', 'lineage');

function makeProject(projectRoot: string, revision: number | null = 3): FilmProject {
  const base = { versionLabel: 'v1', modelEngine: 'antigravity-cli', metadata: { createdAt: '2026-12-01T00:00:00.000Z', status: 'idle' } };
  return {
    id: 'project_1', name: 'Snapshot test', projectRoot, ...(revision === null ? {} : { revision }), aspectRatio: '16:9', assets: {}, scenes: [], edges: {}, timelines: {},
    nodes: {
      idea: { ...base, id: 'idea', stage: 'ideation', parentId: null, title: 'Idea', prompt: 'A courier in the rain', artifacts: { textContent: 'Premise text', metadata: { lastTraceId: 'f'.repeat(32) } } },
      story: { ...base, id: 'story', stage: 'story', parentId: 'idea', title: 'Story', prompt: 'Tell it tight', artifacts: { textContent: 'Story text' } },
      script: { ...base, id: 'script', stage: 'script', parentId: 'story', title: 'Script', prompt: '', artifacts: { textContent: 'INT. ALLEY - NIGHT' } },
      scene_1: { ...base, id: 'scene_1', stage: 'scene', parentId: 'script', sceneId: 'prod_1', title: 'Scene', prompt: 'Neon alley', direction: { look: 'noir' }, artifacts: {} },
      sb_1: {
        ...base, id: 'sb_1', stage: 'storyboard', parentId: 'scene_1', sceneId: 'prod_1', title: 'Board', prompt: '', artifacts: {},
        storyboardPanels: [{
          id: 'p1', beat: 'Mara enters.', notes: 'Hold on the door', dialogueCue: 'MARA: Late again.', shotSize: 'MCU', lens: '50mm', duration: 4,
          reference: '/assets/ref.png', referenceAssetId: 'asset_1', referenceVariantId: 'var_1', subjectAssetIds: ['asset_1'],
          frameError: 'old failure', linkedShotId: 'shot_9',
          frame: { id: 'fr_1', mediaUrl: '/f.png', source: 'generated', prompt: 'SELECTED FRAME PROMPT', createdAt: '2026-12-01T00:00:00.000Z' },
          frameTakes: [{ id: 'fr_0', mediaUrl: '/f0.png', source: 'generated', prompt: 'OLD TAKE PROMPT', createdAt: '2026-11-30T00:00:00.000Z' }],
        }],
      },
    },
  } as unknown as FilmProject;
}

async function saved(root: string, snapshot: LineageSnapshot) {
  const digest = await saveLineageSnapshot(root, snapshot);
  return { digest, file: path.join(lineageDir(root), `${digest}.json`) };
}

describe('lineageChain', () => {
  it('returns the target-first chain and the direction it resolved', async () => {
    const project = makeProject(await tmp());
    const result = lineageChain(project, 'sb_1')!;
    expect(result.chain.map(node => node.id)).toEqual(['sb_1', 'scene_1', 'script', 'story', 'idea']);
    expect(result.direction.direction).toBeDefined();
    expect(lineageChain(project, 'missing')).toBeUndefined();
  });

  it('lineage() still lists the same steps', async () => {
    const project = makeProject(await tmp());
    const out = await lineage(project, 'sb_1', 'p1');
    expect(out!.steps.map(step => step.nodeId)).toEqual(['sb_1', 'scene_1', 'script', 'story', 'idea']);
    expect(out!.steps[0]!.panel).toMatchObject({ id: 'p1', frameId: 'fr_1', prompt: 'SELECTED FRAME PROMPT' });
  });
});

describe('buildLineageSnapshot', () => {
  it('captures the 5-node chain with inputs and the panel authoring fields, never the frame', async () => {
    const project = makeProject(await tmp());
    const snapshot = buildLineageSnapshot(project, 'sb_1', 'p1')!;
    expect(snapshot.version).toBe(1);
    expect(snapshot.projectRevision).toBe(3);
    expect(snapshot.targetNodeId).toBe('sb_1');
    expect(snapshot.panelId).toBe('p1');
    expect(snapshot.chain).toHaveLength(5);
    expect(snapshot.chain.map(node => node.nodeId)).toEqual(['sb_1', 'scene_1', 'script', 'story', 'idea']);
    expect(snapshot.chain.find(node => node.nodeId === 'idea')).toMatchObject({ stage: 'ideation', title: 'Idea', lastTraceId: 'f'.repeat(32), inputs: { prompt: 'A courier in the rain', textContent: 'Premise text' } });
    expect(snapshot.chain.find(node => node.nodeId === 'scene_1')!.inputs).toMatchObject({ prompt: 'Neon alley', direction: { look: 'noir' } });
    expect(snapshot.panel).toMatchObject({
      beat: 'Mara enters.', notes: 'Hold on the door', dialogueCue: 'MARA: Late again.',
      reference: '/assets/ref.png', referenceAssetId: 'asset_1', referenceVariantId: 'var_1', subjectAssetIds: ['asset_1'],
    });
    const panelKeys = Object.keys(snapshot.panel!);
    for (const key of ['id', 'frame', 'frameTakes', 'frameError', 'linkedPrevisId', 'linkedShotId']) expect(panelKeys).not.toContain(key);
    const text = JSON.stringify(snapshot);
    expect(text).not.toContain('SELECTED FRAME PROMPT');
    expect(text).not.toContain('OLD TAKE PROMPT');
  });

  it('records a missing project revision as null', async () => {
    const snapshot = buildLineageSnapshot(makeProject(await tmp(), null), 'sb_1')!;
    expect(snapshot.projectRevision).toBeNull();
    expect(snapshot.panel).toBeUndefined();
  });

  it('returns undefined for an unknown node or panel', async () => {
    const project = makeProject(await tmp());
    expect(buildLineageSnapshot(project, 'nope')).toBeUndefined();
    expect(buildLineageSnapshot(project, 'sb_1', 'nope')).toBeUndefined();
  });
});

describe('canonicalJson', () => {
  it('sorts keys recursively, drops undefined, keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, 1], c: undefined, e: 'x' } })).toBe('{"a":{"d":[3,1],"e":"x"},"b":1}');
  });
});

describe('lineageRefSchema', () => {
  it('requires a 64-hex snapshot digest', () => {
    expect(lineageRefSchema.safeParse({ snapshot: 'a'.repeat(64), capturedAt: '2026-12-01T00:00:00.000Z' }).success).toBe(true);
    expect(lineageRefSchema.safeParse({ snapshot: '../x', capturedAt: 'now' }).success).toBe(false);
    expect(LINEAGE_DIGEST.test('A'.repeat(64))).toBe(false);
  });
});

describe('save / read', () => {
  it('round-trips, names the file by the sha256 of its canonical content', async () => {
    const root = await tmp();
    const snapshot = buildLineageSnapshot(makeProject(root), 'sb_1', 'p1')!;
    const { digest, file } = await saved(root, snapshot);
    expect(digest).toMatch(LINEAGE_DIGEST);
    const content = await fs.readFile(file, 'utf8');
    expect(content).toBe(canonicalJson(snapshot));
    expect(sha(content)).toBe(digest);
    expect(await readLineageSnapshot(root, digest)).toEqual(JSON.parse(content));
  });

  it('changes the digest when an upstream prompt changes', async () => {
    const root = await tmp();
    const project = makeProject(root);
    const first = await saveLineageSnapshot(root, buildLineageSnapshot(project, 'sb_1', 'p1')!);
    project.nodes.scene_1!.prompt = 'Neon alley, heavier rain';
    const second = await saveLineageSnapshot(root, buildLineageSnapshot(project, 'sb_1', 'p1')!);
    expect(second).not.toBe(first);
  });

  it('writes one file for a double save', async () => {
    const root = await tmp();
    const snapshot = buildLineageSnapshot(makeProject(root), 'sb_1', 'p1')!;
    const a = await saveLineageSnapshot(root, snapshot);
    const b = await saveLineageSnapshot(root, structuredClone(snapshot));
    expect(a).toBe(b);
    expect(await fs.readdir(lineageDir(root))).toEqual([`${a}.json`]);
  });

  it('replaces a dangling symlink at the snapshot path instead of treating it as saved', async () => {
    const root = await tmp();
    const outside = await tmp('outside-');
    const snapshot = buildLineageSnapshot(makeProject(root), 'sb_1', 'p1')!;
    const digest = sha(canonicalJson(snapshot));
    const file = path.join(lineageDir(root), `${digest}.json`);
    const target = path.join(outside, 'gone.json');
    await fs.mkdir(lineageDir(root), { recursive: true });
    await fs.symlink(target, file);
    expect(await saveLineageSnapshot(root, snapshot)).toBe(digest);
    expect((await fs.lstat(file)).isFile()).toBe(true);
    await expect(fs.access(target)).rejects.toMatchObject({ code: 'ENOENT' }); // the link's target was not created
    expect(await readLineageSnapshot(root, digest)).toEqual(snapshot);
  });

  it('refuses to save a snapshot over MAX_SNAPSHOT_BYTES, so it never becomes an unreadable ref', async () => {
    const root = await tmp();
    const project = makeProject(root);
    project.nodes.scene_1!.prompt = 'x'.repeat(MAX_SNAPSHOT_BYTES);
    await expect(saveLineageSnapshot(root, buildLineageSnapshot(project, 'sb_1', 'p1')!)).rejects.toThrow(/too large/);
    expect(await fs.readdir(lineageDir(root)).catch(() => [])).toEqual([]);
    expect(await captureLineageSafely(root, project, 'sb_1', 'p1')).toBeUndefined();
  });

  it('returns undefined for an invalid digest', async () => {
    const root = await tmp();
    await fs.mkdir(lineageDir(root), { recursive: true });
    await fs.writeFile(path.join(root, '.studio', 'secret.json'), '{}');
    for (const bad of ['../secret', 'A'.repeat(64), 'a'.repeat(63), '', `${'a'.repeat(64)}/x`]) expect(await readLineageSnapshot(root, bad)).toBeUndefined();
  });

  it('returns undefined for a snapshot file symlinked outside', async () => {
    const root = await tmp();
    const outside = await tmp('outside-');
    const snapshot = buildLineageSnapshot(makeProject(root), 'sb_1', 'p1')!;
    const content = canonicalJson(snapshot);
    const digest = sha(content);
    await fs.writeFile(path.join(outside, 'x.json'), content);
    await fs.mkdir(lineageDir(root), { recursive: true });
    await fs.symlink(path.join(outside, 'x.json'), path.join(lineageDir(root), `${digest}.json`));
    expect(await readLineageSnapshot(root, digest)).toBeUndefined();
  });

  it('returns undefined when .studio/lineage is a directory symlinked outside', async () => {
    const root = await tmp();
    const outside = await tmp('outside-');
    const snapshot = buildLineageSnapshot(makeProject(root), 'sb_1', 'p1')!;
    const content = canonicalJson(snapshot);
    const digest = sha(content);
    await fs.writeFile(path.join(outside, `${digest}.json`), content);
    await fs.mkdir(path.join(root, '.studio'), { recursive: true });
    await fs.symlink(outside, lineageDir(root));
    expect(await readLineageSnapshot(root, digest)).toBeUndefined();
    await expect(saveLineageSnapshot(root, snapshot)).rejects.toThrow();
  });

  it('returns undefined for oversized, malformed, schema-invalid and mismatched files', async () => {
    const root = await tmp();
    await fs.mkdir(lineageDir(root), { recursive: true });
    const put = async (content: string, digest = sha(content)) => { await fs.writeFile(path.join(lineageDir(root), `${digest}.json`), content); return digest; };

    const big = `{"pad":"${'x'.repeat(1024 * 1024 + 10)}"}`;
    expect(await readLineageSnapshot(root, await put(big))).toBeUndefined();
    expect(await readLineageSnapshot(root, await put('{not json'))).toBeUndefined();
    expect(await readLineageSnapshot(root, await put(canonicalJson({ version: 2, chain: [] })))).toBeUndefined();

    const snapshot = buildLineageSnapshot(makeProject(root), 'sb_1', 'p1')!;
    expect(await readLineageSnapshot(root, await put(canonicalJson(snapshot), 'b'.repeat(64)))).toBeUndefined();
    // Valid content but not canonical (whitespace) does not match its own digest name either.
    const pretty = JSON.stringify(snapshot, null, 2);
    expect(await readLineageSnapshot(root, await put(pretty))).toBeUndefined();
  });
});
