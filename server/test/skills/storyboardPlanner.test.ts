import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  formatStoryboardCamera,
  storyboardPanelSchema,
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
  skillStoryboardPlanner,
} from '../../src/skills/index.js';

describe('skillStoryboardPlanner', () => {
  beforeEach(() => {
    mockRunModelJson.mockReset();
    initializeSkills();
  });

  it('is registered in SkillRegistry', () => {
    expect(SkillRegistry.get('skill-storyboard-planner')).toBeDefined();
  });

  it('retains only covered screenplay IDs in order and separates gaze from travel', async () => {
    mockRunModelJson.mockResolvedValueOnce({ panels: [{ duration: 2, beatIds: ['b', 'invented', 'a'],
      travel: 'runs left', look: 'L->R', lookTarget: 'door' }] });
    const result = await skillStoryboardPlanner.execute({
      fps: 24, aspectRatio: '16:9', scene: { slugline: '', objective: '',
        elements: ['a', 'b'].map(id => ({ id, kind: 'action' as const, description: id })) },
    }, { projectRoot: '/tmp', modelEngine: 'antigravity-cli' });
    expect(result.panels[0]).toMatchObject({ beatIds: ['a', 'b'], travel: 'runs left', look: 'L->R', lookTarget: 'door' });
  });

  it('formats storyboard camera metadata cleanly', () => {
    expect(
      formatStoryboardCamera({ shotSize: 'CU', lens: '85mm', movement: 'Push-In' }),
    ).toBe('CU · 85mm · Push-In');
    expect(formatStoryboardCamera({})).toBe('WS · 24mm · Static');
  });

  it('validates strict storyboardPanelSchema', () => {
    const valid = storyboardPanelSchema.safeParse({
      id: 'pnl-1',
      label: 'Panel 01',
      beat: 'Hero enters station',
      shotSize: 'WS',
      lens: '24mm',
      movement: 'Crane',
      dialogueCue: 'KAEL: Too quiet.',
      transition: 'J-Cut',
      look: 'L -> R',
      notes: 'Sodium vapor rim light',
      duration: 4.5,
      reference: 'assets/station.png',
      linkedShotId: 'shot_1',
    });
    expect(valid.success).toBe(true);

    const invalid = storyboardPanelSchema.safeParse({
      id: 'pnl-1',
      beat: 'Hero enters',
      notes: '',
      camera: 'Legacy field',
    });
    expect(invalid.success).toBe(false);
  });

  it('normalizes generated panels and preserves reference & linkedShotId on refine', async () => {
    mockRunModelJson.mockResolvedValueOnce({
      panels: [
        {
          id: 'pnl-1',
          label: 'Panel 01: Tighter Intro',
          shotSize: 'MCU',
          lens: '50mm',
          movement: 'Push-In',
          beat: 'Kael pauses at the flooded turnstile.',
          dialogueCue: 'SFX: Distant siren',
          transition: 'Match Cut',
          look: 'L -> R',
          notes: 'Hold reflection in water',
          duration: 3.5,
        },
        {
          id: 'pnl-2',
          beat: 'Drone spotlight sweeps across frame.',
          notes: 'High contrast silhouette',
          duration: 4.5,
        },
      ],
    });

    const result = await skillStoryboardPlanner.execute(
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
            beat: 'Old beat',
            beatIds: ['b3'],
            notes: '',
            reference: 'assets/ref-frame.png',
            linkedShotId: 'shot_abc',
            linkedPrevisId: 'previs_abc',
            aspectRatio: '4:3',
          },
          { id: 'pnl-2', label: 'Panel 02', beat: 'Old second', notes: '' },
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
      shotSize: 'MCU',
      beatIds: ['b3'],
      lens: '50mm',
      movement: 'Push-In',
      duration: 3.5,
      reference: 'assets/ref-frame.png',
      linkedShotId: 'shot_abc',
      linkedPrevisId: 'previs_abc',
      aspectRatio: '4:3',
      transition: 'Match Cut',
      look: 'L -> R',
    });
    expect(result.panels[1]).toMatchObject({
      id: 'pnl-2',
      label: 'Panel 02',
      shotSize: 'WS',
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
        previous: { id: 'before', beat: 'She reaches the door', notes: '' },
        next: { id: 'after', beat: 'She steps outside', notes: '' },
      },
      instruction: 'Hold on the handle',
    };
    const context = { projectRoot: '/tmp', modelEngine: 'antigravity-cli' } as const;
    mockRunModelJson.mockResolvedValueOnce({ panels: [{ beat: 'Her hand turns the handle', duration: 2 }] });
    const result = await skillStoryboardPlanner.execute(input, context);
    expect(result.panels).toHaveLength(1);
    expect(mockRunModelJson.mock.calls[0][0]).toContain('Draft exactly one new storyboard panel');
    expect(mockRunModelJson.mock.calls[0][0]).toContain('She steps outside');
    mockRunModelJson.mockResolvedValueOnce({ panels: [{ beat: 'One', duration: 2 }, { beat: 'Two', duration: 2 }] });
    await expect(skillStoryboardPlanner.execute(input, context)).rejects.toThrow('exactly one panel');
  });

  describe('pacing', () => {
    const context = { projectRoot: '/tmp', modelEngine: 'antigravity-cli' } as const;
    const scene = { slugline: 'INT. ROOM - DAY', objective: 'o', targetDurationSec: 6 };
    const run = (panels: unknown, extra: Record<string, unknown> = {}) => {
      mockRunModelJson.mockResolvedValueOnce({ panels });
      return skillStoryboardPlanner.execute({ scene, fps: 24 as const, aspectRatio: '16:9', targetPanels: 2, ...extra }, context);
    };

    it('instructs beat-following cuts and the exact frame budget', async () => {
      await run([{ beat: 'a', duration: 4 }, { beat: 'b', duration: 2 }]);
      const prompt = mockRunModelJson.mock.calls[0][0] as string;
      expect(prompt).toContain('Hold establishing shots and emotional beats');
      expect(prompt).toContain('snap through action');
      expect(prompt).toContain('sum to exactly 144 frames');
      expect(prompt).not.toContain('roughly sum');
    });

    it('accepts uneven and even cuts that sum exactly (no variance rule)', async () => {
      const uneven = await run([{ beat: 'a', duration: 5.5 }, { beat: 'b', duration: 0.5 }]);
      expect(uneven.panels.map(p => p.duration)).toEqual([5.5, 0.5]);
      const even = await run([{ beat: 'a', duration: 3 }, { beat: 'b', duration: 3 }]);
      expect(even.panels.map(p => p.duration)).toEqual([3, 3]);
      expect(mockRunModelJson).toHaveBeenCalledTimes(2);
    });

    it('rejects sub-frame durations without retrying', async () => {
      await expect(run([{ beat: 'a', duration: 3.51 }, { beat: 'b', duration: 2.49 }])).rejects.toThrow('whole number of project frames');
      expect(mockRunModelJson).toHaveBeenCalledTimes(1);
    });

    it('rejects totals that miss the target', async () => {
      await expect(run([{ beat: 'a', duration: 3 }, { beat: 'b', duration: 2.5 }])).rejects.toThrow('Expected exactly 144 frames');
      expect(mockRunModelJson).toHaveBeenCalledTimes(1);
    });

    it('quantizes to non-integer project rates', async () => {
      const fps = 24000 / 1001;
      const result = await skillStoryboardPlanner.execute({ scene: { slugline: 'X', objective: 'o', targetDurationSec: 2 }, fps: 23.976 as const, aspectRatio: '16:9' },
        context).catch(() => undefined);
      expect(result).toBeUndefined();
      mockRunModelJson.mockResolvedValueOnce({ panels: [{ beat: 'a', duration: 24 / fps }, { beat: 'b', duration: 24 / fps }] });
      const ok = await skillStoryboardPlanner.execute({ scene: { slugline: 'X', objective: 'o', targetDurationSec: 2 }, fps: 23.976 as const, aspectRatio: '16:9' }, context);
      expect(ok.panels.reduce((n, p) => n + Math.round((p.duration ?? 0) * fps), 0)).toBe(48);
    });

    it('keeps panel ids and order on refinement and rejects changed ids', async () => {
      const currentPanels = [
        { id: 'p-a', label: 'A', beat: 'old a', notes: '' },
        { id: 'p-b', label: 'B', beat: 'old b', notes: '' },
      ];
      const ok = await run([{ id: 'p-a', beat: 'new a', duration: 2 }, { id: 'p-b', beat: 'new b', duration: 4 }], { currentPanels, instruction: 'tighter' });
      expect(ok.panels.map(p => p.id)).toEqual(['p-a', 'p-b']);
      await expect(run([{ id: 'p-b', beat: 'x', duration: 2 }, { id: 'p-a', beat: 'y', duration: 4 }], { currentPanels, instruction: 'tighter' }))
        .rejects.toThrow('same panel IDs');
    });
  });
});

describe('coverage drafts', () => {
  const source = storyboardPanelSchema.parse({ id: 'a', beat: 'Turn', beatIds: ['b'], duration: 2 });
  const context = { projectRoot: '/tmp', modelEngine: 'antigravity-cli' as const };
  it('adds only alternate camera proposals and preserves existing IDs and timing', async () => {
    const input = { fps: 24 as const, aspectRatio: '16:9', currentPanels: [source], instruction: 'Suggest coverage', coveragePanelId: 'a' };
    const proposal = { coverageGroupId: 'a', coverage: 'ots', notes: 'Over her shoulder' };
    mockRunModelJson.mockResolvedValueOnce({ panels: [proposal, { ...proposal, coverage: 'reaction' }] });
    const { panels } = await skillStoryboardPlanner.execute(input, context);
    expect(panels[0]).toMatchObject({ ...source, coverageDefault: true, coverageGroupId: 'a' });
    expect(panels[1]).toMatchObject({ ...proposal, beat: 'Turn', beatIds: ['b'], duration: 2, shotSize: 'MS', viewpoint: 'ots' });
    expect(panels[2].shotSize).toBe('CU');
    expect(new Set(panels.map(panel => panel.id)).size).toBe(3);
    mockRunModelJson.mockResolvedValueOnce({ panels: Array(4).fill(proposal) });
    await expect(skillStoryboardPlanner.execute(input, context)).rejects.toThrow();
    mockRunModelJson.mockResolvedValueOnce({ panels: panels.map(({ id }) => ({ id, duration: 2 })) });
    const refined = await skillStoryboardPlanner.execute({ ...input, currentPanels: panels, coveragePanelId: undefined,
      scene: { slugline: '', objective: '', targetDurationSec: 2 } }, context);
    expect(refined.panels[1]).toMatchObject({ id: panels[1].id, coverageGroupId: 'a', coverage: 'ots' });
  });
});
