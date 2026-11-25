import { describe, it, expect, vi, beforeEach } from 'vitest';

const runModelJsonMock = vi.fn();

vi.mock('../../src/runners/modelRunner.js', () => ({
  runModelJson: (...args: any[]) => runModelJsonMock(...args),
}));

describe('skillIdeaSharpen', () => {
  beforeEach(() => {
    runModelJsonMock.mockReset();
  });

  it('generates tailored Q&A questions in questions mode', async () => {
    const { skillIdeaSharpen } = await import('../../src/skills/ideation/skillIdeaSharpen.js');

    runModelJsonMock.mockResolvedValueOnce({
      questions: [
        {
          id: 'q1',
          topic: 'stakes',
          question: 'What does Mara risk if she stays to trace the signal?',
          options: [
            { label: 'She misses the last shuttle off Mars', description: 'High survival stakes', recommended: true },
            { label: 'Command revokes her license', description: 'Career pressure' },
          ],
        },
      ],
    });

    const result = await skillIdeaSharpen.execute(
      {
        mode: 'questions',
        rawIdea: 'A lone radio operator on Mars hears a human voice on a dead frequency.',
        targetDurationSec: 60,
      },
      {
        projectRoot: '/tmp/test',
        modelEngine: 'antigravity-cli',
        styleGuideMd: '',
        styleTokensJson: {},
      },
    );

    expect(result.questions).toHaveLength(1);
    expect(result.questions?.[0].options[0].recommended).toBe(true);
    expect(runModelJsonMock).toHaveBeenCalledTimes(1);
  });

  it('synthesizes structured Idea fields in synthesize mode', async () => {
    const { skillIdeaSharpen } = await import('../../src/skills/ideation/skillIdeaSharpen.js');

    runModelJsonMock.mockResolvedValueOnce({
      idea: {
        logLine: 'An isolated Mars relay operator risks losing rescue to answer a forbidden signal.',
        protagonist: {
          nameOrRole: 'Mara, relay operator',
          want: 'Trace the signal before shutdown',
          flaw: 'Follows protocol blindly',
        },
        opposition: 'Automated evacuation protocol',
        stakes: 'Misses the last shuttle off Mars',
        dramaticQuestion: 'Will she obey protocol to survive, or risk her life to answer?',
        endingFeel: 'bittersweet',
        scale: 'contained',
      },
    });

    const result = await skillIdeaSharpen.execute(
      {
        mode: 'synthesize',
        rawIdea: 'A lone radio operator on Mars hears a human voice on a dead frequency.',
        targetDurationSec: 60,
        answers: [{ question: 'What does Mara risk?', topic: 'stakes', answer: 'She misses the last shuttle off Mars' }],
      },
      {
        projectRoot: '/tmp/test',
        modelEngine: 'antigravity-cli',
        styleGuideMd: '',
        styleTokensJson: {},
      },
    );

    expect(result.idea?.logLine).toContain('Mars');
    expect(result.idea?.protagonist.want).toContain('Trace');
    expect(result.idea?.scale).toBe('contained');
  });

  it('normalizes imperfect model JSON shapes without rejecting schema', async () => {
    const { skillIdeaSharpen } = await import('../../src/skills/ideation/skillIdeaSharpen.js');

    runModelJsonMock.mockResolvedValueOnce([
      {
        topic: 'conflict_and_risk',
        question: 'What is at risk?',
        options: [
          { text: 'Losing the shuttle', description: null, recommended: true },
          'Losing her crew',
        ],
      },
    ]);

    const qRes = await skillIdeaSharpen.execute(
      { mode: 'questions', rawIdea: 'A Mars story' },
      { projectRoot: '/tmp/test', modelEngine: 'antigravity-cli', styleGuideMd: '', styleTokensJson: {} },
    );
    expect(qRes.questions?.[0].topic).toBe('opposition');
    expect(qRes.questions?.[0].options).toHaveLength(2);

    runModelJsonMock.mockResolvedValueOnce({
      logline: 'Top-level lowercase logline.',
      protagonist: { name: 'Mara', want: 'Survive', flaw: 'Stubborn' },
      opposition: 'Storm',
      stakes: 'Death',
      dramatic_question: 'Will she escape?',
      ending_feel: 'hopeful',
      scale: 'Single_Location',
    });

    const sRes = await skillIdeaSharpen.execute(
      { mode: 'synthesize', rawIdea: 'A Mars story' },
      { projectRoot: '/tmp/test', modelEngine: 'antigravity-cli', styleGuideMd: '', styleTokensJson: {} },
    );
    expect(sRes.idea?.logLine).toBe('Top-level lowercase logline.');
    expect(sRes.idea?.scale).toBe('contained');
  });
});
