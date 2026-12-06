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
      eyeline: 'L -> R',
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
          eyeline: 'L -> R',
          notes: 'Hold reflection in water',
          duration: 3.55,
        },
        {
          beat: 'Drone spotlight sweeps across frame.',
          notes: 'High contrast silhouette',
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
        aspectRatio: '2.39:1',
        targetPanels: 2,
        currentPanels: [
          {
            id: 'pnl-1',
            label: 'Panel 01',
            beat: 'Old beat',
            notes: '',
            reference: 'assets/ref-frame.png',
            linkedShotId: 'shot_abc',
            linkedPrevisId: 'previs_abc',
            aspectRatio: '4:3',
          },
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
      lens: '50mm',
      movement: 'Push-In',
      duration: 3.6,
      reference: 'assets/ref-frame.png',
      linkedShotId: 'shot_abc',
      linkedPrevisId: 'previs_abc',
      aspectRatio: '4:3',
      transition: 'Match Cut',
      eyeline: 'L -> R',
    });
    expect(result.panels[1]).toMatchObject({
      id: 'pnl-2',
      label: 'Panel 02',
      shotSize: 'WS',
      lens: '35mm',
      movement: 'Static',
      transition: 'Cut',
      duration: 4,
    });
  });
  it('requires one new panel for an insertion between two existing panels', async () => {
    const input = {
      targetPanels: 1,
      aspectRatio: '9:16',
      insertion: {
        previous: { id: 'before', beat: 'She reaches the door', notes: '' },
        next: { id: 'after', beat: 'She steps outside', notes: '' },
      },
      instruction: 'Hold on the handle',
    };
    const context = { projectRoot: '/tmp', modelEngine: 'antigravity-cli' } as const;
    mockRunModelJson.mockResolvedValueOnce({ panels: [{ beat: 'Her hand turns the handle' }] });
    const result = await skillStoryboardPlanner.execute(input, context);
    expect(result.panels).toHaveLength(1);
    expect(mockRunModelJson.mock.calls[0][0]).toContain('Draft exactly one new storyboard panel');
    expect(mockRunModelJson.mock.calls[0][0]).toContain('She steps outside');
    mockRunModelJson.mockResolvedValueOnce({ panels: [{ beat: 'One' }, { beat: 'Two' }] });
    await expect(skillStoryboardPlanner.execute(input, context)).rejects.toThrow('exactly one panel');
  });

});
