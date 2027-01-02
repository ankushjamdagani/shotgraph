import { beforeEach, expect, it, vi } from 'vitest';
import { spokenLength } from '../src/domain/dialogueFit.js';
import { scriptBeatSchema } from '../src/domain/screenplay.js';
import { otherWays, parseWays } from '../src/skills/storyboard/otherWays.js';
import { runModelJson } from '../src/runners/modelRunner.js';

vi.mock('../src/runners/modelRunner.js', () => ({ defaultLanguageEngine: vi.fn(), runModelJson: vi.fn() }));
beforeEach(() => vi.mocked(runModelJson).mockReset());

const plan = { id: 'a', action: 'Mara waits.', notes: '', shotType: 'WS' as const, beatIds: ['line'] };
const way = { title: 'Across the room', action: 'Mara waits alone.', shotType: 'close-up', seenFrom: 'OTS', movement: 'push_in', duration: 0.2 };

it('reads framing and move labels and requires enough people for each viewpoint', () => {
  const eyes = { ...way, seenFrom: 'POV', movement: 'unknown' };
  expect(parseWays({ ways: [way, eyes] }, plan, 2, 24, 0)).toMatchObject([
    { shotType: 'CU', seenFrom: 'shoulder', movement: 'Push in', duration: 0.5 },
    { seenFrom: 'eyes', movement: 'Still' },
  ]);
  expect(parseWays({ ways: [way, eyes] }, plan, 1, 24, 0)).toHaveLength(1);
  expect(() => parseWays({ ways: [eyes] }, plan, 0, 24, 0)).toThrow(/no usable ways/);
});

it('fits covered speech on whole frames and respects both bounds', () => {
  const line = scriptBeatSchema.parse({ id: 'line', kind: 'dialogue', speakerId: 'm', speaker: 'Mara', line: 'Shall we wait for him here?' });
  const { needSec } = spokenLength(plan, [line]);
  const [short, long] = parseWays({ ways: [way, { ...way, movement: 'tracking', duration: 401 }] }, plan, 2, 24, needSec);
  expect(short.duration).toBe(58 / 24);
  expect(long.duration).toBe(300);
});

it('skips malformed and unchanged ways even if length differs, and caps results', () => {
  const bad = [null, {}, { ...way, title: ' ' }, { ...way, action: '' }, { ...plan, title: 'Same again', duration: 6 }];
  expect(() => parseWays({ ways: bad }, plan, 2, 24, 0)).toThrow(/no usable ways/);
  expect(parseWays({ ways: [...bad, way, way] }, plan, 2, 24, 0)).toHaveLength(1);
  const ways = ['static', 'push_in', 'tracking', 'orbit'].map(movement => ({ ...way, movement }));
  expect(parseWays({ ways }, plan, 2, 24, 0)).toHaveLength(3);
});

it('tells the model the lines of the lead angle, the neighbours and the wish', async () => {
  const line = scriptBeatSchema.parse({ id: 'line', kind: 'dialogue', speakerId: 'm', speaker: 'Mara', line: 'Shall we wait for him here?' });
  const shot = (id: string, rest = {}) => ({ id, action: `Action ${id}`, notes: '', shotType: 'WS' as const, duration: 2, ...rest });
  const angle = shot('angle', { coverageGroupId: 'g', coverage: 'single' });
  const scene = { id: 's', stage: 'scene', parentId: 'script', artifacts: { scriptSceneId: 'one' }, shotList: [
    shot('before'), shot('lead', { coverageGroupId: 'g', coverage: 'master', coverageDefault: true, beatIds: ['line'] }), angle, shot('after'),
  ] };
  const project = { id: 'p', fps: 24, assets: {}, nodes: { s: scene, script: { id: 'script', artifacts: { scenes: [{ id: 'one', elements: [line] }] } } } };
  const ask = (signal = new AbortController().signal) => otherWays(project as never, scene as never, angle as never,
    { direction: 'Lonelier', previous: ['From the door'], modelEngine: 'codex-cli' }, signal);
  vi.mocked(runModelJson).mockResolvedValue({ ways: [{ ...way, seenFrom: undefined }] });
  const [only] = await ask();
  expect(only.duration).toBe(58 / 24);
  const prompt = vi.mocked(runModelJson).mock.calls[0][0];
  const sent = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1));
  expect(sent).toMatchObject({ before: { id: 'before' }, shot: { id: 'angle' }, after: { id: 'after' }, covered: [{ id: 'line' }], wish: 'Lonelier', previous: ['From the door'] });

  vi.mocked(runModelJson).mockClear();
  await expect(ask(AbortSignal.abort())).rejects.toThrow();
  expect(runModelJson).not.toHaveBeenCalled();
});
