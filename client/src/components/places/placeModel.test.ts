import { gzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { placeFov } from '../../../../server/src/domain/builtPlace';
import type { FilmProject } from '../../types';
import {
  alsoUsedByText,
  fetchGzipZone,
  findZoneRootForObject,
  formatPartName,
  formatPlaceUserList,
  approvedInSet,
  formatVersionKind,
  setChangeWords,
  setSteps,
  formatViewName,
  isClickNotDrag,
  locationSceneCounts,
  placeButtonsForState,
  placeJobErrorForAsset,
  placeJobForAsset,
  placeJobPhaseForAsset,
  placeUsers,
  type PickableObject,
} from './placeModel';
import type { ProjectJob } from '../activity/projectJobs';

describe('formatViewName', () => {
  it('turns saved view keys into readable names', () => {
    expect(formatViewName('shot-3')).toBe('Shot 3');
    expect(formatViewName('high')).toBe('From above');
    expect(formatViewName('reverse')).toBe('Reverse');
    expect(formatViewName('hero-wide')).toBe('Hero wide');
    expect(formatViewName('')).toBe('');
  });
});

describe('placeUsers and alsoUsedByText', () => {
  const project = {
    assets: {
      a: { id: 'a', name: 'Courtyard', category: 'environment', builtPlaceId: 'p1' },
      b: { id: 'b', name: 'Alley', category: 'environment', builtPlaceId: 'p1' },
      c: { id: 'c', name: 'Gate', category: 'environment', builtPlaceId: 'p1' },
      d: { id: 'd', name: 'Mara', category: 'character' },
      e: { id: 'e', name: 'Roof', category: 'environment', builtPlaceId: 'p2' },
    },
  } as unknown as FilmProject;

  it('finds locations sharing a 3D set', () => {
    expect(placeUsers(project, 'p1').map((a) => a.name)).toEqual(['Courtyard', 'Alley', 'Gate']);
    expect(placeUsers(project, 'p1', 'a').map((a) => a.name)).toEqual(['Alley', 'Gate']);
    expect(placeUsers(project, 'p2', 'e')).toEqual([]);
  });

  it('formats "Also used by" for one, two, and more locations', () => {
    expect(formatPlaceUserList(['A'])).toBe('A');
    expect(formatPlaceUserList(['A', 'B'])).toBe('A and B');
    expect(formatPlaceUserList(['A', 'B', 'C'])).toBe('A, B and C');
    expect(alsoUsedByText(project, 'p1', 'a')).toBe('Also used by Alley and Gate');
    expect(alsoUsedByText(project, 'p2', 'e')).toBeNull();
  });
});

describe('placeFov', () => {
  it('matches a 36 mm wide 16:9 sensor at 16:9 and wider, and expands vertically when narrower', () => {
    const fov16_9 = placeFov(36, 16 / 9);
    expect(fov16_9).toBeCloseTo((2 * Math.atan(10.125 / 36) * 180) / Math.PI, 6);

    // Wider than 16:9 keeps the vertical FOV so more is shown at the sides.
    expect(placeFov(36, 2.39)).toBeCloseTo(fov16_9, 6);

    // Narrower than 16:9 increases vertical FOV so the full 16:9 width stays visible.
    const fovSquare = placeFov(36, 1);
    expect(fovSquare).toBeGreaterThan(fov16_9);
    expect(fovSquare).toBeCloseTo((2 * Math.atan(18 / 36) * 180) / Math.PI, 6);
  });
});

describe('fetchGzipZone', () => {
  it('uncompresses gzip zone data', async () => {
    const payload = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const gz = gzipSync(payload);
    const fetchMock = vi.fn(async () => new Response(gz, { status: 200 }));

    const result = await fetchGzipZone('/api/projects/p/media/zone.glb.gz', undefined, fetchMock);
    expect(new Uint8Array(result)).toEqual(payload);
  });

  it('passes HTTP and fetch errors through', async () => {
    const badStatus = vi.fn(async () => new Response('missing', { status: 404 }));
    await expect(fetchGzipZone('/missing.glb.gz', undefined, badStatus)).rejects.toThrow('404');

    const netError = vi.fn(async () => {
      throw new Error('network down');
    });
    await expect(fetchGzipZone('/err.glb.gz', undefined, netError)).rejects.toThrow('network down');
  });

  it('stops on abort', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchMock = vi.fn(async () => new Response(new Uint8Array()));

    await expect(fetchGzipZone('/aborted.glb.gz', controller.signal, fetchMock)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetchMock).not.toHaveBeenCalled();

    const midController = new AbortController();
    const hangingFetch = vi.fn((_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Aborted', 'AbortError'));
        });
      }),
    );
    const pending = fetchGzipZone('/slow.glb.gz', midController.signal, hangingFetch as unknown as typeof fetch);
    midController.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('locationSceneCounts', () => {
  it('counts scenes per location from the active script and shot overrides', () => {
    const project = {
      activeScriptId: 'script_active',
      nodes: {
        script_active: {
          stage: 'script',
          artifacts: {
            scenes: [
              { id: 'sc_1', locationId: 'loc_a' },
              { id: 'sc_2', locationId: 'loc_a' },
              { id: 'sc_3', locationId: 'loc_b' },
            ],
          },
        },
        scene_1: {
          stage: 'scene',
          parentId: 'script_active',
          artifacts: { scriptSceneId: 'sc_1' },
          shotList: [{ id: 's1' }, { id: 's2', locationId: 'loc_c' }],
        },
        scene_orphaned: {
          stage: 'scene',
          orphaned: true,
          artifacts: { scriptSceneId: 'sc_2' },
          shotList: [{ id: 's3', locationId: 'loc_d' }],
        },
      },
    } as unknown as FilmProject;

    const counts = locationSceneCounts(project);
    expect(counts.get('loc_a')).toBe(2);
    expect(counts.get('loc_b')).toBe(1);
    expect(counts.get('loc_c')).toBe(1);
    expect(counts.get('loc_d')).toBeUndefined();
  });
});

describe('placeJobPhaseForAsset and placeJobErrorForAsset', () => {
  it('matches place jobs by assetIds instead of comparing names', () => {
    const jobs: ProjectJob[] = [
      {
        id: 'j1',
        registry: 'place',
        kind: 'place',
        nodeId: '',
        assetIds: ['loc_a', 'loc_b'],
        title: 'Harbour: Fixing the plan (2 of 4)',
        status: 'waiting',
        startedAt: 100,
      },
      {
        id: 'j2',
        registry: 'place',
        kind: 'place',
        nodeId: '',
        assetIds: ['loc_c'],
        title: 'Alley: Failed',
        status: 'failed',
        error: 'The plan still has 2 problems: bad camera',
        startedAt: 90,
        updatedAt: 95,
      },
    ];

    expect(placeJobForAsset(jobs, { id: 'loc_b' })?.id).toBe('j1');
    expect(placeJobPhaseForAsset(jobs, { id: 'loc_a' })).toBe('Fixing the plan (2 of 4)');
    expect(placeJobPhaseForAsset(jobs, { id: 'loc_b' })).toBe('Fixing the plan (2 of 4)');
    expect(placeJobPhaseForAsset(jobs, { id: 'loc_c' })).toBeNull();
    expect(placeJobErrorForAsset(jobs, { id: 'loc_c' })).toBe('The plan still has 2 problems: bad camera');
    expect(placeJobErrorForAsset(jobs, { id: 'loc_a' })).toBeNull();
  });
});

describe('formatVersionKind', () => {
  it('formats plan and detail version labels', () => {
    expect(formatVersionKind({ kind: 'plan' })).toBe('Rough');
    expect(formatVersionKind({ kind: 'detail' })).toBe('Detailed');
  });
});

describe('formatPartName', () => {
  it('turns zone ids into readable part names', () => {
    expect(formatPartName('wall.low')).toBe('Wall low');
    expect(formatPartName('kiosk_sign')).toBe('Kiosk sign');
    expect(formatPartName('street-lamp.1')).toBe('Street lamp 1');
    expect(formatPartName('')).toBe('');
  });
});

describe('part selection rules', () => {
  it('distinguishes clicks from drags', () => {
    expect(isClickNotDrag(100, 100, 102, 103)).toBe(true);
    expect(isClickNotDrag(100, 100, 112, 100)).toBe(false);
  });

  it('picks zone roots and rejects stand-ins or unrelated objects', () => {
    const scene: PickableObject = { parent: null };
    const zoneA: PickableObject = { parent: scene };
    const childMesh: PickableObject = { parent: zoneA };
    const standInsRoot: PickableObject = { parent: scene };
    const standInHead: PickableObject = { parent: standInsRoot };
    const stray: PickableObject = { parent: scene };

    expect(findZoneRootForObject(childMesh, [zoneA], standInsRoot)).toBe(zoneA);
    expect(findZoneRootForObject(zoneA, [zoneA], standInsRoot)).toBe(zoneA);
    expect(findZoneRootForObject(standInHead, [zoneA], standInsRoot)).toBeNull();
    expect(findZoneRootForObject(stray, [zoneA], standInsRoot)).toBeNull();
    expect(findZoneRootForObject(null, [zoneA], standInsRoot)).toBeNull();
  });
});

describe('placeButtonsForState', () => {
  it('shows Build detail and Change the plan for a plan version', () => {
    expect(placeButtonsForState({ versionKind: 'plan', hasPlan: true, hasActiveJob: false })).toEqual({
      showBuildDetail: true,
      showChangePlanInline: true,
      showBuildAgainMenu: false,
      showChangePlanMenu: false,
      disabled: false,
    });
  });

  it('moves Build again and Change the plan into the menu for detail versions with a plan', () => {
    expect(placeButtonsForState({ versionKind: 'detail', hasPlan: true, hasActiveJob: false })).toEqual({
      showBuildDetail: false,
      showChangePlanInline: false,
      showBuildAgainMenu: true,
      showChangePlanMenu: true,
      disabled: false,
    });
    expect(placeButtonsForState({ versionKind: 'detail', hasPlan: false, hasActiveJob: false })).toEqual({
      showBuildDetail: false,
      showChangePlanInline: false,
      showBuildAgainMenu: false,
      showChangePlanMenu: false,
      disabled: false,
    });
  });

  it('disables buttons while a job is running', () => {
    expect(placeButtonsForState({ versionKind: 'plan', hasPlan: true, hasActiveJob: true }).disabled).toBe(true);
    expect(placeButtonsForState({ versionKind: 'detail', hasPlan: true, hasActiveJob: true }).disabled).toBe(true);
  });
});

describe('what a 3D set says', () => {
  it('shows which part of the set is being made', () => {
    const states = (phase: string | undefined, follows = false) => setSteps(phase, follows).map(({ state }) => state);
    expect(states(undefined)).toEqual(['later', 'later', 'later']);
    expect(states('Planning')).toEqual(['now', 'later', 'later']);
    expect(states('Fixing the plan (2 of 3)')).toEqual(['done', 'now', 'later']);
    expect(setSteps('Fixing the plan (2 of 3)', false)[1].label).toBe('Trying it with the shots, attempt 2 of 3');
    expect(states('Building the 3D set', true)).toEqual(['done', 'done', 'now', 'later']);
  });

  it('counts the approved cameras in a set over scenes and variants', () => {
    const shot = (placeId: string, approved = true) => ({ cameras: [{ id: 'c', stagedIn: { placeId }, ...(approved ? { approvedRehearsal: {} } : {}) }], approved: 'c', lastNumber: 1 });
    const project = { nodes: {
      one: { id: 'one', parentId: 's1', previsShots: { a: shot('p'), b: shot('other'), c: shot('p', false) } },
      two: { id: 'two', parentId: 's1', previsShots: { a: shot('p') } },
      three: { id: 'three', parentId: 's2', previsShots: { d: shot('p') } },
    } } as never;
    expect(approvedInSet(project, 'p')).toEqual({ cameras: 3, scenes: 2 });
    expect(setChangeWords({ cameras: 3, scenes: 2 })).toContain('3 approved cameras stand in this set, in 2 scenes');
    expect(setChangeWords({ cameras: 0, scenes: 0 })).toBeUndefined();
  });
});
