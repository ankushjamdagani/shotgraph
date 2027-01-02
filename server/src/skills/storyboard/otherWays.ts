import { z } from 'zod';
import { planCast, shotPlaceId } from '../../domain/assets.js';
import { beatsForPanel } from '../../domain/beatTiming.js';
import { fitDuration, spokenLength } from '../../domain/dialogueFit.js';
import { PLAN_MOVES, resolvePlanMove } from '../../domain/planMoves.js';
import { scriptSceneOf, shotPlannerInput } from '../../domain/shotPlannerInput.js';
import { parseShotFraming } from '../../domain/shotSpec.js';
import { coverageStacks, SHOT_TYPES, type ShotPlan, type ShotType } from '../../domain/storyboard.js';
import { frameRate, framesToSeconds } from '../../domain/timeline.js';
import { defaultLanguageEngine, runModelJson } from '../../runners/modelRunner.js';
import { resolveOllamaModel } from '../../runners/ollamaRunner.js';
import { generationBudget, generationFailure } from '../../services/generationPolicy.js';
import type { FilmProject, VersionNode } from '../../services/projectService.js';
import { panelForPlanning } from './shotListPlanner.js';

export const waysRequest = z.object({
  direction: z.string().max(1000).default(''),
  previous: z.array(z.string().max(60)).max(12).default([]),
  modelEngine: z.enum(['antigravity-cli', 'codex-cli', 'claude-cli', 'ollama']).optional(),
  modelName: z.string().trim().max(200).optional(),
});

export type Way = Pick<ShotPlan, 'action' | 'notes' | 'seenFrom'> & {
  title: string;
  shotType: ShotType;
  movement: string;
  duration: number;
};

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const unusable = 'The model returned no usable ways to film this shot.';

export function parseWays(answer: unknown, plan: ShotPlan, people: number, fps: number, needSec: number): Way[] {
  const rows = answer && typeof answer === 'object' && 'ways' in answer ? answer.ways : undefined;
  const ways: Way[] = [];
  const minimum = fitDuration(Math.max(0.5, needSec), fps);
  const maximum = framesToSeconds(Math.floor(300 * frameRate(fps)), fps);
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== 'object') continue;
    const title = text(row.title).slice(0, 60);
    const action = text(row.action).slice(0, 2000);
    const notes = text(row.notes).slice(0, 3100);
    const { shotType, seenFrom } = parseShotFraming(text(row.shotType), text(row.seenFrom));
    if (!title || !action || !shotType) continue;
    if ((seenFrom === 'shoulder' && people < 2) || (seenFrom === 'eyes' && !people)) continue;
    const movement = resolvePlanMove(text(row.movement)).choice?.label ?? resolvePlanMove(undefined).label;
    if (shotType === plan.shotType && seenFrom === plan.seenFrom && movement === resolvePlanMove(plan.movement).label
      && action === plan.action.trim() && notes === plan.notes.trim()) continue;
    if (ways.some(way => way.shotType === shotType && way.seenFrom === seenFrom && way.movement === movement
      && way.action === action && way.notes === notes)) continue;
    const seconds = Number.isFinite(row.duration) ? row.duration : plan.duration ?? 4;
    const duration = Math.min(maximum, Math.max(minimum, fitDuration(seconds, fps)));
    ways.push({ title, action, notes, shotType, seenFrom, movement, duration });
    if (ways.length === 3) break;
  }
  if (!ways.length) throw new Error(unusable);
  return ways;
}

export async function otherWays(project: FilmProject, scene: VersionNode, plan: ShotPlan, body: z.infer<typeof waysRequest>, signal: AbortSignal) {
  const stacks = coverageStacks(scene.shotList ?? []);
  const index = stacks.findIndex(stack => stack.includes(plan));
  const lead = stacks[index][0];
  const elements = scriptSceneOf(project, scene)?.elements ?? [];
  const { needSec } = spokenLength(lead, elements);
  if (fitDuration(needSec, project.fps) > 300) throw new Error('The spoken lines need more than 300 seconds.');
  const cast = planCast(project, scene, plan).map(({ asset }) => ({ name: asset.name, category: asset.category }));
  const people = cast.filter(member => member.category === 'character').length;
  const describe = (shot?: ShotPlan) => shot && ({ ...panelForPlanning(shot), place: project.assets?.[shotPlaceId(project, scene, shot) ?? '']?.name });
  const prompt = [
    'Suggest exactly three other ways to film this shot. Change how we see the moment, never what happens.',
    'Each must differ clearly from the plan and the others. Keep the people, place, spoken lines and events. Match the adjacent shots and screen direction.',
    'Suggest different ones from the previous titles. Follow the user wish within these rules.',
    'Return only JSON {"ways":[{"title":"...","action":"...","notes":"...","shotType":"CU","movement":"static","duration":4}]}.',
    'Give each a title of 2 to 4 plain words, with a capital letter only at the start and in names. In action describe what happens in one or two sentences, at most 35 words, without naming size, lens or camera movement. Do not repeat what the other shots already show.',
    'In notes keep light, mood and continuity that must match, dropping the old framing. Omit film look and medium from both fields.',
    'shotType: ' + SHOT_TYPES.join(', ') + '. Omit seenFrom for straight on, or set it to shoulder (needs two people) or eyes (needs one).',
    'movement: ' + PLAN_MOVES.map(move => move.id).join(', ') + '. Give duration in seconds (0.5 to 300) on whole frames, long enough for dialogue.',
    JSON.stringify({ ...shotPlannerInput(project, scene), before: describe(stacks[index - 1]?.[0]), shot: describe(plan),
      after: describe(stacks[index + 1]?.[0]), cast, covered: beatsForPanel(lead, elements).map(beat =>
        beat.kind === 'dialogue' ? { id: beat.id, speaker: beat.speaker, line: beat.line } : beat),
      minimumSeconds: needSec, wish: body.direction, previous: body.previous }),
  ].join('\n');
  const engine = body.modelEngine ?? await defaultLanguageEngine();
  const start = Date.now();
  let answer: unknown;
  try {
    const model = engine === 'ollama' ? await resolveOllamaModel(body.modelName) : body.modelName;
    signal.throwIfAborted();
    answer = await runModelJson(prompt, engine, { model, signal, timeoutMs: generationBudget('story', engine) });
  } catch (error) {
    const { code } = generationFailure(error, engine, Date.now() - start);
    throw new Error(code === 'INVALID_JSON' ? unusable : code === 'TIMEOUT' ? 'The model took too long to answer.' : 'The selected model could not answer this request.');
  }
  return parseWays(answer, plan, people, project.fps, needSec);
}
