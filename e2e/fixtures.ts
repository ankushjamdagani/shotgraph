import {replaceTimelineScenes} from '../server/src/domain/timeline';
import { test as base, expect, type APIRequestContext } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
export const test = base.extend<{
    project: any;
    scratch: string;
}>({
    request: async ({ playwright, baseURL }, use) => {
        const bootstrap = await playwright.request.newContext({ baseURL });
        const { token } = await (await bootstrap.get('/api/session')).json();
        const request = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { 'x-studio-token': token } });
        await use(request);
        await request.dispose();
        await bootstrap.dispose();
    },
    scratch: async ({}, use) => { const root = path.join(process.cwd(), '.tmp-e2e', 'projects', randomUUID()); await fs.mkdir(root, { recursive: true }); await use(root); await fs.rm(root, { recursive: true, force: true }); },
    project: async ({ request, scratch }, use) => {
        const response = await request.post('/api/projects/create', { data: { basePresetId: 'naturalist_doc', name: 'Regression film', path: scratch, emptyDAG: false } });
        expect(response.ok(), await response.text()).toBeTruthy();
        let { project } = await response.json();
        // Tests explicitly create a Video; production project creation does not.
        const video = await request.post(`/api/projects/${project.id}/nodes`, { data: { stage: 'assembly', title: 'Video' } });
        ({ project } = await video.json());
        const videoId = project.activeWorkingCutId;
        const updated = await request.patch(`/api/projects/${project.id}/timelines/${videoId}`, { data: { revision: project.revision, activate: true, document: replaceTimelineScenes(structuredClone(project.timelines[videoId]),project.scenes.map((scene:any)=>({sceneId:scene.id,shots:[]}))) } });
        expect(updated.ok(), await updated.text()).toBeTruthy();
        ({ project } = await updated.json());
        await use(project);
        await request.post(`/api/projects/${project.id}/remove`, { data: { moveToTrash: false } });
    },
});
export { expect };

/** Plan a shot on a Scene, rehearse it in the Scene's Previs and approve it, which creates its Shot. */
export async function createShotFromPanel(request: APIRequestContext, base: string, sceneId: string, title: string) {
    const scene = (await (await request.get(base)).json()).nodes[sceneId];
    const planId = randomUUID();
    const saved = await request.patch(`${base}/nodes/${sceneId}`, {
        data: { shotList: [...(scene.shotList ?? []), { id: planId, label: title, action: '', notes: '', duration: 4 }] },
    });
    expect(saved.ok(), await saved.text()).toBeTruthy();
    const opened = await request.post(`${base}/nodes`, { data: { stage: 'previs', parentId: sceneId, planId } });
    expect(opened.ok(), await opened.text()).toBeTruthy();
    const previs = (await opened.json()).node;
    const approved = await request.post(`${base}/nodes/${previs.id}/shots/${planId}/approve`);
    expect(approved.ok(), await approved.text()).toBeTruthy();
    const { project, shotId } = await approved.json();
    return project.nodes[shotId];
}

/** Create a library asset (optionally with an imported image on its default variant) and bind it to a node. */
export async function createBoundAsset(request: APIRequestContext, base: string, nodeId: string, fields: { name: string; coreDescription: string; imagePng?: string }) {
    const created = await request.post(`${base}/assets`, { data: { name: fields.name, category: 'character', coreDescription: fields.coreDescription } });
    expect(created.ok(), await created.text()).toBeTruthy();
    let { asset, project } = await created.json();
    if (fields.imagePng) {
        const imported = await request.post(`${base}/assets/${asset.id}/variants/${asset.defaultVariantId}/import`, { data: { base64: fields.imagePng } });
        expect(imported.ok(), await imported.text()).toBeTruthy();
        ({ asset, project } = await imported.json());
    }
    const bound = await request.post(`${base}/nodes/${nodeId}/asset-bindings`, { data: { revision: project.revision, assetBindings: [{ assetId: asset.id }] } });
    expect(bound.ok(), await bound.text()).toBeTruthy();
    return { asset, project: (await bound.json()).project };
}

/** 1×1 PNG for reference-image fixtures. */
export const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/**
 * Replace a Script's scenes. Script scenes own their Scene nodes: a new scene id creates a Scene node, and a
 * sample scene left out is deleted with its shots. Reuse a Scene node's `artifacts.scriptSceneId` to keep it.
 */
/**
 * Appends Script scenes (one action line each) and returns their auto-created Scene nodes, keyed by script scene id.
 * Scene nodes exist only as children of Script scenes, so tests that need a Scene write it in the Script.
 */
export async function writeScriptScenes(request: APIRequestContext, api: string, scriptId: string, scenes: { id: string; name: string }[]) {
    let project = await (await request.get(api)).json();
    let location = Object.values(project.assets ?? {}).find((asset: any) => asset.category === 'environment') as { id: string } | undefined;
    if (!location) {
        const created = await request.post(`${api}/assets`, { data: { name: 'Test Location', category: 'environment' } });
        if (!created.ok()) throw new Error(await created.text());
        location = (await created.json()).asset;
        project = await (await request.get(api)).json();
    }
    const script = project.nodes[scriptId];
    const added = scenes.map((scene) => ({
        id: scene.id, setting: 'EXT', locationId: location!.id, timeOfDay: 'DAY', objective: scene.name,
        elements: [{ id: `${scene.id}_action`, kind: 'action', description: scene.name }],
    }));
    const saved = await request.patch(`${api}/nodes/${scriptId}`, {
        data: { artifacts: { ...script.artifacts, scenes: [...(script.artifacts?.scenes ?? []), ...added] } },
    });
    if (!saved.ok()) throw new Error(await saved.text());
    const latest = (await saved.json()).project;
    return Object.fromEntries(scenes.map((scene) => [scene.id, Object.values(latest.nodes).find((node: any) =>
        node.stage === 'scene' && node.parentId === scriptId && node.artifacts?.scriptSceneId === scene.id)])) as Record<string, any>;
}

export async function replaceScriptScenes(request: APIRequestContext, project: any, script: any, scenes: { id: string }[], revision?: number) {
    const kept = new Set(scenes.map((scene) => scene.id));
    const removedScenes = Object.fromEntries(
        (script.artifacts.scenes ?? []).filter((scene: { id: string }) => !kept.has(scene.id)).map((scene: { id: string }) => [scene.id, 'delete']),
    );
    return request.patch(`/api/projects/${project.id}/nodes/${script.id}`, {
        ...(revision !== undefined ? { headers: { 'x-project-revision': String(revision) } } : {}),
        data: { artifacts: { ...script.artifacts, scenes }, removedScenes },
    });
}

/** Opens a Shot's panel and selects one of its takes in Takes. */
export async function openShotTake(page: import('@playwright/test').Page, shotId: string, takeTitle: string) {
  await page.locator(`.react-flow__node[data-id="${shotId}"]`).getByRole('button', { name: 'Open in panel', exact: true }).press('Enter');
  const takes = page.getByRole('region', { name: 'Selected node inspector' }).getByRole('region', { name: 'Takes', exact: true });
  await takes.getByRole('button', { name: new RegExp(`^${takeTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).click();
  return takes;
}

/** Opens a code take's composition in the Motion editor: Shot panel → Takes → Edit composition. */
export async function openCodeTake(page: import('@playwright/test').Page, shotId: string, takeTitle: string) {
  const takes = await openShotTake(page, shotId, takeTitle);
  await takes.getByRole('button', { name: 'Edit composition', exact: true }).click();
}
