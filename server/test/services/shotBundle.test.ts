import { cameraOf, oneCamera } from '../helpers/cameras.js';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diffShotBundles, shotBundleSchema, stableStringify, stripCoordinates } from '../../src/domain/shotBundle.js';
import { evaluateProjectReadiness } from '../../src/domain/readiness.js';
import { shotBundleGaps } from '../../src/domain/shotBundleReadiness.js';
import { emptyTimeline } from '../../src/domain/timeline.js';
import { buildAndStoreShotBundle, buildShotBundle, loadShotBundle, previousTakeBundle } from '../../src/services/shotBundleBuilder.js';
import { shotProject, refreshFixtureFrames } from '../helpers/shotProject.js';

describe('buildShotBundle', () => {
  it('builds a complete provider-neutral bundle from the approved keyframe, rehearsal and assets', () => {
    const { bundle, blockers } = buildShotBundle(shotProject(), 'shot_1');
    expect(blockers).toEqual([]);
    expect(shotBundleSchema.parse(bundle)).toEqual(bundle);
    expect(bundle!.images.startFrame).toMatchObject({ url: 'assets/storyboard/board_1/panel_1/start.png', frameId: 'frame_start', planId: 'panel_1' });
    expect(bundle!.images.endFrame).toBeUndefined();
    expect(bundle!.images.references).toEqual([{ source: 'asset', assetId: 'asset_mara', variantId: 'v1', name: 'Mara', url: 'assets/library/mara.png', role: 'character' }]);
    expect(bundle!.motion).toMatchObject({
      camera: { move: 'push_in', direction: 'in', intensity: 'subtle', locked: false },
      cutDurationSec: 2, generateDurationSec: 3, trim: { inSec: 0.5, outSec: 2.5 }, fps: 24, aspectRatio: '16:9',
    });
    expect(bundle!.motion.action.main).toBe('Mara crosses the doorway and stops at the brass key.');
    expect(bundle!.text.sections.camera).toMatch(/close-up, 85mm lens, shallow depth of field, slow push in toward the subject, look: the subject looks toward screen-left/);
    expect(bundle!.text.sections.environment).toContain('Rain-soaked alley');
    expect(bundle!.text.sections.subject).toContain('Mara: Detective in a blue jacket');
    expect(bundle!.text.negative).toContain('watermark');
    expect(bundle!.controls).toMatchObject({ variations: 1, motionStrength: 0.3 });
  });

  it('keeps travel, target and gaze separate in camera text', () => {
    const project = shotProject();
    Object.assign(project.nodes.board_1.shotList![0], { travel: 'runs right', lookTarget: 'door' });
    refreshFixtureFrames(project);
    const { bundle } = buildShotBundle(project, 'shot_1');
    expect(bundle!.text.sections.camera).toContain('travel: moves screen-right, look target: door, look: the subject looks toward screen-left');
  });

  it('puts motion in words and never coordinates or metres', () => {
    const { bundle } = buildShotBundle(shotProject(), 'shot_1');
    const text = JSON.stringify([bundle!.text, bundle!.motion.action]);
    expect(text).toMatch(/Mara moves/);
    expect(text).not.toMatch(/\(-?\d/);
    expect(text).not.toMatch(/\bmetres?\b|\b\d+(\.\d+)?\s?m\b/);
    // The metric camera report is for the crew, not the prompt.
    expect(bundle!.motion.cameraReport).toMatch(/Super 35, 85 mm at f\/2; camera \d+\.\d m high, \d+\.\d m from Mara/);
    expect(stripCoordinates('Mara moves from (0, 1, 0) to (1.5, 1, 0), 12 m away, 85mm lens')).toBe('Mara moves from to, away, 85mm lens');
  });

  it('takes no light from a camera nobody approved', () => {
    const project = shotProject();
    const shot = project.nodes.shot_1;
    delete shot.sourceRehearsal;
    const previs = project.nodes[shot.parentId!];
    const rig = (source: string) => ({ key: { source, hardness: 'soft' as const }, keyToFill: 4 });
    previs.lightRig = rig('oil lamp');
    previs.previsShots = { panel_1: { ...oneCamera({ lightRig: rig('searchlight') }) } };
    refreshFixtureFrames(project);
    const { environment } = buildShotBundle(project, 'shot_1').bundle!.text.sections;
    expect(environment).toContain('oil lamp');
    expect(environment).not.toContain('searchlight');
  });

  it('names the source node and path for each field', () => {
    const { provenance } = buildShotBundle(shotProject(), 'shot_1').bundle!;
    expect(provenance['images.startFrame']).toMatchObject({ nodeId: 'shot_1', path: 'keyframes.takes[frame_start]' });
    expect(provenance['motion.camera']).toMatchObject({ nodeId: 'board_1', path: 'shotList[panel_1].movement,look' });
    expect(provenance['images.references[0]']).toMatchObject({ stage: 'asset', path: 'assets[asset_mara].variants[v1]' });
    expect(provenance['text.sections.environment']).toMatchObject({ stage: 'scene' });
  });

  it('has a stable hash that changes with content', () => {
    const first = buildShotBundle(shotProject(), 'shot_1').bundle!;
    const second = buildShotBundle(shotProject(), 'shot_1').bundle!;
    expect(first.hash).toBe(second.hash);
    expect(first.hash).toMatch(/^[0-9a-f]{16}$/);
    expect(buildShotBundle(shotProject(), 'shot_1', { seed: 7 }).bundle!.hash).not.toBe(first.hash);
    expect(stableStringify({ b: 1, a: [2, { d: 1, c: undefined }] })).toBe('{"a":[2,{"d":1}],"b":1}');
  });

  it('adds the end frame, trim and controls when asked', () => {
    const project = shotProject();
    const keys = project.nodes.shot_1.keyframes!;
    const end = { id: 'frame_end', mediaUrl: 'assets/storyboard/board_1/panel_1/end.png', source: 'generated' as const, createdAt: '2026-01-01T00:00:00Z', kind: 'keyframe' as const, which: 'end' as const };
    keys.takes.push(end);
    refreshFixtureFrames(project);
    keys.approval = { startFrameId: 'frame_start', endFrameId: 'frame_end', approvedAt: '2026-01-01T00:00:00Z' };
    const { bundle } = buildShotBundle(project, 'shot_1', { seed: 5, variations: 2, trim: { inSec: 0.5, outSec: 1 } });
    expect(bundle!.images.endFrame?.url).toBe(end.mediaUrl);
    expect(bundle!.motion).toMatchObject({ cutDurationSec: 0.5, generateDurationSec: 3, trim: { inSec: 0.5, outSec: 1 } });
    expect(bundle!.controls).toMatchObject({ seed: 5, variations: 2 });
  });

  it('keeps environment assets out of the subject and joins sentences cleanly', () => {
    const project = shotProject();
    const shot = project.nodes.shot_1 as unknown as { sourceRehearsal: { context: { scene: { environment: Record<string, string> } } } };
    project.nodes.board_1.assetBindings!.push({ assetId: 'asset_alley' });
    shot.sourceRehearsal.context.scene.environment.location = 'Rain-soaked alley.';
    (project.assets as Record<string, unknown>).asset_alley = { ...(project.assets as Record<string, Record<string, unknown>>).asset_mara, id: 'asset_alley', name: 'Alley', category: 'environment' };
    refreshFixtureFrames(project);
    const { sections } = buildShotBundle(project, 'shot_1').bundle!.text;
    expect(sections.subject).toContain('Mara');
    expect(sections.subject).not.toContain('Alley');
    expect(sections.environment).toBe('Rain-soaked alley. Night. Practical lights in the set: Sodium lamps');
  });

  it('keeps simultaneous beat sentences as prose and states screen direction once, without carried props', () => {
    const project = shotProject();
    const shot = project.nodes.shot_1 as unknown as { sourceRehearsal: { blocking: { objects: unknown[] }; context: { panel: { action: string } } } };
    shot.sourceRehearsal.context.panel.action = 'Mara climbs the stair. A half-turn below, Theo follows her.';
    shot.sourceRehearsal.blocking.objects.push({ name: 'Key', kind: 'prop', shape: 'box', color: '#ccaa00', size: [0.1, 0.1, 0.1], position: [0.2, 1.2, 0], endPosition: [3.2, 1.2, 0] });
    const { action } = buildShotBundle(project, 'shot_1').bundle!.text.sections;
    expect(action).toMatch(/^Mara climbs the stair\. A half-turn below, Theo follows her\. Screen direction: Mara moves [a-z -]+\.$/);
    expect(action).not.toMatch(/\bthen\b|Key moves/i);
  });

  it('does not repeat the render style the look already names, and warns when no subject asset is linked', () => {
    const project = shotProject();
    (project.styleTokens as { imageTreatment: { renderStyle: string } }).imageTreatment.renderStyle = 'stop_motion';
    project.nodes.board_1.assetBindings = [];
    project.nodes.treatment_1 = {
      id: 'treatment_1', stage: 'treatment', type: 'treatment', parentId: null, title: 'Treatment', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {}, treatment: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.nodes.story_1 = {
      id: 'story_1', stage: 'story', parentId: null, title: 'Story', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.edges = {
      ...project.edges,
      edge_tr_1: { id: 'edge_tr_1', sourceNodeId: 'treatment_1', sourcePortId: 'out_treatment', targetNodeId: 'story_1', targetPortId: 'in_treatment', type: 'treatment' },
    };
    project.nodes.board_1.parentId = 'story_1';
    project.nodes.board_1.lookShift = { lookWords: 'Stop-Motion' };
    refreshFixtureFrames(project);
    const built = buildShotBundle(project, 'shot_1');
    expect(built.warnings.join(' ')).toMatch(/No character or object assets/);
    expect(built.bundle!.text.sections.style).toBe('Look: Stop-Motion');
    project.nodes.board_1.lookShift = {};
    project.nodes.treatment_1.treatment = { lookWords: 'Storybook realism', grain: 'heavy', haze: 'light_beams', palette: ['#C8102E'] };
    refreshFixtureFrames(project);
    expect(buildShotBundle(project, 'shot_1').bundle!.text.sections.style).toContain('heavy film grain');
  });

  it('never promises shallow depth of field on an ultra-wide lens', () => {
    const project = shotProject();
    const board = project.nodes.board_1 as unknown as { artifacts: { shotList?: Array<{ lens?: string; shotSize?: string }> }; shotList?: Array<{ lens?: string; shotSize?: string }> };
    const panel = (board.shotList ?? board.artifacts.shotList)![0];
    panel.lens = '10mm';
    panel.shotSize = 'EWS';
    const shot = project.nodes.shot_1 as unknown as { sourceRehearsal: { camera: { aperture: string; lensFocalLength: string } } };
    shot.sourceRehearsal.camera.aperture = 'f/1.8';
    shot.sourceRehearsal.camera.lensFocalLength = '10mm';
    refreshFixtureFrames(project);
    const { camera } = buildShotBundle(project, 'shot_1').bundle!.text.sections;
    expect(camera).toContain('10mm');
    expect(camera).toContain('deep focus');
    expect(camera).not.toContain('shallow');
  });

  it('is blocked without an approved keyframe, and says why', () => {
    const build = buildShotBundle(shotProject({ approvedKeyframe: false }), 'shot_1');
    expect(build.bundle).toBeUndefined();
    expect(build.blockers[0]).toMatch(/no approved keyframe/);
    expect(buildShotBundle(shotProject(), 'nope').blockers).toEqual(['Shot not found.']);
  });

  it('warns when the keyframe was drawn over an older rehearsal', () => {
    const project = shotProject();
    cameraOf(project.nodes.previs_1.previsShots!.panel_1).approvedRehearsal!.id = 'rehearsal_2';
    expect(buildShotBundle(project, 'shot_1').warnings.join(' ')).toMatch(/older rehearsal/);
  });
});

describe('bundle readiness', () => {
  it('reports a missing keyframe, a character without a reference and an unreachable duration', () => {
    const codes = (fixture: ReturnType<typeof shotProject>) => shotBundleGaps(fixture, fixture.nodes.shot_1!).map(gap => gap.code);
    expect(codes(shotProject())).toEqual([]);
    expect(codes(shotProject({ approvedKeyframe: false }))).toEqual(['no_keyframe']);
    expect(codes(shotProject({ withReference: false }))).toEqual(['character_without_reference']);
    const long = shotProject();
    long.nodes.shot_1.sourceRehearsal!.durationSec = 45;
    expect(codes(long)).toEqual(['duration_out_of_range']);
    const orphan = shotProject();
    orphan.nodes.shot_1.parentId = null;
    expect(codes(orphan)).toEqual(['no_panel']);
  });

  it('surfaces the gaps as warnings for placed shots without a real take', () => {
    const placed = (fixture = shotProject()) => {
      const cut = emptyTimeline(24, 320, 240);
      cut.sequence.push({ id: 'clip', shotId: 'shot_1', sourceId: 'shot_1', frames: 48, sourceStartSec: 0, volume: 1 });
      return { ...fixture, activeWorkingCutId: 'cut', timelines: { cut } };
    };
    const items = (fixture: ReturnType<typeof placed>) => evaluateProjectReadiness(fixture).items.filter(item => item.category === 'bundle');
    expect(items(placed())).toEqual([]);
    const missing = items(placed(shotProject({ approvedKeyframe: false })));
    expect(missing).toMatchObject([{ id: 'bundle:no_keyframe:shot_1', severity: 'warning', nodeId: 'shot_1' }]);
    // A shot that already has a real take needs no bundle.
    const withTake = placed(shotProject({ approvedKeyframe: false }));
    withTake.nodes.take = { id: 'take', stage: 'footage', parentId: 'shot_1', shotId: 'shot_1', title: 't', prompt: '', modelEngine: 'external', versionLabel: 'v', artifacts: { mediaUrl: 'a.mp4' }, metadata: { status: 'ready', createdAt: '' } };
    expect(items(withTake)).toEqual([]);
  });
});

describe('bundle storage and diff', () => {
  let root: string;
  beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'bundle-')); });
  afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

  it('stores the bundle by hash and reads it back', async () => {
    const fixture = { ...shotProject(), projectRoot: root };
    const built = await buildAndStoreShotBundle(fixture, 'shot_1');
    expect(built.path).toBe(`.studio/bundles/shot_1/${built.bundle!.hash}.json`);
    await expect(fs.stat(path.join(root, built.path!))).resolves.toBeTruthy();
    expect(await loadShotBundle(fixture, 'shot_1', built.bundle!.hash)).toEqual(built.bundle);
    expect(await loadShotBundle(fixture, 'shot_1', 'ffffffffffffffff')).toBeUndefined();
    const again = await buildAndStoreShotBundle(fixture, 'shot_1');
    expect(again.path).toBe(built.path);
  });

  it('diffs against the bundle recorded on the previous take', async () => {
    const fixture = { ...shotProject(), projectRoot: root };
    const first = await buildAndStoreShotBundle(fixture, 'shot_1', { seed: 1 });
    fixture.nodes.take_a = { id: 'take_a', stage: 'footage', parentId: 'shot_1', shotId: 'shot_1', title: 'Take', prompt: '', modelEngine: 'external', versionLabel: 'v', artifacts: { mediaUrl: 'a.mp4', metadata: { bundleHash: first.bundle!.hash } }, metadata: { status: 'ready', createdAt: '2026-02-01T00:00:00Z' } };
    const second = await buildAndStoreShotBundle(fixture, 'shot_1', { seed: 2 });
    const previous = await previousTakeBundle(fixture, 'shot_1', second.bundle!.hash);
    expect(previous?.takeId).toBe('take_a');
    expect(diffShotBundles(previous!.bundle, second.bundle!)).toEqual([{ path: 'controls.seed', before: 1, after: 2 }]);
    expect(await previousTakeBundle(fixture, 'shot_1', first.bundle!.hash)).toBeUndefined();
  });
});

it('blocks video when the approved start has become stale', () => {
  const project = shotProject();
  project.nodes.board_1.shotList![0].action += ' Changed';
  expect(shotBundleGaps(project, project.nodes.shot_1).map(gap => gap.code)).toEqual(['keyframe_not_current']);
  expect(buildShotBundle(project, 'shot_1')).toMatchObject({ blockers: ['Doorway needs current keyframe approval.'] });
});

it('appends extraDirection after plan action in bundle text and provenance, and adds nothing when unset', () => {
  const withRehearsal = shotProject();
  const baseAction = buildShotBundle(withRehearsal, 'shot_1').bundle!.text.sections.action;
  expect(buildShotBundle(withRehearsal, 'shot_1').bundle!.provenance['text.sections.action']?.note).toBeUndefined();

  withRehearsal.nodes.shot_1.extraDirection = 'Slowly, glancing at the window';
  const withExtra = buildShotBundle(withRehearsal, 'shot_1').bundle!;
  expect(withExtra.text.sections.action).toContain('Mara crosses the doorway and stops at the brass key.');
  expect(withExtra.text.sections.action.indexOf('Mara crosses the doorway and stops at the brass key.')).toBeLessThan(
    withExtra.text.sections.action.indexOf('Slowly, glancing at the window'),
  );
  expect(withExtra.text.sections.action).not.toBe(baseAction);
  expect(withExtra.provenance['text.sections.action']?.note).toBeTruthy();

  const withoutRehearsal = shotProject();
  delete withoutRehearsal.nodes.shot_1.sourceRehearsal;
  withoutRehearsal.nodes.shot_1.keyframes!.takes[0].source = 'imported';
  withoutRehearsal.nodes.shot_1.keyframes!.approval = {
    startFrameId: 'frame_start',
    approvedAt: '2026-01-01T00:00:00Z',
    keptFor: JSON.stringify([
      'board_1',
      'panel_1',
      expect.any(String),
    ]),
  };
  withoutRehearsal.nodes.shot_1.extraDirection = 'Hold on her eyes';
  withoutRehearsal.nodes.board_1.shotList![0].action = 'Mara pauses at the threshold.';
  const noRehBuild = buildShotBundle({
    ...withoutRehearsal,
    nodes: {
      ...withoutRehearsal.nodes,
      shot_1: {
        ...withoutRehearsal.nodes.shot_1,
        keyframes: {
          ...withoutRehearsal.nodes.shot_1.keyframes!,
          approval: {
            startFrameId: 'frame_start',
            approvedAt: '2026-01-01T00:00:00Z',
            planSignature: undefined,
          },
        },
      },
    },
  }, 'shot_1');
  expect(noRehBuild.blockers).toBeDefined();
});

it('includes motion.reference and provenance when rehearsal has clips, and warns when missing', () => {
  const withoutClips = shotProject();
  const missingBuild = buildShotBundle(withoutClips, 'shot_1');
  expect(missingBuild.bundle!.motion.reference).toBeUndefined();
  expect(missingBuild.warnings).toContain(
    'This shot has no move clip yet. Capture it in Previs so a video model can follow the move.',
  );

  const withClips = shotProject();
  withClips.nodes.shot_1.sourceRehearsal!.clips = {
    standInsUrl: 'assets/previs/panel_1/standins.mp4',
    cleanUrl: 'assets/previs/panel_1/clean.mp4',
    fps: 24,
    durationSec: 2,
    capturedAt: '2026-01-01T00:00:00Z',
  };
  const clipBuild = buildShotBundle(withClips, 'shot_1');
  expect(clipBuild.warnings).not.toContain(
    'This shot has no move clip yet. Capture it in Previs so a video model can follow the move.',
  );
  expect(clipBuild.bundle!.motion.reference).toEqual({
    standInsUrl: 'assets/previs/panel_1/standins.mp4',
    cleanUrl: 'assets/previs/panel_1/clean.mp4',
    rehearsalId: withClips.nodes.shot_1.sourceRehearsal!.id,
    durationSec: 2,
    fps: 24,
  });
  expect(clipBuild.bundle!.provenance['motion.reference']).toMatchObject({
    nodeId: 'shot_1',
    stage: 'shot',
    path: 'sourceRehearsal.clips',
  });
  expect(clipBuild.bundle!.hash).not.toBe(missingBuild.bundle!.hash);

  const changedClips = shotProject();
  changedClips.nodes.shot_1.sourceRehearsal!.clips = {
    standInsUrl: 'assets/previs/panel_1/standins-v2.mp4',
    cleanUrl: 'assets/previs/panel_1/clean-v2.mp4',
    fps: 24,
    durationSec: 2,
    capturedAt: '2026-01-01T00:00:00Z',
  };
  expect(buildShotBundle(changedClips, 'shot_1').bundle!.hash).not.toBe(clipBuild.bundle!.hash);
});
