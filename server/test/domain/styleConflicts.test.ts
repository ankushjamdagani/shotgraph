import { keyframeStyleGate } from '../../src/services/styleConflictInputs.js';
import { describe, expect, it } from 'vitest';
import { conflictFingerprint, negativeStyleConflicts } from '../../src/domain/styleConflicts.js';
import { buildShotBundle } from '../../src/services/shotBundleBuilder.js';
import { shotProject, refreshFixtureFrames } from '../helpers/shotProject.js';

// The Critic's Stroke: the pre-fix wizard filed the look and palette under negative constraints.
const look = 'Stylised 3D animated feature look (Pixar/Illumination-like): soft subsurface skin, chunky expressive characters with big eyes, warm golden-hour sun, saturated azulejo blues and tram yellows, clean cel-smooth surfaces, no film grain.';
const negatives = [
  'No heavy film grain or gate weave',
  'No saturated neon clutter',
  'Stylised 3D animated feature look (Pixar/Illumination-like): soft subsurface skin, chunky expressive characters with big eyes, cel-smooth surfaces',
  'Never photoreal humans or realistic skin texture',
  'Lisbon: azulejo blues, tram yellow, terracotta rooftops',
];

describe('negativeStyleConflicts', () => {
  it('flags look lines filed as negatives and keeps real negations', () => {
    expect(negativeStyleConflicts(negatives, [look]).map(conflict => conflict.negative)).toEqual([negatives[2], negatives[4]]);
    expect(negativeStyleConflicts(negatives, [look])[1]!.shared).toEqual(['azulejo', 'blues', 'tram', 'yellow']);
  });

  it('needs two specific shared words, ignores generic ones, and is empty without a look', () => {
    expect(negativeStyleConflicts(['photorealistic render, digital painting'], ['Stop-Motion', 'stop motion'])).toEqual([]);
    expect(negativeStyleConflicts(['soft clean look with warm light'], ['soft clean look, warm lighting'])).toEqual([]);
    expect(negativeStyleConflicts(negatives, [undefined, ''])).toEqual([]);
  });
});

describe('conflictFingerprint', () => {
  it('returns a short 8-char hex FNV-1a hash that is stable over order, case, and whitespace', () => {
    const a = [
      { negative: 'Lisbon: azulejo blues, tram yellow', shared: ['azulejo', 'blues', 'tram', 'yellow'] },
      { negative: 'Stylised 3D animated feature look', shared: ['stylised', 'animated'] },
    ];
    const b = [
      { negative: '  STYLISED 3d   animated feature look ', shared: ['Animated', 'STYLISED'] },
      { negative: 'lisbon: azulejo blues, tram yellow', shared: ['YELLOW', 'tram', 'Blues', 'azulejo'] },
    ];

    const fpA = conflictFingerprint(a);
    const fpB = conflictFingerprint(b);
    expect(fpA).toMatch(/^[0-9a-f]{8}$/);
    expect(fpA).toBe(fpB);
  });

  it('changes when conflict content changes', () => {
    const base = [{ negative: 'Lisbon: azulejo blues', shared: ['azulejo', 'blues'] }];
    const changed = [{ negative: 'Lisbon: terracotta rooftops', shared: ['terracotta', 'rooftops'] }];
    expect(conflictFingerprint(base)).not.toBe(conflictFingerprint(changed));
  });
});

describe('shot bundle', () => {
  it('warns when the style negatives describe the requested look', () => {
    const project = shotProject();
    (project.styleTokens as Record<string, unknown>).negativeConstraints = negatives;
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
    project.nodes.board_1.lookShift = { lookWords: look };
    refreshFixtureFrames(project);
    project.nodes.shot_1.keyframes!.approval!.styleConflictFingerprint = keyframeStyleGate(project, 'shot_1').fingerprint;
    const warnings = buildShotBundle(project, 'shot_1').warnings.join('\n');
    expect(warnings).toMatch(/negative constraints include "Lisbon: azulejo blues/);
    expect(warnings).not.toMatch(/No heavy film grain/);
  });
});
