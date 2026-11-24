import { expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promptReferences } from '../../src/services/promptReferences.js';
it('advertises only existing managed references, including references inherited from a Shot', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'references-'));
  try {
    await fs.mkdir(path.join(root, 'assets')); await fs.writeFile(path.join(root, 'assets', 'anchor.png'), 'test-image');
    const project: any = { projectRoot: root, masterStyleAnchorAssetUrl: 'assets/missing.png', nodes: {
      shot: { boundAssetIds: ['asset'] }, asset: { artifacts: { mediaUrl: 'assets/anchor.png' } },
    } };
    expect(await promptReferences(project, { shotId: 'shot', artifacts: {} } as any)).toEqual(['assets/anchor.png']);
    project.masterStyleAnchorAssetUrl = '../secret.png';
    project.nodes.asset.artifacts.mediaUrl = 'https://example.com/unverified.png';
    expect(await promptReferences(project, { shotId: 'shot', artifacts: {} } as any)).toEqual([]);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
