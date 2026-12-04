import {timelineScenes,replaceTimelineScenes} from '../server/src/domain/timeline';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { APIRequestContext } from '@playwright/test';
import { test, expect } from './fixtures';

async function setupAssembly(request: APIRequestContext, scratch: string) {
  const created = await request.post('/api/projects/create', {
    data: {
      name: 'Assembly QA',
      path: scratch,
      emptyDAG: false,
      ideaPrompt: 'A train arrives.',
      genesisConfig: {
        branches: [{ id: 1, title: 'Train', aesthetic: 'Editorial' }],
      },
    },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const { project } = await created.json();
  const base = '/api/projects/' + project.id;
  const snapshot = async () => (await request.get(base)).json();
  const add = async (stage: string, parentId: string, title: string) => {
    const response = await request.post(base + '/nodes', {
      data: { stage, parentId, title },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).node;
  };
  const root = Object.values(project.nodes).find(
    (n: any) => n.stage === 'ideation',
  ) as any;
  const story =
    (Object.values(project.nodes).find(
      (n: any) => n.stage === 'story',
    ) as any) || (await add('story', root.id, 'Assembly story'));
  const script = await add('script', story.id, 'Assembly script');
  const scene = await add('scene', script.id, 'Station');
  const shot = await add('shot', scene.id, 'Platform');
  const take = await add('footage', shot.id, 'Platform take');
  const raw = join(scratch, 'platform.mp4');
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=tan:s=160x90:r=30:d=6',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    raw,
  ]);
  const imported = await request.post(
    base +
      '/nodes/' +
      take.id +
      '/media?filename=platform.mp4&start=0&duration=6',
    {
      headers: { 'Content-Type': 'application/octet-stream' },
      data: await readFile(raw),
    },
  );
  expect(imported.ok(), await imported.text()).toBeTruthy();
  const rootVideo=await add('assembly','','Video');
  let current = await snapshot();
  const membership=await request.patch(base+'/timelines/'+rootVideo.id,{data:{revision:current.revision,activate:true,document:replaceTimelineScenes({...structuredClone(current.timelines[rootVideo.id]),width:90,height:160},[{sceneId:scene.sceneId,shots:[]}])}});expect(membership.ok(),await membership.text()).toBeTruthy();current=await snapshot();
  const placements = await request.patch(
    base + '/scenes/' + scene.sceneId + '/shots',
    {
      data: {
        revision: current.revision,
        shots: [
          {
            shotId: shot.id,
            videoTakeId: take.id,
            durationSec: 4,
            trimStartSec: 0,
          },
        ],
      },
    },
  );
  expect(placements.ok(), await placements.text()).toBeTruthy();
  current = await snapshot();
  const cutId = current.activeWorkingCutId;
  return { project, base, snapshot, cutId, shot };
}

test('real assembly saves text sources, trim, split, undo, audio lanes and delivery across reload', async ({
  page,
  request,
  scratch,
}, info) => {
  test.setTimeout(120000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { project, base, snapshot, cutId, shot } = await setupAssembly(
    request,
    scratch,
  );
  await page.goto('/?projectId=' + project.id);
  await expect(
    page.getByRole('button', { name: 'Select Platform', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Assembly prototype', { exact: true }),
  ).toHaveCount(0);
  const trim = page.getByRole('slider', {
    name: 'Trim Platform end',
    exact: true,
  });
  const handle = await trim.boundingBox();
  expect(handle).not.toBeNull();
  const x = handle!.x + handle!.width / 2;
  const y = handle!.y + handle!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 40, y, { steps: 5 });
  await expect(trim).not.toHaveAttribute('aria-valuenow', '4');
  await trim.dispatchEvent('pointercancel', { pointerId: 1, pointerType: 'mouse' });
  await page.mouse.up();
  await expect(trim).toHaveAttribute('aria-valuenow', '4');
  await trim.focus();
  await trim.press('ArrowLeft');
  await expect
    .poll(
      async () =>
        timelineScenes((await snapshot()).timelines[cutId])[0].shots[0]
          .durationSec,
    )
    .toBeCloseTo(4 - 1 / 30);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page
    .getByRole('menuitem', { name: 'Create text', exact: true })
    .click();
  await page
    .getByRole('textbox', { name: 'Text', exact: true })
    .fill('The last train');
  await expect
    .poll(async () =>
      Object.values((await snapshot()).nodes).some(
        (n: any) =>
          n.type === 'assembly.text' &&
          n.artifacts.textContent === 'The last train',
      ),
    )
    .toBeTruthy();
  let current = await snapshot();
  const textSource = Object.values(current.nodes).find(
    (n: any) => n.type === 'assembly.text',
  ) as any;
  expect(textSource.parentId).toBe(shot.id);
  expect(
    Object.values(current.edges).some(
      (e: any) =>
        e.sourceNodeId === textSource.id && e.targetNodeId === cutId,
    ),
  ).toBeTruthy();
  await page
    .getByRole('button', { name: 'Select Platform', exact: true })
    .click();
  await page
    .getByRole('slider', { name: 'Timeline playhead', exact: true })
    .fill('2');
  await page
    .getByRole('button', { name: 'Select Platform', exact: true })
    .hover();
  await page
    .getByRole('button', { name: 'Split Platform at playhead', exact: true })
    .click();
  await expect
    .poll(
      async () =>
        timelineScenes((await snapshot()).timelines[cutId])[0].shots
          .length,
    )
    .toBe(2);
  current = await snapshot();
  const split = timelineScenes(current.timelines[cutId])[0].shots;
  expect(split[0].shotId).toBe(split[1].shotId);
  expect(split[0].placementId).not.toBe(split[1].placementId);
  expect(split[1].trimStartSec).toBe(2);
  await page
    .getByRole('button', { name: 'Undo timeline edit', exact: true })
    .click();
  await expect
    .poll(
      async () =>
        timelineScenes((await snapshot()).timelines[cutId])[0].shots
          .length,
    )
    .toBe(1);
  await page
    .getByRole('button', { name: 'Redo timeline edit', exact: true })
    .click();
  await expect
    .poll(
      async () =>
        timelineScenes((await snapshot()).timelines[cutId])[0].shots
          .length,
    )
    .toBe(2);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Select Platform', exact: true }),
  ).toHaveCount(2);
  const wav = join(scratch, 'music.wav');
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=220:duration=2',
    wav,
  ]);
  await page
    .getByLabel('Import assembly asset', { exact: true })
    .setInputFiles(wav);
  await expect
    .poll(async () =>
      Object.values((await snapshot()).nodes).some(
        (n: any) => n.type === 'source.audio' && n.title === 'music.wav',
      ),
    )
    .toBeTruthy();
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'music.wav', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'music.wav', exact: true }).click();
  await page
    .getByRole('spinbutton', { name: 'Volume (%)', exact: true })
    .fill('50');
  await page
    .getByRole('spinbutton', { name: 'Lane volume (%)', exact: true })
    .fill('80');
  await expect
    .poll(async () => {
      const state = await snapshot();
      return state.timelines[cutId].lanes.some(
        (l: any) => l.kind === 'sound' && l.volume === 0.8,
      );
    })
    .toBeTruthy();
  current = await snapshot();
  await expect.poll(async()=> (await(await request.get(base+'/timelines/'+cutId+'/status')).json()).job?.status).not.toBe('running');
  const rendered=await request.post(base+'/timelines/'+cutId+'/export',{data:{revision:current.revision}});expect(rendered.ok(),await rendered.text()).toBeTruthy();
  await expect.poll(async()=> (await(await request.get(base+'/timelines/'+cutId+'/status')).json()).job?.status,{timeout:90000}).not.toBe('running');
  const job=(await(await request.get(base+'/timelines/'+cutId+'/status')).json()).job;expect(job.status,JSON.stringify(job)).toBe('complete');
  current=await snapshot();const previousOutput=current.nodes[cutId].artifacts.mediaUrl;expect(previousOutput).toMatch(/\.mp4$/);
  const cancelled=await request.post(base+'/timelines/'+cutId+'/export',{data:{revision:current.revision}});expect(cancelled.ok(),await cancelled.text()).toBeTruthy();await request.delete(base+'/timelines/'+cutId+'/job');await expect.poll(async()=> (await(await request.get(base+'/timelines/'+cutId+'/status')).json()).job?.status).toBe('cancelled');expect((await snapshot()).nodes[cutId].artifacts.mediaUrl).toBe(previousOutput);
  const exported = await request.post('/api/export/davinci', {
    data: { projectId: project.id, revision: current.revision },
  });
  expect(exported.ok(), await exported.text()).toBeTruthy();
  const delivery = await exported.json();
  const manifest = JSON.parse(
    await readFile(join(delivery.bundlePath, 'manifest.json'), 'utf8'),
  );
  expect(
    manifest.clips.filter((c: any) => c.track === 'V1_footage'),
  ).toHaveLength(2);
  expect(
    manifest.clips.some(
      (c: any) => c.name === 'The last train' && c.track === 'V2_overlay',
    ),
  ).toBeTruthy();
  expect(
    manifest.clips.some(
      (c: any) => c.name === 'music.wav' && c.track.startsWith('A'),
    ),
  ).toBeTruthy();
  await page.screenshot({ path: info.outputPath('production-assembly.png') });
  await page.setViewportSize({ width: 1024, height: 768 });
  for (const [panel, position] of [
    ['preview', 'bottom'],
    ['timeline', 'right'],
    ['preview', 'right'],
    ['timeline', 'bottom'],
  ]) {
    await page
      .getByRole('button', { name: `${panel} placement`, exact: true })
      .click();
    await page
      .getByRole('menuitem', { name: `Dock ${position}`, exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'timeline placement', exact: true }),
    ).toBeInViewport();
    const split = page.getByRole('separator', {
      name: 'Resize preview and timeline split',
    });
    if (await split.count()) {
      await split.focus();
      await split.press('ArrowRight');
      await expect(split).toHaveAttribute('aria-valuenow', '55');
    }
  }
  await page
    .getByRole('slider', { name: 'Timeline playhead', exact: true })
    .fill('0.5');
  await expect
    .poll(async () =>
      page
        .frameLocator('iframe[title="Timeline composition preview"]').locator('video')
        .first()
        .evaluate((video) => (video as HTMLVideoElement).currentTime),
    )
    .toBeCloseTo(0.5, 1);
  const frameBounds = await page.locator('iframe[title="Timeline composition preview"]').boundingBox();
  const [aspectWidth, aspectHeight] = project.aspectRatio.split(':').map(Number);
  expect(frameBounds!.width / frameBounds!.height).toBeCloseTo(aspectWidth / aspectHeight, 2);
  await page.screenshot({
    path: info.outputPath('production-laptop-dark.png'),
  });
  await page
    .getByRole('button', { name: 'Switch to light theme (Paper)', exact: true })
    .click();
  await page.screenshot({
    path: info.outputPath('production-laptop-paper.png'),
  });
  await request.post(base + '/remove', { data: { moveToTrash: false } });
});

test('failed edits remain recoverable and overruns save with warnings while delivery is blocked', async ({
  page,
  request,
  scratch,
}) => {
  const { project, base, snapshot, cutId } = await setupAssembly(
    request,
    scratch,
  );
  await page.goto('/?projectId=' + project.id);
  const trim = page.getByRole('slider', {
    name: 'Trim Platform end',
    exact: true,
  });
  const route = '**/timelines/' + cutId;
  await page.route(route, (handler) =>
    handler.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Temporary assembly save failure.' }),
    }),
  );
  await trim.focus();
  await trim.press('ArrowLeft');
  await expect(
    page
      .getByRole('status').filter({hasText:'Couldn’t save'}),
  ).toBeVisible();
  expect(
    timelineScenes((await snapshot()).timelines[cutId])[0].shots[0]
      .durationSec,
  ).toBe(4);
  await page.unroute(route);
  await page
    .getByRole('button', { name: 'Retry', exact: true })
    .click();
  await expect
    .poll(
      async () =>
        timelineScenes((await snapshot()).timelines[cutId])[0].shots[0]
          .durationSec,
    )
    .toBeCloseTo(4 - 1 / 30);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page
    .getByRole('menuitem', { name: 'Create text', exact: true })
    .click();
  await page
    .getByRole('spinbutton', { name: 'Duration (s)', exact: true })
    .fill('8');
  await expect(
    page.getByRole('status').filter({ hasText: 'Timing warning' }),
  ).toBeVisible();
  await expect
    .poll(
      async () =>
        timelineScenes((await snapshot()).timelines[cutId])[0].shots[0]
          .layers?.[0]?.durationSec,
    )
    .toBe(8);
  let current = await snapshot();
  const exported = await request.post('/api/export/davinci', {
    data: { projectId: project.id, revision: current.revision },
  });
  expect(exported.status()).toBe(422);
  await page.reload();
  await expect(
    page.getByRole('status').filter({ hasText: 'Timing warning' }),
  ).toBeVisible();
  const savedDuration =
    timelineScenes(current.timelines[cutId])[0].shots[0].durationSec;
  await page.route(route, (handler) =>
    handler.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Project changed elsewhere.' }),
    }),
  );
  await trim.focus();
  await trim.press('ArrowLeft');
  await expect(
    page.getByRole('status',{name:/Project changed elsewhere/}),
  ).toBeVisible();
  current = await snapshot();
  expect(
    timelineScenes(current.timelines[cutId])[0].shots[0].durationSec,
  ).toBe(savedDuration);
  await request.post(base + '/remove', { data: { moveToTrash: false } });
});
