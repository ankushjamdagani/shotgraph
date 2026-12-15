import { planSignature } from '../src/domain/shotBundleReadiness.js';
import { describe, expect, it } from 'vitest';
import {
  alignedSourceStart,
  planGenerationTiming,
} from '../src/domain/generationTiming.js';
import { actionMarksFreshnessReasons, currentApprovedRehearsal } from '../src/domain/shotRehearsal.js';
import type { ShotBundle } from '../src/domain/shotBundle.js';
import { buildShotBundle } from '../src/services/shotBundleBuilder.js';
import type { FilmProject } from '../src/services/projectService.js';
import {
  comfyuiAdapter,
  higgsfieldAdapter,
  klingAdapter,
  veoAdapter,
} from '../src/services/videoAdapters/index.js';

function makeBundle(overrides: Partial<ShotBundle['motion']> = {}): ShotBundle {
  return {
    version: 1,
    shotId: 'shot_1',
    hash: 'hash_1',
    images: {
      startFrame: { url: 'assets/frame.png' },
      references: [],
    },
    motion: {
      action: { main: 'Mara opens the door', then: [] },
      camera: { move: 'static', locked: true },
      cutDurationSec: 2,
      generateDurationSec: 3,
      trim: { inSec: 0.5, outSec: 2.5 },
      handles: {
        requested: { headSec: 0.5, tailSec: 0.5 },
        effective: { headSec: 0.5, tailSec: 0.5 },
      },
      fps: 24,
      aspectRatio: '16:9',
      ...overrides,
    },
    text: {
      sections: {
        subject: 'Mara',
        action: 'Mara opens the door.',
        camera: 'medium shot, static camera.',
        environment: 'Hallway',
        style: '35mm film',
      },
      negative: 'text, watermark',
    },
    controls: { variations: 1 },
    provenance: {},
  };
}

describe('planGenerationTiming', () => {
  it('sends provider rounding surplus to the tail', () => {
    const result = planGenerationTiming({
      cutSec: 1.5,
      handles: { headSec: 0.5, tailSec: 0.5 },
      rule: { kind: 'list', values: [3, 5] },
      fps: 24,
    });
    expect(result).toEqual({
      ok: true,
      generateSec: 3,
      headSec: 0.5,
      tailSec: 1,
      trim: { inSec: 0.5, outSec: 2 },
      warnings: [],
    });
  });

  it('shrinks tail handle first, then head handle, with a warning when provider max cannot fit handles', () => {
    const tailShrunk = planGenerationTiming({
      cutSec: 4.3,
      handles: { headSec: 0.5, tailSec: 0.5 },
      rule: { kind: 'list', values: [3, 5] },
    });
    expect(tailShrunk.ok).toBe(true);
    if (tailShrunk.ok) {
      expect(tailShrunk.generateSec).toBe(5);
      expect(tailShrunk.headSec).toBe(0.5);
      expect(tailShrunk.tailSec).toBe(0.2);
      expect(tailShrunk.trim).toEqual({ inSec: 0.5, outSec: 4.8 });
      expect(tailShrunk.warnings).toHaveLength(1);
    }

    const headAlsoShrunk = planGenerationTiming({
      cutSec: 4.7,
      handles: { headSec: 0.5, tailSec: 0.5 },
      rule: { kind: 'list', values: [3, 5] },
    });
    expect(headAlsoShrunk.ok).toBe(true);
    if (headAlsoShrunk.ok) {
      expect(headAlsoShrunk.generateSec).toBe(5);
      expect(headAlsoShrunk.headSec).toBe(0.3);
      expect(headAlsoShrunk.tailSec).toBe(0);
      expect(headAlsoShrunk.trim).toEqual({ inSec: 0.3, outSec: 5 });
      expect(headAlsoShrunk.warnings).toHaveLength(1);
    }
  });

  it('returns an error when provider max < cut and never shortens the cut', () => {
    const result = planGenerationTiming({
      cutSec: 6,
      handles: { headSec: 0.5, tailSec: 0.5 },
      rule: { kind: 'list', values: [3, 5] },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain('shorter than the cut');
    }
  });

  it('frame-quantises cut and handles when fps is provided', () => {
    const result = planGenerationTiming({
      cutSec: 2.02,
      handles: { headSec: 0.51, tailSec: 0.5 },
      rule: { kind: 'range', min: 1, max: 30, step: 0.001 },
      fps: 24,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      // 2.02 * 24 = 48.48 -> 48 frames = 2.0s; 0.51 * 24 = 12.24 -> 12 frames = 0.5s.
      expect(result.trim).toEqual({ inSec: 0.5, outSec: 2.5 });
      expect(result.headSec).toBe(0.5);
    }
  });
});

describe('planDuration via adapters', () => {
  it('computes adapter-specific generated durations, trims, and generated action marks', () => {
    const bundle = makeBundle({
      cutDurationSec: 4.7,
      generateDurationSec: 5.7,
      trim: { inSec: 0.5, outSec: 5.208 },
      actionMarks: [{ id: 'm1', label: 'Door latch clicks', atSec: 1.2, atGeneratedSec: 1.7 }],
    });

    // Higgsfield max is 5s: head shrinks to 0.3s, tail to 0s, so atGeneratedSec = 1.2 + 0.3 = 1.5s.
    const hf = higgsfieldAdapter.render(bundle);
    expect(hf.error).toBeUndefined();
    expect(hf.generateDurationSec).toBe(5);
    // 0.3 s handle quantises to 7 frames at 24 fps.
    expect(hf.trim).toEqual({ inSec: 0.292, outSec: 5 });
    expect(hf.actionMarks).toEqual([
      { id: 'm1', label: 'Door latch clicks', atSec: 1.2, atGeneratedSec: 1.492 },
    ]);

    // Kling [5, 10] picks 10s, keeps head 0.5s, surplus goes to tail.
    const kling = klingAdapter.render(bundle);
    expect(kling.generateDurationSec).toBe(10);
    // The 4.7 s cut is not frame-aligned at 24 fps; it rounds to 113 frames.
    expect(kling.trim).toEqual({ inSec: 0.5, outSec: 5.208 });
    expect(kling.actionMarks?.[0]?.atGeneratedSec).toBe(1.7);

    // Veo [4, 6, 8] picks 6s, keeps head 0.5s.
    const veo = veoAdapter.render(bundle);
    expect(veo.generateDurationSec).toBe(6);
    expect(veo.trim).toEqual({ inSec: 0.5, outSec: 5.208 });

    // ComfyUI range 1-30 step 1 picks 6s.
    const comfy = comfyuiAdapter.render(bundle);
    expect(comfy.generateDurationSec).toBe(6);
    expect(comfy.trim).toEqual({ inSec: 0.5, outSec: 5.208 });
  });

  it('reports an error and never shortens the cut when provider max < cut', () => {
    const bundle = makeBundle({ cutDurationSec: 6.5, trim: { inSec: 0.5, outSec: 7 } });
    const hf = higgsfieldAdapter.render(bundle);
    expect(hf.error).toContain('shorter than the cut');
    expect(hf.dropped.some(item => item.field === 'motion.cutDurationSec')).toBe(true);
  });
});

describe('shotBundleBuilder handles and action marks', () => {
  it('writes handles, actionMarks, and prompt timing lines into the bundle', () => {
    const project = {
      id: 'proj_1',
      name: 'Test',
      projectRoot: '/tmp/test',
      targetDurationSec: 10,
      aspectRatio: '16:9',
      fps: 24,
      handles: { headSec: 0.5, tailSec: 0.5 },
      scenes: [{ id: 'scene_1', name: 'Scene 1', order: 1, targetDurationSec: 10 }],
      timelines: {},
      styleMarkdown: '',
      styleTokens: {},
      nodes: {
        scene_node: {
          id: 'scene_node',
          parentId: null,
          stage: 'scene',
          sceneId: 'scene_1',
          title: 'Scene 1',
          versionLabel: 'v1',
          modelEngine: 'external',
          prompt: '',
          artifacts: {},
          metadata: { createdAt: '2026-01-01T00:00:00Z', status: 'ready' },
        },
        board_1: {
          id: 'board_1',
          parentId: 'scene_node',
          stage: 'storyboard',
          sceneId: 'scene_1',
          title: 'Board',
          versionLabel: 'v1',
          modelEngine: 'external',
          prompt: '',
          storyboardPanels: [
            {
              id: 'panel_1',
              label: 'Panel 1',
              beat: 'The brush leaves her hand.',
              notes: '',
              duration: 2,
              linkedPrevisId: 'previs_1',
              linkedShotId: 'shot_1',
            },
          ],
          artifacts: {},
          metadata: { createdAt: '2026-01-01T00:00:00Z', status: 'ready' },
        },
        previs_1: {
          id: 'previs_1',
          parentId: 'board_1',
          stage: 'previs',
          sceneId: 'scene_1',
          title: 'Previs 1',
          versionLabel: 'v1',
          modelEngine: 'external',
          prompt: '',
          plannedDurationSec: 2,
          actionMarks: [{ id: 'm1', label: 'the brush leaves her hand', atSec: 1.2 }],
          approvedRehearsal: {
            id: 'reh_1',
            durationSec: 2,
            aspectRatio: '16:9',
            fps: 24,
            camera: { cameraMovement: 'static' },
            actionMarks: [{ id: 'm1', label: 'the brush leaves her hand', atSec: 1.2 }],
          },
          artifacts: {},
          metadata: { createdAt: '2026-01-01T00:00:00Z', status: 'ready' },
        },
        shot_1: {
          id: 'shot_1',
          parentId: 'previs_1',
          stage: 'shot',
          sceneId: 'scene_1',
          title: 'Shot 1',
          versionLabel: 'v1',
          modelEngine: 'external',
          prompt: '',
          plannedDurationSec: 2,
          sourceRehearsal: {
            id: 'reh_1',
            durationSec: 2,
            aspectRatio: '16:9',
            fps: 24,
            camera: { cameraMovement: 'static' },
            actionMarks: [{ id: 'm1', label: 'the brush leaves her hand', atSec: 1.2 }],
          },
          artifacts: {},
          metadata: { createdAt: '2026-01-01T00:00:00Z', status: 'ready' },
        },
      },
    } as unknown as FilmProject;

    const board = project.nodes.board_1;
    project.nodes.shot_1.keyframes = {
      takes: [{ id: 'ft_1', kind: 'keyframe', which: 'start', source: 'imported', mediaUrl: 'assets/kf.png', createdAt: 'today' }],
      selection: { startFrameId: 'ft_1' },
      approval: { startFrameId: 'ft_1', approvedAt: 'today', rehearsalId: 'reh_1', planSignature: planSignature(project, board, board.storyboardPanels![0]) },
    };
    const built = buildShotBundle(project, 'shot_1');
    expect(built.blockers).toEqual([]);
    expect(built.bundle).toBeDefined();
    expect(built.bundle!.motion.handles).toEqual({
      requested: { headSec: 0.5, tailSec: 0.5 },
      effective: { headSec: 0.5, tailSec: 0.5 },
    });
    expect(built.bundle!.motion.trim).toEqual({ inSec: 0.5, outSec: 2.5 });
    expect(built.bundle!.motion.generateDurationSec).toBe(3);
    expect(built.bundle!.motion.actionMarks).toEqual([
      { id: 'm1', label: 'the brush leaves her hand', atSec: 1.2, atGeneratedSec: 1.7 },
    ]);
    expect(built.bundle!.text.sections.action).toContain('At 1.20 s: the brush leaves her hand.');
  });
});

describe('actionMarks freshness', () => {
  it('flags changed marks and out-of-bounds marks without moving them', () => {
    const reasons = actionMarksFreshnessReasons(
      [{ id: 'm1', label: 'Brush drop', atSec: 3.5 }],
      [{ id: 'm1', label: 'Brush drop', atSec: 3.5 }],
      2.0,
    );
    expect(reasons.some(r => r.includes('outside the 2.00s duration'))).toBe(true);

    const changed = actionMarksFreshnessReasons(
      [{ id: 'm1', label: 'Brush drop', atSec: 1.0 }],
      [{ id: 'm1', label: 'Brush drop', atSec: 1.5 }],
      2.0,
    );
    expect(changed).toContain('Action marks changed since rehearsal approval.');
  });

  it('invalidates currentApprovedRehearsal when actionMarks change', () => {
    const project = {
      id: 'p1',
      name: 'P',
      projectRoot: '/tmp/p',
      targetDurationSec: 4,
      aspectRatio: '16:9',
      fps: 24,
      scenes: [],
      timelines: {},
      styleMarkdown: '',
      styleTokens: {},
      nodes: {
        board: {
          id: 'board',
          parentId: null,
          stage: 'storyboard',
          title: 'B',
          versionLabel: 'v1',
          modelEngine: 'external',
          prompt: '',
          storyboardPanels: [
            { id: 'panel_1', label: 'P1', beat: 'Walk', notes: '', duration: 2, linkedPrevisId: 'previs' },
          ],
          artifacts: {},
          metadata: { createdAt: '', status: 'ready' },
        },
        previs: {
          id: 'previs',
          parentId: 'board',
          stage: 'previs',
          title: 'Previs',
          versionLabel: 'v1',
          modelEngine: 'external',
          prompt: '',
          plannedDurationSec: 2,
          actionMarks: [{ id: 'm1', label: 'Step', atSec: 1.2 }],
          approvedRehearsal: {
            id: 'reh',
            durationSec: 2,
            aspectRatio: '16:9',
            fps: 24,
            camera: { cameraMovement: 'static', lensFocalLength: '35mm Prime', aperture: 'f/2.8', cameraOffset: [0, 0, 0], targetOffset: [0, 0, 0] },
            actionMarks: [{ id: 'm1', label: 'Step', atSec: 0.8 }],
          },
          artifacts: {},
          metadata: { createdAt: '', status: 'ready' },
        },
      },
    } as unknown as FilmProject;

    expect(currentApprovedRehearsal(project, project.nodes.previs)).toBeUndefined();
  });
});

describe('alignedSourceStart', () => {
  const take = {
    actionMarks: [{ id: 'm1', atSec: 1.0, atGeneratedSec: 1.5 }],
    actionAlignment: { markId: 'm1', takeSec: 1.8 },
  };

  it('computes unclamped alignment when within media bounds', () => {
    const res = alignedSourceStart(take, 48, 24, 3.0);
    expect(res).toEqual({ sourceStartSec: 0.8, residualSec: 0, aligned: true });
  });

  it('clamps to 0 and reports negative residual when action happens too early', () => {
    const res = alignedSourceStart(
      { ...take, actionAlignment: { markId: 'm1', takeSec: 0.4 } },
      48,
      24,
      3.0,
    );
    expect(res).toEqual({ sourceStartSec: 0, residualSec: -0.6, aligned: true });
  });

  it('clamps to mediaSec - placementSec and reports positive residual when action happens too late', () => {
    const res = alignedSourceStart(
      { ...take, actionAlignment: { markId: 'm1', takeSec: 2.5 } },
      48,
      24,
      3.0,
    );
    expect(res).toEqual({ sourceStartSec: 1.0, residualSec: 0.5, aligned: true });
  });
});
