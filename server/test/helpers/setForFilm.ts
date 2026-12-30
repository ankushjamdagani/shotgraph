import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { buildProjectAsset } from '../../src/domain/assets.js';
import { placeFiles } from '../../src/domain/builtPlace.js';
import type { PlacePlan } from '../../src/domain/placePlan.js';
import type { FilmProject } from '../../src/services/projectService.js';
import { makePlacePlan } from './placeProject.js';

/** Gives a location of the project a 3D set, 'place-1' in version 'v1'. Write its plan with `writeSetPlan`. */
export function addSet(project: FilmProject, locationId = 'yard'): void {
  const at = '2026-01-01T00:00:00.000Z';
  project.assets![locationId] ??= buildProjectAsset({ id: locationId, name: 'Yard', category: 'environment' });
  project.assets![locationId].builtPlaceId = 'place-1';
  project.builtPlaces = { 'place-1': { id: 'place-1', name: 'Yard', versionId: 'v1', createdAt: at, updatedAt: at,
    versions: [{ id: 'v1', kind: 'plan', createdAt: at, cost: { draws: 1, triangles: 2, bytes: 3, lights: 1 } }] } };
}

/** Puts another version of the set in use. */
export function nextVersion(project: FilmProject, id: string, kind: 'plan' | 'detail' = 'plan'): void {
  const place = project.builtPlaces!['place-1'];
  if (!place.versions.some((version) => version.id === id)) place.versions.push({ ...place.versions[0], id, kind, ...(kind === 'detail' ? { planned: true } : {}) });
  place.versionId = id;
}

export async function writeSetPlan(projectRoot: string, plan: Partial<PlacePlan> = {}, version = 'v1'): Promise<void> {
  const file = path.join(projectRoot, placeFiles('place-1', version).plan);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, gzipSync(JSON.stringify({ input: {}, plan: { ...makePlacePlan(), ...plan } })));
}
