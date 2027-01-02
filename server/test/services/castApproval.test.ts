import { beforeEach, describe, expect, it } from 'vitest';
import { buildProjectAsset, resolveNodeAssets } from '../../src/domain/assets.js';
import { castChanged, planSignature, shotCastSignature, shotFingerprint } from '../../src/domain/shotBundleReadiness.js';
import { rehearsalChange } from '../../src/domain/shotRehearsal.js';
import { shotPlanSignature } from '../../src/domain/storyboard.js';
import { computeAssetSnapshots, syncDownstreamAssetStaleness } from '../../src/services/assetStaleness.js';
import { shotApprovalState } from '../../src/services/frameFreshness.js';
import type { FilmProject, VersionNode } from '../../src/services/projectService.js';
import { resolveGenerationAssets } from '../../src/services/rehearsalContext.js';
import { shotProject } from '../helpers/shotProject.js';

let project: FilmProject;
const shot = () => project.nodes.shot_1;
const board = () => project.nodes.board_1;
const mara = () => project.assets!.asset_mara;
const state = () => shotApprovalState(project, shot());
const approve = () => { shot().keyframes!.approval!.castSignature = shotCastSignature(project, shot()); };
const keep = () => { shot().keyframes!.approval!.keptFor = shotFingerprint(project, shot().id); approve(); };

beforeEach(() => {
  project = shotProject();
  project.assets!.tom = buildProjectAsset({ id: 'tom', name: 'Tom' });
  mara().variants.push({ ...structuredClone(mara().variants[0]), id: 'v2', label: 'Wet', media: { ...mara().variants[0].media!, contentHash: 'wet', mediaUrl: 'assets/wet.png' } });
  approve();
  expect(state().status).toBe('approved');
});

const changes: Array<[string, () => void]> = [
  ['another look in the scene', () => { board().assetBindings = [{ assetId: 'asset_mara', variantId: 'v2' }]; }],
  ['a new speaker', () => {
    project.nodes.script = { ...structuredClone(board()), id: 'script', stage: 'script', parentId: null, assetBindings: [], shotList: undefined,
      artifacts: { scenes: [{ id: 'sc', slugline: '', objective: '', elements: [{ id: 'l', kind: 'dialogue', speaker: 'Tom', speakerId: 'tom', line: 'Hi.' }] }] } } as unknown as VersionNode;
    board().parentId = 'script';
    board().artifacts.scriptSceneId = 'sc';
  }],
  ['someone left out', () => { board().excludedAssetIds = ['asset_mara']; }],
  ['another default look', () => { mara().defaultVariantId = 'v2'; }],
  ['someone bound on the Shot', () => { shot().assetBindings = [{ assetId: 'tom' }]; }],
  ['a new picture in the same look', () => { mara().variants[0].media!.contentHash = 'new'; }],
];

describe.each(['with', 'without'])('an approved shot %s a rehearsal', (rehearsed) => {
  beforeEach(() => {
    if (rehearsed === 'with') return;
    // Imported artwork, so the frame itself does not depend on a rehearsal.
    delete shot().sourceRehearsal;
    Object.assign(shot().keyframes!.takes[0], { source: 'imported' });
    shot().keyframes!.approval!.planSignature = planSignature(project, board(), board().shotList![0]);
    expect(state().status).toBe('approved');
  });

  it.each(changes)('asks again after %s, and generates with the new cast', (_name, change) => {
    change();
    expect(state()).toMatchObject({ status: 'reconfirm', reasons: ['The cast or a look changed.'] });
    const live = resolveNodeAssets(project, 'shot_1').map(({ asset, variant }) => [asset.id, variant.id, variant.media?.mediaUrl]);
    expect(resolveGenerationAssets(project, shot()).map((asset) => [asset.id, asset.variantId, asset.mediaUrl])).toEqual(live);
    keep();
    expect(state().status).toBe('approved');
    syncDownstreamAssetStaleness(project);
    expect(shot().isStale).toBeFalsy();
  });

  it.each(changes)('asks again after %s even when the approval was kept on purpose', (_name, change) => {
    keep();
    change();
    expect(castChanged(project, shot())).toBe(true);
    expect(state().status).toBe('reconfirm');
  });
});

it('does not ask for the camera again when only the cast changed', () => {
  const previs = project.nodes.previs_1;
  const before = rehearsalChange(project, previs, 'panel_1');
  shot().assetBindings = [{ assetId: 'tom' }];
  board().excludedAssetIds = ['asset_mara'];
  expect(rehearsalChange(project, previs, 'panel_1')).toBe(before);
});

it('signs a plan with its lead, and tells everyone from nobody', () => {
  const sign = (subjectAssetIds?: string[]) => shotPlanSignature({ action: '', notes: '', shotType: 'MS', seenFrom: 'shoulder', subjectAssetIds });
  expect(sign(['a', 'b'])).not.toBe(sign(['b', 'a']));
  expect(sign(undefined)).not.toBe(sign([]));
});

describe('takes', () => {
  const take = (extra: Partial<VersionNode>): VersionNode => ({
    ...structuredClone(shot()), id: 'take', stage: 'footage', keyframes: undefined, sourceRehearsal: undefined, assetBindings: undefined, ...extra,
  }) as VersionNode;

  it('made with nobody go stale when someone is added', () => {
    board().assetBindings = [];
    project.nodes.take = take({ parentId: 'shot_1', shotId: 'shot_1', inputAssetSnapshots: [] });
    syncDownstreamAssetStaleness(project);
    expect(project.nodes.take.isStale).toBeFalsy();
    board().assetBindings = [{ assetId: 'tom' }];
    syncDownstreamAssetStaleness(project);
    expect(project.nodes.take.isStale).toBe(true);
  });

  it('made from a Scene compare with that Scene', () => {
    project.nodes.take = take({ parentId: 'board_1', shotId: undefined, inputAssetSnapshots: computeAssetSnapshots(resolveNodeAssets(project, 'board_1')) });
    syncDownstreamAssetStaleness(project);
    expect(project.nodes.take.isStale).toBeFalsy();
    mara().coreDescription = 'Now in red';
    syncDownstreamAssetStaleness(project);
    expect(project.nodes.take.isStale).toBe(true);
  });

  it('keep the reason they already had', () => {
    project.nodes.take = take({ parentId: 'shot_1', shotId: 'shot_1', inputAssetSnapshots: [], isStale: true, staleReason: 'The shot moved to another place.' });
    syncDownstreamAssetStaleness(project);
    expect(project.nodes.take.staleReason).toBe('The shot moved to another place.');
  });
});
