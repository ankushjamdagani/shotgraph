import { beforeEach, describe, expect, it, vi } from 'vitest';
import { runModelJson } from '../../src/runners/modelRunner.js';
import { ScriptwriterInputSchema, skillBeatScriptwriter } from '../../src/skills/script/skillBeatScriptwriter.js';
vi.mock('../../src/runners/modelRunner.js', () => ({ runModelJson: vi.fn() }));

const brief = {
  selectedHook: "Wife's birthday. Friends of 10 years and wife of 2 years. End with a sincere birthday wish.",
  topicOrProduct: 'Birthday tribute', targetDurationSec: 30,
};
const context = { projectRoot: '/tmp/birthday', modelEngine: 'codex-cli' as const };

describe('script ending intent', () => {
  beforeEach(() => vi.resetAllMocks());

  it.each([undefined, '', '   '])('does not request a promotional CTA when its input is %j', async (callToAction) => {
    const input = ScriptwriterInputSchema.parse({ ...brief, callToAction });
    expect(input.callToAction).toBe('');
    vi.mocked(runModelJson).mockResolvedValue({ fullSpokenScript: 'Happy birthday.' });
    await skillBeatScriptwriter.execute(input, { ...context, styleGuideMd: 'Fast-cut promotional aesthetic.' });
    const [prompt] = vi.mocked(runModelJson).mock.calls[0];
    expect(prompt).toContain(brief.selectedHook);
    expect(prompt).toContain('CALL TO ACTION: None requested. Do not add a promotional or social-media call to action.');
    expect(prompt).toContain("Preserve the story's intended ending and emotional resolution.");
    expect(prompt).toContain('retain a sincere birthday wish');
    expect(prompt).toContain("The story's ending takes priority over visual style conventions.");
    expect(prompt).not.toContain('Follow for more');
    expect(prompt).not.toContain('STOP LOSING VIEWERS');
  });

  it('preserves an explicit CTA supplied by an existing caller', async () => {
    const input = ScriptwriterInputSchema.parse({ ...brief, callToAction: '  Join us for the celebration.  ' });
    vi.mocked(runModelJson).mockResolvedValue({ fullSpokenScript: 'Join us for the celebration.' });
    await skillBeatScriptwriter.execute(input, context);
    const [prompt] = vi.mocked(runModelJson).mock.calls[0];
    expect(prompt).toContain('EXPLICITLY REQUESTED CALL TO ACTION: Join us for the celebration.');
    expect(prompt).not.toContain('None requested');
  });
});
