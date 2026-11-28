import { describe, it, expect } from 'vitest';
import { getDefaultPortsForType } from '../../../utils/graphTopology';
import { resolveClientNodeAssets } from '../../../utils/resolveClientAssets';
import type { FilmProject, VersionNode } from '../../../types';

describe('Project Asset Library & DAG separation', () => {
  it('keeps DAG production nodes free of asset ports', () => {
    for (const stage of ['story', 'script', 'scene', 'shot', 'previs.threejs', 'vfx']) {
      expect(getDefaultPortsForType(stage).inputPorts.in_asset).toBeUndefined();
    }
  });

  it('resolves Scene bindings, Shot variant overrides, and muted exclusions on the client', () => {
    const project: FilmProject = {
      id: 'proj_test',
      name: 'Test Project',
      projectRoot: '/tmp/test',
      targetDurationSec: 30,
      aspectRatio: '16:9',
      fps: 24,
      scenes: [],
      timelines: {},
      styleMarkdown: '',
      styleTokens: {},
      assets: {
        asset_anya: {
          id: 'asset_anya',
          schemaVersion: 1,
          name: 'Anya',
          category: 'character',
          coreDescription: 'Heroine',
          modelEngine: 'antigravity-cli',
          defaultVariantId: 'v1',
          variants: [
            { id: 'v1', label: 'Blazer', angle: 'portrait', generation: { providerId: 'gemini' }, createdAt: '' },
            { id: 'v2', label: 'Trench', angle: 'full_body', generation: { providerId: 'gemini' }, createdAt: '' },
          ],
          createdAt: '',
          updatedAt: '',
        },
        asset_prop: {
          id: 'asset_prop',
          schemaVersion: 1,
          name: 'Briefcase',
          category: 'prop',
          coreDescription: 'Silver case',
          modelEngine: 'antigravity-cli',
          defaultVariantId: 'vp1',
          variants: [{ id: 'vp1', label: 'Default', angle: 'macro_detail', generation: { providerId: 'gemini' }, createdAt: '' }],
          createdAt: '',
          updatedAt: '',
        },
      },
      nodes: {
        scene_1: {
          id: 'scene_1',
          parentId: null,
          stage: 'scene',
          title: 'Scene 1',
          versionLabel: 'v1',
          prompt: '',
          modelEngine: 'antigravity-cli',
          assetBindings: [{ assetId: 'asset_anya' }, { assetId: 'asset_prop' }],
          artifacts: {},
          metadata: { createdAt: '', status: 'idle' },
        },
        shot_1: {
          id: 'shot_1',
          parentId: 'scene_1',
          stage: 'shot',
          title: 'Shot 1',
          versionLabel: 'v1',
          prompt: '',
          modelEngine: 'antigravity-cli',
          assetBindings: [{ assetId: 'asset_anya', variantId: 'v2' }],
          excludedAssetIds: ['asset_prop'],
          artifacts: {},
          metadata: { createdAt: '', status: 'idle' },
        },
      } as unknown as Record<string, VersionNode>,
      edges: {},
    };

    const resolved = resolveClientNodeAssets(project, 'shot_1', { includeExcluded: true });
    expect(resolved.active.map((e) => `${e.asset.id}:${e.variant.id}`)).toEqual(['asset_anya:v2']);
    expect(resolved.muted.map((e) => e.asset.id)).toEqual(['asset_prop']);
  });
});
