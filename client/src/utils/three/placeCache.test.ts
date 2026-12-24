import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPlaceCache } from './placeCache';

describe('placeCache', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shares one download between simultaneous users and gives each a clone', async () => {
    const dispose = vi.fn();
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    root.add(mesh);

    let resolveLoad!: (value: { root: THREE.Group; environment?: unknown; dispose: () => void }) => void;
    const load = vi.fn(
      () =>
        new Promise<{ root: THREE.Group; environment?: unknown; dispose: () => void }>((resolve) => {
          resolveLoad = resolve;
        }),
    );

    const cache = createPlaceCache({ load, disposeDelayMs: 30_000 });
    const key = { projectId: 'p1', placeId: 'place1', versionId: 'v1' };

    const p1 = cache.acquire(key);
    const p2 = cache.acquire(key);
    expect(load).toHaveBeenCalledTimes(1);

    resolveLoad({ root, environment: { exposure: 1.2 }, dispose });
    const [a, b] = await Promise.all([p1, p2]);

    expect(a.root).not.toBe(b.root);
    expect(a.root.children[0]).not.toBe(b.root.children[0]);
    expect((a.root.children[0] as THREE.Mesh).geometry).toBe((b.root.children[0] as THREE.Mesh).geometry);
    expect(dispose).not.toHaveBeenCalled();

    a.release();
    b.release();
  });

  it('disposes after the last user leaves and delay elapses, and cancels disposal if re-acquired', async () => {
    vi.useFakeTimers();
    const dispose = vi.fn();
    const load = vi.fn(async () => ({ root: new THREE.Group(), dispose }));
    const cache = createPlaceCache({ load, disposeDelayMs: 30_000 });
    const key = { projectId: 'p1', placeId: 'place1', versionId: 'v1' };

    const first = await cache.acquire(key);
    first.release();
    vi.advanceTimersByTime(15_000);
    expect(dispose).not.toHaveBeenCalled();

    // Re-acquiring before 30s cancels disposal and reuses the cached place.
    const second = await cache.acquire(key);
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30_000);
    expect(dispose).not.toHaveBeenCalled();

    second.release();
    vi.advanceTimersByTime(29_999);
    expect(dispose).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('does not keep a failed load', async () => {
    const dispose = vi.fn();
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce({ root: new THREE.Group(), dispose });
    const cache = createPlaceCache({ load, disposeDelayMs: 30_000 });
    const key = { projectId: 'p1', placeId: 'place1', versionId: 'v1' };

    await expect(cache.acquire(key)).rejects.toThrow('network error');
    expect(cache.size()).toBe(0);

    const recovered = await cache.acquire(key);
    expect(load).toHaveBeenCalledTimes(2);
    recovered.release();
  });
});
