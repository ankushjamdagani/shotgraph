import type { FramePicture, FramePictures } from '../../../../../../server/src/domain/framePictures';
import { SIZE_WORDS } from '../../../../../../server/src/domain/shotSpec';
import type { SentPicture } from '../layout/WhatIsSent';

/** What the server answers when asked what a frame would be made from. */
export interface FrameInputs {
  before?: string;
  pictures: FramePictures;
  prompt: string;
  negative: string;
  sections: Array<{ key: string; text: string }>;
}

/** What a picture is there for, under its name. */
export function pictureWords({ role, name, detail }: FramePicture): { name: string; why: string } {
  switch (role) {
    case 'other_end': return { name: 'How it starts', why: 'so both match' };
    case 'shot_before': return { name: 'The shot before', why: 'so both match' };
    case 'camera': return { name: 'Camera', why: 'the framing' };
    case 'earlier_frame': return { name: 'Earlier frame', why: 'the look so far' };
    case 'location': return { name, why: 'the place' };
    case 'picked': return { name, why: detail ? `${detail}, picked` : 'picked' };
    case 'style': return { name: 'Film look', why: 'colour, light' };
    default: return { name, why: 'in the shot' };
  }
}

/** The pictures that are sent, numbered as the words name them, then those that had no room. */
export const sentPictures = ({ sent, noRoom }: FramePictures, srcOf: (path: string) => string | undefined): SentPicture[] => [
  ...sent.map((picture, i) => ({ key: picture.path, src: srcOf(picture.path), name: `${i + 1} ${pictureWords(picture).name}`, detail: picture.detail, sent: true })),
  ...noRoom.map((picture) => ({ key: picture.path, src: srcOf(picture.path), name: `${pictureWords(picture).name}, no room`, detail: picture.detail, sent: false })),
];

export const ROUGH_SET = 'The set is rough, so surroundings may vary between shots.';

/** Things to know before a frame is made. None of them stops anybody. */
export function frameNotes({ set, inputs }: {
  /** The set the approved camera stands in; missing for a shot without a camera. */
  set?: 'none' | 'rough' | 'detailed';
  inputs?: Pick<FrameInputs, 'pictures' | 'sections'>;
}): string[] {
  const notes: string[] = [];
  if (set === 'rough') notes.push(ROUGH_SET);
  if (set === 'none') notes.push('Made without a 3D set, so surroundings may not match other shots.');
  if (!inputs) return notes;
  const { limit, sent, noRoom } = inputs.pictures;
  if (limit === 0 && noRoom.length > 0) notes.push('This model takes no pictures, only words.');
  else if (limit === 1 && sent[0]?.role === 'camera' && noRoom.length > 0) notes.push('This model only sees the camera picture, not the people or the place.');
  if (!sent.some(({ role }) => role === 'style') && inputs.sections.some(({ key }) => key.startsWith('treatment_'))) notes.push('The film look is sent in words only.');
  return notes;
}

const said = (picture: FramePicture) => { const { name } = pictureWords(picture); return picture.detail ? `${name} (${picture.detail})` : name; };

/** What the picked pictures change: which ones they take the place of, and which no longer fit. */
export function pickEffects(without: FramePictures, now: FramePictures): string[] {
  const kept = new Set(now.sent.map(({ path }) => path));
  const gone = without.sent.filter(({ path }) => !kept.has(path));
  const replaced = gone.flatMap((picture) => {
    const by = now.sent.find(({ assetId, role }) => role === 'picked' && assetId && assetId === picture.assetId);
    return by ? [`${said(by)} is sent instead of the usual picture of ${picture.name}.`] : [];
  });
  const pushed = gone.filter(({ assetId }) => !assetId || !now.sent.some((picture) => picture.role === 'picked' && picture.assetId === assetId));
  const unsent = now.noRoom.filter(({ role }) => role === 'picked');
  return [
    ...replaced,
    ...pushed.map((picture) => `No room any more for ${said(picture)}.`),
    ...unsent.map((picture) => `No room for ${said(picture)}, so it is not sent.`),
  ];
}

const ROWS: Array<{ name: string; from?: string; keys: RegExp }> = [
  { name: 'What happens', from: 'Plan', keys: /^(action|notes|entering_state|exiting_state)$/ },
  { name: 'Who and what', from: 'Plan', keys: /^subjects$/ },
  { name: 'Where', from: 'Plan', keys: /^(location|time_weather)$/ },
  { name: 'Camera', from: 'Camera', keys: /^(composition_reference|framing|pov_rule|aspect_ratio)$/ },
  { name: 'Light', from: 'Camera', keys: /^(light_rig|practicals)$/ },
  { name: 'Film look', from: 'Look', keys: /^(style_lead|treatment_.*)$/ },
  { name: 'This frame', keys: /^frame_direction$/ },
  { name: 'The pictures', keys: /^picture_note$/ },
];

/** Orders to the model, said as what they are for. */
const ORDERS: Record<string, string> = {
  composition_reference: 'It keeps to the camera’s picture: the same framing, with everybody in the same place.',
  pov_rule: 'It shows only what this person sees.',
  picture_note: 'It is told what each picture is for.',
};
const size = (word: string) => SIZE_WORDS[word as keyof typeof SIZE_WORDS] ?? word;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** One part of the prompt as somebody would say it. What it does not know stays as it is sent. */
export function inPlainWords({ key, text }: { key: string; text: string }): string {
  const words = text.trim();
  if (ORDERS[key]) return ORDERS[key];
  const said = (label: RegExp) => capital(words.replace(label, '').replace(/([.!?])\.$/, '$1'));
  switch (key) {
    case 'action': return said(/^Action beat: /);
    case 'notes': return said(/^Composition notes: /);
    case 'location': return said(/^Location: /);
    case 'time_weather': return said(/^Time & weather: /);
    case 'practicals': return `Lamps in the picture: ${words.replace(/^Practical lights in the set: /, '')}`;
    case 'light_rig': return said(/^Light rig: /);
    case 'entering_state': return `Before: ${words.replace(/^Continuity entering state: /, '')}`;
    case 'exiting_state': return `After: ${words.replace(/^Continuity exiting state: /, '')}`;
    case 'frame_direction': return said(/^Frame direction: /);
    case 'aspect_ratio': return words.replace(/^Frame aspect ratio: /, 'Picture shape ');
    case 'framing': return `${words.replace(/^Framing: /, '').replace(/\.$/, '').split(' · ').map(size).join(', ')}.`;
    case 'subjects': return words.replace(/^Subjects\/Assets in frame: /, '').replace(/\.$/, '').split(' | ')
      .map((entry) => entry.split(' — ').filter((part) => !/^\([^)]*\)$/.test(part) && part !== 'variant: Default').map((part) => part.replace(/^variant: /, '')).join(', ')).join('\n');
    default: return words;
  }
}

/** The words sent, in the order a person asks about them. What no row knows is shown too, never hidden. */
export function sentRows({ sections, negative, pictures }: FrameInputs): Array<{ name: string; text: string; from?: string }> {
  const written = sections.filter(({ text }) => text.trim());
  const rows = [...ROWS, { name: 'Also', keys: /./ }];
  const rowOf = ({ key }: { key: string }) => rows.find(({ keys }) => keys.test(key));
  return [
    ...rows.map((row) => ({
      name: row.name, ...('from' in row && row.from ? { from: row.from } : {}),
      text: written.filter((section) => rowOf(section) === row).map(inPlainWords).join(' '),
    })),
    ...pictures.sent.filter(p => p.role === 'other_end' || p.role === 'shot_before')
      .map(p => ({ name: pictureWords(p).name, text: 'So both match.' })),
    { name: 'Leave out', text: negative },
    { name: 'Left out', text: pictures.noRoom.length ? `${pictures.noRoom.map(said).join(', ')}. ${limitWords(pictures.limit)}` : '' },
  ].filter(({ text }) => text);
}

export const limitWords = (limit: number) => limit === 0 ? 'This model takes no pictures.' : limit === 1 ? 'This model takes one picture.' : `This model takes ${limit} pictures at most.`;
