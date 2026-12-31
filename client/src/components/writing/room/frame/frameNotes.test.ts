import { describe, expect, it } from 'vitest';
import type { FramePicture } from '../../../../../../server/src/domain/framePictures';
import { frameNotes, inPlainWords, pickEffects, sentRows } from './frameNotes';

const picture = (role: FramePicture['role'], name: string, extra: Partial<FramePicture> = {}): FramePicture => ({ role, name, path: `${name}${extra.detail ?? ''}.png`, ...extra });
const camera = picture('camera', 'Camera');
const cabin = picture('location', 'Cabin', { assetId: 'cabin' });
const mara = picture('person', 'Mara', { assetId: 'mara' });
const tomas = picture('person', 'Tomas', { assetId: 'tomas' });
const look = picture('style', 'Film look');

describe('frameNotes', () => {
  it('says that a rough set may vary', () => {
    expect(frameNotes({ set: 'rough' })).toEqual(['The set is rough, so surroundings may vary between shots.']);
    expect(frameNotes({ set: 'detailed' })).toEqual([]);
  });
  it('says that a camera has no set', () => expect(frameNotes({ set: 'none' })).toEqual(['Made without a 3D set, so surroundings may not match other shots.']));
  it('says what a model with one picture misses, and only when it misses something', () => {
    const sees = 'This model only sees the camera picture, not the people or the place.';
    expect(frameNotes({ inputs: { sections: [], pictures: { limit: 1, sent: [camera], noRoom: [mara] } } })).toEqual([sees]);
    expect(frameNotes({ inputs: { sections: [], pictures: { limit: 1, sent: [camera], noRoom: [] } } })).toEqual([]);
    expect(frameNotes({ inputs: { sections: [], pictures: { limit: 1, sent: [cabin], noRoom: [mara] } } })).toEqual([]);
  });
  it('says that a model takes no pictures', () => expect(frameNotes({ inputs: { sections: [], pictures: { limit: 0, sent: [], noRoom: [mara] } } })).toEqual(['This model takes no pictures, only words.']));
  it('says that the look goes in words, unless its picture is sent', () => {
    const sections = [{ key: 'treatment_palette', text: 'Muted blue.' }];
    expect(frameNotes({ inputs: { sections, pictures: { limit: 4, sent: [camera], noRoom: [] } } })).toEqual(['The film look is sent in words only.']);
    expect(frameNotes({ inputs: { sections, pictures: { limit: 4, sent: [camera, look], noRoom: [] } } })).toEqual([]);
  });
});

describe('pickEffects', () => {
  const usual = { limit: 4, sent: [camera, cabin, mara, tomas], noRoom: [look] };
  it('names what a picked picture replaces', () => {
    const night = picture('picked', 'Cabin', { assetId: 'cabin', detail: 'At night' });
    expect(pickEffects(usual, { limit: 4, sent: [camera, night, mara, tomas], noRoom: [look] })).toEqual(['Cabin (At night) is sent instead of the usual picture of Cabin.']);
  });
  it('names what a picked picture pushes out', () => {
    const letter = picture('picked', 'The letter', { assetId: 'letter' });
    expect(pickEffects(usual, { limit: 4, sent: [camera, cabin, letter, mara], noRoom: [tomas, look] })).toEqual(['No room any more for Tomas.']);
  });
  it('says when the picked picture itself does not fit', () => {
    const letter = picture('picked', 'The letter', { assetId: 'letter' });
    expect(pickEffects({ limit: 1, sent: [camera], noRoom: [mara] }, { limit: 1, sent: [camera], noRoom: [letter, mara] })).toEqual(['No room for The letter, so it is not sent.']);
  });
  it('says nothing while nothing changes', () => expect(pickEffects(usual, usual)).toEqual([]));
});

describe('inPlainWords', () => {
  it('leaves out the labels that are only for the model', () => {
    expect(inPlainWords({ key: 'action', text: 'Action beat: mara looks up..' })).toBe('Mara looks up.');
    expect(inPlainWords({ key: 'framing', text: 'Framing: WS · 24mm · Static.' })).toBe('Wide, 24mm, Static.');
    expect(inPlainWords({ key: 'subjects', text: 'Subjects/Assets in frame: Mara — (character) — a pilot — variant: Default | Tomas — variant: In uniform.' })).toBe('Mara, a pilot\nTomas, In uniform');
  });
  it('leaves what it does not know as it is sent', () => expect(inPlainWords({ key: 'something_new', text: 'New: words.' })).toBe('New: words.'));
});

describe('sentRows', () => {
  it('shows every section once, also one it does not know', () => {
    const keys = ['style_lead', 'composition_reference', 'aspect_ratio', 'framing', 'frame_direction', 'action', 'location', 'light_rig', 'treatment_feel', 'subjects', 'picture_note', 'something_new'];
    const rows = sentRows({ prompt: '', negative: 'text', sections: keys.map((key) => ({ key, text: `<${key}>` })), pictures: { limit: 4, sent: [], noRoom: [tomas] } });
    const all = rows.map(({ text }) => text).join(' ');
    for (const key of keys) expect(all.split(inPlainWords({ key, text: `<${key}>` }))).toHaveLength(2);
    expect(rows.find(({ name }) => name === 'Also')?.text).toBe('<something_new>');
    expect(rows.at(-1)).toEqual({ name: 'Left out', text: 'Tomas. This model takes 4 pictures at most.' });
  });
});
