import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { shotProject } from '../helpers/shotProject.js';

it('previews, backs up and converts mixed history once without moving media', async () => {
  const root = await mkdtemp(join(tmpdir(), 'convert-frames-'));
  try {
    const project = shotProject();
    const board = project.nodes.board_1;
    const key = project.nodes.shot_1.keyframes!.takes[0];
    const sketch = { id: 's', source: 'imported', mediaUrl: 'assets/sketch.png', createdAt: 'today' };
    const end = { ...key, id: 'e', which: 'end', mediaUrl: 'assets/end.png' };
    const panel = board.shotList![0];
    delete panel.linkedShotId;
    delete project.nodes.shot_1;
    project.nodes.previs_1.previsShots!.panel_1.approvedRehearsal!.referenceUrl = key.mediaUrl;
    Object.assign(panel, { frame: key, frameTakes: [sketch, { ...key, which: undefined }, end], endFrame: end,
      keyframeApproval: { startFrameId: 's', endFrameId: 'e', approvedAt: 'today' } });
    board.shotList!.push({ id: 'plain', notes: '', action: '' });
    const file = join(root, 'fixture', '.studio', 'project.json');
    await mkdir(join(root, 'fixture', '.studio'), { recursive: true });
    const raw = JSON.stringify(project, (key, value) => key === board.id
      ? { ...value, stage: 'storyboard', storyboardPanels: value.shotList, shotList: undefined } : value);
    await writeFile(file, raw);
    const ledger = join(root, 'fixture', '.studio', 'generations.jsonl');
    await writeFile(ledger, JSON.stringify({ id: 'row', path: key.mediaUrl, kind: 'frame', nodeId: board.id,
      ref: { panelId: panel.id, frameId: key.id }, bytes: 1, mime: 'image/png', createdAt: 'today' }));
    const run = (...flags: string[]) => execFileSync(process.execPath, ['--import', 'tsx',
      fileURLToPath(new URL('../../../scripts/convert-shot-keyframes.ts', import.meta.url)), root, ...flags], { encoding: 'utf8' });
    expect(run()).toContain('shotsCreated: 1');
    expect(await readFile(file, 'utf8')).toBe(raw);
    run('--apply');
    expect(await readFile(file + '.pre-shotflow.bak', 'utf8')).toBe(raw);
    const converted = await readFile(file, 'utf8');
    const { nodes } = JSON.parse(converted);
    const [mixed, plain] = nodes.board_1.storyboardPanels;
    expect(plain.linkedShotId).toBeUndefined();
    expect(mixed.frame).toEqual(sketch);
    expect(mixed.frameTakes).toEqual([sketch]);
    expect(mixed).not.toHaveProperty('keyframeApproval');
    expect(mixed).not.toHaveProperty('endFrame');
    expect(nodes.previs_1.previsShots!.panel_1.approvedRehearsal.referenceUrl).toBe(key.mediaUrl);
    const keys = nodes[mixed.linkedShotId].keyframes;
    expect(JSON.parse((await readFile(ledger, 'utf8')).trim().split('\n').at(-1)!)).toMatchObject({
      nodeId: mixed.linkedShotId, ref: { which: 'start', frameId: key.id },
    });
    expect(keys.takes).toMatchObject([{ id: 's', which: 'start', kind: 'keyframe' }, { id: key.id, which: 'start' }, { id: 'e', which: 'end' }]);
    expect(keys.selection).toEqual({ startFrameId: 's', endFrameId: 'e' });
    expect(keys.approval).toMatchObject(keys.selection);
    expect(keys.endFrame).toBe('wanted');
    expect(run('--apply')).toContain('panels: 0');
    expect(await readFile(file, 'utf8')).toBe(converted);
  } finally { await rm(root, { recursive: true, force: true }); }
}, 20000);
