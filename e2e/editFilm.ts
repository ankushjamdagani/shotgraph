import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { replaceTimelineScenes } from '../server/src/domain/timeline';

/** Sends a request to the API, which must succeed. A buffer is sent as a file. */
export type Call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT', path: string, body?: object | Buffer) => Promise<any>;

export const caller = (request: APIRequestContext): Call => async (method, path, body) => {
  const response = await request.fetch(path, { method, ...(Buffer.isBuffer(body) ? { data: body, headers: { 'Content-Type': 'application/octet-stream' } } : { data: body }) });
  expect(response.ok(), `${method} ${path}: ${await response.text()}`).toBeTruthy();
  return response.json();
};

export async function cutScroller(page: Page) {
  const main = page.getByRole('main', { name: 'Writing document' });
  const end = await main.evaluate((el) => el.scrollHeight - el.clientHeight);
  const anchor = await page.locator('[data-step-anchor="edit"]').evaluate((el) => ({
    top: el.getBoundingClientRect().top - el.closest('main')!.getBoundingClientRect().top + el.closest('main')!.scrollTop,
    turn: Number((el as HTMLElement).dataset.turn),
  }));
  expect(end).toBeGreaterThanOrEqual(anchor.top);
  return (progress: number) => main.evaluate((el, top) => el.scrollTo({ top, behavior: 'instant' }), anchor.top - anchor.turn * (1 - progress));
}

/** Every bar of the map covers its own clip once it has landed. */
export async function expectMapLanded(page: Page, scrollTo: (progress: number) => Promise<void>) {
  await scrollTo(0.68);
  await expect.poll(() => page.evaluate(() => {
    const clips = [...document.querySelectorAll<HTMLElement>('[data-clip-plan]')];
    const far = clips.map((clip) => {
      const plan = clip.dataset.clipPlan;
      const bar = document.querySelector(`[data-film-stage] [data-map-plan="${plan}"]`)!.getBoundingClientRect();
      const to = clip.getBoundingClientRect();
      return Math.max(Math.abs(bar.x - to.x), Math.abs(bar.y - to.y), Math.abs(bar.width - to.width), Math.abs(bar.height - to.height));
    });
    return clips.length === 5 ? Math.max(...far) : Infinity;
  })).toBeLessThan(1.5);
}

const ffmpeg = (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', ...args, 'pipe:1'], { maxBuffer: 64 * 1024 * 1024 });
/** A moving test picture with a tone, tinted by `hue`. */
export const clip = (hue: number, seconds: number) => ffmpeg(
  '-f', 'lavfi', '-i', `testsrc2=s=640x360:r=24:d=${seconds},hue=h=${hue}:s=.5`, '-f', 'lavfi', '-i', `sine=f=${200 + hue}:d=${seconds}`,
  '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4');
const still = (hue: number) => ffmpeg('-f', 'lavfi', '-i', `testsrc2=s=640x360:d=1,hue=h=${hue}:s=.3`, '-frames:v', '1', '-c:v', 'png', '-f', 'image2pipe');
const tone = (seconds: number) => ffmpeg('-f', 'lavfi', '-i', `sine=f=330:d=${seconds},tremolo=f=2:d=.9`, '-f', 'wav');

/**
 * A film of two scenes and five shots at every stage: the first has two takes, the second one, the third a camera
 * and no frame, and the last two only a plan. A sound file plays under them.
 */
export async function seedEditFilm(call: Call, project: any) {
  const base = `/api/projects/${project.id}`;
  const read = () => call('GET', base);
  const script = Object.values(project.nodes).find((node: any) => node.stage === 'script') as any;
  const { asset } = await call('POST', `${base}/assets`, { name: 'Harbour', category: 'environment' });
  const { asset: mara } = await call('POST', `${base}/assets`, { name: 'Mara', category: 'character' });
  const scene = (id: string, objective: string, elements: object[]) => ({ id, setting: 'EXT', locationId: asset.id, timeOfDay: 'NIGHT', objective, elements });
  const written = (await call('PATCH', `${base}/nodes/${script.id}`, {
    artifacts: { ...(await read()).nodes[script.id].artifacts, scenes: [
      scene('sc_pier', 'Mara waits.', [
        { id: 'pier_1', kind: 'action', description: 'Mara waits at the end of the pier.' },
        { id: 'pier_2', kind: 'dialogue', speakerId: mara.id, speaker: 'MARA', line: 'You came back.', channel: 'on_screen' },
        { id: 'pier_3', kind: 'action', description: 'A lantern goes out behind her.' },
      ]),
      scene('sc_boat', 'She leaves.', [{ id: 'boat_1', kind: 'action', description: 'She unties the boat.' }]),
    ] },
    removedScenes: Object.fromEntries(script.artifacts.scenes.map((old: any) => [old.id, 'delete'])),
  })).project;
  const sceneNode = (id: string) => (Object.values(written.nodes) as any[]).find((node) => node.stage === 'scene' && node.artifacts?.scriptSceneId === id);
  const pier = sceneNode('sc_pier'), boat = sceneNode('sc_boat');
  const plan = (id: string, label: string, duration: number, extra: object = {}) => ({ id, label, duration, action: `${label}.`, notes: '', shotType: 'MS', lens: '35mm', ...extra });
  await call('PATCH', `${base}/nodes/${pier.id}`, { shotList: [
    plan('p-wait', 'Mara waits', 3, { beatIds: ['pier_1'] }),
    plan('p-face', 'Her face', 2.5, { shotType: 'CU', lens: '65mm', beatIds: ['pier_2'] }),
    plan('p-lantern', 'The lantern goes out', 3, { beatIds: ['pier_3'] }),
  ] });
  await call('PATCH', `${base}/nodes/${boat.id}`, { shotList: [plan('p-rope', 'Untying the rope', 2.5, { beatIds: ['boat_1'] }), plan('p-away', 'Away from the pier', 4, { shotType: 'WS' })] });

  const { node: previs } = await call('POST', `${base}/nodes`, { stage: 'previs', parentId: pier.id, planId: 'p-wait' });
  await call('PUT', `${base}/nodes/${previs.id}/previs-blocking`, {
    revision: (await read()).revision, blocking: { objects: [{ name: 'Mara', kind: 'actor', shape: 'box', color: '#94a3b8', position: [0, 0.9, 0], size: [0.5, 1.8, 0.4] }] },
  });
  const shots: Record<string, string> = {}, takes: Record<string, string[]> = {};
  const film: [string, number[], number][] = [['p-wait', [0, 60], 6], ['p-face', [200], 4], ['p-lantern', [], 0]];
  for (const [planId, hues, seconds] of film) {
    if (planId !== 'p-wait') await call('POST', `${base}/nodes`, { stage: 'previs', parentId: pier.id, planId });
    const { shotId } = await call('POST', `${base}/nodes/${previs.id}/shots/${planId}/cameras/in-use/approve`);
    shots[planId] = shotId;
    takes[planId] = [];
    if (!hues.length) continue;
    await call('POST', `${base}/nodes/${shotId}/keyframes/import`, { base64: `data:image/png;base64,${still(hues[0]).toString('base64')}`, which: 'start' });
    const [frame] = (await read()).nodes[shotId].keyframes.takes;
    await call('POST', `${base}/nodes/${shotId}/keyframe-approval`, { startFrameId: frame.id, approved: true });
    for (const [index, hue] of hues.entries()) {
      const { node } = await call('POST', `${base}/nodes`, { stage: 'footage', parentId: shotId, title: `Take ${index + 1}` });
      await call('POST', `${base}/nodes/${node.id}/media?filename=take.mp4&start=0&duration=${seconds}`, clip(hue, seconds));
      takes[planId].push(node.id);
    }
    await call('POST', `${base}/nodes/${shotId}/prefer-video-take`, { takeId: takes[planId][0] });
  }
  // Starts a cut of these two scenes only.
  const opened = (await call('POST', `${base}/film-timeline`)).project;
  const timelineId = opened.activeWorkingCutId as string;
  if (opened.timelines[timelineId].sequence.some((entry: any) => ![pier.sceneId, boat.sceneId].includes(entry.sceneId))) {
    await call('PATCH', `${base}/timelines/${timelineId}`, { revision: opened.revision, document: replaceTimelineScenes(opened.timelines[timelineId], []) });
    await call('POST', `${base}/film-timeline`);
  }
  await call('POST', `${base}/timelines/${timelineId}/import?filename=waves.wav&duration=9&as=layer`, tone(9));
  return { base, read, timelineId, shots, takes, pier, boat, previs };
}

/** A video provider that finishes each job as soon as `release` is called. */
export async function fakeVideoProvider(port: number, video: Buffer) {
  const prompts: string[] = [];
  const negativePrompts: string[] = [];
  const seeds: number[] = [];
  const jobs = new Set<string>();
  let released = false;
  let refuse = false, lose = false;
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const json = (value: unknown) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(value)); };
    if (url.pathname === '/object_info') return json({ Prompt: {}, SaveVideo: {} });
    if (url.pathname === '/prompt') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk as Buffer);
      if (lose) { lose = false; return req.socket.destroy(); }
      if (refuse) { refuse = false; res.statusCode = 400; return json({ error: { message: 'Out of memory' } }); }
      const promptGraph = JSON.parse(Buffer.concat(chunks).toString()).prompt;
      const { text, seed } = promptGraph.text.inputs;
      prompts.push(text);
      negativePrompts.push(promptGraph.neg?.inputs?.text ?? '');
      seeds.push(seed);
      const id = randomUUID();
      jobs.add(id);
      return json({ prompt_id: id });
    }
    if (url.pathname === '/queue') return json({ queue_running: [], queue_pending: released ? [] : [...jobs].map((id) => [0, id]) });
    if (url.pathname.startsWith('/history/')) {
      const id = url.pathname.split('/').at(-1)!;
      return json(released && jobs.has(id) ? { [id]: { status: { status_str: 'success', completed: true },
        outputs: { save: { gifs: [{ filename: 'take.mp4', subfolder: '', type: 'output' }] } } } } : {});
    }
    if (url.pathname === '/view') return res.end(video);
    res.statusCode = 404;
    return json({ error: 'Unexpected provider request' });
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { prompts, negativePrompts, seeds, release: () => { released = true; }, refuseNext: () => { refuse = true; }, loseNext: () => { lose = true; }, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

/** Points the project's takes at the provider. */
export async function useFakeProvider(call: Call, base: string) {
  const { workflow } = await call('POST', `${base}/comfy/workflows`, {
    name: 'Video fixture', kind: 'video', outputNodeId: 'save',
    workflow: {
      text: { class_type: 'Prompt', inputs: { text: '', seed: 0 } },
      neg: { class_type: 'Prompt', inputs: { text: '' } },
      save: { class_type: 'SaveVideo', inputs: {} },
    },
    prompt: { nodeId: 'text', input: 'text' },
    negativePrompt: { nodeId: 'neg', input: 'text' },
    seed: { nodeId: 'text', input: 'seed' },
  });
  await call('PATCH', `${base}/ai/action-models`, { revision: (await call('GET', base)).revision, action: 'take.generate', modelId: `workflow:${workflow.id}` });
}
