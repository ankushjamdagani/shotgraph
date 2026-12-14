import { describe, expect, it } from 'vitest';
import { resolveNodeAssets, type AssetProjectLike } from '../../src/domain/assets.js';
import { computeAssetSnapshots, detectAssetStaleness, syncDownstreamAssetStaleness } from '../../src/services/assetStaleness.js';

function createBaseProject(): AssetProjectLike {
  return {
    assets: {
      asset_anya: {
        id: 'asset_anya',
        schemaVersion: 1,
        name: 'Anya',
        category: 'character',
        coreDescription: 'East Asian woman in her late 20s, sharp jawline, black bob',
        modelEngine: 'antigravity-cli',
        defaultVariantId: 'var_blazer',
        variants: [
          {
            id: 'var_blazer',
            label: 'Charcoal Blazer',
            angle: 'portrait',
            promptDelta: 'tailored charcoal wool blazer',
            generation: { providerId: 'gemini' },
            media: {
              mediaUrl: 'assets/library/asset_anya/var_blazer.png',
              source: 'generated',
              contentHash: 'hash_blazer',
              createdAt: '2026-11-28T00:00:00.000Z',
            },
            createdAt: '2026-11-28T00:00:00.000Z',
          },
          {
            id: 'var_trench',
            label: 'Rainy Trench',
            angle: 'full_body',
            promptDelta: 'wet olive trench coat, neon rim light',
            generation: { providerId: 'gemini', referenceVariantId: 'var_blazer' },
            media: {
              mediaUrl: 'assets/library/asset_anya/var_trench.png',
              source: 'generated',
              contentHash: 'hash_trench',
              createdAt: '2026-11-28T00:01:00.000Z',
            },
            createdAt: '2026-11-28T00:01:00.000Z',
          },
        ],
        createdAt: '2026-11-28T00:00:00.000Z',
        updatedAt: '2026-11-28T00:01:00.000Z',
      },
      asset_marcus: {
        id: 'asset_marcus',
        schemaVersion: 1,
        name: 'Marcus',
        category: 'character',
        coreDescription: 'Marcus in leather jacket',
        modelEngine: 'antigravity-cli',
        defaultVariantId: 'var_default',
        variants: [
          {
            id: 'var_default',
            label: 'Default',
            angle: 'three_quarter',
            generation: { providerId: 'comfyui' },
            createdAt: '2026-11-28T00:00:00.000Z',
          },
        ],
        createdAt: '2026-11-28T00:00:00.000Z',
        updatedAt: '2026-11-28T00:00:00.000Z',
      },
    },
    nodes: {
      story_1: {
        id: 'story_1',
        stage: 'story',
        title: 'Story',
        parentId: null,
        assetBindings: [{ assetId: 'asset_anya' }],
      },
      script_1: {
        id: 'script_1',
        stage: 'script',
        title: 'Script',
        parentId: 'story_1',
      },
      scene_1: {
        id: 'scene_1',
        stage: 'scene',
        title: 'Scene 1',
        parentId: 'script_1',
        sceneId: 'sc_1',
        assetBindings: [{ assetId: 'asset_anya' }, { assetId: 'asset_marcus' }],
      },
      sb_1: {
        id: 'sb_1',
        stage: 'storyboard',
        title: 'Storyboard 1',
        parentId: 'scene_1',
        sceneId: 'sc_1',
      },
      shot_1: {
        id: 'shot_1',
        stage: 'shot',
        title: 'Shot 1',
        parentId: 'sb_1',
        sceneId: 'sc_1',
        assetBindings: [{ assetId: 'asset_anya', variantId: 'var_trench' }],
      },
      shot_2: {
        id: 'shot_2',
        stage: 'shot',
        title: 'Shot 2',
        parentId: 'scene_1',
        sceneId: 'sc_1',
        excludedAssetIds: ['asset_marcus'],
      },
      take_1: {
        id: 'take_1',
        stage: 'footage',
        title: 'Take 1',
        parentId: 'shot_1',
        shotId: 'shot_1',
        sceneId: 'sc_1',
      },
    },
  };
}

describe('Project Asset Library resolver & staleness', () => {
  it('cascades Story bindings into Script and Scene', () => {
    const project = createBaseProject();
    expect(resolveNodeAssets(project, 'story_1').map((e) => e.asset.id)).toEqual(['asset_anya']);
    expect(resolveNodeAssets(project, 'script_1').map((e) => e.asset.id)).toEqual(['asset_anya']);
    expect(resolveNodeAssets(project, 'scene_1').map((e) => e.asset.id)).toEqual(['asset_anya', 'asset_marcus']);

    // Story-only asset without direct scene binding still inherits into Scene
    project.nodes.scene_1.assetBindings = [{ assetId: 'asset_marcus' }];
    const inheritedInScene = resolveNodeAssets(project, 'scene_1');
    expect(inheritedInScene.map((e) => `${e.asset.id}:${e.source}`)).toEqual([
      'asset_anya:inherited',
      'asset_marcus:direct',
    ]);
  });

  it('cascades Scene bindings to Storyboard/Shot/Take, and applies Shot variant override', () => {
    const project = createBaseProject();
    const sbAssets = resolveNodeAssets(project, 'sb_1');
    expect(sbAssets.map((e) => `${e.asset.id}:${e.variant.id}`)).toEqual([
      'asset_anya:var_blazer',
      'asset_marcus:var_default',
    ]);

    const shot1Assets = resolveNodeAssets(project, 'shot_1');
    expect(shot1Assets.map((e) => `${e.asset.id}:${e.variant.id}`)).toEqual([
      'asset_anya:var_trench',
      'asset_marcus:var_default',
    ]);

    const take1Assets = resolveNodeAssets(project, 'take_1');
    expect(take1Assets.map((e) => `${e.asset.id}:${e.variant.id}`)).toEqual([
      'asset_anya:var_trench',
      'asset_marcus:var_default',
    ]);
  });

  it('respects per-shot excludedAssetIds for Scene-inherited assets', () => {
    const project = createBaseProject();
    expect(resolveNodeAssets(project, 'shot_2').map((e) => e.asset.id)).toEqual(['asset_anya']);
  });

  it('detects staleness when active variant, image, or description changes', () => {
    const project = createBaseProject();
    const resolved = resolveNodeAssets(project, 'take_1');
    project.nodes.take_1.inputAssetSnapshots = computeAssetSnapshots(resolved);
    expect(detectAssetStaleness(project.nodes.take_1, resolved).stale).toBe(false);

    project.assets!.asset_anya.variants[1].promptDelta = 'red leather trench coat';
    syncDownstreamAssetStaleness(project);
    expect(project.nodes.take_1.isStale).toBe(true);
    expect(project.nodes.take_1.staleReason).toContain('Anya');
  });
});
