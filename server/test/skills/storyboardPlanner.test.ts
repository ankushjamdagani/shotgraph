import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  formatStoryboardCamera,
  shotPlanSchema,
} from '../../src/domain/storyboard.js';

const { mockRunModelJson } = vi.hoisted(() => ({
  mockRunModelJson: vi.fn(),
}));

vi.mock('../../src/runners/modelRunner.js', () => ({
  runModelJson: mockRunModelJson,
}));

import {
  initializeSkills,
  SkillRegistry,
  shotListPlanner,
} from '../../src/skills/index.js';

describe('shotListPlanner', () => {
  beforeEach(() => {
    mockRunModelJson.mockReset();
    initializeSkills();
  });

  it('is registered in SkillRegistry', () => {
    expect(SkillRegistry.get('shotListPlanner')).toBeDefined();
  });

  it('retains only covered screenplay IDs in order and separates gaze from travel', async () => {
    mockRunModelJson.mockResolvedValueOnce({ panels: [{ duration: 2, beatIds: ['b', 'invented', 'a'],
      travel: 'runs left', look: 'L->R', lookTarget: 'door' }] });
    const result = await shotListPlanner.execute({
      fps: 24, aspectRatio: '16:9', scene: { slugline: '', objective: '',
        elements: ['a', 'b'].map(id => ({ id, kind: 'action' as const, description: id })) },
    }, { projectRoot: '/tmp', modelEngine: 'antigravity-cli' });
    expect(result.panels[0]).toMatchObject({ beatIds: ['a', 'b'], travel: 'runs left', look: 'L->R', lookTarget: 'door' });
  });

  it('formats storyboard camera metadata cleanly', () => {
    expect(
      formatStoryboardCamera({ shotType: 'CU', lens: '85mm', movement: 'Push-In' }),
    ).toBe('CU · 85mm · Push-In');
    expect(formatStoryboardCamera({})).toBe('WS · 24mm · Static');
  });

  it('validates strict shotPlanSchema', () => {
    const valid = shotPlanSchema.safeParse({
      id: 'pnl-1',
      label: 'Panel 01',
      action: 'Hero enters station',
      shotType: 'WS',
      lens: '24mm',
      movement: 'Crane Up',
      transition: 'J-Cut',
      look: 'L -> R',
      notes: 'Sodium vapor rim light',
      duration: 4.5,
      reference: 'assets/station.png',
    });
    expect(valid.success).toBe(true);

    const invalid = shotPlanSchema.safeParse({
      id: 'pnl-1',
      action: 'Hero enters',
      notes: '',
      camera: 'Legacy field',
    });
    expect(invalid.success).toBe(false);
  });

  it('normalizes generated panels and preserves reference on refine', async () => {
    mockRunModelJson.mockResolvedValueOnce({
      panels: [
        {
          id: 'pnl-1',
          label: 'Panel 01: Tighter Intro',
          shotType: 'MCU',
          lens: '50mm',
          movement: 'Push-In',
          action: 'Kael pauses at the flooded turnstile.',
          transition: 'Match Cut',
          look: 'L -> R',
          notes: 'Hold reflection in water',
          duration: 3.5,
        },
        {
          id: 'pnl-2',
          action: 'Drone spotlight sweeps across frame.',
          notes: 'High contrast silhouette',
          duration: 4.5,
        },
      ],
    });

    const result = await shotListPlanner.execute(
      {
        scene: {
          slugline: 'EXT. DERELICT TERMINAL - NIGHT',
          objective: 'Establish threat',
          targetDurationSec: 8,
        },
        fps: 24 as const,
        aspectRatio: '2.39:1',
        targetPanels: 2,
        currentPanels: [
          {
            id: 'pnl-1',
            label: 'Panel 01',
            action: 'Old beat',
            beatIds: ['b3'],
            notes: '',
            reference: 'assets/ref-frame.png',
            aspectRatio: '4:3',
          },
          { id: 'pnl-2', label: 'Panel 02', action: 'Old second', notes: '' },
        ],
        instruction: 'Tighten opening to MCU',
      },
      { projectRoot: '/tmp', modelEngine: 'antigravity-cli' },
    );

    expect(result.panels).toHaveLength(2);
    expect(mockRunModelJson.mock.calls[0][0]).not.toContain('assets/ref-frame.png');
    expect(mockRunModelJson.mock.calls[0][0]).not.toContain('previs_abc');
    expect(result.panels[0]).toMatchObject({
      id: 'pnl-1',
      shotType: 'MCU',
      beatIds: ['b3'],
      lens: '50mm',
      movement: 'Push-In',
      duration: 3.5,
      reference: 'assets/ref-frame.png',
      aspectRatio: '4:3',
      transition: 'Match Cut',
      look: 'L -> R',
    });
    expect(result.panels[1]).toMatchObject({
      id: 'pnl-2',
      label: 'Drone spotlight sweeps across frame',
      shotType: 'WS',
      lens: '35mm',
      movement: 'Static',
      transition: 'Cut',
      duration: 4.5,
    });
  });
  it('requires one new panel for an insertion between two existing panels', async () => {
    const input = {
      targetPanels: 1,
      fps: 24 as const,
      aspectRatio: '9:16',
      insertion: {
        previous: { id: 'before', action: 'She reaches the door', notes: '' },
        next: { id: 'after', action: 'She steps outside', notes: '' },
      },
      instruction: 'Hold on the handle',
    };
    const context = { projectRoot: '/tmp', modelEngine: 'antigravity-cli' } as const;
    mockRunModelJson.mockResolvedValueOnce({ panels: [{ action: 'Her hand turns the handle', duration: 2 }] });
    const result = await shotListPlanner.execute(input, context);
    expect(result.panels).toHaveLength(1);
    expect(mockRunModelJson.mock.calls[0][0]).toContain('Draft exactly one new shot plan');
    expect(mockRunModelJson.mock.calls[0][0]).toContain('She steps outside');
    mockRunModelJson.mockResolvedValueOnce({ panels: [{ action: 'One', duration: 2 }, { action: 'Two', duration: 2 }] });
    await expect(shotListPlanner.execute(input, context)).rejects.toThrow('exactly one shot plan');
  });

  describe('pacing', () => {
    const context = { projectRoot: '/tmp', modelEngine: 'antigravity-cli' } as const;
    const scene = { slugline: 'INT. ROOM - DAY', objective: 'o', targetDurationSec: 6 };
    const run = (panels: unknown, extra: Record<string, unknown> = {}) => {
      mockRunModelJson.mockResolvedValueOnce({ panels });
      return shotListPlanner.execute({ scene, fps: 24 as const, aspectRatio: '16:9', targetPanels: 2, ...extra }, context);
    };

    it('instructs beat-following cuts and the exact frame budget', async () => {
      await run([{ action: 'a', duration: 4 }, { action: 'b', duration: 2 }]);
      const prompt = mockRunModelJson.mock.calls[0][0] as string;
      expect(prompt).toContain('Hold establishing shots and emotional beats');
      expect(prompt).toContain('snap through action');
      expect(prompt).toContain('sum to exactly 144 frames');
      expect(prompt).not.toContain('roughly sum');
    });

    it('accepts uneven and even cuts that sum exactly (no variance rule)', async () => {
      const uneven = await run([{ action: 'a', duration: 5.5 }, { action: 'b', duration: 0.5 }]);
      expect(uneven.panels.map(p => p.duration)).toEqual([5.5, 0.5]);
      const even = await run([{ action: 'a', duration: 3 }, { action: 'b', duration: 3 }]);
      expect(even.panels.map(p => p.duration)).toEqual([3, 3]);
      expect(mockRunModelJson).toHaveBeenCalledTimes(2);
    });

    it('rejects sub-frame durations without retrying', async () => {
      await expect(run([{ action: 'a', duration: 3.51 }, { action: 'b', duration: 2.49 }])).rejects.toThrow('whole number of project frames');
      expect(mockRunModelJson).toHaveBeenCalledTimes(1);
    });

    it('rejects totals that miss the target', async () => {
      await expect(run([{ action: 'a', duration: 3 }, { action: 'b', duration: 2.5 }])).rejects.toThrow('Expected exactly 144 frames');
      expect(mockRunModelJson).toHaveBeenCalledTimes(1);
    });

    it('quantizes to non-integer project rates', async () => {
      const fps = 24000 / 1001;
      const result = await shotListPlanner.execute({ scene: { slugline: 'X', objective: 'o', targetDurationSec: 2 }, fps: 23.976 as const, aspectRatio: '16:9' },
        context).catch(() => undefined);
      expect(result).toBeUndefined();
      mockRunModelJson.mockResolvedValueOnce({ panels: [{ action: 'a', duration: 24 / fps }, { action: 'b', duration: 24 / fps }] });
      const ok = await shotListPlanner.execute({ scene: { slugline: 'X', objective: 'o', targetDurationSec: 2 }, fps: 23.976 as const, aspectRatio: '16:9' }, context);
      expect(ok.panels.reduce((n, p) => n + Math.round((p.duration ?? 0) * fps), 0)).toBe(48);
    });

    it('keeps panel ids and order on refinement and rejects changed ids', async () => {
      const currentPanels = [
        { id: 'p-a', label: 'A', action: 'old a', notes: '' },
        { id: 'p-b', label: 'B', action: 'old b', notes: '' },
      ];
      const ok = await run([{ id: 'p-a', action: 'new a', duration: 2 }, { id: 'p-b', action: 'new b', duration: 4 }], { currentPanels, instruction: 'tighter' });
      expect(ok.panels.map(p => p.id)).toEqual(['p-a', 'p-b']);
      await expect(run([{ id: 'p-b', action: 'x', duration: 2 }, { id: 'p-a', action: 'y', duration: 4 }], { currentPanels, instruction: 'tighter' }))
        .rejects.toThrow('same shot plan IDs');
    });
  });
});

describe('coverage drafts', () => {
  const source = shotPlanSchema.parse({ id: 'a', action: 'Turn', beatIds: ['b'], duration: 2 });
  const context = { projectRoot: '/tmp', modelEngine: 'antigravity-cli' as const };
  it('describes the filmed viewpoint without a contradictory coverage label', () => {
    expect(formatStoryboardCamera({ coverage: 'pov', seenFrom: 'shoulder' })).toBe('over-the-shoulder shot · MS');
    expect(formatStoryboardCamera({ coverage: 'ots', seenFrom: 'eyes' })).toBe('point-of-view shot · MS');
    expect(formatStoryboardCamera({ coverage: 'ots', shotType: 'CU' })).toBe('CU');
  });

  it('keeps the shoulder when a refinement omits the existing ots role', async () => {
    const currentPanels = [{ ...source, coverage: 'ots' as const, seenFrom: 'shoulder' as const }];
    mockRunModelJson.mockResolvedValueOnce({ panels: [{ id: 'a', duration: 2 }] });
    const { panels } = await shotListPlanner.execute({
      fps: 24, aspectRatio: '16:9', currentPanels, instruction: 'Refine', scene: { slugline: '', objective: '', targetDurationSec: 2 },
    }, context);
    expect(panels[0]).toMatchObject({ coverage: 'ots', shotType: 'MS', seenFrom: 'shoulder' });
  });

  it('adds only alternate camera proposals and preserves existing IDs and timing', async () => {
    const input = { fps: 24 as const, aspectRatio: '16:9', currentPanels: [source], instruction: 'Suggest coverage', coveragePlanId: 'a' };
    const proposal = { coverageGroupId: 'a', coverage: 'ots', notes: 'Over her shoulder' };
    mockRunModelJson.mockResolvedValueOnce({ panels: [proposal, { ...proposal, coverage: 'reaction' }] });
    const { panels } = await shotListPlanner.execute(input, context);
    expect(panels[0]).toMatchObject({ ...source, coverageDefault: true, coverageGroupId: 'a' });
    expect(panels[1]).toMatchObject({ ...proposal, action: 'Turn', beatIds: ['b'], duration: 2, shotType: 'MS', seenFrom: 'shoulder' });
    expect(panels[2].shotType).toBe('CU');
    expect(new Set(panels.map(panel => panel.id)).size).toBe(3);
    mockRunModelJson.mockResolvedValueOnce({ panels: Array(4).fill(proposal) });
    await expect(shotListPlanner.execute(input, context)).rejects.toThrow();
    mockRunModelJson.mockResolvedValueOnce({ panels: panels.map(({ id }) => ({ id, duration: 2 })) });
    const refined = await shotListPlanner.execute({ ...input, currentPanels: panels, coveragePlanId: undefined,
      scene: { slugline: '', objective: '', targetDurationSec: 2 } }, context);
    expect(refined.panels[1]).toMatchObject({ id: panels[1].id, coverageGroupId: 'a', coverage: 'ots' });
  });
});
