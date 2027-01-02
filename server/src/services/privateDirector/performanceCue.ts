import { z } from 'zod';

const frame = z.number().int().nonnegative().safe();
const strength = z.number().finite().nonnegative();
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const observation = z.object({
  usable: z.boolean(),
  motion: strength.nullable(),
});
const source = z.object({
  sha: digest,
  fps: z.number().positive().finite(),
  samples: z.array(observation).min(1),
});
const lead = source.extend({
  // Each seam was measured against the first frame of this particular response.
  joins: z.array(z.object({ endExclusive: frame.positive(), difference: strength })),
});
const request = z.object({
  frames: frame.positive(),
  cue: frame,
  tolerance: frame,
  radius: frame,
  minimumPeak: strength.positive(),
  minDifference: strength.positive(),
  maxDifference: strength,
  response: source,
  leads: z.array(lead).min(1),
});

type Sample = z.infer<typeof observation>;
type Span = { sha: string; from: number; frames: number };
export type PerformanceEdit = {
  parts: [Span, Span];
  eventFrame: number;
  deltaFrames: number;
  difference: number;
};

const similarity = z.number().finite().min(-1).max(1);
const targetEvidence = z.object({
  samples: z.array(z.tuple([similarity, similarity]).nullable()).min(1),
  minimum: frame.positive(),
  threshold: similarity,
  margin: strength.positive(),
  cuts: z.array(frame).default([]),
});

/** Verify a sustained change in pose independently of peak motion. The inputs
 * are similarities to [starting pose, target pose] on each delivered frame.
 * Require a visible change within a shot, not a new pose introduced by a cut.
 */
export function settledTargetFrame(input: unknown): number | undefined {
  const { samples, minimum, threshold, margin, cuts } = targetEvidence.parse(input);
  if (cuts.some(cut => cut === 0 || cut >= samples.length)) throw Error('Unexpected cut position.');
  const lastCut = cuts.reduce((last, cut) => Math.max(last, cut), 0);
  let start: number | undefined;
  let sawOrigin = false;
  for (let i = lastCut; i < samples.length; i++) {
    const pair = samples[i];
    if (pair && pair[0] >= threshold && pair[0] - pair[1] >= margin) sawOrigin = true;
    if (pair && pair[1] >= threshold && pair[1] - pair[0] >= margin) {
      start ??= i;
    } else {
      start = undefined;
    }
  }
  if (sawOrigin && start !== undefined && samples.length - start >= minimum) return start;
}

// A sample uses a window [i - radius, i + radius]. Ignore any window touching
// the other shot. An edit can otherwise look like the strongest performance.
function peak(samples: Sample[], from: number, to: number, radius: number) {
  if (to > samples.length || from < 0 || to - from <= 2 * radius) return;
  for (let i = from; i < to; i++) if (!samples[i].usable) return;
  let best = -1;
  let value = -1;
  let observed = 0;
  for (let i = from + radius; i < to - radius; i++) {
    const motion = samples[i].motion;
    if (motion === null) continue;
    observed++;
    if (motion > value) {
      value = motion;
      best = i;
    }
  }
  if (observed < 0.8 * (to - from - 2 * radius)) return;
  return { value, frame: best - from };
}

/** Place the start of a reaction after a contiguous listening pose.
 * Times are zero-based frames relative to this shot. No interpolation or repeats.
 * The result is a proposal for review, never an automatic take approval.
 */
export function fitPerformanceCue(input: unknown): PerformanceEdit | undefined {
  const { frames, cue, tolerance, radius, minimumPeak, minDifference, maxDifference, response, leads } = request.parse(input);
  if (cue >= frames || minDifference >= maxDifference) throw Error('Invalid cue or join limits.');
  let best: PerformanceEdit | undefined;
  const reactions = new Map<number, ReturnType<typeof peak>>();
  for (const hold of leads) {
    if (hold.fps !== response.fps || hold.sha === response.sha) continue;
    for (const { endExclusive: end, difference } of hold.joins) {
      if (end > hold.samples.length || difference < minDifference || difference > maxDifference) continue;
      const first = Math.max(2 * radius + 1, frames - response.samples.length);
      const last = Math.min(end, frames - 2 * radius - 1, cue + tolerance - radius);
      for (let split = first; split <= last; split++) {
        if (!reactions.has(split)) reactions.set(split, peak(response.samples, 0, frames - split, radius));
        const reaction = reactions.get(split);
        if (!reaction || reaction.value < minimumPeak) continue;
        const eventFrame = split + reaction.frame;
        const deltaFrames = eventFrame - cue;
        const error = Math.abs(deltaFrames);
        if (error > tolerance) continue;
        const still = peak(hold.samples, end - split, end, radius);
        if (!still || still.value >= reaction.value) continue;
        if (best && (error > Math.abs(best.deltaFrames) ||
            (error === Math.abs(best.deltaFrames) && difference >= best.difference))) continue;
        best = {
          parts: [
            { sha: hold.sha, from: end - split, frames: split },
            { sha: response.sha, from: 0, frames: frames - split },
          ],
          eventFrame, deltaFrames, difference,
        };
      }
    }
  }
  return best;
}
