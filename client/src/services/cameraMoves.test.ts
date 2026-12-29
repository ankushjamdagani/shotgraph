import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './api';
import { cameraMoveWords, CamerasStay, onCameraMoveQuestion, withCameraMoves } from './cameraMoves';
import { withSavedPlaces } from '../components/writing/scriptDraftValidation';

const left = (more = {}) => ({ planId: 'p1', sceneNodeId: 's', scriptSceneId: 'sc', shot: 'Wide', scene: 'Cabin', previs: 'Previs', cameras: [1], from: 'Ferry cabin', to: 'Harbour', ...more });
const refusal = (code: string) => new ApiError('Asks', 409, undefined, undefined, true, { code, needsDecision: [left()] });

describe('moving shots away from their cameras', () => {
  let off = () => {};
  afterEach(() => off());

  it('sends the save again once the user agrees', async () => {
    const send = vi.fn(async (move: boolean) => { if (!move) throw refusal('cameras_change_place'); return 'saved'; });
    off = onCameraMoveQuestion(async () => true);
    expect(await withCameraMoves(send)).toBe('saved');
    expect(send.mock.calls).toEqual([[false], [true]]);
  });

  it('says which cameras stay when the user leaves them, and sends nothing more', async () => {
    const send = vi.fn(async () => { throw refusal('cameras_change_place'); });
    off = onCameraMoveQuestion(async () => false);
    await expect(withCameraMoves(send)).rejects.toBeInstanceOf(CamerasStay);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('leaves other questions to the editor', async () => {
    const asked = vi.fn(async () => true);
    off = onCameraMoveQuestion(asked);
    await expect(withCameraMoves(async () => { throw refusal('other'); })).rejects.toBeInstanceOf(ApiError);
    expect(asked).not.toHaveBeenCalled();
  });

  it('names one camera in a sentence, and several shots in a list', () => {
    expect(cameraMoveWords([left()])).toEqual({
      title: 'Move the shot to Harbour?', shots: [],
      text: 'Camera 1 was made for Ferry cabin. It stays in the list, but cannot be used in Harbour.',
    });
    expect(cameraMoveWords([left({ cameras: [1, 3] })]).text).toBe('Cameras 1 and 3 were made for Ferry cabin. They stay in the list, but cannot be used in Harbour.');
    expect(cameraMoveWords([left(), left({ planId: 'p2', shot: 'Close', previs: 'Night', cameras: [1, 2] })])).toMatchObject({
      title: 'Move the shots to Harbour?', shots: ['Wide, Previs: camera 1', 'Close, Night: cameras 1 and 2'],
    });
  });

  it('puts only the place back in the script draft', () => {
    const scene = (id: string, locationId: string, slugline: string, objective = '') => ({ id, locationId, slugline, objective, elements: [] }) as never;
    expect(withSavedPlaces(
      [scene('sc', 'harbour', 'EXT. HARBOUR - NIGHT', 'New'), scene('other', 'harbour', 'EXT. HARBOUR - DAY')],
      [scene('sc', 'cabin', 'INT. FERRY CABIN - DAY'), scene('other', 'cabin', 'INT. FERRY CABIN - DAY')],
      [left()],
    )).toEqual([scene('sc', 'cabin', 'EXT. FERRY CABIN - NIGHT', 'New'), scene('other', 'harbour', 'EXT. HARBOUR - DAY')]);
  });
});
