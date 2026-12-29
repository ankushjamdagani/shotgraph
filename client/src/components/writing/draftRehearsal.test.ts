import { oneCamera } from '../../../../server/test/helpers/cameras';
import { describe, expect, it } from 'vitest';
import type { FilmProject, VersionNode } from '../../types';
import { draftRehearsal } from './draftRehearsal';

const plan = { id: 'a', action: 'Door opens', notes: '', duration: 3 };
const scene = { id: 'scene', stage: 'scene', title: 'Hall', parentId: null, artifacts: {}, shotList: [plan] } as unknown as VersionNode;
const previs = (camera?: object) =>
  ({ id: 'previs', stage: 'previs', title: 'Previs', parentId: 'scene', artifacts: {}, previsShots: camera ? { a: oneCamera({ camera } as never) } : {} }) as unknown as VersionNode;
const draft = (camera?: object) => {
  const node = previs(camera);
  const project = { id: 'p', aspectRatio: '9:16', styleTokens: {}, assets: {}, scenes: [], nodes: { scene, previs: node } } as unknown as FilmProject;
  return draftRehearsal(project, scene, node, plan);
};

describe('draftRehearsal', () => {
  it('waits for a camera', () => {
    expect(draft()).toBeUndefined();
  });

  it("draws the saved camera in the film's shape for the shot's length", () => {
    expect(draft({ cameraMovement: 'push_in', lensFocalLength: '50mm Prime' })).toMatchObject({
      durationSec: 3,
      aspectRatio: '9:16',
      camera: { cameraMovement: 'push_in', lensFocalLength: '50mm Prime' },
    });
  });
});
