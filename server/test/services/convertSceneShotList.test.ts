import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function run(root: string, apply = false) {
  const script = fileURLToPath(new URL('../../../scripts/convert-scene-shotlist.ts', import.meta.url));
  const result = spawnSync(process.execPath, ['--import', 'tsx', script, root, ...(apply ? ['--apply'] : [])], { encoding: 'utf8' });
  if (result.error) throw result.error;
  return result;
}
import { emptyTimeline } from '../../src/domain/timeline.js';
import { dialogueFit } from '../../src/domain/dialogueFit.js';
import { populateFilmTimeline } from '../../src/services/filmTimeline.js';
import { getDefaultPortsForType } from '../../src/services/graphEngine.js';
import { resolvePlan } from '../../src/domain/shotPlan.js';
import type { FilmProject } from '../../src/services/projectService.js';

function fixture() {
  const nodes: Record<string, any> = {};
  function add(id: string, stage: string, parentId: string | null, props: object = {}) {
    nodes[id] = { id, stage, parentId, title: id, prompt: '', sceneId: 'prod', artifacts: {},
      metadata: { createdAt: '2026-01-01', status: 'ready' }, ...getDefaultPortsForType(stage), ...props };
  }
  add('story', 'story', null);
  add('script', 'script', 'story', { artifacts: { scenes: [{ id: 's', setting: 'INT', locationId: 'loc_hall', timeOfDay: '', slugline: 'INT. HALL', objective: '', elements: [
    { kind: 'dialogue', id: 'line', speakerId: 'char_mara', speaker: 'Mara', line: 'Stay close to me.' },
  ] }] } });
  add('scene', 'scene', 'script', { artifacts: { scriptSceneId: 's', blocking: { cameraAxisNote: 'Hold' } },
    assetBindings: [{ assetId: 'actor', variantId: 'base' }], lookShift: { tone: 'cool' } });
  add('treatment', 'treatment', null, getDefaultPortsForType('treatment'));
  add('empty', 'storyboard', 'scene');
  for (const id of ['a', 'b']) {
    add(id, 'storyboard', 'scene', {
      variantFamilyId: 'a', lookShift: { mood: id }, assetBindings: [{ assetId: 'actor', variantId: id }],
      artifacts: { metadata: { aspectRatio: '4:3' } },
      storyboardPanels: [
        { id: 'p', beat: 'Turns', beatIds: ['line'], duration: 0.1, notes: 'Wide', dialogueCue: '  Wait  ',
          coverageGroupId: 'group', coverageDefault: true, linkedShotId: 'shot' + id,
          ...(id === 'a' ? { linkedPrevisId: 'pv' } : {}) },
        { id: 'alt', beat: 'Pauses', coverageGroupId: 'group', coverage: 'reaction', continuityBreaks: [
          { kind: 'look', fromPanelId: 'p', factsFingerprint: 'x', note: 'reverse', approvedAt: '2026-01-01T00:00:00Z' },
        ] },
      ],
    });
    if (id === 'a') add('pv', 'previs', id, { artifacts: { metadata: { storyboardPanelId: 'p' } } });
    add('shot' + id, 'shot', id === 'a' ? 'pv' : id, { artifacts: { metadata: { storyboardPanelId: 'p' } } });
    add('take' + id, 'footage', 'shot' + id, { shotId: 'shot' + id, artifacts: { mediaUrl: id + '.mp4' } });
  }
  add('cut', 'assembly', null, { type: 'editor.video' });
  add('audio', 'sound', null, { artifacts: { audioUrl: 'line.wav' } });
  add('picture', 'footage', null, { type: 'source.film-picture', filmTimelineSource: { ownerId: 'b', itemId: 'alt', kind: 'panel', placeholder: false },
    artifacts: { mediaUrl: 'saved.png', metadata: { image: true } } });
  const doc = emptyTimeline('video', 24);
  const slot = 'film_' + createHash('sha256').update(JSON.stringify(['script','s','panel','group'])).digest('hex').slice(0,24);
  doc.filmSources = [slot];
  doc.filmEdited = [slot];
  doc.filmAlternatives = { [slot]: 'picture' };
  doc.sequence = [slot, 'split'].map((id, i) => ({ id, frames: 24, sceneId: 'prod', sourceId: 'picture',
    sourceStartSec: 0.2 + i, volume: 0.7, angle: 'alt', panelOrigin: { ownerId: 'b', itemId: 'alt' } }));
  doc.lanes.push({ id: 'music', name: 'Music', kind: 'sound', muted: false, volume: 1 });
  doc.layers.push({ id: 'bed', nodeId: 'audio', kind: 'sound', laneId: 'music', attachmentId: 'split', startFrame: 3, frames: 12 } as never);
  const now = '2026-01-01T00:00:00.000Z';
  const assets = {
    char_mara: {
      id: 'char_mara', schemaVersion: 1 as const, name: 'Mara', category: 'character' as const,
      coreDescription: '', modelEngine: 'antigravity-cli' as const, defaultVariantId: 'v1',
      variants: [{ id: 'v1', label: 'Default', angle: 'portrait' as const, generation: { providerId: 'gemini' }, createdAt: now }],
      createdAt: now, updatedAt: now,
    },
    loc_hall: {
      id: 'loc_hall', schemaVersion: 1 as const, name: 'HALL', category: 'environment' as const,
      coreDescription: '', modelEngine: 'antigravity-cli' as const, defaultVariantId: 'v2',
      variants: [{ id: 'v2', label: 'Default', angle: 'wide_plate' as const, generation: { providerId: 'gemini' }, createdAt: now }],
      createdAt: now, updatedAt: now,
    },
  };
  return { schemaVersion: 10, id: 'film', projectRoot: '/tmp/fixture', name: 'Fixture', targetDurationSec: 10, fps: 24,
    aspectRatio: '16:9', activeScriptId: 'script', activeWorkingCutId: 'cut', nodes, assets,
    scenes: [{ id: 'prod', name: 'Hall', order: 1, targetDurationSec: 10, scriptId: 'script' }],
    timelines: { cut: doc }, variantChoices: { cut: { a: 'b' }, other: { a: 'a' } },
    edges: {
      treatment: { id: 'treatment', sourceNodeId: 'treatment', sourcePortId: 'out_treatment', targetNodeId: 'story', targetPortId: 'in_treatment', type: 'treatment' },
      direct: { id: 'direct', sourceNodeId: 'b', sourcePortId: 'out_story', targetNodeId: 'shotb', targetPortId: 'in_story' },
    } };
}

it('moves scoped choices, takes, direct shots and continuity while retaining edited slots and anchors', async () => {
  const raw = fixture();
  const expected = structuredClone(raw.timelines.cut);
  expected.sequence.forEach(c => { c.panelOrigin!.ownerId = 'scene'; });
  const root = await mkdtemp(join(tmpdir(), 'cut-convert-'));
  let project: FilmProject;
  try {
    const path = join(root, 'movie', 'project.json');
    await mkdir(join(root, 'movie'));
    await writeFile(path, JSON.stringify(raw));
    const result = run(root, true);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('boards: 3, variants: 1, plans: 4, reparented: 2');
    project = JSON.parse(await readFile(path, 'utf8'));
  } finally { await rm(root, { recursive: true, force: true }); }
  const other = project.nodes.pv.parentId!;
  expect(project.variantChoices).toEqual({ cut: { scene: 'scene' }, other: { scene: other } });
  expect(project.nodes.scene).toMatchObject({ lookShift: { tone: 'cool' }, assetBindings: [{ variantId: 'b' }],
    artifacts: { blocking: { directionNote: 'Hold' }, metadata: { aspectRatio: '4:3' } } });
  expect(project.nodes[other].assetBindings![0].variantId).toBe('a');
  expect(project.nodes.takea.sceneId).toBe(project.nodes[other].sceneId);
  expect(project.nodes.takeb.sceneId).toBe('prod');
  expect(project.edges!.treatment.targetNodeId).toBe('story');
  expect(project.edges!.direct.sourceNodeId).toBe('scene');
  expect(resolvePlan(project.nodes, 'shota')?.scene.id).toBe(other);
  expect(resolvePlan(project.nodes, 'shotb')?.plan).toMatchObject({ action: 'Turns', notes: 'Wide\nDialogue: Wait' });
  expect(project.nodes.scene.shotList![1].continuityBreaks![0].fromPlanId).toBe('p');
  expect(project.nodes.picture.filmTimelineSource?.ownerId).toBe('scene');
  expect(dialogueFit(project, 'scene')[0].planId).toBe('p');
  expect(project.timelines.cut).toEqual(expected);
  populateFilmTimeline(project);
  expect(project.timelines.cut.sequence).toEqual(expected.sequence);
  expect(project.timelines.cut.layers[0]).toEqual(expected.layers[0]);
  expect(project.timelines.cut.filmEdited).toContain(expected.sequence[0].id);
});

it('dry runs, backs up, rewrites ledger and trace IDs once and refuses invalid links', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scene-convert-'));
  try {
    const studio = join(root, 'film', '.studio');
    await mkdir(join(studio, 'runs'), { recursive: true });
    const file = join(studio, 'project.json'), ledger = join(studio, 'generations.jsonl'), trace = join(studio, 'runs', 'log.jsonl');
    const raw = JSON.stringify(fixture());
    await writeFile(file, raw);
    await writeFile(ledger, JSON.stringify({ nodeId: 'b', ref: { panelId: 'p' }, path: 'assets/storyboard/b/p.png' }));
    await writeFile(trace, JSON.stringify({ attributes: { 'studio.node.id': 'b', 'studio.panel.id': 'p' } }));
    expect(run(root).status).toBe(0);
    expect(await readFile(file, 'utf8')).toBe(raw);
    expect(run(root, true).status).toBe(0);
    expect(await readFile(file + '.pre-scene-shotlist.bak', 'utf8')).toBe(raw);
    expect(JSON.parse(await readFile(ledger, 'utf8'))).toEqual({ nodeId: 'scene', ref: { planId: 'p' }, path: 'assets/storyboard/b/p.png' });
    expect(JSON.parse(await readFile(trace, 'utf8')).attributes).toEqual({ 'studio.node.id': 'scene', 'studio.plan.id': 'p' });
    const saved = await readFile(file, 'utf8');
    expect(run(root, true).status).toBe(0);
    expect(await readFile(file, 'utf8')).toBe(saved);
    const bad = fixture();
    delete bad.nodes.shotb;
    await writeFile(file, JSON.stringify(bad));
    expect(run(root, true).status).toBe(1);
    expect(await readFile(file, 'utf8')).toBe(JSON.stringify(bad));
  } finally { await rm(root, { recursive: true, force: true }); }
});

it('gives a Shot made directly under a scene a plan of its own', async () => {
  // The script lives outside the server rootDir; load it by URL so tsc does not pull it into this program.
  const scriptUrl = new URL('../../../scripts/convert-scene-shotlist.ts', import.meta.url).href;
  const { convertSceneShotList } = await import(scriptUrl);
  const raw: any = fixture();
  raw.nodes.loose = { ...raw.nodes.shotb, id: 'loose', parentId: 'scene', title: 'Loose shot', prompt: 'She waits.',
    artifacts: {} };
  const { summary } = convertSceneShotList(raw);
  expect(summary.adoptedShots).toBe(1);
  const plan = raw.nodes.scene.shotList.find((p: any) => p.id === 'plan_loose');
  expect(plan).toMatchObject({ label: 'Loose shot', action: 'She waits.', linkedShotId: 'loose' });
  expect(raw.nodes.loose.artifacts.metadata.planId).toBe('plan_loose');
  expect(resolvePlan(raw.nodes, 'loose')?.plan.id).toBe('plan_loose');
});
