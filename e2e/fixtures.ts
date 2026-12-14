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

export async function createShotFromPanel(request: APIRequestContext, base: string, sceneId: string, title: string) {
    const create = async (data: object) => {
        const response = await request.post(`${base}/nodes`, { data });
        expect(response.ok(), await response.text()).toBeTruthy();
        return (await response.json()).node;
    };
    const board = await create({ stage: 'storyboard', parentId: sceneId, title: `${title} board` });
    const panelId = randomUUID();
    const saved = await request.patch(`${base}/nodes/${board.id}`, {
        data: { storyboardPanels: [{ id: panelId, label: title, duration: 4 }] },
    });
    expect(saved.ok(), await saved.text()).toBeTruthy();
    const previs = await create({ stage: 'previs', parentId: board.id, storyboardPanelId: panelId, plannedDurationSec: 4 });
    const approved = await request.post(`${base}/nodes/${previs.id}/approve-rehearsal`);
    expect(approved.ok(), await approved.text()).toBeTruthy();
    return create({ stage: 'shot', parentId: previs.id });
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
