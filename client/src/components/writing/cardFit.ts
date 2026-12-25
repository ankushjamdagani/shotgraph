/** What fits on a scene's card, beside the script and on the film stage. Pure: same card, same answer. */

export interface CardNeeds {
  height: number;
  width: number;
  titleLength: number;
  noteLength: number;
  /** It has a variant pill. */
  pill: boolean;
  /** Who is in the row of faces. The place leaves it for its own picture. */
  faces: 'none' | 'place' | 'others';
  /** It has a place to show, or to ask for. */
  place: boolean;
  /** Its script is open, which needs the room. */
  open: boolean;
}

export interface CardFit {
  pill: boolean;
  title: number;
  pad: number;
  titleLines: 1 | 2 | 3;
  faces: boolean;
  /** Below 1 the note is hidden. */
  noteLines: number;
  thin: boolean;
  /** Under the faces, at the right of the text, or not at all. */
  picture: 'wide' | 'beside' | 'none';
  pictureWidth: number;
  pictureTop: number;
}

/** The faces under a card's heading, with the gap above them. */
const FACES_ROW = 32;
/** The pill under it, with its gap. */
const PILL_ROW = 30;
const NOTE_LINE = 20;
const TITLE_LINE = 20;
/** Courier is 0.6 of its size wide; the heading adds a little spacing. */
const NOTE_CHAR = 8.4;
const TITLE_CHAR = 0.62;
/** The heading keeps this clear for the arrow on the stage. */
const ARROW = 24;
const SIDE = 32;
export const PICTURE_GAP = 8;

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));

/** Most lines the text may take. One more than its letters need, because words are not split. */
function linesOf(length: number, width: number, char: number): number {
  if (length === 0) return 0;
  const perLine = Math.floor(width / char);
  if (perLine < 8) return Number.POSITIVE_INFINITY;
  const full = Math.ceil(length / perLine);
  return full > 1 ? full + 1 : 1;
}

export function fitSceneCard(needs: CardNeeds): CardFit {
  const pill = needs.pill && needs.height >= 64;
  const height = needs.height - (pill ? PILL_ROW : 0);
  const title = 8 + 6 * clamp((height - 10) / 30, 0, 1);
  const pad = clamp((height - 2 - title * 1.4) / 2, 0, 14);
  const titleLines = height >= 110 ? 3 : height >= 100 || (height >= 64 && height < 84) ? 2 : 1;
  const thin = height < 84;
  const inner = needs.width - 2 - SIDE;
  const titleIn = (width: number) => linesOf(needs.titleLength, width - ARROW, title * TITLE_CHAR);
  // What the heading and the actions leave. A short heading does not keep the lines it could have had.
  const spareIn = (width: number) => height - (height >= 110 ? 125 - TITLE_LINE * (3 - clamp(titleIn(width), 1, 3)) : 104);
  const facesIn = (width: number) => spareIn(width) >= FACES_ROW;
  // The note goes first when less than a line is left for it.
  const notes = (row: boolean, width = inner, taken = 0) =>
    Math.min(8, Math.floor((spareIn(width) - (facesIn(width) && row ? FACES_ROW : 0) - taken) / NOTE_LINE));

  const fit = (picture: CardFit['picture'], pictureWidth: number, noteLines: number, width = inner): CardFit => ({
    pill, title, pad, titleLines, faces: facesIn(width), noteLines, thin, picture, pictureWidth,
    pictureTop: thin ? (height - 2 - (pictureWidth * 9) / 16) / 2 : pad,
  });
  if (needs.place) {
    const others = needs.faces === 'others';
    const wide = notes(others, inner, (inner * 9) / 16 + PICTURE_GAP);
    if (!needs.open && inner >= 150 && wide >= Math.max(1, Math.min(8, linesOf(needs.noteLength, inner, NOTE_CHAR)))) {
      return fit('wide', inner, wide);
    }
    // Beside the text only where the narrower text still fits: a picture never cuts a word off.
    for (const width of thin ? [Math.min(43, Math.floor(((height - 8) * 16) / 9))] : [64, 43]) {
      const left = inner - width - PICTURE_GAP;
      const noteLines = notes(others, left);
      // Without a picture the note may have a line this narrower text has not.
      const noteFits = noteLines < 1 ? notes(others) < 1 || needs.noteLength === 0 : linesOf(needs.noteLength, left, NOTE_CHAR) <= noteLines;
      if (width >= 24 && titleIn(left) <= titleLines && noteFits) return fit('beside', width, noteLines, left);
    }
  }
  return fit('none', 0, notes(needs.faces !== 'none'));
}
