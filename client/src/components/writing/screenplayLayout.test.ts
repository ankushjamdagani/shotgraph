import { describe, expect, it } from 'vitest';
import { paginate, revise } from './screenplayLayout';
import { createEmptyScreenplayScene } from './writingUtils';
const scene = createEmptyScreenplayScene(0);
scene.elements = [
  {
    kind: 'dialogue',
    speaker: 'MAYA',
    speakerId: 'maya',
    line: 'Come back.',
    channel: 'on_screen',
    id: 'a',
  },
];
describe('screenplay layout and revision', () => {
  it('shares pages across scenes and respects explicit breaks', () => {
    const layout = paginate([scene, scene]);
    expect(layout.pages).toHaveLength(1);
    expect(layout.words).toBe(4);
    expect(layout.pages[0].filter((s) => s.trim() === 'MAYA')).toHaveLength(2);
  });
  it('continues dialogue without losing words', () => {
    const pages = paginate([
      {
        ...scene,
        elements: [
          {
            ...scene.elements[0],
            kind: 'dialogue' as const,
            speaker: 'MAYA',
            speakerId: 'maya',
            channel: 'on_screen' as const,
            line: 'word '.repeat(700),
          },
        ],
      },
    ]).pages;
    expect(pages.length).toBeGreaterThan(1);
    expect(pages.every((p) => p.length <= 54)).toBe(true);
    expect(pages.flat().join(' ').match(/word/g)).toHaveLength(700);
    expect(pages[1][0]).toContain("CONT'D");
  });
  it('changes only selected words and rejects invalid indexes', () => {
    const result = revise(scene, [{ index: 0, text: 'Stay' }], { index: 0, start: 0, end: 4 });
    expect(result.elements[0]).toMatchObject({ line: 'Stay back.', speakerId: 'maya', id: 'a' });
    expect(scene.elements[0]).toMatchObject({ line: 'Come back.' });
    expect(() => revise(scene, [{ index: 1, text: 'wrong' }])).toThrow();
  });

  it('prevents orphaned scene headings and orphaned dialogue speakers at page bottom', () => {
    const fillerAction = Array.from({ length: 16 }, (_, i) => ({
      id: `act-${i}`,
      kind: 'action' as const,
      description: 'Line one.\nLine two.',
    }));
    const nextScene = {
      ...createEmptyScreenplayScene(1),
      slugline: 'EXT. ROOFTOP - NIGHT',
      elements: [
        {
          id: 'd1',
          kind: 'dialogue' as const,
          speaker: 'KAI',
          speakerId: 'kai',
          delivery: 'O.S.',
          line: 'Wait for me.',
          channel: 'on_screen' as const,
        },
      ],
    };
    const { pages } = paginate([{ ...scene, elements: fillerAction }, nextScene]);
    expect(pages.length).toBeGreaterThan(1);
    const lastLinePage1 = pages[0][pages[0].length - 1];
    expect(lastLinePage1).not.toContain('EXT. ROOFTOP - NIGHT');
    expect(lastLinePage1.trim()).not.toBe('KAI');
    expect(pages[1].join('\n')).toContain('(O.S.)');
  });
});
