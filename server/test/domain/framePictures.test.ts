import { describe, expect, it } from 'vitest';
import { framePictures, pictureLines, type FramePicture, type FramePictureInput, type FramePictureRole } from '../../src/domain/framePictures.js';

const picture = (role: FramePictureRole, name: string, path = `${name}.png`): FramePicture =>
  ({ role, name, path, ...(['location', 'picked', 'person', 'thing'].includes(role) ? { assetId: name.split(' ')[0] } : {}) });
const camera = picture('camera', 'Camera 2'), cabin = picture('location', 'cabin'), look = picture('style', 'Film look');
const mara = picture('person', 'mara'), tomas = picture('person', 'tomas'), lena = picture('person', 'lena'), lamp = picture('thing', 'lamp');
const make = (input: Partial<FramePictureInput>) => {
  const { sent, noRoom } = framePictures({ camera, location: cabin, picked: [], people: [mara, tomas], things: [], style: look, skipsLocation: false, limit: 4, ...input });
  return { sent: sent.map(({ name }) => name), noRoom: noRoom.map(({ name }) => name) };
};

describe('framePictures', () => {
  it('sends the camera, the place, the people and then the look', () => {
    expect(make({})).toEqual({ sent: ['Camera 2', 'cabin', 'mara', 'tomas'], noRoom: ['Film look'] });
    expect(make({ people: [mara] }).sent).toEqual(['Camera 2', 'cabin', 'mara', 'Film look']);
  });

  it('keeps the place when two pictures are picked, and names who has no room', () => {
    const picked = [picture('picked', 'ferry outside'), picture('picked', 'letter folded')];
    expect(make({ picked })).toEqual({ sent: ['Camera 2', 'cabin', 'ferry outside', 'letter folded'], noRoom: ['mara', 'tomas', 'Film look'] });
  });

  it('lets a picked picture take the place of the app\'s own, so nothing is sent twice', () => {
    expect(make({ picked: [picture('picked', 'tomas wet'), picture('picked', 'cabin night')] }))
      .toEqual({ sent: ['Camera 2', 'cabin night', 'tomas wet', 'mara'], noRoom: ['Film look'] });
    expect(make({ people: [mara], picked: [picture('picked', 'mara red'), picture('picked', 'mara blue')] }).sent)
      .toEqual(['Camera 2', 'cabin', 'mara blue', 'Film look']);
  });

  it('starts with the earlier frame only when there is no camera', () => {
    const earlierFrame = picture('earlier_frame', 'Earlier frame');
    expect(make({ earlierFrame }).sent).not.toContain('Earlier frame');
    expect(make({ camera: undefined, earlierFrame }).sent[0]).toBe('Earlier frame');
  });

  it('leaves the place out of an insert, unless it was picked', () => {
    expect(make({ skipsLocation: true }).sent).toEqual(['Camera 2', 'mara', 'tomas', 'Film look']);
    expect(make({ skipsLocation: true, picked: [picture('picked', 'cabin night')] }).sent).toContain('cabin night');
  });

  it('puts a thing first when nobody is in the shot, and fills what is left', () => {
    expect(make({ people: [], things: [lamp, picture('thing', 'rope')] }).sent).toEqual(['Camera 2', 'cabin', 'lamp', 'Film look']);
    expect(make({ people: [mara], things: [lamp], style: undefined }).sent).toEqual(['Camera 2', 'cabin', 'mara', 'lamp']);
  });

  it('names everything a model with little room does not get', () => {
    expect(make({ people: [mara, tomas, lena], limit: 1 })).toEqual({ sent: ['Camera 2'], noRoom: ['cabin', 'mara', 'tomas', 'Film look', 'lena'] });
    expect(make({ limit: 0 }).sent).toEqual([]);
  });

  it('numbers the pictures as they are sent', () => {
    expect(pictureLines([camera, cabin, mara])).toMatch(/^Reference image 2 is the place, cabin.* Reference image 3 is mara/);
  });
});

it('puts the start after the camera and the previous shot after explicit picks', () => {
  const otherEnd = picture('other_end', 'Start'), shotBefore = picture('shot_before', 'Before');
  expect(make({ location: undefined, otherEnd, shotBefore, picked: [picture('picked', 'hat')] }).sent)
    .toEqual(['Camera 2', 'Start', 'hat', 'Before']);
  expect(make({ otherEnd, shotBefore, limit: 1 }).sent).toEqual(['Camera 2']);
  expect(pictureLines([camera, otherEnd, shotBefore])).toContain('Reference image 2 is how this shot starts');
});
