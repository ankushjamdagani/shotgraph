import { useEffect, useState } from 'react';
import { placeFiles } from '../../../../../../server/src/domain/builtPlace';
import type { PlacePlan } from '../../../../../../server/src/domain/placePlan';
import { fetchGzipZone } from '../../../places/placeModel';
import { mediaUrl } from '../../../timeline/productionAssembly';

/** The walls and furniture of a 3D set, for the map and for telling when the camera runs into them. */
export function useSetPlan(projectId: string, set: { placeId: string; versionId: string } | undefined): PlacePlan | undefined {
  const [loaded, setLoaded] = useState<{ url: string; plan: PlacePlan }>();
  const url = set && mediaUrl(projectId, placeFiles(set.placeId, set.versionId).plan);
  useEffect(() => {
    if (!url) return;
    const ended = new AbortController();
    fetchGzipZone(url, ended.signal)
      .then((bytes) => setLoaded({ url, plan: (JSON.parse(new TextDecoder().decode(bytes)) as { plan: PlacePlan }).plan }))
      // Without it the map shows people only, and the server still refuses a camera inside a wall.
      .catch(() => {});
    return () => ended.abort();
  }, [url]);
  return loaded && loaded.url === url ? loaded.plan : undefined;
}
