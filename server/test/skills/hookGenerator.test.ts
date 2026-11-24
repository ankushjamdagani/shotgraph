import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runModelJson } from '../../src/runners/modelRunner.js';
import { HookGeneratorInputSchema, skillHookGenerator } from '../../src/skills/ideation/skillHookGenerator.js';
vi.mock('../../src/runners/modelRunner.js', () => ({ runModelJson: vi.fn() }));

describe('hook generation context', () => {
  beforeEach(() => vi.resetAllMocks());
  it('sends the birthday brief, thesis, conversational tone and landscape format to the real runner boundary', async () => {
    vi.mocked(runModelJson).mockResolvedValue({ candidates: [], recommendationReason: '' });
    const input = HookGeneratorInputSchema.parse({
      topicOrProduct: 'Birthday tribute',
      coreValueProp: "Wife's birthday. Friends of 10 years and wife of 2 years",
      narrativeThesis: 'Celebrate our friendship and marriage with a sincere birthday wish.',
      targetAudience: 'personal_family', tone: 'conversational', aspectRatio: '16:9',
    });
    await skillHookGenerator.execute(input, {
      projectRoot: '/tmp/birthday', modelEngine: 'codex-cli', modelName: 'chosen-model',
      styleGuideMd: 'Dark glass. Fast cuts. Aggressive kinetic text.',
    });
    const [prompt, engine, options] = vi.mocked(runModelJson).mock.calls[0];
    expect(prompt).toContain(input.coreValueProp);
    expect(prompt).toContain(`NARRATIVE THESIS: ${input.narrativeThesis}`);
    expect(prompt).toContain('TONE: conversational');
    expect(prompt).toContain('ASPECT RATIO: 16:9');
    expect(prompt).toContain('a private celebration or shared memory, not a sales pitch');
    expect(prompt).toContain('the brief, thesis, audience and tone take priority');
    expect(prompt).toContain('Do not invent names, dates, shared events');
    expect(prompt).toContain('Do not add sales language');
    expect(prompt).not.toContain('STOP LOSING VIEWERS');
    expect(engine).toBe('codex-cli');
    expect(options).toMatchObject({ cwd: '/tmp/birthday', model: 'chosen-model' });
  });
  it('accepts existing caller inputs and every project aspect ratio', () => {
    for (const aspectRatio of ['9:16', '16:9', '1:1', '2.39:1']) {
      expect(HookGeneratorInputSchema.parse({ topicOrProduct: 'Film', coreValueProp: 'Premise', targetAudience: 'creative_pro', tone: 'contrarian', aspectRatio })).toMatchObject({ narrativeThesis: '', tone: 'contrarian', aspectRatio });
    }
  });
});
