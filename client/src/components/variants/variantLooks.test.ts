import { describe, expect, it } from 'vitest';
import { emptyTimeline } from '../../../../server/src/domain/timeline';
import { BLACK_AND_WHITE } from '../../../../server/src/domain/treatment';
import { cutLook, previsLook, sceneLook, scriptLook, storyLook, takeLook, treatmentLook } from './variantLooks';

describe('variant previews', () => {
  it('prefers the story angle and falls back to the opening', () => {
    const artifacts = { angle: 'Across the river', synopsis: 'She waits.' };
    expect(storyLook({ artifacts, isStale: true })).toEqual({ line: 'Across the river', warning: 'Idea changed' });
    expect(storyLook({ artifacts: { ...artifacts, angle: ' ' } }).line).toBe('She waits.');
    expect(storyLook({ artifacts: {} }).line).toBeUndefined();
  });

  it('shows the first heading and counts the entire screenplay', () => {
    const first = { id: 'a', slugline: 'EXT. PIER', setting: 'EXT' as const, locationId: 'pier', timeOfDay: '', objective: '', elements: [] };
    const scenes = [first, { ...first, id: 'b', slugline: 'EXT. SEA' }];
    expect(scriptLook({ artifacts: { scenes }, isStale: true })).toEqual({
      line: 'EXT. PIER · 2 scenes', warning: 'Story updated',
    });
    expect(scriptLook({ artifacts: {} }).line).toBe('0 scenes');
  });

  it('uses the look preset, words or palette without inventing a description', () => {
    expect(treatmentLook({ treatment: { lookPresetId: 'monochrome-silver' } }).line).toBe('Monochrome Silver');
    expect(treatmentLook({ treatment: { lookWords: 'Night crossing' } }).line).toBe('Night crossing');
    expect(treatmentLook({ treatment: { palette: BLACK_AND_WHITE } }).line).toBe('Black and white');
    expect(treatmentLook({ treatment: { palette: ['#224466'] } }).line).toBe('#224466');
    expect(treatmentLook({}).line).toBeUndefined();
  });

  it('uses each cut’s frame rate and includes overlapping transitions only once', () => {
    const doc = emptyTimeline(24);
    const clip = { id: 'first', sourceStartSec: 0, volume: 1, frames: 150 };
    doc.sequence = [{ ...clip, transition: { kind: 'dissolve', frames: 6 } }, { ...clip, id: 'second' }];
    expect(cutLook(doc).line).toBe('2 clips · 12.3s');
  });

  it('counts plans for scenes and their previs, including unstaged shots', () => {
    const scene = { shotList: [{ id: 'pier', action: 'Cross the pier.', notes: '' }], isStale: true };
    expect(sceneLook(scene)).toEqual({ line: '1 shot', warning: 'Out of date' });
    expect(previsLook({ isStale: true }, scene)).toEqual(sceneLook(scene));
  });

  it('names the take model or shows the measured duration', () => {
    const artifacts = { metadata: { durationSec: 3.75 } };
    expect(takeLook({ artifacts, modelName: 'Studio', isStale: true })).toEqual({ line: 'Studio', warning: 'Out of date' });
    expect(takeLook({ artifacts }).line).toBe('3.8s');
    expect(takeLook({ artifacts: {} }).line).toBeUndefined();
  });
});
