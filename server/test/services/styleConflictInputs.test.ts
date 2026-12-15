import { describe, expect, it } from 'vitest';
import { conflictFingerprint } from '../../src/domain/styleConflicts.js';
import { keyframeStyleGate, styleConflictLookTexts } from '../../src/services/styleConflictInputs.js';
import { shotProject } from '../helpers/shotProject.js';

describe('styleConflictLookTexts', () => {
  it('prefers the linked Shot effective direction when the Shot node exists and includes renderStyle', () => {
    const project = shotProject();
    project.nodes.board_1.direction = { look: 'Board pastel watercolor look' };
    project.nodes.shot_1.direction = { look: 'Shot azulejo blue and tram yellow look' };
    (project.styleTokens as Record<string, unknown>).imageTreatment = { renderStyle: 'stylized_3d' };

    const result = styleConflictLookTexts(project, 'board_1', 'panel_1');
    expect(result).toEqual({
      lookTexts: ['Shot azulejo blue and tram yellow look', 'stylized_3d'],
      source: { direction: 'shot', nodeId: 'shot_1' },
    });
  });

  it('falls back to the storyboard node effective direction when the panel has no existing Shot', () => {
    const project = shotProject();
    project.nodes.board_1.direction = { look: 'Board azulejo blue and tram yellow look' };
    project.nodes.board_1.storyboardPanels![0]!.linkedShotId = undefined;
    (project.styleTokens as Record<string, unknown>).imageTreatment = { renderStyle: 'photographic' };

    const result = styleConflictLookTexts(project, 'board_1', 'panel_1');
    expect(result).toEqual({
      lookTexts: ['Board azulejo blue and tram yellow look', 'photographic'],
      source: { direction: 'board', nodeId: 'board_1' },
    });
  });

  it('falls back to the storyboard node when linkedShotId points to a missing node', () => {
    const project = shotProject();
    project.nodes.board_1.direction = { look: 'Board terracotta rooftops' };
    delete project.nodes.shot_1;

    const result = styleConflictLookTexts(project, 'board_1', 'panel_1');
    expect(result).toEqual({
      lookTexts: ['Board terracotta rooftops', 'photographic'],
      source: { direction: 'board', nodeId: 'board_1' },
    });
  });
});

describe('keyframeStyleGate', () => {
  it('returns conflicts, a matching fingerprint, and the resolved source', () => {
    const project = shotProject();
    (project.styleTokens as Record<string, unknown>).negativeConstraints = [
      'No heavy film grain',
      'Lisbon: azulejo blues, tram yellow, terracotta rooftops',
    ];
    project.nodes.shot_1.direction = { look: 'Saturated azulejo blues and tram yellows' };

    const gate = keyframeStyleGate(project, 'board_1', 'panel_1');
    expect(gate.source).toEqual({ direction: 'shot', nodeId: 'shot_1' });
    expect(gate.conflicts).toEqual([
      {
        negative: 'Lisbon: azulejo blues, tram yellow, terracotta rooftops',
        shared: ['azulejo', 'blues', 'tram', 'yellow'],
      },
    ]);
    expect(gate.fingerprint).toBe(conflictFingerprint(gate.conflicts));
  });

  it('returns empty conflicts when negatives are real negations or absent', () => {
    const project = shotProject();
    (project.styleTokens as Record<string, unknown>).negativeConstraints = ['No heavy film grain'];
    project.nodes.shot_1.direction = { look: 'Saturated azulejo blues and tram yellows' };

    const gate = keyframeStyleGate(project, 'board_1', 'panel_1');
    expect(gate.conflicts).toEqual([]);
    expect(gate.source).toEqual({ direction: 'shot', nodeId: 'shot_1' });
  });
});
