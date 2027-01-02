import type { TakeChange, TakePicture, TakeRequest, TakeRowKey } from '../../../../../../server/src/domain/takeRequest';

export const ROW_NAME: Record<TakeRowKey, { name: string; from?: string }> = {
  action: { name: 'What happens', from: 'Plan' },
  every: { name: 'For every take' },
  this: { name: 'This take' },
  notes: { name: 'Notes on the take' },
  scene: { name: 'The scene', from: 'Script' },
  moves: { name: 'Who moves', from: 'Camera' },
  heard: { name: 'Timed into it' },
  people: { name: 'People, things', from: 'Plan' },
  camera: { name: 'Camera', from: 'Camera' },
  look: { name: 'Film look', from: 'Look' },
  continuity: { name: 'Before, after', from: 'Script' },
  negative: { name: 'Leave out', from: 'Look' },
  length: { name: 'Length' },
};
export const PICTURE_NAME: Record<TakePicture['role'], string> = {
  frame: 'Frame', end: 'End frame', other: 'Another picture', move: 'Its move', move_clean: 'Its move, no people',
};

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** A part of the prompt without the labels that are only there for the model. The very words stay under “The exact words sent”. */
export function inPlainWords(key: TakeRowKey, text: string): string {
  switch (key) {
    case 'scene': return text.replace(/^Scene objective: /m, '').replace(/^Setting: /m, 'At: ').replace(/^Time and weather: (.*)$/m, (_, when: string) => capital(when.toLowerCase()));
    case 'heard': return capital(text.replace(/^Performance, in order: /, '').replace(/\bdialogue: /g, ''));
    case 'camera': return capital(text.replace(/Static Tripod Lock/, 'stands still').replace(/, shot on (\S+) lens at/, ', $1 lens at').replace(/ Cinema Standard shutter/, ' shutter').replace(/ level angle/, ' level'));
    case 'continuity': return text.replace(/^Continuity: /, '');
    default: return text;
  }
}

const changeWords = (change: TakeChange) =>
  change.kind === 'model' ? `Another model: ${change.text}`
    : change.kind === 'picture' ? `${PICTURE_NAME[change.role]}: ${change.gone ? 'not sent any more' : 'another one'}`
      : change.key === 'this' && change.text ? change.text
        : `${ROW_NAME[change.key].name}: ${change.text ? inPlainWords(change.key, change.text) : 'nothing any more'}`;

/** Every part that is sent, then what is not, then what an earlier take was not told. */
export function requestRows(request: TakeRequest, since?: { name: string; changes: TakeChange[] }) {
  return [
    ...request.rows.map(({ key, text }) => ({ ...ROW_NAME[key], text: inPlainWords(key, text) })),
    ...(request.cannot.length ? [{ name: 'Can’t use', text: request.cannot.join('\n') }] : []),
    ...(since ? [{ name: `New since ${since.name}`, text: since.changes.length ? since.changes.map(changeWords).join('\n') : 'Nothing.' }] : []),
  ];
}

/** The very words that are sent, part by part. */
export const exactWords = (request: TakeRequest) => request.rows.map(({ key, text }) => `${ROW_NAME[key].name}: ${text}`).join('\n\n');

export interface TakeTile { id: string; name: string; how: string; sent: boolean; path?: string }

/** One tile for each thing a take is made from, and whether the model sees it or only reads about it. */
export function takeTiles(request: TakeRequest, shot: { frame?: string; end?: string; hasCamera: boolean; camera?: string; hasMove: boolean; people: Array<{ name: string; picture?: string }> }): TakeTile[] {
  const find = (role: TakePicture['role']) => request.pictures.find((picture) => picture.role === role)?.path;
  const other = find('other'), move = find('move') ?? find('move_clean');
  const tile = (id: string, name: string, sent: boolean, path: string | undefined, otherwise = 'in words'): TakeTile => ({ id, name, sent, how: sent ? 'sent' : otherwise, path });
  return [
    ...(other ? [tile('other', 'Your picture', true, other)] : []),
    ...(shot.frame ? [tile('frame', 'Frame', Boolean(find('frame')), shot.frame, 'not sent')] : []),
    ...(shot.end ? [tile('end', 'End frame', Boolean(find('end')), shot.end, 'not sent')] : []),
    ...(shot.hasCamera ? [tile('camera', 'Camera', false, shot.camera)] : []),
    ...(shot.hasMove ? [tile('move', 'Its move', Boolean(move), move ?? shot.camera)] : []),
    ...(shot.people.length ? [tile('people', shot.people.map(({ name }) => name).join(', '), false, shot.people.find(({ picture }) => picture)?.picture)] : []),
  ];
}
