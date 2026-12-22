import { describe, expect, it } from 'vitest';
import { conflictFingerprint } from '../../src/domain/styleConflicts.js';
import { keyframeStyleGate, styleConflictLookTexts } from '../../src/services/styleConflictInputs.js';
import { shotProject } from '../helpers/shotProject.js';

describe('styleConflictLookTexts', () => {
  it('prefers the linked Shot effective treatment when the Shot node exists and includes renderStyle', () => {
    const project = shotProject();
    project.nodes.treatment_1 = {
      id: 'treatment_1', stage: 'treatment', type: 'treatment', parentId: null, title: 'Treatment', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {}, treatment: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.nodes.story_1 = {
      id: 'story_1', stage: 'story', parentId: null, title: 'Story', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.edges = {
      ...project.edges,
      edge_tr_1: { id: 'edge_tr_1', sourceNodeId: 'treatment_1', sourcePortId: 'out_treatment', targetNodeId: 'story_1', targetPortId: 'in_treatment', type: 'treatment' },
    };
    project.nodes.board_1.parentId = 'story_1';
    project.nodes.board_1.lookShift = { lookWords: 'Shot azulejo blue and tram yellow look' };
    (project.styleTokens as Record<string, unknown>).imageTreatment = { renderStyle: 'stylized_3d' };

    const result = styleConflictLookTexts(project, 'shot_1');
    expect(result).toEqual({
      lookTexts: ['Shot azulejo blue and tram yellow look', 'stylized_3d'],
      source: { direction: 'shot', nodeId: 'shot_1' },
    });
  });

  it('uses Shot treatment without a reverse link', () => {
    const project = shotProject();
    project.nodes.treatment_1 = {
      id: 'treatment_1', stage: 'treatment', type: 'treatment', parentId: null, title: 'Treatment', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {}, treatment: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.nodes.story_1 = {
      id: 'story_1', stage: 'story', parentId: null, title: 'Story', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.edges = {
      ...project.edges,
      edge_tr_1: { id: 'edge_tr_1', sourceNodeId: 'treatment_1', sourcePortId: 'out_treatment', targetNodeId: 'story_1', targetPortId: 'in_treatment', type: 'treatment' },
    };
    project.nodes.board_1.parentId = 'story_1';
    project.nodes.board_1.lookShift = { lookWords: 'Board azulejo blue and tram yellow look' };
    project.nodes.board_1.shotList![0]!.linkedShotId = undefined;
    (project.styleTokens as Record<string, unknown>).imageTreatment = { renderStyle: 'photographic' };

    const result = styleConflictLookTexts(project, 'shot_1');
    expect(result).toEqual({
      lookTexts: ['Board azulejo blue and tram yellow look', 'photographic'],
      source: { direction: 'shot', nodeId: 'shot_1' },
    });
  });

  it('ignores a dangling reverse link', () => {
    const project = shotProject();
    project.nodes.treatment_1 = {
      id: 'treatment_1', stage: 'treatment', type: 'treatment', parentId: null, title: 'Treatment', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {}, treatment: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.nodes.story_1 = {
      id: 'story_1', stage: 'story', parentId: null, title: 'Story', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.edges = {
      ...project.edges,
      edge_tr_1: { id: 'edge_tr_1', sourceNodeId: 'treatment_1', sourcePortId: 'out_treatment', targetNodeId: 'story_1', targetPortId: 'in_treatment', type: 'treatment' },
    };
    project.nodes.board_1.parentId = 'story_1';
    project.nodes.board_1.lookShift = { lookWords: 'Board terracotta rooftops' };
    project.nodes.board_1.shotList![0].linkedShotId = 'missing';

    const result = styleConflictLookTexts(project, 'shot_1');
    expect(result).toEqual({
      lookTexts: ['Board terracotta rooftops', 'photographic'],
      source: { direction: 'shot', nodeId: 'shot_1' },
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
    project.nodes.treatment_1 = {
      id: 'treatment_1', stage: 'treatment', type: 'treatment', parentId: null, title: 'Treatment', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {}, treatment: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.nodes.story_1 = {
      id: 'story_1', stage: 'story', parentId: null, title: 'Story', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.edges = {
      ...project.edges,
      edge_tr_1: { id: 'edge_tr_1', sourceNodeId: 'treatment_1', sourcePortId: 'out_treatment', targetNodeId: 'story_1', targetPortId: 'in_treatment', type: 'treatment' },
    };
    project.nodes.board_1.parentId = 'story_1';
    project.nodes.board_1.lookShift = { lookWords: 'Saturated azulejo blues and tram yellows' };

    const gate = keyframeStyleGate(project, 'shot_1');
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
    project.nodes.treatment_1 = {
      id: 'treatment_1', stage: 'treatment', type: 'treatment', parentId: null, title: 'Treatment', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {}, treatment: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.nodes.story_1 = {
      id: 'story_1', stage: 'story', parentId: null, title: 'Story', prompt: '',
      modelEngine: 'external', versionLabel: 'v1', artifacts: {},
      metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    };
    project.edges = {
      ...project.edges,
      edge_tr_1: { id: 'edge_tr_1', sourceNodeId: 'treatment_1', sourcePortId: 'out_treatment', targetNodeId: 'story_1', targetPortId: 'in_treatment', type: 'treatment' },
    };
    project.nodes.board_1.parentId = 'story_1';
    project.nodes.board_1.lookShift = { lookWords: 'Saturated azulejo blues and tram yellows' };

    const gate = keyframeStyleGate(project, 'shot_1');
    expect(gate.conflicts).toEqual([]);
    expect(gate.source).toEqual({ direction: 'shot', nodeId: 'shot_1' });
  });
});
