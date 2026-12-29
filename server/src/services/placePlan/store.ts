import fs from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { placeFiles } from '../../domain/builtPlace.js';
import type { PlacePlanStoredData } from '../../domain/placePlan.js';
import { containedPath } from '../fileSafety.js';

export async function readPlacePlan(
  projectRoot: string, placeId: string, versionId: string,
): Promise<PlacePlanStoredData | undefined> {
  try {
    const file = containedPath(projectRoot, placeFiles(placeId, versionId).plan);
    const data = JSON.parse(gunzipSync(await fs.readFile(file)).toString('utf8')) as PlacePlanStoredData;
    return Array.isArray(data?.plan?.shots) && Array.isArray(data.plan.performers) ? data : undefined;
  } catch {
    return undefined;
  }
}
