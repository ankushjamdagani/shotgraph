import {replaceTimelineScenes} from '../server/src/domain/timeline';
import { test as base, expect, type APIRequestContext } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { createWriteStream } from 'node:fs';

/**
 * Each Playwright worker runs its own API server and Vite client with its own STUDIO_HOME, so spec files run in
 * parallel without sharing ports, registries or provider settings. Worker 0 keeps the historical ports; worker N adds
 * 1000 × N. `STUDIO_E2E_PORT_SHIFT` moves them all, for a run beside another checkout's. Mock providers a spec starts (ComfyUI, the voice/Gemini mock) listen on `ports.comfy` / `ports.voice`, a language model on `ports.language`.
 */
export type WorkerPorts = { api: number; client: number; comfy: number; voice: number; language: number };

async function waitFor(url: string, child: ChildProcess, log: string, timeoutMs = 60_000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
        if (child.exitCode !== null) throw new Error(`Server exited (${child.exitCode}) before ${url} answered; see ${log}`);
        try { if ((await fetch(url)).status < 500) return; } catch { /* not up yet */ }
        await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error(`${url} did not answer within ${timeoutMs / 1000}s; see ${log}`);
}

function launch(command: string, args: string[], env: Record<string, string>, log: string) {
    const out = createWriteStream(log);
    // Own process group, so teardown also stops the grandchildren npm and Vite start.
    const child = spawn(command, args, { cwd: process.cwd(), env: { ...process.env, ...env }, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout?.pipe(out);
    child.stderr?.pipe(out);
    return child;
}

function stop(child: ChildProcess) {
    if (child.pid && child.exitCode === null) {
        try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
    }
}

export const test = base.extend<{
    project: any;
    scratch: string;
}, {
    ports: WorkerPorts;
    workerServers: void;
}>({
    ports: [async ({}, use, workerInfo) => {
        const offset = Number(process.env.STUDIO_E2E_PORT_SHIFT || 0) + 1000 * workerInfo.parallelIndex;
        await use({ api: 3131 + offset, client: 3100 + offset, comfy: 3198 + offset, voice: 3199 + offset, language: 3196 + offset });
    }, { scope: 'worker' }],
    workerServers: [async ({ ports }, use, workerInfo) => {
        const root = path.join(process.cwd(), '.tmp-e2e', `worker-${workerInfo.parallelIndex}`);
        await fs.rm(path.join(root, 'registry'), { recursive: true, force: true });
        await fs.mkdir(path.join(root, 'registry'), { recursive: true });
        const clientUrl = `http://127.0.0.1:${ports.client}`, apiUrl = `http://127.0.0.1:${ports.api}`;
        const serverLog = path.join(root, 'server.log'), clientLog = path.join(root, 'client.log');
        const server = launch('node', ['--import', 'tsx', 'server/src/index.ts'], {
            PORT: String(ports.api), STUDIO_HOME: path.join(root, 'registry'), STUDIO_ORIGINS: clientUrl,
            STUDIO_COMFYUI_URL: `http://127.0.0.1:${ports.comfy}`,
            STUDIO_VOICE_E2E_MOCK: '1', STUDIO_VOICE_E2E_MOCK_URL: `http://127.0.0.1:${ports.voice}`,
            // Nobody answers here until a spec starts `fakeLanguageModel`.
            STUDIO_OLLAMA_URL: `http://127.0.0.1:${ports.language}`,
            STUDIO_REVEAL_DISABLED: '1',
            // `e2e/bin/codex` asks `fakeLanguageModel` too.
            PATH: `${path.join(process.cwd(), 'e2e', 'bin')}${path.delimiter}${process.env.PATH ?? ''}`,
        }, serverLog);
        const client = launch('npm', ['--workspace=client', 'run', 'dev'], {
            STUDIO_CLIENT_PORT: String(ports.client), STUDIO_API_URL: apiUrl, STUDIO_E2E: '1',
            STUDIO_VITE_CACHE_DIR: path.join(root, 'vite-cache'),
            // GlitchTip requests are intercepted by page.route in client-monitoring; the host is never contacted.
            VITE_GLITCHTIP_DSN: 'http://e2ekey@127.0.0.1:3197/1',
            // Override client/.env.local so e2e asserts the default (bodies off).
            VITE_GLITCHTIP_FULL_PAYLOADS: 'false',
            VITE_LAYOUT_PANEL: 'off',
        }, clientLog);
        try {
            await Promise.all([waitFor(`${apiUrl}/api/health`, server, serverLog), waitFor(clientUrl, client, clientLog)]);
            await use();
        } finally {
            stop(client);
            stop(server);
        }
    }, { scope: 'worker', auto: true }],
    page: async ({ page }, use) => {
        // The Story page asks for suggested stories by itself: a test must never reach a real model. A spec's own route wins.
        await page.route('**/api/ai/story-directions', (route) => route.fulfill({ json: { success: true, directions: ['One', 'Two', 'Three'].map((n) => ({
            title: `Stub story ${n}`, story: `Stub opening ${n}.\n\nStub middle ${n}.`, payoff: `Stub ending ${n}.`, angle: `Stub angle ${n}`,
        })) } }));
        await use(page);
    },
    baseURL: async ({ ports }, use) => { await use(`http://127.0.0.1:${ports.client}`); },
    request: async ({ playwright, baseURL }, use) => {
        const bootstrap = await playwright.request.newContext({ baseURL });
        const { token } = await (await bootstrap.get('/api/session')).json();
        const request = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { 'x-studio-token': token } });
        await use(request);
        await request.dispose();
        await bootstrap.dispose();
    },
    scratch: async ({}, use) => { const root = path.join(process.cwd(), '.tmp-e2e', 'projects', randomUUID()); await fs.mkdir(root, { recursive: true }); await use(root);
      // The server may still be writing trace runs into the project when the test ends; retry until it settles.
      await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); },
    project: async ({ request, scratch }, use) => {
        const response = await request.post('/api/projects/create', { data: { basePresetId: 'naturalist_doc', name: 'Regression film', path: scratch, emptyDAG: false } });
        expect(response.ok(), await response.text()).toBeTruthy();
        let { project } = await response.json();
        // The project timeline opens with the editor; tests open it up front.
        const video = await request.post(`/api/projects/${project.id}/film-timeline`);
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
    const approved = await request.post(`${base}/nodes/${previs.id}/shots/${planId}/cameras/in-use/approve`);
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
        // A setup may move a scene to another place: the cameras of the ready-made film stay behind.
        data: { artifacts: { ...script.artifacts, scenes }, removedScenes, moveCameras: true },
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
  const edit = takes.getByRole('button', { name: 'Edit composition', exact: true });
  if (!(await edit.isVisible())) {
    const actions = takes.locator('summary[aria-label="Version actions"]');
    if (await actions.isVisible()) await actions.click();
  }
  await edit.click();
}

/** Opens Project Settings from the project menu in the header. */
export async function openProjectSettings(page: import('@playwright/test').Page) {
  await page.getByTitle(/Project options$/).click();
  await page.getByTestId('project-title-menu').getByRole('button', { name: /^Settings/ }).click();
}

/** Creates an asset bound to nothing. Each of `looks` is a further look, with a picture. */
export async function createAsset(
    request: APIRequestContext, base: string,
    { looks = [], ...fields }: { name: string; category: 'character' | 'environment' | 'prop' | 'product'; aliases?: string[]; tags?: string[]; looks?: string[] },
) {
    const created = await request.post(`${base}/assets`, { data: fields });
    expect(created.ok(), await created.text()).toBeTruthy();
    let { asset } = await created.json();
    for (const label of looks) {
        const added = await request.post(`${base}/assets/${asset.id}/variants`, { data: { label } });
        expect(added.ok(), await added.text()).toBeTruthy();
        const { variant } = await added.json();
        const imported = await request.post(`${base}/assets/${asset.id}/variants/${variant.id}/import`, { data: { base64: PNG_1X1 } });
        expect(imported.ok(), await imported.text()).toBeTruthy();
        ({ asset } = await imported.json());
    }
    return asset;
}

/** Plans one shot per name on a Scene. Nothing is rehearsed or approved. */
export async function planShots(request: APIRequestContext, base: string, sceneId: string, names: string[]) {
    const saved = await request.patch(`${base}/nodes/${sceneId}`, {
        data: { shotList: names.map((name) => ({ id: `plan-${name}`, label: `Shot ${name}`, shotType: 'WS', action: 'Rain.', notes: '', duration: 4 })) },
    });
    expect(saved.ok(), await saved.text()).toBeTruthy();
}
