import { describe, expect, it } from 'vitest';
import { ApiError, decisionRequired } from '../../../services/api';
import {
  describeRemovalCandidate,
  removedScenesBody,
  uniqueRemovalCandidates,
  type SceneRemovalCandidate,
} from './SceneRemovalDialog';

const candidates: SceneRemovalCandidate[] = [
  { scriptSceneId: 'sc_1', sceneNodeId: 'node_a', title: 'INT. VAULT - NIGHT', shotCount: 3, hasPrevis: true },
  // A variant of the same Scene: one decision covers both.
  { scriptSceneId: 'sc_1', sceneNodeId: 'node_a2', title: 'INT. VAULT - NIGHT', shotCount: 1, hasPrevis: false },
  { scriptSceneId: 'sc_2', sceneNodeId: 'node_b', title: 'EXT. ROOF - DAY', shotCount: 1, hasPrevis: false },
];

describe('Phase 4c scene removal decisions', () => {
  it('asks once per Script scene', () => {
    expect(uniqueRemovalCandidates(candidates).map((c) => c.sceneNodeId)).toEqual(['node_a', 'node_b']);
  });

  it('labels each scene with its shots and previs', () => {
    expect(describeRemovalCandidate(candidates[0])).toBe('INT. VAULT - NIGHT — 3 shots, previs');
    expect(describeRemovalCandidate(candidates[2])).toBe('EXT. ROOF - DAY — 1 shot');
  });

  it('builds removedScenes only when every scene has a decision', () => {
    expect(removedScenesBody(candidates, { sc_1: 'delete' })).toBeUndefined();
    expect(removedScenesBody(candidates, { sc_1: 'delete', sc_2: 'keep' })).toEqual({ sc_1: 'delete', sc_2: 'keep' });
  });

  it('reads needsDecision from a 409 and ignores other errors', () => {
    const decision = new ApiError('Scene decision required', 409, undefined, undefined, true, {
      error: 'Scene decision required',
      needsDecision: candidates,
    });
    expect(decisionRequired(decision)).toEqual(candidates);
    expect(decisionRequired(new ApiError('Project changed elsewhere', 409, undefined, undefined, true, { error: 'x' }))).toBeUndefined();
    expect(decisionRequired(new ApiError('Bad', 400, undefined, undefined, true, { needsDecision: candidates }))).toBeUndefined();
    expect(decisionRequired(new Error('boom'))).toBeUndefined();
  });
});
