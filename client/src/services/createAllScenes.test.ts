import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiJsonMock } = vi.hoisted(() => ({
  apiJsonMock: vi.fn(),
}));

vi.mock('./api', async () => {
  const actual = await vi.importActual<typeof import('./api')>('./api');
  return {
    ...actual,
    apiJson: apiJsonMock,
  };
});

import { ApiError } from './api';
import { createAllScenes } from './createAllScenes';

describe('createAllScenes', () => {
  beforeEach(() => {
    apiJsonMock.mockReset();
  });

  it('creates scenes and storyboards sequentially and stops on 400 all-scenes error', async () => {
    const scriptNode = { id: 'script_1', stage: 'script' } as any;
    const initialProject = { id: 'proj_1', revision: 1, nodes: { script_1: scriptNode } } as any;
    const onProject = vi.fn();

    let inFlight = 0;
    let maxInFlight = 0;
    let sceneCount = 0;
    const callPayloads: Array<{ url: string; errorToast?: boolean; body: any }> = [];

    apiJsonMock.mockImplementation(async (url: string, init: RequestInit & { errorToast?: boolean }) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 0));

      try {
        const body = JSON.parse(String(init.body));
        callPayloads.push({ url, errorToast: init.errorToast, body });

        if (body.stage === 'scene') {
          if (sceneCount >= 2) {
            throw new ApiError('All scenes from this Script already have active Scene nodes.', 400);
          }
          sceneCount += 1;
          const node = { id: `scene_node_${sceneCount}`, stage: 'scene', sceneId: `scene_${sceneCount}` };
          const project = { id: 'proj_1', revision: sceneCount * 2, nodes: { [node.id]: node } };
          return { node, project };
        }

        const sbNode = { id: `sb_node_${sceneCount}`, stage: 'storyboard', sceneId: body.sceneId };
        const project = { id: 'proj_1', revision: sceneCount * 2 + 1, nodes: { [sbNode.id]: sbNode } };
        return { node: sbNode, project };
      } finally {
        inFlight -= 1;
      }
    });

    const result = await createAllScenes(initialProject, scriptNode, onProject);

    expect(result).toEqual({ created: 2 });
    expect(maxInFlight).toBe(1);
    expect(callPayloads).toEqual([
      {
        url: '/api/projects/proj_1/nodes',
        errorToast: false,
        body: { stage: 'scene', parentId: 'script_1', projectId: 'proj_1' },
      },
      {
        url: '/api/projects/proj_1/nodes',
        errorToast: false,
        body: { stage: 'storyboard', parentId: 'scene_node_1', sceneId: 'scene_1', projectId: 'proj_1' },
      },
      {
        url: '/api/projects/proj_1/nodes',
        errorToast: false,
        body: { stage: 'scene', parentId: 'script_1', projectId: 'proj_1' },
      },
      {
        url: '/api/projects/proj_1/nodes',
        errorToast: false,
        body: { stage: 'storyboard', parentId: 'scene_node_2', sceneId: 'scene_2', projectId: 'proj_1' },
      },
      {
        url: '/api/projects/proj_1/nodes',
        errorToast: false,
        body: { stage: 'scene', parentId: 'script_1', projectId: 'proj_1' },
      },
    ]);
    expect(onProject).toHaveBeenCalledTimes(4);
  });

  it('rethrows unexpected errors', async () => {
    const scriptNode = { id: 'script_1', stage: 'script' } as any;
    const initialProject = { id: 'proj_1', revision: 1, nodes: { script_1: scriptNode } } as any;

    apiJsonMock.mockRejectedValueOnce(new ApiError('Server exploded', 500));

    await expect(createAllScenes(initialProject, scriptNode, vi.fn())).rejects.toThrow('Server exploded');
  });
});
