import { z } from 'zod';

export const SHOT_SIZES = ['EWS', 'WS', 'MS', 'MCU', 'CU', 'ECU', 'OTS', 'POV', 'Insert'] as const;
export type StoryboardShotSize = typeof SHOT_SIZES[number];

export const PANEL_TRANSITIONS = ['Cut', 'Match Cut', 'J-Cut', 'L-Cut', 'Dissolve', 'Whip Pan'] as const;
export type StoryboardTransition = typeof PANEL_TRANSITIONS[number];

export const storyboardPanelSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().trim().max(160).optional(),
    beat: z.string().max(2000).default(''),
    shotSize: z.string().trim().max(40).optional(),
    lens: z.string().trim().max(60).optional(),
    movement: z.string().trim().max(80).optional(),
    dialogueCue: z.string().max(1000).optional(),
    transition: z.string().trim().max(40).optional(),
    eyeline: z.string().trim().max(80).optional(),
    notes: z.string().max(2000).default(''),
    duration: z.number().positive().max(300).optional(),
    reference: z.string().max(2000).optional(),
    linkedShotId: z.string().trim().min(1).optional(),
  })
  .strict();

export type StoryboardPanel = z.infer<typeof storyboardPanelSchema>;

export function formatStoryboardCamera(panel: Pick<StoryboardPanel, 'shotSize' | 'lens' | 'movement'>): string {
  const parts = [panel.shotSize, panel.lens, panel.movement]
    .map((part) => part?.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : 'WS · 24mm · Static';
}
