import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect } from './fixtures';

test('a scene owns its shots and a script branch copies the working sequence', async ({ request, scratch, page }) => {
  const created = await request.post('/api/projects/create', { data: {
    name: 'Crossing',
    path: scratch,
    emptyDAG: false,
    ideaPrompt: 'A courier crosses a bridge',
    genesisConfig: { branches: [{ id: 1, title: 'The bridge', aesthetic: 'Editorial' }] },
  } });
  expect(created.ok(), await created.text()).toBeTruthy();
  const { project } = await created.json();
  const api = `/api/projects/${project.id}`;
  const add = async (stage: string, parentId: string, title: string) => {
    const response = await request.post(`${api}/nodes`, { data: { stage, parentId, title } });
    expect(response.ok(), await response.text()).toBeTruthy();
    return (await response.json()).node.id as string;
  };
  try {
    const story = Object.values(project.nodes).find((node: any) => node.stage === 'story') as { id: string; parentId: string };
    expect(project.nodes[story.parentId].stage).toBe('ideation');
    const script = await add('script', story.id, 'First script');
    const scene = { id: 'bridge', name: 'Bridge crossing', scriptId: script, order: 1, targetDurationSec: 4 };
    const saved = await request.patch(api, { data: { scenes: [scene] } });
    expect(saved.ok(), await saved.text()).toBeTruthy();
    const sceneNode = Object.values((await saved.json()).project.nodes).find((node: any) => node.stage === 'scene') as { id: string };
    const board = await add('storyboard', sceneNode.id, 'Bridge storyboard');
    const first = await add('shot', board, 'Wide shot');
    const second = await add('shot', sceneNode.id, 'Close-up');
    const video = await add('footage', first, 'Wide take');
    const closeUp = await add('footage', second, 'Close-up take');
    const source = join(scratch, 'source.mp4');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=160x90:r=30:d=5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', source]);
    const footage = await readFile(source);
    for (const take of [video, closeUp]) {
      const imported = await request.post(`${api}/nodes/${take}/media?filename=take.mp4&start=0&duration=5`, {
        headers: { 'Content-Type': 'application/octet-stream' }, data: footage,
      });
      expect(imported.ok(), await imported.text()).toBeTruthy();
    }
    const foley = await add('voice', first, 'Bridge creak');
    const audio = join(scratch, 'sound.wav');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', audio]);
    const importedAudio = await request.post(`${api}/nodes/${foley}/media?filename=sound.wav&start=0&duration=2`, {
      headers: { 'Content-Type': 'application/octet-stream' }, data: await readFile(audio),
    });
    expect(importedAudio.ok(), await importedAudio.text()).toBeTruthy();
    const makeThree = async (shotId: string) => {
      const response = await request.post(`${api}/nodes/${shotId}/three-takes`, { data: {
        durationSec: 5,
        scene: { metadata: { version: 4.7, type: 'Object' }, object: { type: 'Scene', uuid: shotId } },
        camera: [{ timeSec: 0, position: [0, 2, 3], target: [0, 0, 0], fov: 45 }],
      } });
      expect(response.ok(), await response.text()).toBeTruthy();
      return (await response.json()).node.id;
    };
    const threeFirst = await makeThree(first);
    const threeSecond = await makeThree(second);
    const snapshot = await (await request.get(api)).json();
    const shots = [
      { shotId: second, durationSec: 2, trimStartSec: 0, videoTakeId: closeUp, threeDTakeId: threeSecond },
      { shotId: first, durationSec: 3.5, trimStartSec: 0.5, videoTakeId: video, threeDTakeId: threeFirst,
        layers: [{ id: 'foley', nodeId: foley, kind: 'sound', offsetSec: 0.25, durationSec: 1 }] },
    ];
    const updated = await request.patch(`${api}/scenes/bridge/shots`, { data: { revision: snapshot.revision, shots } });
    expect(updated.ok(), await updated.text()).toBeTruthy();
    const { project: edited } = await updated.json();
    const secondScene = { id: 'handoff', name: 'Package handoff', scriptId: script, order: 2, targetDurationSec: 2 };
    const addedScene = await request.patch(api, { data: { revision: edited.revision, scenes: [...edited.scenes, secondScene] } });
    expect(addedScene.ok(), await addedScene.text()).toBeTruthy();
    const handoffNode = Object.values((await addedScene.json()).project.nodes).find((node: any) => node.stage === 'scene' && node.sceneId === 'handoff') as { id: string };
    const handoff = await add('shot', handoffNode.id, 'Package detail');
    const handoffState = await (await request.get(api)).json();
    const reused = await request.patch(`${api}/scenes/handoff/shots`, { data: {
      revision: handoffState.revision,
      shots: [{ shotId: handoff, durationSec: 2, trimStartSec: 0, videoTakeId: closeUp, threeDTakeId: threeSecond }],
    } });
    expect(reused.status()).toBe(422);
    const handoffVideo = await add('footage', handoff, 'Package take');
    const importedHandoff = await request.post(`${api}/nodes/${handoffVideo}/media?filename=take.mp4&start=0&duration=5`, {
      headers: { 'Content-Type': 'application/octet-stream' }, data: footage,
    });
    expect(importedHandoff.ok(), await importedHandoff.text()).toBeTruthy();
    const threeHandoff = await makeThree(handoff);
    const state = await (await request.get(api)).json();
    const placed = await request.patch(`${api}/scenes/handoff/shots`, { data: {
      revision: state.revision, shots: [{ shotId: handoff, durationSec: 2, trimStartSec: 0, videoTakeId: handoffVideo, threeDTakeId: threeHandoff }],
    } });
    expect(placed.ok(), await placed.text()).toBeTruthy();

    const branch = await request.post('/api/tree/branch', { data: {
      projectId: project.id, parentNodeId: script, versionLabel: 'Alternate', prompt: 'Alternate script',
    } });
    expect(branch.ok(), await branch.text()).toBeTruthy();
    const { project: branched, node: alternate } = await branch.json();
    const copied = branched.workingCutSequence.cuts[branched.workingCutSequence.originalByScript[alternate.id]].scenes[0];
    expect(branched.activeScriptId).toBe(script);
    expect(copied.shots.map((shot: any) => shot.durationSec)).toEqual([2, 3.5]);
    expect(copied.shots[1].videoTakeId).not.toBe(video);
    expect(branched.nodes[copied.shots[1].videoTakeId].shotId).toBe(copied.shots[1].shotId);
    expect(branched.workingCutSequence.cuts[branched.workingCutSequence.originalByScript[script]].scenes[0].shots).toEqual(shots);

    const selected = await request.patch(api, { data: { activeScriptId: alternate.id, revision: branched.revision } });
    expect(selected.ok(), await selected.text()).toBeTruthy();

    // Editable 3D delivery explicitly rejects layered video assemblies.
    const layered3D = await request.post('/api/export/threejs', { data: { projectId: project.id } });
    expect(layered3D.status()).toBe(422);
    expect((await layered3D.json()).error).toContain('does not support');
    const layeredProject = await (await request.get(api)).json();
    const activeCutId = layeredProject.activeWorkingCutId;
    const layeredCut = layeredProject.workingCutSequence.cuts[activeCutId];
    const withoutLayers = await request.patch(`${api}/working-cuts/${activeCutId}`, { data: {
      revision: layeredProject.revision, cut: { ...layeredCut, scenes: layeredCut.scenes.map((scene: any) => ({ ...scene, shots: scene.shots.map((shot: any) => ({ ...shot, layers: [] })) })) },
    } });
    expect(withoutLayers.ok(), await withoutLayers.text()).toBeTruthy();
    const exported = await request.post('/api/export/threejs', { data: { projectId: project.id } });
    expect(exported.ok(), await exported.text()).toBeTruthy();
    const { folder, durationSec } = await exported.json();
    const sequence = JSON.parse(await readFile(join(folder, 'sequence.json'), 'utf8'));
    expect(durationSec).toBe(7.5);
    expect(sequence.shots.map((shot: any) => [shot.title, shot.trimStartSec])).toEqual([['Close-up', 0], ['Wide shot', 0.5], ['Package detail', 0]]);

    const beforeRestore = await (await request.get(api)).json();
    const restoreLayers = await request.patch(`${api}/working-cuts/${activeCutId}`, { data: { revision: beforeRestore.revision, cut: layeredCut } });
    expect(restoreLayers.ok(), await restoreLayers.text()).toBeTruthy();
    const resolve = await request.post('/api/export/davinci', { data: { projectId: project.id } });
    expect(resolve.ok(), await resolve.text()).toBeTruthy();
    const bundle = await resolve.json();
    const cut = await readFile(join(bundle.bundlePath, 'timeline.fcpxml'), 'utf8');
    expect(cut).toContain('name="Close-up" lane="1" offset="0/30s" start="0/30s" duration="60/30s"');
    expect(cut).toContain('name="Bridge creak" lane="-2" offset="68/30s"');
    expect(cut).toContain('name="Wide shot" lane="1" offset="60/30s" start="15/30s" duration="105/30s"');

    const changed = await request.patch(`${api}/nodes/${copied.shots[1].shotId}`, { data: { plannedDurationSec: 4.5 } });
    expect(changed.ok(), await changed.text()).toBeTruthy();
    const revised = (await changed.json()).project;
    expect(revised.nodes[copied.shots[1].videoTakeId].isStale).toBe(true);
    expect(revised.nodes[video].isStale).toBeUndefined();
    expect((await request.post('/api/export/davinci', { data: { projectId: project.id } })).status()).toBe(422);
    expect((await request.post('/api/export/davinci', { data: { projectId: project.id, allowStale: true } })).ok()).toBeTruthy();

    await page.goto(`/?projectId=${project.id}`);
    await expect(page.getByRole('combobox', { name: 'Working cut script branch' })).toContainText('Variant B');
    await page.route('**/three-delivery/**', async (route) => {
      const relative = new URL(route.request().url()).pathname.slice('/three-delivery/'.length);
      await route.fulfill({ path: join(folder, relative) });
    });
    await page.goto('/three-delivery/index.html');
    await expect(page.locator('canvas')).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Timeline' })).toHaveAttribute('max', '7.5');

  } finally {
    await request.post(`${api}/remove`, { data: { moveToTrash: false } });
  }
});
