import type { BuiltPlace } from '../../../../server/src/domain/builtPlace';
import type { FilmProject, ProjectAsset } from '../../types';
import { isActiveProjectJob, type ProjectJob } from '../activity/projectJobs';

/** Readable label for a saved view key in a 3D place manifest. */
export function formatViewName(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed === 'high') return 'From above';
  const spaced = trimmed.replace(/-/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Locations in the project that link to `placeId`. */
export function placeUsers(
  project: Pick<FilmProject, 'assets'>,
  placeId: string,
  exceptAssetId?: string,
): ProjectAsset[] {
  return Object.values(project.assets ?? {}).filter(
    (asset) =>
      asset.category === 'environment' &&
      asset.builtPlaceId === placeId &&
      asset.id !== exceptAssetId,
  );
}

/** Joins names as "A", "A and B", or "A, B and C". */
export function formatPlaceUserList(names: readonly string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function alsoUsedByText(
  project: Pick<FilmProject, 'assets'>,
  placeId: string,
  exceptAssetId: string,
): string | null {
  const others = placeUsers(project, placeId, exceptAssetId).map((asset) => asset.name);
  if (others.length === 0) return null;
  return `Also used by ${formatPlaceUserList(others)}`;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  throw new DOMException('Aborted', 'AbortError');
}

/** Fetches a gzip-compressed zone GLB and decompresses it to an ArrayBuffer. */
export async function fetchGzipZone(
  url: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<ArrayBuffer> {
  throwIfAborted(signal);
  const response = await fetchImpl(url, { signal });
  throwIfAborted(signal);
  if (!response.ok) {
    throw new Error(`Could not load part (${response.status}).`);
  }
  if (!response.body) {
    throw new Error('Could not load part.');
  }
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot open 3D places.');
  }
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'), signal ? { signal } : undefined);
  const buffer = await new Response(stream).arrayBuffer();
  throwIfAborted(signal);
  return buffer;
}

/** Active `place` job phase for this location when known, else null. */
export function placeJobPhaseForAsset(
  jobs: readonly ProjectJob[],
  asset: Pick<ProjectAsset, 'id'>,
  place?: Pick<BuiltPlace, 'name'>,
): string | null {
  for (const job of jobs) {
    if (job.registry !== 'place' && job.kind !== 'place') continue;
    if (!isActiveProjectJob(job)) continue;
    const title = job.title ?? '';
    const colon = title.indexOf(': ');
    const jobName = colon >= 0 ? title.slice(0, colon) : '';
    const phase = colon >= 0 ? title.slice(colon + 2) : '';
    const matchesAsset = job.assetId === asset.id;
    const matchesPlace = Boolean(place && jobName && jobName === place.name);
    if (matchesAsset || matchesPlace) {
      return phase || 'Building…';
    }
  }
  return null;
}
