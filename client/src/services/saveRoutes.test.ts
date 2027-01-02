import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isAuthoringWrite, waitsForSaves } from './api';

const SERVER = path.resolve(import.meta.dirname, '../../../server/src');

/** Every route of a project that is not a read, as the server registers it. */
function projectRoutes() {
  const files = readdirSync(SERVER, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts'));
  return files.flatMap((file) => {
    const source = readFileSync(path.join(SERVER, file), 'utf8');
    const base = source.match(/const BASE = ['`]([^'`]+)['`]/)?.[1] ?? '';
    return [...source.matchAll(/server\.(post|put|patch|delete)\s*(?:<[^;]{0,400}?>)?\(\s*(?:['"`]([^'"`]+)['"`]|(\w+)(?:\s*\+\s*['"]([^'"]+)['"])?)/g)].map(([, method, literal, name, suffix]) => {
      const named = name && source.match(new RegExp(`const ${name} = ['\`]([^'\`]+)['\`]`))?.[1];
      const route = (literal ?? named ?? `unknown:${name} in ${file}`).replace('${BASE}', base) + (suffix ?? '');
      return { method: method.toUpperCase(), route };
    });
  }).filter(({ route }) => route.startsWith('/api/projects/:id') || route.startsWith('unknown:'));
}

const sorted = () => projectRoutes().map(({ method, route }) => {
  const url = route.replace(/:\w+/g, 'x');
  const kind = isAuthoringWrite(url, method) ? 'save' : waitsForSaves(url) ? 'ask' : 'other';
  return { kind, line: `${method} ${route.replace('/api/projects/:id', '') || '/'}` };
});

describe('what counts as a save', () => {
  it('knows the address of every route', () => {
    const routes = projectRoutes();
    expect(routes.length).toBeGreaterThan(100);
    expect(routes.filter(({ route }) => route.startsWith('unknown:'))).toEqual([]);
  });

  /**
   * A new route lands here first. Ask: does its handler change the project before it answers? Then it is a save. Does it
   * only ask a model or start a job? Then it belongs in `ASKS` in api.ts, or stopping it reads "Couldn't save".
   */
  it('has every route that is not a read sorted by hand', () => {
    const lines = (kind: string) => sorted().filter((entry) => entry.kind === kind).map(({ line }) => line).sort();
    expect(lines('ask')).toMatchInlineSnapshot(`
      [
        "POST /ai/writing-partner",
        "POST /assets/:assetId/draft-identity",
        "POST /built-places",
        "POST /built-places/:placeId/build",
        "POST /built-places/:placeId/parts/:zoneId/rebuild",
        "POST /built-places/plan",
        "POST /exports/:exportId/reveal",
        "POST /nodes/:nodeId/motion/export",
        "POST /nodes/:nodeId/plans/:planId/ways",
        "POST /nodes/:nodeId/take-batch",
        "POST /nodes/:shotId/keyframes",
        "POST /nodes/:shotId/keyframes/change",
        "POST /shot-plan-batch",
        "POST /writing/alternatives",
        "POST /writing/next-question",
        "POST /writing/review-answers",
        "POST /writing/screenplay",
        "POST /writing/story-part",
      ]
    `);
    expect(lines('save')).toMatchInlineSnapshot(`
      [
        "DELETE /assets/:assetId",
        "DELETE /assets/:assetId/variants/:variantId",
        "DELETE /built-places/:placeId",
        "DELETE /nodes/:nodeId",
        "DELETE /nodes/:nodeId/motion/job",
        "DELETE /nodes/:previsId/shots/:planId/cameras/:cameraId",
        "DELETE /nodes/:sceneNodeId/shots/:planId",
        "DELETE /scripts/:scriptId/lines/:elementId/voice/takes/:takeId",
        "DELETE /timelines/:cutId",
        "DELETE /treatment/:nodeId/images/:imageId",
        "PATCH /",
        "PATCH /ai/action-models",
        "PATCH /assets/:assetId",
        "PATCH /built-places/:placeId",
        "PATCH /node-positions",
        "PATCH /nodes/:nodeId",
        "PATCH /nodes/:nodeId/motion",
        "PATCH /nodes/:nodeId/shot-brief",
        "PATCH /nodes/:previsId/shots/:planId/cameras/:cameraId",
        "PATCH /scenes/:sceneId/shots",
        "PATCH /scripts/:scriptId/lines/:elementId/voice",
        "PATCH /timelines/:cutId",
        "PATCH /treatment/:nodeId/images/:imageId",
        "POST /asset-names",
        "POST /assets",
        "POST /assets/:assetId/generations",
        "POST /assets/:assetId/variants",
        "POST /assets/:assetId/variants/:variantId/import",
        "POST /assets/:assetId/voice-sample",
        "POST /built-places/:placeId/keep-cameras",
        "POST /cast",
        "POST /comfy/jobs/:jobId/attach",
        "POST /film-timeline",
        "POST /generations/use",
        "POST /graph-deletion",
        "POST /ideas",
        "POST /nodes",
        "POST /nodes/:nodeId/activate-variant",
        "POST /nodes/:nodeId/archive-video-take",
        "POST /nodes/:nodeId/asset-bindings",
        "POST /nodes/:nodeId/media",
        "POST /nodes/:nodeId/motion/:action",
        "POST /nodes/:nodeId/motion/import",
        "POST /nodes/:nodeId/plans/:planId/import",
        "POST /nodes/:nodeId/prefer-video-take",
        "POST /nodes/:nodeId/previs-batch",
        "POST /nodes/:nodeId/pull-rehearsal",
        "POST /nodes/:nodeId/resolve-stale",
        "POST /nodes/:nodeId/use-in-video",
        "POST /nodes/:previsId/shots/:planId/cameras",
        "POST /nodes/:previsId/shots/:planId/cameras/:cameraId/approve",
        "POST /nodes/:previsId/shots/:planId/cameras/:cameraId/keep",
        "POST /nodes/:previsId/shots/:planId/cameras/:cameraId/use",
        "POST /nodes/:previsId/shots/:planId/move-clips/attach",
        "POST /nodes/:previsId/shots/:planId/rehearsal-frames",
        "POST /nodes/:previsId/shots/:planId/unapprove",
        "POST /nodes/:sceneId/keyframes/batch",
        "POST /nodes/:shotId/keyframe-approval",
        "POST /nodes/:shotId/keyframe-approval/keep",
        "POST /nodes/:shotId/keyframes/end-intent",
        "POST /nodes/:shotId/keyframes/select",
        "POST /nodes/:takeId/keep-video-take",
        "POST /nodes/:takeId/reuse-take",
        "POST /save",
        "POST /shot-video/:providerId/:action",
        "POST /shot-video/:providerId/jobs/:jobId/attach",
        "POST /stories/:storyId/cast/resolve",
        "POST /style/resolve",
        "POST /timelines",
        "POST /timelines/:cutId/:action",
        "POST /timelines/:cutId/import",
        "POST /timelines/:cutId/place-source",
        "POST /timelines/:cutId/replace-audio",
        "POST /timelines/:timelineId/asset-overlay",
        "POST /timelines/:timelineId/music",
        "POST /timelines/:timelineId/placements/:placementId/angle",
        "POST /timelines/:timelineId/timing-writeback",
        "POST /treatment-links",
        "POST /treatment/:nodeId/images/generate",
        "POST /undo",
        "POST /writing/drafts",
        "PUT /nodes/:nodeId/motion/file",
        "PUT /nodes/:nodeId/previs-blocking",
        "PUT /nodes/:previsId/shots/:planId/cameras/:cameraId/blocking",
        "PUT /nodes/:previsId/shots/:planId/cameras/:cameraId/light",
      ]
    `);
  });

  it('never marks a doubtful address as both', () => {
    for (const { method, route } of projectRoutes()) {
      const url = route.replace(/:\w+/g, 'x');
      expect(isAuthoringWrite(url, method) && waitsForSaves(url), route).toBe(false);
    }
  });
});
