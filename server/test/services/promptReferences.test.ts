import { expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promptReferences } from '../../src/services/promptReferences.js';

it('advertises only existing managed references, including references inherited from a Shot', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'references-'));
  try {
    await fs.mkdir(path.join(root, 'assets'));
    await fs.writeFile(path.join(root, 'assets', 'anchor.png'), 'test-image');
    const project: any = {
      projectRoot: root,
      assets: {
        asset: {
          id: 'asset',
          schemaVersion: 1,
          name: 'Hero',
          category: 'character',
          coreDescription: 'Hero',
          modelEngine: 'antigravity-cli',
          defaultVariantId: 'v1',
          variants: [
            {
              id: 'v1',
              label: 'Default',
              angle: 'portrait',
              generation: { providerId: 'comfyui' },
              media: {
                mediaUrl: 'assets/anchor.png',
                source: 'imported',
                contentHash: 'abc',
                createdAt: '2026-11-28T00:00:00.000Z',
              },
              createdAt: '2026-11-28T00:00:00.000Z',
            },
          ],
          createdAt: '2026-11-28T00:00:00.000Z',
          updatedAt: '2026-11-28T00:00:00.000Z',
        },
      },
      nodes: {
        shot: {
          id: 'shot',
          stage: 'shot',
          title: 'Shot',
          parentId: null,
          assetBindings: [{ assetId: 'asset', variantId: 'v1' }],
          artifacts: {},
        },
        take: { id: 'take', stage: 'footage', title: 'Take', parentId: 'shot', shotId: 'shot', artifacts: {} },
      },
    };
    expect(await promptReferences(project, project.nodes.take)).toEqual(['assets/anchor.png']);
    project.assets.asset.variants[0].media.mediaUrl = 'https://example.com/unverified.png';
    expect(await promptReferences(project, project.nodes.take)).toEqual([]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
