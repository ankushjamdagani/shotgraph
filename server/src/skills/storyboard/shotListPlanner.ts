import { parseShotFraming } from '../../domain/shotSpec.js';
import { scriptBeatSchema } from '../../domain/screenplay.js';
import { z } from 'zod';
import type { SkillDefinition } from '../core/types.js';
import { runModelJson } from '../../runners/modelRunner.js';
import { sceneContinuitySchema } from '../../domain/scene.js';
import { isSupportedProjectFps, rationalFrameRate } from '../../domain/timebase.js';
import { addAngle, COVERAGE_ROLES, coverageFramingForRole, SEEN_FROM, SHOT_TYPES, validateCoverage, shotPlanSchema, type CoverageRole, type ShotPlan } from '../../domain/storyboard.js';

export const shotListPlannerInput = z.object({
  scene: z
    .object({
      slugline: z.string().max(240).default(''),
      objective: z.string().max(1000).default(''),
      targetDurationSec: z.number().positive().max(3600).optional(),
      setting: z.object({
        location: z.string().max(2200).optional(),
        timeOfDay: z.string().max(60).optional(),
        weather: z.string().max(300).optional(),
        practicals: z.array(z.string().max(120)).max(20).optional(),
      }).optional(),
      continuity: sceneContinuitySchema.optional(),
      /** The director's Scene notes: intent to protect when choosing coverage. */
      notes: z.string().max(3000).optional(),
      elements: z.array(scriptBeatSchema).optional(),
      scriptDialogue: z.string().max(4000).optional(),
      scriptAction: z.string().max(4000).optional(),
    })
    .optional(),
  direction: z.string().trim().max(2000).optional(),
  assets: z
    .array(
      z.object({
        id: z.string().max(120).optional(),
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

/** People and props the model chose for a new shot. A list with nothing usable in it counts as no choice. */
function proposedSubjects(value: unknown, castIds: ReadonlySet<string> = new Set()): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const known = [...new Set(value.filter((id): id is string => typeof id === 'string' && castIds.has(id)))];
  return known.length || !value.length ? known : undefined;
}

function normalizePanels(
  rawPanels: unknown,
  exactFps: number,
  targetFrames: number | undefined,
  existingPanels?: ShotPlan[],
  elements?: { id: string }[],
  castIds?: ReadonlySet<string>,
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
          : plannedShotTitle(raw.action),
      action:
        typeof raw.action === 'string'
          ? raw.action.trim().slice(0, 2000)
          : '',
      ...plannerFraming(raw, coverage.coverage),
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
      subjectAssetIds: existing ? existing.subjectAssetIds : proposedSubjects(raw.subjectAssetIds, castIds),
      locationId: existing?.locationId,
      frame: existing?.frame,
      frameTakes: existing?.frameTakes,
      frameError: existing?.frameError,
      noCamera: existing?.noCamera,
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

// A coverage proposal keeps its role's framing (reaction is a CU, ots an MS with shoulder) unless it names its own.
function coverageFraming(panel: ShotPlan, proposal: Record<string, unknown>): ShotPlan {
  const { shotType: _named, seenFrom: _seen, ...rest } = proposal;
  const named = namedFraming(proposal);
  const seenFrom = named.seenFrom ?? panel.seenFrom;
  return {
    ...panel,
    ...rest,
    shotType: named.shotType ?? panel.shotType,
    ...(seenFrom ? { seenFrom } : {}),
  } as ShotPlan;
}

/** The size and viewpoint a model named, read from `shotType`/`seenFrom` or older free-text framing fields. */
function namedFraming(raw: Record<string, unknown>) {
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
  return parseShotFraming(text(raw.shotType), text(raw.shotSize), text(raw.seenFrom), text(raw.viewpoint));
}

function plannerFraming(raw: Record<string, unknown>, coverage?: CoverageRole) {
  const named = namedFraming(raw);
  const role = coverage && coverageFramingForRole[coverage];
  const seenFrom = named.seenFrom ?? role?.seenFrom;
  return {
    shotType: named.shotType ?? role?.shotType ?? (seenFrom ? 'MS' : 'WS'),
    ...(seenFrom ? { seenFrom } : {}),
  };
}

/** A row title from the shot's action: its first words, no number prefix. */
function plannedShotTitle(action: unknown) {
  const words = typeof action === 'string' ? action.trim().split(/\s+/).filter(Boolean).slice(0, 6) : [];
  return words.length ? words.join(' ').replace(/[.,;:]+$/, '') : 'Shot';
}

export function panelForPlanning(panel: ShotPlan | undefined) {
  if (!panel) return undefined;
  const { id, label, action, shotType, seenFrom, subjectAssetIds, lens, movement, transition, look, lookTarget, travel, beatIds, notes, duration } = panel;
  return { coverage: panel.coverage, coverageGroupId: panel.coverageGroupId, coverageDefault: panel.coverageDefault, id, label, action, shotType, seenFrom, subjectAssetIds, lens, movement, transition, look, lookTarget, travel, beatIds, notes, duration };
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
        `Return only JSON {"panels":[{"coverageGroupId":${JSON.stringify(group)},"coverage":"reaction","shotType":"CU","lens":"85mm","notes":"framing"}]}. ` +
        `Use roles ${COVERAGE_ROLES.join(', ')}, shot sizes ${SHOT_TYPES.join(', ')} and optional seenFrom (${SEEN_FROM.join(', ')}; omit for straight on). Return only new angles. ` +
        JSON.stringify({ ...input, currentPanels: refiningPanels.map(panelForPlanning) }),
        context.modelEngine, { ...context, cwd: context.projectRoot, model: context.modelName },
      );
      const proposals = z.object({ panels: z.array(shotPlanSchema.pick({
        coverageGroupId: true, lens: true, movement: true, notes: true, label: true,
      }).extend({ coverageGroupId: z.literal(group), coverage: z.enum(COVERAGE_ROLES), shotType: z.string().optional(), seenFrom: z.string().optional() }).strip()).min(1).max(3) }).parse(raw);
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
        `Respect the Scene's setting (location, time of day, weather, practicals), continuity, Scene notes, scriptDialogue/scriptAction, Direction, and bound Assets.\n` +
        `Let cut lengths follow the beats. Hold establishing shots and emotional beats long enough to read, and snap through action when the beat calls for it.\n` +
        `Choose a positive whole frame count for each panel. Report duration in seconds as frames / ${exactFps}, with at least 9 decimal places for non-terminating values.\n` +
        (targetFrames === undefined ? '' : `The panel frame counts must sum to exactly ${targetFrames} frames. Count only ungrouped panels and coverageDefault angles. Keep existing coverage fields.\n`) +
        `Use concise film terminology: shotType (${SHOT_TYPES.join('|')}), optional seenFrom (${SEEN_FROM.join('|')}; omit for straight on; list the shoulder or wearer first in subjectAssetIds), lens (e.g. 24mm, 35mm, 50mm, 85mm), movement (Static|Push-In|Pull-Out|Pan Left|Pan Right|Tilt Up|Tilt Down|Dolly|Tracking|Crane Up|Crane Down|Handheld|Orbit|Dolly Zoom|Whip Pan|Crash Zoom|Drone Dive|Chase), transition (Cut|Match Cut|J-Cut|L-Cut|Dissolve|Whip Pan|Smash Cut), look (gaze), lookTarget (who or what), travel (motion, independent of gaze, e.g. running screen-right while looking back screen-left). Use "still" when the lead is stationary. Set beatIds to the scene.elements IDs covered by each panel in screenplay order. Never invent IDs.\n` +
        `Do not name the shot size, lens or camera move in action; they have their own fields.\n` +
        `For action and chase sequences, cut like an action director: vary shot size every panel, mix wide geography shots with bumper, hood, wheel, under-car, side-mount and interior car rigs, low angles, dutch angles, drone dives, whip pans and crash zooms. Keep screen direction consistent for each vehicle. Name the camera rig or angle in notes (e.g. "front bumper cam aimed at the truck", "dutch 20 degrees", "under-car cam", "heavy shake on impact").\n` +
        `When the Direction names a film camera approach (head-mounted or body POV cams, a creature's-eye view, bird's-eye or aerial coverage, a single rig), treat it as the film's signature coverage: build most panels around it, put the exact rig in notes (e.g. "head-mounted sparrow POV cam", "bird's-eye overhead looking straight down"), and use other angles only where geography or a reveal needs them.\n` +
        `For animals and other non-human subjects use their real scale and speed (a house sparrow is about 15 cm long and flies 8 to 12 m/s), and stage coverage at their eye level, on their back or head, or from above.\n` +
        `Give every panel one playable action with a visible start and end state. Name the primary subject, its position relative to a landmark, and the intended screen direction. Keep matching props and geography coherent across panels.\n` +
        `Write action as what happens in the story world and how it is framed. The Direction's look, render style and medium (e.g. stop-motion, 16mm, anime, tactile miniature) are applied when frames are drawn; never write them into action or notes.\n` +
        `When assets have ids, subjectAssetIds lists the ids of the people and props in frame, the main one first. Use [] when none are, and leave it out when all of them are. Never list a place.\n` +
        JSON.stringify(planningInput) +
        `\nReturn ONLY valid JSON matching:\n` +
        `{\n` +
        `  "panels": [\n` +
        `    {\n` +
        `      "id": "pnl-1",\n` +
        `      "label": "Establishing",\n` +
        `      "shotType": "WS",\n` +
        `      "lens": "24mm",\n` +
        `      "movement": "Static",\n` +
        `      "duration": ${Math.round(4 * exactFps) / exactFps},\n` +
        `      "action": "Visual action and framing description",\n` +
        `      "transition": "Cut",\n` +
        `      "beatIds": [], "subjectAssetIds": ["asset id"], "lookTarget": "door", "travel": "R->L",\n` +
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
      panels: normalizePanels(raw.panels, exactFps, targetFrames, refiningPanels?.length ? refiningPanels : undefined, input.scene?.elements,
        new Set(input.assets?.flatMap(asset => asset.id && asset.category !== 'environment' ? [asset.id] : []))),
    };
  },
};
