import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runModelJson } from '../../src/runners/modelRunner.js';
import { ScreenplayWriterInputSchema, skillScreenplayWriter } from '../../src/skills/script/skillScreenplayWriter.js';
import { ScriptRefineInputSchema, skillScriptRefine } from '../../src/skills/script/skillScriptRefine.js';
vi.mock('../../src/runners/modelRunner.js', () => ({ runModelJson: vi.fn() }));

const context = { projectRoot: '/tmp/p', modelEngine: 'codex-cli' as const, styleGuideMd: 'STYLE-BODY' };
const direction = 'Look: noir · Tone: dry · Avoid: neon';

describe('script direction input', () => {
  beforeEach(() => vi.resetAllMocks());

  it('draft path puts direction in its own prompt section, apart from the style guide', async () => {
    vi.mocked(runModelJson).mockResolvedValue({ scenes: [] });
    const input = ScreenplayWriterInputSchema.parse({ premise: 'A heist', direction });
    await skillScreenplayWriter.execute(input, context);
    const [prompt] = vi.mocked(runModelJson).mock.calls[0];
    expect(prompt).toContain(`SCRIPT DIRECTION:\n${direction}`);
    expect(prompt).toContain('STYLE GUIDE:\nSTYLE-BODY');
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
