import { gzipSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { placeFov } from '../../../../server/src/domain/builtPlace';
import type { FilmProject } from '../../types';
import {
  alsoUsedByText,
  fetchGzipZone,
  formatPlaceUserList,
  formatViewName,
  placeUsers,
} from './placeModel';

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

  it('finds locations sharing a 3D place', () => {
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
