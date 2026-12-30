import type { BuiltPlaceVersion, BuiltPlaceVersionKind } from '../../../../server/src/domain/builtPlace';
import type { FilmProject, ProjectAsset } from '../../types';
import { isActiveProjectJob, type ProjectJob } from '../activity/projectJobs';

/** Readable label for a saved view key in a 3D set manifest. */
export function formatViewName(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return '';
  if (trimmed === 'high') return 'From above';
  const spaced = trimmed.replace(/-/g, ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Readable label for a zone id (e.g. `wall.low` -> `Wall low`). */
export function formatPartName(zoneId: string): string {
  const trimmed = zoneId.trim();
  if (!trimmed) return '';
  const spaced = trimmed.replace(/[._-]+/g, ' ').trim();
  if (!spaced) return trimmed;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function isClickNotDrag(
  downX: number,
  downY: number,
  upX: number,
  upY: number,
  thresholdPx = 5,
): boolean {
  return Math.hypot(upX - downX, upY - downY) <= thresholdPx;
}

export interface PickableObject {
  parent: PickableObject | null;
}

/** Finds the zone root that owns `object`, ignoring anything under `standInsRoot`. */
export function findZoneRootForObject<T extends PickableObject>(
  object: T | null | undefined,
  zoneRoots: readonly T[],
  standInsRoot?: T | null,
): T | null {
  if (!object || zoneRoots.length === 0) return null;
  const zoneSet = new Set(zoneRoots);
  let cur: PickableObject | null = object;
  while (cur) {
    if (standInsRoot && cur === standInsRoot) return null;
    if (zoneSet.has(cur as T)) return cur as T;
    cur = cur.parent;
  }
  return null;
}

export interface PlaceButtonsState {
  showBuildDetail: boolean;
  showChangePlanInline: boolean;
  showBuildAgainMenu: boolean;
  showChangePlanMenu: boolean;
  disabled: boolean;
}

export function placeButtonsForState(opts: {
  versionKind: BuiltPlaceVersionKind | undefined;
  hasPlan: boolean;
  hasActiveJob: boolean;
}): PlaceButtonsState {
  const isPlan = opts.versionKind === 'plan';
  const isDetail = opts.versionKind === 'detail';
  return {
    showBuildDetail: isPlan,
    showChangePlanInline: isPlan,
    showBuildAgainMenu: isDetail && opts.hasPlan,
    showChangePlanMenu: isDetail && opts.hasPlan,
    disabled: opts.hasActiveJob,
  };
}

/** Readable kind label for a built place version. */
export function formatVersionKind(version: Pick<BuiltPlaceVersion, 'kind'>): 'Rough' | 'Detailed' {
  return version.kind === 'plan' ? 'Rough' : 'Detailed';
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

/** How many approved cameras stand in a set, over all scenes, Previs variants and locations, and in how many scenes. */
export function approvedInSet(project: Pick<FilmProject, 'nodes'>, placeId: string): { cameras: number; scenes: number } {
  const scenes = new Set<string>();
  let cameras = 0;
  for (const node of Object.values(project.nodes ?? {})) {
    for (const shot of Object.values(node.previsShots ?? {})) {
      const approved = shot.cameras.find(({ id, approvedRehearsal }) => id === shot.approved && approvedRehearsal);
      if (approved?.stagedIn?.placeId !== placeId) continue;
      cameras += 1;
      scenes.add(node.parentId ?? node.id);
    }
  }
  return { cameras, scenes: scenes.size };
}

/** What changing a set means for the cameras approved in it. Nothing when there are none. */
export function setChangeWords({ cameras, scenes }: { cameras: number; scenes: number }): string | undefined {
  if (!cameras) return undefined;
  return `${cameras} approved ${cameras === 1 ? 'camera stands' : 'cameras stand'} in this set${scenes > 1 ? `, in ${scenes} scenes` : ''}. Nothing is lost, but you will have to look at ${cameras === 1 ? 'it' : 'them'} again.`;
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

/** Number of scenes in the active script that use each location (directly or via a shot). */
export function locationSceneCounts(
  project: Pick<FilmProject, 'activeScriptId' | 'nodes'>,
): Map<string, number> {
  const counts = new Map<string, number>();
  const activeScriptId = project.activeScriptId;
  const nodes = project.nodes ?? {};
  const scriptNode = activeScriptId ? nodes[activeScriptId] : undefined;
  if (!scriptNode || scriptNode.stage !== 'script') return counts;

  const scriptScenes = Array.isArray(scriptNode.artifacts?.scenes) ? scriptNode.artifacts.scenes : [];
  const sceneNodeByScriptId = new Map<string, (typeof nodes)[string]>();
  for (const node of Object.values(nodes)) {
    if (!node || node.stage !== 'scene' || node.orphaned) continue;
    const ssid = node.artifacts?.scriptSceneId;
    if (!ssid) continue;
    const existing = sceneNodeByScriptId.get(ssid);
    if (!existing || node.parentId === activeScriptId) {
      sceneNodeByScriptId.set(ssid, node);
    }
  }

  for (const sc of scriptScenes) {
    const locIds = new Set<string>();
    if (sc.locationId) locIds.add(sc.locationId);
    const sceneNode = sceneNodeByScriptId.get(sc.id);
    for (const sh of sceneNode?.shotList ?? []) {
      const effectivePlace = sh.locationId || sc.locationId;
      if (effectivePlace) locIds.add(effectivePlace);
    }
    for (const id of locIds) {
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }

  return counts;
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
    throw new Error('This browser cannot open 3D sets.');
  }
  const stream = response.body.pipeThrough(new DecompressionStream('gzip'), signal ? { signal } : undefined);
  const buffer = await new Response(stream).arrayBuffer();
  throwIfAborted(signal);
  return buffer;
}

export interface SetStep { label: string; state: 'done' | 'now' | 'later' }

/** The parts of making a 3D set, and which one its job is in. `follows` adds the camera that waits for it. */
export function setSteps(phase: string | undefined, follows: boolean): SetStep[] {
  const fixing = phase?.match(/\((\d+) of (\d+)\)/);
  const now = !phase || phase === 'Queued' ? -1 : /^Building|^Kept/.test(phase) ? 2 : fixing ? 1 : 0;
  const labels = [
    'Planning walls, doors and things',
    fixing ? `Trying it with the shots, attempt ${fixing[1]} of ${fixing[2]}` : 'Trying it with the shots',
    'Building it',
    ...(follows ? ['This shot’s camera'] : []),
  ];
  return labels.map((label, at) => ({ label, state: at < now ? 'done' : at === now ? 'now' : 'later' }));
}

function matchesPlaceAsset(job: ProjectJob, assetId: string): boolean {
  if (job.registry !== 'place' && job.kind !== 'place') return false;
  if (Array.isArray(job.assetIds) && job.assetIds.includes(assetId)) return true;
  return job.assetId === assetId;
}

/** Active `place` job for this location when running, else null. */
export function placeJobForAsset(
  jobs: readonly ProjectJob[],
  asset: Pick<ProjectAsset, 'id'>,
): ProjectJob | null {
  for (const job of jobs) {
    if (!matchesPlaceAsset(job, asset.id)) continue;
    if (isActiveProjectJob(job)) return job;
  }
  return null;
}

/** Active `place` job phase for this location when known, else null. */
export function placeJobPhaseForAsset(
  jobs: readonly ProjectJob[],
  asset: Pick<ProjectAsset, 'id'>,
): string | null {
  const job = placeJobForAsset(jobs, asset);
  if (!job) return null;
  const title = job.title ?? '';
  const colon = title.indexOf(': ');
  const phase = colon >= 0 ? title.slice(colon + 2) : '';
  return phase || 'Making the 3D set…';
}

/** Latest failed `place` job error for this location when no newer job exists, else null. */
export function placeJobErrorForAsset(
  jobs: readonly ProjectJob[],
  asset: Pick<ProjectAsset, 'id'>,
): string | null {
  let latest: ProjectJob | null = null;
  let latestTs = -Infinity;
  for (const job of jobs) {
    if (!matchesPlaceAsset(job, asset.id)) continue;
    if (isActiveProjectJob(job)) return null;
    const ts = job.updatedAt ?? job.startedAt;
    if (ts >= latestTs) {
      latestTs = ts;
      latest = job;
    }
  }
  if (latest?.status === 'failed') {
    return latest.error ?? 'The 3D set was not made.';
  }
  return null;
}

function extractPhaseFromTitle(title: string | undefined): string {
  const text = title ?? '';
  const colon = text.indexOf(': ');
  const phase = colon >= 0 ? text.slice(colon + 2) : '';
  return phase || 'Making the 3D set…';
}

/** Active `place` job for a specific `placeId` when running, else null. */
export function placeJobForPlace(
  jobs: readonly ProjectJob[],
  placeId: string,
): ProjectJob | null {
  for (const job of jobs) {
    if (job.registry !== 'place' && job.kind !== 'place') continue;
    if (job.placeId === placeId && isActiveProjectJob(job)) return job;
  }
  return null;
}

/** Active `place` job phase for a specific `placeId`, else null. */
export function placeJobPhaseForPlace(
  jobs: readonly ProjectJob[],
  placeId: string,
): string | null {
  const job = placeJobForPlace(jobs, placeId);
  if (!job) return null;
  return extractPhaseFromTitle(job.title);
}
