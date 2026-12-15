import { parseViewpoint } from '../../domain/storyboard.js';
import { parseShotSize } from '../../domain/shotSpec.js';
import { scriptBeatSchema } from '../../domain/screenplay.js';
import { z } from 'zod';
import type { SkillDefinition } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';
import {
  sceneBlockingSchema,
  sceneContinuitySchema,
  sceneEnvironmentSchema,
} from '../../domain/scene.js';
import { isSupportedProjectFps, rationalFrameRate } from '../../domain/timebase.js';
import { addAngle, COVERAGE_ROLES, validateCoverage, shotPlanSchema, type ShotPlan } from '../../domain/storyboard.js';

export const shotListPlannerInput = z.object({
  scene: z
    .object({
      slugline: z.string().max(240).default(''),
      objective: z.string().max(1000).default(''),
      targetDurationSec: z.number().positive().max(3600).optional(),
      environment: sceneEnvironmentSchema.optional(),
      blocking: sceneBlockingSchema.optional(),
      continuity: sceneContinuitySchema.optional(),
      elements: z.array(scriptBeatSchema).optional(),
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
  fps: z.number().refine(isSupportedProjectFps, 'Use a supported project frame rate.'),
  aspectRatio: z.string().trim().max(40).default('16:9'),
  targetPanels: z.number().int().min(1).max(16).optional(),
  coveragePlanId: z.string().min(1).optional(),
  currentPanels: z.array(shotPlanSchema).optional(),
  insertion: z.object({ previous: shotPlanSchema.optional(), next: shotPlanSchema.optional() }).optional(),
  instruction: z.string().trim().max(2000).optional(),
});

export const shotListPlannerOutput = z
  .object({
    panels: z.array(shotPlanSchema).min(1),
  })
  .strict();

function normalizePanels(
  rawPanels: unknown,
  exactFps: number,
  targetFrames: number | undefined,
  existingPanels?: ShotPlan[],
  elements?: { id: string }[],
): ShotPlan[] {
  if (!Array.isArray(rawPanels) || rawPanels.length === 0) {
    throw new Error('Shot list planner did not return any shot plans.');
  }
  if (existingPanels && rawPanels.length !== existingPanels.length) {
    throw new Error('Shot list refinement must keep the same shot plan IDs and order.');
  }
  let totalFrames = 0;

  const panels = rawPanels.map((item, idx) => {
    const raw = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const rawId = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : `pnl-${idx + 1}`;
    const existing = existingPanels?.[idx];
    if (existing && raw.id !== existing.id) {
      throw new Error('Shot list refinement must keep the same shot plan IDs and order.');
    }
    const duration = raw.duration;
    if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 || duration > 300) {
      throw new Error(`Shot plan ${rawId} needs a positive duration in seconds, up to 300.`);
    }
    const framePosition = duration * exactFps;
    const frames = Math.round(framePosition);
    // Allow decimal serialization error while rejecting any subframe timing.
    if (frames < 1 || Math.abs(framePosition - frames) > 0.000001) {
      throw new Error(`Shot plan ${rawId} duration must be a whole number of project frames.`);
    }
    const coverage = existing ?? shotPlanSchema.pick({
      coverage: true, coverageGroupId: true, coverageDefault: true,
    }).strip().parse(raw);
    if (!coverage.coverageGroupId || coverage.coverageDefault) totalFrames += frames;

    return {
      id: rawId,
      coverage: coverage.coverage,
      coverageGroupId: coverage.coverageGroupId,
      coverageDefault: coverage.coverageDefault,
      label:
        typeof raw.label === 'string' && raw.label.trim()
          ? raw.label.trim().slice(0, 160)
          : `Panel ${String(idx + 1).padStart(2, '0')}`,
      action:
        typeof raw.action === 'string'
          ? raw.action.trim().slice(0, 2000)
          : '',
      ...plannerFraming(raw),
      lens:
        typeof raw.lens === 'string' && raw.lens.trim()
          ? raw.lens.trim().slice(0, 60)
          : '35mm',
      movement:
        typeof raw.movement === 'string' && raw.movement.trim()
          ? raw.movement.trim().slice(0, 80)
          : 'Static',
      transition:
        typeof raw.transition === 'string' && raw.transition.trim()
          ? raw.transition.trim().slice(0, 40)
          : 'Cut',
      beatIds: existing ? existing.beatIds : elements?.map(beat => beat.id)
        .filter(id => Array.isArray(raw.beatIds) && raw.beatIds.includes(id)),
      continuityBreaks: existing?.continuityBreaks,
      lookTarget: typeof raw.lookTarget === 'string' ? raw.lookTarget.trim().slice(0, 160) : undefined,
      travel: typeof raw.travel === 'string' ? raw.travel.trim().slice(0, 80) : undefined,
      look:
        typeof raw.look === 'string' && raw.look.trim()
          ? raw.look.trim().slice(0, 80)
          : undefined,
      notes:
        typeof raw.notes === 'string'
          ? raw.notes.trim().slice(0, 2000)
          : '',
      duration: frames / exactFps,
      endFrame: existing?.endFrame,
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
  if (targetFrames !== undefined && totalFrames !== targetFrames) {
    throw new Error(`Shot list durations total ${totalFrames} frames. Expected exactly ${targetFrames} frames.`);
  }
  return validateCoverage(panels, existingPanels);
}

const actionPace = /\b(action|chase|pursuit|race|racing|kinetic|rapid|fast[- ]paced|high[- ]octane|fight|crash|stunt|explosion|heist|adrenaline)\b/i;

/**
 * Panels for a fresh breakdown: an explicit "6-8 panels" in the director's words wins, otherwise the scene
 * length decides, cut faster for action (about 1.6 s a panel) than for drama (about 3.5 s).
 */
export function plannedPanelCount(input: Pick<z.infer<typeof shotListPlannerInput>, 'targetPanels' | 'instruction' | 'direction' | 'scene'>) {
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

// A coverage proposal keeps its role's framing (reaction is a CU, ots an MS) unless it names its own.
function coverageFraming(panel: ShotPlan, proposal: Record<string, unknown>): ShotPlan {
  const framing = plannerFraming(proposal);
  const named = typeof proposal.shotSize === 'string' && Boolean(parseShotSize(proposal.shotSize));
  return {
    ...panel, ...proposal,
    viewpoint: framing.viewpoint ?? panel.viewpoint,
    viewpointSubject: framing.viewpointSubject ?? panel.viewpointSubject,
    shotSize: named ? framing.shotSize : panel.shotSize,
  } as ShotPlan;
}

function plannerFraming(raw: Record<string, unknown>) {
  const text = typeof raw.shotSize === 'string' ? raw.shotSize : '';
  const viewpoint: ShotPlan['viewpoint'] = raw.viewpoint === 'standard' || raw.viewpoint === 'ots' || raw.viewpoint === 'pov'
    ? raw.viewpoint : parseViewpoint(text) ?? parseViewpoint(String(raw.coverage ?? ''));
  return {
    viewpoint,
    viewpointSubject: typeof raw.viewpointSubject === 'string' ? raw.viewpointSubject.trim().slice(0, 160) : undefined,
    shotSize: parseShotSize(text) ?? (viewpoint === 'pov' ? undefined : viewpoint === 'ots' ? 'MS' : 'WS'),
  };
}

function panelForPlanning(panel: ShotPlan | undefined) {
  if (!panel) return undefined;
  const { id, label, aspectRatio, action, viewpoint, viewpointSubject, shotSize, lens, movement, transition, look, lookTarget, travel, beatIds, notes, duration } = panel;
  return { coverage: panel.coverage, coverageGroupId: panel.coverageGroupId, coverageDefault: panel.coverageDefault, id, label, aspectRatio, action, viewpoint, viewpointSubject, shotSize, lens, movement, transition, look, lookTarget, travel, beatIds, notes, duration };
}

export const shotListPlanner: SkillDefinition<
  z.infer<typeof shotListPlannerInput>,
  z.infer<typeof shotListPlannerOutput>
> = {
  id: 'shotListPlanner',
  name: 'Storyboard shot-breakdown planner',
  version: '1.0.0',
  description:
    'Breaks a Scene and its Script beats, blocking, 180-degree axis, Direction, and Assets into sequential shot plans.',
  inputSchema: shotListPlannerInput,
  outputSchema: shotListPlannerOutput,
  async execute(input, context) {
    const refiningPanels = !input.insertion && input.instruction ? input.currentPanels : undefined;
    const exactFps = rationalFrameRate(input.fps).exactFps;
    if (input.coveragePlanId) {
      const source = refiningPanels?.find(panel => panel.id === input.coveragePlanId);
      if (!source || !refiningPanels) throw new Error('Select a shot plan to suggest coverage.');
      const group = source.coverageGroupId ?? source.id;
      const raw = await runModelJson<unknown>(
        `Propose one to three distinct alternate angles for this beat. Preserve staging, screen direction and action. ` +
        `Return only JSON {"panels":[{"coverageGroupId":${JSON.stringify(group)},"coverage":"reaction","shotSize":"CU","lens":"85mm","notes":"framing"}]}. ` +
        `Use roles ${COVERAGE_ROLES.join(', ')}. Name the wearer or foreground shoulder in viewpointSubject for pov or ots. Return only new angles. ` +
        JSON.stringify({ ...input, currentPanels: refiningPanels.map(panelForPlanning) }),
        context.modelEngine, { ...context, cwd: context.projectRoot, model: context.modelName },
      );
      const proposals = z.object({ panels: z.array(shotPlanSchema.pick({
        coverageGroupId: true, shotSize: true, viewpoint: true, viewpointSubject: true, lens: true, movement: true, notes: true, label: true,
      }).extend({ coverageGroupId: z.literal(group), coverage: z.enum(COVERAGE_ROLES) }).strip()).min(1).max(3) }).parse(raw);
      let panels = refiningPanels;
      for (const proposal of proposals.panels.reverse()) {
        const id = crypto.randomUUID();
        panels = addAngle(panels, source, proposal.coverage, id).map(panel =>
          panel.id === id ? coverageFraming(panel, proposal) : panel);
      }
      return { panels: validateCoverage(panels, refiningPanels) };
    }
    const targetSec = input.scene?.targetDurationSec;
    // Scene budgets are in seconds. Round the budget once onto the project frame grid.
    const targetFrames = !input.insertion && targetSec !== undefined
      ? Math.max(1, Math.round(targetSec * exactFps))
      : undefined;
    const planningInput = {
      ...input,
      ...(input.scene?.elements
        ? {
            scene: {
              ...input.scene,
              elements: input.scene.elements.map((el) =>
                el.kind === 'dialogue'
                  ? { id: el.id, kind: el.kind, speaker: el.speaker, line: el.line, ...(el.delivery !== undefined ? { delivery: el.delivery } : {}), channel: el.channel }
                  : el,
              ),
            },
          }
        : {}),
      currentPanels: input.currentPanels?.map(panelForPlanning),
      insertion: input.insertion && {
        previous: panelForPlanning(input.insertion.previous),
        next: panelForPlanning(input.insertion.next),
      },
    };
    const raw = await runModelJson<{ panels?: unknown[] }>(
      `${
        input.insertion
          ? 'Draft exactly one new shot plan for the gap between insertion.previous and insertion.next. A missing neighbor marks the start or end of the sequence. Respect the optional instruction and continuity of the neighboring panels. Return only the new panel.'
          : refiningPanels?.length
          ? 'Refine the existing Shot plans according to the director instruction. Keep the same panel IDs, beatIds and order. Do not add or remove panels.'
          : `Break this Scene into ${plannedPanelCount(input)} sequential Shot plans for a ${input.aspectRatio} animatic.`
      }\n` +
        `Respect the Scene's spatialLayout, directionNote (180-degree line), lightingSetup, continuity, scriptDialogue/scriptAction, Direction, and bound Assets.\n` +
        `Let cut lengths follow the beats. Hold establishing shots and emotional beats long enough to read, and snap through action when the beat calls for it.\n` +
        `Choose a positive whole frame count for each panel. Report duration in seconds as frames / ${exactFps}, with at least 9 decimal places for non-terminating values.\n` +
        (targetFrames === undefined ? '' : `The panel frame counts must sum to exactly ${targetFrames} frames. Count only ungrouped panels and coverageDefault angles. Keep existing coverage fields.\n`) +
        `Use concise film terminology: shotSize (EWS|WS|MS|MCU|CU|ECU|Insert), viewpoint (standard|pov|ots), viewpointSubject (name the POV wearer or foreground shoulder for ots), lens (e.g. 24mm, 35mm, 50mm, 85mm), movement (Static|Push-In|Pull-Out|Pan|Tilt|Dolly|Tracking|Crane|Handheld|Orbit|Dolly Zoom|Whip Pan|Crash Zoom|Drone Dive|Chase), transition (Cut|Match Cut|J-Cut|L-Cut|Dissolve|Whip Pan|Smash Cut), look (gaze), lookTarget (who or what), travel (motion, independent of gaze, e.g. running screen-right while looking back screen-left). Use "still" when the lead is stationary. Set beatIds to the scene.elements IDs covered by each panel in screenplay order. Never invent IDs.\n` +
        `For action and chase sequences, cut like an action director: vary shot size every panel, mix wide geography shots with bumper, hood, wheel, under-car, side-mount and interior car rigs, low angles, dutch angles, drone dives, whip pans and crash zooms. Keep screen direction consistent for each vehicle. Name the camera rig or angle in notes (e.g. "front bumper cam aimed at the truck", "dutch 20 degrees", "under-car cam", "heavy shake on impact").\n` +
        `When the Direction names a film camera approach (head-mounted or body POV cams, a creature's-eye view, bird's-eye or aerial coverage, a single rig), treat it as the film's signature coverage: build most panels around it, put the exact rig in notes (e.g. "head-mounted sparrow POV cam", "bird's-eye overhead looking straight down"), and use other angles only where geography or a reveal needs them.\n` +
        `For animals and other non-human subjects use their real scale and speed (a house sparrow is about 15 cm long and flies 8 to 12 m/s), and stage coverage at their eye level, on their back or head, or from above.\n` +
        `Give every panel one playable action with a visible start and end state. Name the primary subject, its position relative to a landmark, and the intended screen direction. Keep matching props and geography coherent across panels.\n` +
        `Write action as what happens in the story world and how it is framed. The Direction's look, render style and medium (e.g. stop-motion, 16mm, anime, tactile miniature) are applied when frames are drawn; never write them into action or notes.\n` +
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
        `      "duration": ${Math.round(4 * exactFps) / exactFps},\n` +
        `      "action": "Visual action and framing description",\n` +
        `      "transition": "Cut",\n` +
        `      "beatIds": [], "lookTarget": "door", "travel": "R->L",\n` +
        `      "look": "L -> R",\n` +
        `      "notes": "Lighting, composition, depth, and continuity notes"\n` +
        `    }\n` +
        `  ]\n` +
        `}`,
      context.modelEngine,
      { ...context, cwd: context.projectRoot, model: context.modelName },
    );

    if (input.insertion && raw.panels?.length !== 1) {
      throw new Error('The planner must return exactly one shot plan for an insertion. Try drafting the plan again.');
    }
    return {
      panels: normalizePanels(raw.panels, exactFps, targetFrames, refiningPanels?.length ? refiningPanels : undefined, input.scene?.elements),
    };
  },
};
