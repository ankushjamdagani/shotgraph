# Fitting a performance to a cue

Use this when the action in a good take happens too early. Supply a second take that can precede it, such as a character pausing to listen. The fitter tries different starting frames in each lead, then plays the response from frame zero. It preserves the shot length and source speed.

Run `node --import tsx scripts/fit-performance-cue.ts < observations.json`. Standard output contains either the proposed pair of source ranges or `null` if no pair qualifies. Invalid input fails the command. This offline tool reads numeric observations supplied by a caller. It never opens a project, invokes a provider or approves a take.

## Example

Generate a small synthetic fixture with the following command.

```sh
node --input-type=module > observations.json <<'JS'
const samples = n => Array.from({length: n}, () => ({usable: true, motion: 1}));
const response = {sha: 'a'.repeat(64), fps: 24, samples: samples(16)};
response.samples[3].motion = 21;
const lead = {
  sha: 'b'.repeat(64), fps: 24, samples: samples(20),
  joins: [{endExclusive: 19, difference: 2}],
};
console.log(JSON.stringify({
  frames: 24, cue: 18, tolerance: 2, radius: 2, minimumPeak: 10,
  minDifference: 0.2, maxDifference: 6, response, leads: [lead],
}));
JS
node --import tsx scripts/fit-performance-cue.ts < observations.json
```

The result uses lead frames 4–18 and response frames 0–8 inclusive. The action on response frame 3 lands at frame 18 of the assembled shot.

## Checking a sustained change

A blink or a flash of light may produce more motion than the intended reaction. For an independent check, run `node --import tsx scripts/fit-performance-cue.ts --verify` with this kind of input on standard input.

```json
{
  "minimum": 3,
  "threshold": 0.8,
  "margin": 0.1,
  "cuts": [2],
  "samples": [[0.9,0.6], null, [0.95,0.5], [0.7,0.9], [0.6,0.94], [0.6,0.96]]
}
```

Each pair contains similarities to the starting and desired final poses. A missing observation is `null`. The last segment must first show the starting pose and then sustain the final pose through the end for at least `minimum` frames. The stronger score must meet `threshold` and exceed the other by at least `margin`. A cut is the index of the first frame of the next segment. This example returns frame 3. Inconclusive evidence returns `null`. This check evaluates timing only and cannot override failed quality checks.

## Measurement contract

- Count frames from zero. `cue` is relative to the start of the shot. Set `tolerance` in frames. Use the same frame rate for both sources and the timeline.
- Supply the SHA-256 of each source as `sha`. Verify the bytes again before conforming a result. Source names and private paths are unnecessary.
- Provide one sample per decoded frame. Mark `usable` false when a frame fails a required quality check, including unwanted repeats. Measure `motion` over a consistent region and scale on both takes. Use `null` for missing observations. A camera move, a blink and an intentional reaction can produce similar measurements.
- Each motion measurement spans the center frame plus `radius` frames on either side. Samples reaching across a cut are ignored. Each segment needs at least 80% coverage inside the measurable region. The response peak must reach `minimumPeak` and exceed the lead peak.
- Measure each possible join between the lead at `endExclusive - 1` and the first response frame. Supply the measured difference in the same units as the join limits. For example, use mean absolute luma difference on a 0–255 scale. The positive minimum rejects duplicate endpoints. The maximum rejects conspicuous jumps. Calibrate these limits on the footage.

The fitter minimizes absolute timing error, then the difference at the join. Review the actual performance at full speed and step through the join. A numerical match cannot establish intent, expression or continuity.
