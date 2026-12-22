import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runModelJson } from '../../src/runners/modelRunner.js';
import { ScreenplayWriterInputSchema, skillScreenplayWriter } from '../../src/skills/script/skillScreenplayWriter.js';
import { ScriptRefineInputSchema, skillScriptRefine } from '../../src/skills/script/skillScriptRefine.js';
vi.mock('../../src/runners/modelRunner.js', () => ({ runModelJson: vi.fn() }));

const context = { projectRoot: '/tmp/p', modelEngine: 'codex-cli' as const, styleGuideMd: 'STYLE-BODY' };
const direction = 'Look: noir · Tone: dry · Avoid: neon';

describe('script direction input', () => {
  beforeEach(() => vi.resetAllMocks());

  it('preserves the complete synopsis separately from supporting context', async () => {
    vi.mocked(runModelJson).mockResolvedValue({ scenes: [] });
    const synopsis = 'They search the train. '.repeat(400) + 'The conductor returns the key.';
    const input = ScreenplayWriterInputSchema.parse({
      premise: 'A lost key', synopsis, storyContext: 'Creative angle: silent comedy',
    });
    await skillScreenplayWriter.execute(input, context);
    const [prompt] = vi.mocked(runModelJson).mock.calls[0];
    expect(prompt).toContain(`SYNOPSIS: ${synopsis}\n`);
    expect(prompt).toContain('Creative angle: silent comedy');
    expect(prompt).not.toContain('STORY BEATS');
  });

  it('draft path puts direction in its own prompt section, apart from the style guide', async () => {
    vi.mocked(runModelJson).mockResolvedValue({ scenes: [] });
    const input = ScreenplayWriterInputSchema.parse({ premise: 'A heist', direction });
    await skillScreenplayWriter.execute(input, context);
    const [prompt] = vi.mocked(runModelJson).mock.calls[0];
    expect(prompt).toContain(`SCRIPT DIRECTION:\n${direction}`);
    expect(prompt).toContain('STYLE GUIDE:\nSTYLE-BODY');
  });

  it('keeps the complete story brief separate from visual direction', async () => {
    vi.mocked(runModelJson).mockResolvedValue({ scenes: [] });
    const rules = 'x'.repeat(2000);
    const creativeBrief = { genre: 'Thriller', rules };
    const input = ScreenplayWriterInputSchema.parse({ premise: 'A heist', direction, creativeBrief });
    await skillScreenplayWriter.execute(input, context);
    const [prompt] = vi.mocked(runModelJson).mock.calls[0];
    expect(prompt).toContain('Creative brief: Genre: Thriller · Rules: ' + rules);
    expect(prompt).toContain(direction);
  });

  it('draft path states when no direction exists', async () => {
    vi.mocked(runModelJson).mockResolvedValue({ scenes: [] });
    await skillScreenplayWriter.execute(ScreenplayWriterInputSchema.parse({ premise: 'A heist' }), context);
    expect(vi.mocked(runModelJson).mock.calls[0][0]).toContain('No script direction provided.');
  });

  it('refinement path puts direction in its own prompt section', async () => {
    vi.mocked(runModelJson).mockResolvedValue({ scenes: [] });
    const input = ScriptRefineInputSchema.parse({ instruction: 'Cut dialogue', scenes: [], direction });
    await skillScriptRefine.execute(input, context);
    const [prompt] = vi.mocked(runModelJson).mock.calls[0];
    expect(prompt).toContain(`SCRIPT DIRECTION:\n${direction}`);
    expect(prompt).toContain('STYLE GUIDE:\nSTYLE-BODY');
  });
});
