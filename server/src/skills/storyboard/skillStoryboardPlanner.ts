import { z } from 'zod';
import type { SkillDefinition } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';
import {
  sceneBlockingSchema,
  sceneContinuitySchema,
  sceneEnvironmentSchema,
} from '../../domain/scene.js';
import { storyboardPanelSchema, type StoryboardPanel } from '../../domain/storyboard.js';

export const storyboardPlannerInput = z.object({
  scene: z
    .object({
      slugline: z.string().max(240).default(''),
      objective: z.string().max(1000).default(''),
      targetDurationSec: z.number().positive().max(3600).optional(),
      environment: sceneEnvironmentSchema.optional(),
      blocking: sceneBlockingSchema.optional(),
      continuity: sceneContinuitySchema.optional(),
      scriptDialogue: z.string().max(4000).optional(),
      scriptAction: z.string().max(4000).optional(),
    })
    .optional(),
  direction: z.string().trim().max(2000).optional(),
  assets: z
    .array(
      z.object({
        name: z.string().max(120),
        category: z.string().max(60).optional(),
        role: z.string().max(240).optional(),
      }),
    )
    .optional(),
  aspectRatio: z.string().trim().max(40).default('16:9'),
  targetPanels: z.number().int().min(1).max(16).optional(),
  currentPanels: z.array(storyboardPanelSchema).optional(),
  insertion: z.object({ previous: storyboardPanelSchema.optional(), next: storyboardPanelSchema.optional() }).optional(),
  instruction: z.string().trim().max(2000).optional(),
});

export const storyboardPlannerOutput = z
  .object({
    panels: z.array(storyboardPanelSchema).min(1),
  })
  .strict();

function normalizePanels(
  rawPanels: unknown,
  existingPanels?: StoryboardPanel[],
): StoryboardPanel[] {
  if (!Array.isArray(rawPanels) || rawPanels.length === 0) {
    throw new Error('Storyboard planner did not return any panels.');
  }
  const existingById = new Map((existingPanels ?? []).map((panel) => [panel.id, panel]));

  return rawPanels.map((item, idx) => {
    const raw = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const rawId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `pnl-${idx + 1}`;
    const existing = existingById.get(rawId);
    const numDuration = Number(raw.duration);

    return {
      id: rawId,
      label:
        typeof raw.label === 'string' && raw.label.trim()
          ? raw.label.trim().slice(0, 160)
          : `Panel ${String(idx + 1).padStart(2, '0')}`,
      beat:
        typeof raw.beat === 'string'
          ? raw.beat.trim().slice(0, 2000)
          : '',
      shotSize:
        typeof raw.shotSize === 'string' && raw.shotSize.trim()
          ? raw.shotSize.trim().slice(0, 40)
          : 'WS',
      lens:
        typeof raw.lens === 'string' && raw.lens.trim()
          ? raw.lens.trim().slice(0, 60)
          : '35mm',
      movement:
        typeof raw.movement === 'string' && raw.movement.trim()
          ? raw.movement.trim().slice(0, 80)
          : 'Static',
      dialogueCue:
        typeof raw.dialogueCue === 'string' && raw.dialogueCue.trim()
          ? raw.dialogueCue.trim().slice(0, 1000)
          : undefined,
      transition:
        typeof raw.transition === 'string' && raw.transition.trim()
          ? raw.transition.trim().slice(0, 40)
          : 'Cut',
      eyeline:
        typeof raw.eyeline === 'string' && raw.eyeline.trim()
          ? raw.eyeline.trim().slice(0, 80)
          : undefined,
      notes:
        typeof raw.notes === 'string'
          ? raw.notes.trim().slice(0, 2000)
          : '',
      duration:
        Number.isFinite(numDuration) && numDuration > 0
          ? Math.max(0.1, Math.min(300, Math.round(numDuration * 10) / 10))
          : 4,
      aspectRatio: existing?.aspectRatio,
      reference: existing?.reference,
      referenceAssetId: existing?.referenceAssetId,
      referenceVariantId: existing?.referenceVariantId,
      subjectAssetIds: existing?.subjectAssetIds,
      frame: existing?.frame,
      frameTakes: existing?.frameTakes,
      frameError: existing?.frameError,
      linkedPrevisId: existing?.linkedPrevisId,
      linkedShotId: existing?.linkedShotId,
    };
  });
}

const actionPace = /\b(action|chase|pursuit|race|racing|kinetic|rapid|fast[- ]paced|high[- ]octane|fight|crash|stunt|explosion|heist|adrenaline)\b/i;

/**
 * Panels for a fresh breakdown: an explicit "6-8 panels" in the director's words wins, otherwise the scene
 * length decides, cut faster for action (about 1.6 s a panel) than for drama (about 3.5 s).
 */
export function plannedPanelCount(input: Pick<z.infer<typeof storyboardPlannerInput>, 'targetPanels' | 'instruction' | 'direction' | 'scene'>) {
  if (input.targetPanels) return input.targetPanels;
  const words = [input.instruction, input.direction].filter(Boolean).join(' ');
  const range = words.match(/\b(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\s+(?:\w+\s+)?(?:panels|shots)\b/i);
  const single = words.match(/\b(\d{1,2})\s+(?:\w+\s+)?(?:panels|shots)\b/i);
  const clamp = (value: number) => Math.max(1, Math.min(16, Math.round(value)));
  if (range) return clamp((Number(range[1]) + Number(range[2])) / 2);
  if (single) return clamp(Number(single[1]));
  const duration = input.scene?.targetDurationSec;
  if (!duration) return 4;
  const fast = actionPace.test([words, input.scene?.objective, input.scene?.scriptAction].filter(Boolean).join(' '));
  return Math.max(3, Math.min(12, Math.round(duration / (fast ? 1.6 : 3.5))));
}

function panelForPlanning(panel: StoryboardPanel | undefined) {
  if (!panel) return undefined;
  const { id, label, aspectRatio, beat, shotSize, lens, movement, dialogueCue, transition, eyeline, notes, duration } = panel;
  return { id, label, aspectRatio, beat, shotSize, lens, movement, dialogueCue, transition, eyeline, notes, duration };
}

export const skillStoryboardPlanner: SkillDefinition<
  z.infer<typeof storyboardPlannerInput>,
  z.infer<typeof storyboardPlannerOutput>
> = {
  id: 'skill-storyboard-planner',
  name: 'Storyboard shot-breakdown planner',
  version: '1.0.0',
  description:
    'Breaks a Scene and its Script beats, blocking, 180-degree axis, Direction, and Assets into sequential storyboard panels.',
  inputSchema: storyboardPlannerInput,
  outputSchema: storyboardPlannerOutput,
  async execute(input, context) {
    const isRefining = !input.insertion && Boolean(input.currentPanels?.length && input.instruction);
    const planningInput = {
      ...input,
      currentPanels: input.currentPanels?.map(panelForPlanning),
      insertion: input.insertion && {
        previous: panelForPlanning(input.insertion.previous),
        next: panelForPlanning(input.insertion.next),
      },
    };
    const raw = await runModelJson<{ panels?: unknown[] }>(
      `${
        input.insertion
          ? 'Draft exactly one new storyboard panel for the gap between insertion.previous and insertion.next. A missing neighbor marks the start or end of the sequence. Respect the optional instruction and continuity of the neighboring panels. Return only the new panel.'
          : isRefining
          ? 'Refine the existing Storyboard panels according to the director instruction. Keep the same panel IDs and order. Do not add or remove panels.'
          : `Break this Scene into ${plannedPanelCount(input)} sequential Storyboard panels for a ${input.aspectRatio} animatic.`
      }\n` +
        `Respect the Scene's spatialLayout, cameraAxisNote (180-degree line), lightingSetup, continuity, scriptDialogue/scriptAction, Direction, and bound Assets.\n` +
        (input.insertion ? `Give the new panel its own plausible duration.\n` : `Make panel durations roughly sum toward scene.targetDurationSec when provided.\n`) +
        `Use concise film terminology: shotSize (EWS|WS|MS|MCU|CU|ECU|OTS|POV|Insert), lens (e.g. 24mm, 35mm, 50mm, 85mm), movement (Static|Push-In|Pull-Out|Pan|Tilt|Dolly|Tracking|Crane|Handheld|Orbit|Dolly Zoom|Whip Pan|Crash Zoom|Drone Dive|Chase), transition (Cut|Match Cut|J-Cut|L-Cut|Dissolve|Whip Pan|Smash Cut), eyeline (e.g. L -> R, R -> L, To Camera).\n` +
        `For action and chase sequences, cut like an action director: vary shot size every panel, mix wide geography shots with bumper, hood, wheel, under-car, side-mount and interior car rigs, low angles, dutch angles, drone dives, whip pans and crash zooms. Keep panels short (0.8 to 3 s) and keep screen direction consistent for each vehicle. Name the camera rig or angle in notes (e.g. "front bumper cam aimed at the truck", "dutch 20 degrees", "under-car cam", "heavy shake on impact").\n` +
        `When the Direction names a film camera approach (head-mounted or body POV cams, a creature's-eye view, bird's-eye or aerial coverage, a single rig), treat it as the film's signature coverage: build most panels around it, put the exact rig in notes (e.g. "head-mounted sparrow POV cam", "bird's-eye overhead looking straight down"), and use other angles only where geography or a reveal needs them.\n` +
        `For animals and other non-human subjects use their real scale and speed (a house sparrow is about 15 cm long and flies 8 to 12 m/s), and stage coverage at their eye level, on their back or head, or from above.\n` +
        `Give every panel one playable action with a visible start and end state. Name the primary subject, its position relative to a landmark, and the intended screen direction. Keep matching props and geography coherent across panels. Put only the line or cue that lands in this shot in dialogueCue.\n` +
        JSON.stringify(planningInput) +
        `\nReturn ONLY valid JSON matching:\n` +
        `{\n` +
        `  "panels": [\n` +
        `    {\n` +
        `      "id": "pnl-1",\n` +
        `      "label": "Panel 01: Establishing",\n` +
        `      "shotSize": "WS",\n` +
        `      "lens": "24mm",\n` +
        `      "movement": "Static",\n` +
        `      "duration": 4.0,\n` +
        `      "beat": "Visual action and framing description",\n` +
        `      "dialogueCue": "Optional spoken line or SFX cue",\n` +
        `      "transition": "Cut",\n` +
        `      "eyeline": "L -> R",\n` +
        `      "notes": "Lighting, composition, depth, and continuity notes"\n` +
        `    }\n` +
        `  ]\n` +
        `}`,
      context.modelEngine,
      { ...context, cwd: context.projectRoot, model: context.modelName },
    );

    if (input.insertion && raw.panels?.length !== 1) {
      throw new Error('The planner must return exactly one panel for an insertion. Try drafting the panel again.');
    }
    return {
      panels: normalizePanels(raw.panels, input.currentPanels),
    };
  },
};
