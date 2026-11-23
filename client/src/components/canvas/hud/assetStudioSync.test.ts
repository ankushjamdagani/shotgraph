import { describe, expect, it } from 'vitest';
import { getDefaultPortsForType, arePortsCompatible } from '../../../utils/graphTopology';
import { isGraphConnectionValid } from '../graph/graphPorts';
import type { FilmProject, VersionNode } from '../../../types';

describe('Asset Studio bindings', () => {
  it('exposes in_asset port on scene and out_asset_cascade port on assetGroupFrame', () => {
    const scenePorts = getDefaultPortsForType('scene');
    expect(scenePorts.inputPorts.in_asset).toBeDefined();
    expect(scenePorts.inputPorts.in_asset.type).toBe('spatial_3d');
    expect(scenePorts.inputPorts.in_asset.allowMultiple).toBe(true);

    const framePorts = getDefaultPortsForType('assetGroupFrame');
    expect(framePorts.outputPorts.out_asset_cascade).toBeDefined();
    expect(framePorts.outputPorts.out_asset_cascade.type).toBe('spatial_3d');
  });

  it('validates graph connection from frame_asset_group_main to scene and shot nodes', () => {
    const mockProject: FilmProject = {
      id: 'test_film',
      name: 'Test Film',
      projectRoot: '/tmp/test',
      targetDurationSec: 30,
      aspectRatio: '16:9',
      fps: 24,
      scenes: [{ id: 'scene_01', name: 'Scene 01', order: 1, targetDurationSec: 10 }],
      timelines: {},
      styleMarkdown: '',
      styleTokens: {},
      nodes: {
        node_scene_1: {
          id: 'node_scene_1',
          position: { x: 100, y: 100 },
          stage: 'scene',
          title: 'Scene Beat 1',
          versionLabel: 'v1.0',
          parentId: null,
          prompt: 'Scene prompt',
          modelEngine: 'antigravity-cli',
          artifacts: {},
          metadata: { createdAt: new Date().toISOString(), status: 'idle' },
        },
        node_shot_1: {
          id: 'node_shot_1',
          position: { x: 400, y: 100 },
          stage: 'shot',
          title: 'Shot 1',
          versionLabel: 'v1.0',
          parentId: 'node_scene_1',
          sceneId: 'scene_01',
          prompt: 'Shot prompt',
          modelEngine: 'antigravity-cli',
          artifacts: {},
          metadata: { createdAt: new Date().toISOString(), status: 'idle' },
        },
      },
      edges: {},
    };

    const validConnectionToScene = isGraphConnectionValid(mockProject, {
      source: 'frame_asset_group_main',
      target: 'node_scene_1',
      sourceHandle: 'out_asset_cascade',
      targetHandle: 'in_asset',
    });
    expect(validConnectionToScene).toBe(true);

    const validConnectionToShot = isGraphConnectionValid(mockProject, {
      source: 'frame_asset_group_main',
      target: 'node_shot_1',
      sourceHandle: 'out_asset_cascade',
      targetHandle: 'in_asset',
    });
    expect(validConnectionToShot).toBe(true);
  });

  it('verifies asset node out_asset port is compatible with scene and shot in_asset ports', () => {
    const assetPorts = getDefaultPortsForType('assets');
    const scenePorts = getDefaultPortsForType('scene');
    const shotPorts = getDefaultPortsForType('shot');

    expect(assetPorts.outputPorts.out_asset).toBeDefined();
    expect(arePortsCompatible(assetPorts.outputPorts.out_asset, scenePorts.inputPorts.in_asset)).toBe(true);
    expect(arePortsCompatible(assetPorts.outputPorts.out_asset, shotPorts.inputPorts.in_asset)).toBe(true);
  });

  it('validates asset node assetMetadata structure with category and variants', () => {
    const assetNode: VersionNode = {
      id: 'node_asset_anya',
      position: { x: 200, y: 200 },
      stage: 'assets',
      title: 'Anya - Lead Presenter',
      versionLabel: 'v1.0',
      parentId: null,
      prompt: 'Early 30s female tech presenter',
      modelEngine: 'antigravity-cli',
      artifacts: {
        mediaUrl: 'assets/library/anya/turnaround.png',
      },
      assetMetadata: {
        isMasterStyleAnchor: true,
        styleReferenceAssetUrl: 'assets/library/anya/turnaround.png',
        turnaroundAngle: 'three_quarter',
        category: 'character',
        variants: [
          {
            id: 'var_01',
            label: 'Default Visual',
            promptDescription: 'Formal blazer',
            isDefault: true,
            createdAt: 1000,
          },
          {
            id: 'var_02',
            label: 'Casual Tee',
            promptDescription: 'Dark casual tee with denim',
            isDefault: false,
            createdAt: 2000,
          },
        ],
        activeVariantId: 'var_01',
      },
      metadata: { createdAt: new Date().toISOString(), status: 'idle' },
    };

    expect(assetNode.assetMetadata?.category).toBe('character');
    expect(assetNode.assetMetadata?.variants?.length).toBe(2);
    expect(assetNode.assetMetadata?.activeVariantId).toBe('var_01');
    expect(assetNode.assetMetadata?.isMasterStyleAnchor).toBe(true);
  });
});
