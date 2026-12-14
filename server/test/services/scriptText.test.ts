import { expect, it } from 'vitest';
import { scriptVisualAction } from '../../src/domain/scriptText.js';

it('handles absent or malformed visual descriptions without losing valid beats', () => {
  expect(scriptVisualAction([null, {}, { visualDescription: 'A candle.' }, { visualDescription: 42 }])).toBe('A candle.');
  expect(scriptVisualAction(undefined)).toBe('');
});

it('refuses projects saved with an older schema instead of migrating them', async () => {
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const { ProjectService } = await import('../../src/services/projectService.js');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'schema-refuse-'));
  try {
    const project = await ProjectService.initProject(root, 'Birthday', { initGit: false, basePresetId: 'naturalist_doc' });
    const file = path.join(root, '.studio', 'project.json');
    const raw = JSON.stringify({ ...project, schemaVersion: 4 });
    await fs.writeFile(file, raw);
    await expect(ProjectService.loadProject(root, { trackOpened: false })).rejects.toThrow(/Unsupported project schema version \(4\)/);
    expect(await fs.readFile(file, 'utf8')).toBe(raw);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
