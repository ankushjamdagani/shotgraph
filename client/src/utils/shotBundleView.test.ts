import { describe, expect, it } from 'vitest';
import { diffShotBundles, type ShotBundle } from '../../../server/src/domain/shotBundle';
import { bundleFieldRows, bundleUrl, diffRows, formatDiffValue, noteLines, schematicUrl, sourceFor } from './shotBundleView';

const bundle: ShotBundle = {
  version: 1, shotId: 's1', hash: 'h1',
  images: { startFrame: { url: 'assets/a.png' }, references: [] },
  motion: {
    action: { main: 'Mara opens the door', then: ['she steps in'] },
    camera: { move: 'push_in', direction: 'in', intensity: 'subtle', locked: false },
    cutDurationSec: 1.5, generateDurationSec: 3, trim: { inSec: 0.5, outSec: 2 },
    handles: { requested: { headSec: 0.5, tailSec: 0.5 }, effective: { headSec: 0.5, tailSec: 0.5 } },
    actionMarks: [{ id: 'm1', label: 'Door opens', atSec: 0.8, atGeneratedSec: 1.3 }],
    fps: 24, aspectRatio: '16:9',
  },
  text: { sections: { subject: 'Mara', action: 'opens the door', camera: 'slow push in', environment: 'hallway', style: 'noir' }, negative: '' },
  controls: { variations: 1 },
  provenance: { 'motion.camera': { nodeId: 'board', stage: 'storyboard', path: 'panels[0].movement' }, text: { nodeId: 'shot', path: 'prompt' } },
};

describe('schematicUrl', () => {
  it('builds the route with optional ratio and cache key', () => {
    expect(schematicUrl('p 1', 'n1', 'pn1')).toBe('/api/projects/p%201/nodes/n1/storyboard-panels/pn1/schematic.svg');
    expect(schematicUrl('p', 'n', 'x', '9:16', 'k')).toBe('/api/projects/p/nodes/n/storyboard-panels/x/schematic.svg?aspectRatio=9%3A16&v=k');
  });
});

describe('bundleUrl', () => {
  it('skips unset options', () => {
    expect(bundleUrl('p', 's')).toBe('/api/projects/p/shots/s/bundle');
    expect(bundleUrl('p', 's', { seed: 4, workflowId: 'w' })).toBe('/api/projects/p/shots/s/bundle?seed=4&workflowId=w');
  });
});

describe('bundleFieldRows', () => {
  const rows = bundleFieldRows(bundle);
  it('renders structured fields with duration, trim and camera', () => {
    expect(rows.find(r => r.path === 'motion.action')?.value).toBe('Mara opens the door → she steps in');
    expect(rows.find(r => r.path === 'motion.camera')?.value).toBe('push in · in · subtle');
    expect(rows.find(r => r.path === 'motion.duration')?.value).toBe('cut 1.5s · generate 3s · trim 0.5s to 2s');
    expect(rows.find(r => r.path === 'motion.handles')?.value).toBe('head 0.5s (req 0.5s) · tail 0.5s (req 0.5s)');
    expect(rows.find(r => r.path === 'motion.actionMarks')?.value).toBe('0.8s (gen 1.3s): Door opens');
    expect(rows.find(r => r.path === 'text.negative')?.value).toBe('None');
  });
  it('attaches the nearest provenance entry', () => {
    expect(rows.find(r => r.path === 'motion.camera')?.source?.nodeId).toBe('board');
    expect(rows.find(r => r.path === 'text.sections.style')?.source?.nodeId).toBe('shot');
    expect(rows.find(r => r.path === 'motion.fps')?.source).toBeUndefined();
    expect(sourceFor({}, 'a.b')).toBeUndefined();
  });
});

describe('diff helpers', () => {
  it('classifies added, removed and changed fields', () => {
    const next = { ...bundle, motion: { ...bundle.motion, fps: 30 }, images: { ...bundle.images, endFrame: { url: 'assets/b.png' } } };
    const rows = diffRows(diffShotBundles(bundle, next));
    expect(rows).toContainEqual({ path: 'motion.fps', before: '24', after: '30', kind: 'changed' });
    expect(rows).toContainEqual({ path: 'images.endFrame.url', before: 'none', after: 'assets/b.png', kind: 'added' });
    expect(formatDiffValue('')).toBe('empty');
  });
  it('formats adapter notes', () => {
    expect(noteLines([{ field: 'images.endFrame', reason: 'not supported' }])).toEqual(['images.endFrame: not supported']);
  });
});
