import type { ScreenplayScene, ScriptBeat } from '../../../../server/src/domain/screenplay';

export function beatText(b: ScriptBeat) {
  return b.kind === 'dialogue' ? b.line : b.kind === 'silence' ? b.beatNote : b.description;
}

export type Revision = { index: number; text: string; delivery?: string };
export function revise(
  scene: ScreenplayScene,
  edits: Revision[],
  selection?: { index: number; start: number; end: number },
) {
  const elements = [...scene.elements];
  const seen = new Set<number>();
  for (const { index, text, delivery } of edits) {
    const b = elements[index];
    if (!b || seen.has(index) || (selection && index !== selection.index))
      throw Error('Unexpected edit. Try again.');
    seen.add(index);
    const old = beatText(b);
    const next = selection ? old.slice(0, selection.start) + text + old.slice(selection.end) : text;
    if (!next.trim() || next.length > (b.kind === 'action' || b.kind === 'dialogue' ? 4000 : 1000))
      throw Error('Suggested line is empty or too long.');
    if (b.kind === 'dialogue') {
      const direction = selection ? b.delivery : (delivery ?? b.delivery);
      if (next !== old || direction !== b.delivery)
        elements[index] = { ...b, line: next, delivery: direction, voice: undefined };
    } else if (next !== old)
      elements[index] =
        b.kind === 'silence' ? { ...b, beatNote: next } : { ...b, description: next };
  }
  if (elements.every((b, i) => b === scene.elements[i])) throw Error('No changes suggested.');
  return { ...scene, elements };
}

function wrap(text: string, width: number) {
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = [];
    const rest = Array.from(paragraph.trim());
    while (rest.length > width) {
      const space = rest.slice(0, width + 1).lastIndexOf(' ');
      lines.push(rest.splice(0, space > 0 ? space : width).join(''));
      while (rest[0] === ' ') rest.shift();
    }
    return [...lines, rest.join('')];
  });
}

function formatDelivery(delivery: string) {
  const trimmed = delivery.trim();
  if (!trimmed) return '';
  return trimmed.startsWith('(') && trimmed.endsWith(')') ? trimmed : `(${trimmed})`;
}

function formatBeatLines(beat: ScriptBeat): {
  lines: string[];
  speaker: string;
  headerCount: number;
} {
  const text = beatText(beat);
  if (beat.kind === 'dialogue') {
    const name = beat.speaker.toUpperCase();
    const speakerLines = wrap(name, 38).map((s) => ' '.repeat(22) + s);
    const delivery = beat.delivery ? formatDelivery(beat.delivery) : '';
    const deliveryLines = delivery ? wrap(delivery, 24).map((s) => ' '.repeat(16) + s) : [];
    const dialogueLines = wrap(text, 35).map((s) => ' '.repeat(10) + s);
    return {
      lines: [...speakerLines, ...deliveryLines, ...dialogueLines],
      speaker: name,
      headerCount: speakerLines.length + deliveryLines.length,
    };
  }
  if (beat.kind === 'silence') {
    return {
      lines: wrap(text, 36).map((s) => ' '.repeat(12) + s),
      speaker: '',
      headerCount: 0,
    };
  }
  if (beat.kind === 'cue') {
    return {
      lines: wrap(text.toUpperCase(), 20).map((s) => ' '.repeat(40) + s),
      speaker: '',
      headerCount: 0,
    };
  }
  return {
    lines: wrap(text, 60),
    speaker: '',
    headerCount: 0,
  };
}

// US Letter, Courier 12 at 10 characters and 6 lines per inch, one-inch vertical margins.
export function paginate(scenes: ScreenplayScene[]) {
  const pages: string[][] = [];
  let page: string[] = [];
  const newPage = () => {
    page = [];
    pages.push(page);
  };
  const block = (lines: string[], keep = 0, speaker = '', headerCount = 0) => {
    const minVisible = speaker ? Math.min(lines.length, headerCount + 1) : Math.min(lines.length, 2);
    if (
      !pages.length ||
      (page.length && page.length + 1 + minVisible + keep > 54)
    ) {
      newPage();
    }
    if (page.length) page.push('');
    for (let i = 0; i < lines.length; i++) {
      if (speaker && i >= headerCount && page.length === 53 && i < lines.length - 1) {
        page.push(' '.repeat(22) + '(MORE)');
        newPage();
        page.push(' '.repeat(22) + speaker.slice(0, 28) + " (CONT'D)");
      } else if (page.length === 54) {
        newPage();
      }
      page.push(lines[i]);
    }
  };
  let words = 0,
    seconds = 0;
  for (const scene of scenes) {
    const formatted = scene.elements.map((beat) => ({ beat, ...formatBeatLines(beat) }));
    const first = formatted[0];
    const headingKeep = first
      ? 1 + (first.speaker ? Math.min(first.lines.length, first.headerCount + 1) : Math.min(first.lines.length, 2))
      : 2;
    block(wrap(scene.slugline.toUpperCase(), 60), headingKeep);
    for (const item of formatted) {
      const text = beatText(item.beat);
      const count = text.trim().split(/\s+/).filter(Boolean).length;
      words += count;
      seconds +=
        item.beat.kind === 'silence'
          ? 2
          : item.beat.kind === 'dialogue'
            ? count / 2.5
            : count / 3;
      block(item.lines, 0, item.speaker, item.headerCount);
    }
  }
  return { pages, words, seconds: Math.round(seconds) };
}
