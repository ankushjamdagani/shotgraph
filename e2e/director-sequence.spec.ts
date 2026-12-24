import {timelineScenes,replaceTimelineScenes} from '../server/src/domain/timeline';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test, expect, createShotFromPanel, writeScriptScenes } from './fixtures';

test('a scene owns its shots and each Script variant keeps its own cut', async ({ request, scratch, page }) => {
  const created = await request.post('/api/projects/create', { data: {
    basePresetId: 'naturalist_doc',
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
    const sceneNode = (await writeScriptScenes(request, api, script, [{ id: 'sc_bridge', name: 'Bridge crossing' }])).sc_bridge;
    const bridge = sceneNode.sceneId as string;
    const first = (await createShotFromPanel(request, api, sceneNode.id, 'Wide shot')).id as string;
    const second = (await createShotFromPanel(request, api, sceneNode.id, 'Close-up')).id as string;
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
    // Sound cues live on the Scene; placing a take makes the timeline's audio source.
    const sound = `${api}/nodes/${sceneNode.id}/sound`;
    const creak = await request.post(`${sound}/items`, { data: { title: 'Bridge creak' } });
    expect(creak.ok(), await creak.text()).toBeTruthy();
    const { itemId } = await creak.json();
    const audio = join(scratch, 'sound.wav');
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-ac', '1', '-ar', '48000', audio]);
    const importedAudio = await request.post(`${sound}/import?itemId=${itemId}`, {
      data: { revision: (await creak.json()).project.revision, base64: (await readFile(audio)).toString('base64'), mimeType: 'audio/wav' },
    });
    expect(importedAudio.ok(), await importedAudio.text()).toBeTruthy();
    const videoNode = (await (await request.post(`${api}/film-timeline`)).json()).project.activeWorkingCutId as string;
    const placedSound = await request.post(`${api}/timelines/${videoNode}/place-source`, { data: {
      revision: (await (await request.get(api)).json()).revision, sourceId: sceneNode.id, kind: 'layer', itemId, takeId: (await importedAudio.json()).take.id,
    } });
    expect(placedSound.ok(), await placedSound.text()).toBeTruthy();
    const foley = (Object.values((await placedSound.json()).project.nodes) as any[]).find((node) => node.editorialAudio?.itemId === itemId).id as string;
    const beforeVideo = await (await request.get(api)).json();
    // The creak rides on the wide shot below, not as a free cut layer.
    const cutDoc = replaceTimelineScenes(structuredClone(beforeVideo.timelines[videoNode]),[{sceneId:bridge,shots:[]}]);
    cutDoc.layers = cutDoc.layers.filter((layer: { nodeId: string }) => layer.nodeId !== foley);
    const placedScene = await request.patch(`${api}/timelines/${videoNode}`, { data: { revision: beforeVideo.revision, document: cutDoc } });
    expect(placedScene.ok(), await placedScene.text()).toBeTruthy();
    const snapshot = await (await request.get(api)).json();
    const shots = [
      { shotId: second, durationSec: 2, trimStartSec: 0, videoTakeId: closeUp },
      { shotId: first, durationSec: 3.5, trimStartSec: 0.5, videoTakeId: video,
        layers: [{ id: 'foley', nodeId: foley, kind: 'sound', offsetSec: 8/30, durationSec: 1 }] },
    ];
    const updated = await request.patch(`${api}/scenes/${bridge}/shots`, { data: { revision: snapshot.revision, shots } });
    expect(updated.ok(), await updated.text()).toBeTruthy();
    const { project: edited } = await updated.json();
    expect(edited.revision).toBeGreaterThan(0);
    const handoffNode = (await writeScriptScenes(request, api, script, [{ id: 'sc_handoff', name: 'Package handoff' }])).sc_handoff;
    const handoffSceneId = handoffNode.sceneId as string;
    const handoff = (await createShotFromPanel(request, api, handoffNode.id, 'Package detail')).id as string;
    const beforeHandoff = await (await request.get(api)).json();
    const currentCut = beforeHandoff.timelines[videoNode];
    const handoffScene = await request.patch(`${api}/timelines/${videoNode}`, { data: { revision: beforeHandoff.revision, document: replaceTimelineScenes(structuredClone(currentCut),[...timelineScenes(currentCut),{sceneId:handoffSceneId,shots:[]}]) } });
    expect(handoffScene.ok(), await handoffScene.text()).toBeTruthy();
    const handoffState = await (await request.get(api)).json();
    const reused = await request.patch(`${api}/scenes/${handoffSceneId}/shots`, { data: {
      revision: handoffState.revision,
      shots: [{ shotId: handoff, durationSec: 2, trimStartSec: 0, videoTakeId: closeUp }],
    } });
    expect(reused.status()).toBe(422);
    const handoffVideo = await add('footage', handoff, 'Package take');
    const importedHandoff = await request.post(`${api}/nodes/${handoffVideo}/media?filename=take.mp4&start=0&duration=5`, {
      headers: { 'Content-Type': 'application/octet-stream' }, data: footage,
    });
    expect(importedHandoff.ok(), await importedHandoff.text()).toBeTruthy();
    const state = await (await request.get(api)).json();
    const placed = await request.patch(`${api}/scenes/${handoffSceneId}/shots`, { data: {
      revision: state.revision, shots: [{ shotId: handoff, durationSec: 2, trimStartSec: 0, videoTakeId: handoffVideo }],
    } });
    expect(placed.ok(), await placed.text()).toBeTruthy();

    const branch = await request.post('/api/tree/branch', { data: {
      projectId: project.id, parentNodeId: script, versionLabel: 'Alternate', prompt: 'Alternate script',
    } });
    expect(branch.ok(), await branch.text()).toBeTruthy();
    const { project: branched, node: alternate } = await branch.json();
    expect(branched.activeScriptId).toBe(script);
    expect(Object.keys(branched.timelines)).toEqual([videoNode]);
    expect(timelineScenes(branched.timelines[videoNode])[0].shots).toMatchObject(shots);
    expect(branched.scenes.some((s: any) => s.scriptId === alternate.id)).toBeTruthy();
    // The alternate Script opens its own cut version; the original Script's cut stays as edited.
    const selected = await request.patch(api, { data: { activeScriptId: alternate.id, revision: branched.revision } });
    expect(selected.ok(), await selected.text()).toBeTruthy();
    const alternateProject = (await selected.json()).project;
    expect(alternateProject.activeWorkingCutId).not.toBe(videoNode);
    expect(alternateProject.timelines[alternateProject.activeWorkingCutId].filmScriptId).toBe(alternate.id);
    expect(timelineScenes(alternateProject.timelines[videoNode])[0].shots).toMatchObject(shots);
    const restored = await request.patch(api, { data: { activeScriptId: script, revision: alternateProject.revision } });
    expect(restored.ok(), await restored.text()).toBeTruthy();
    expect((await restored.json()).project.activeWorkingCutId).toBe(videoNode);

    const resolve = await request.post('/api/export/davinci', { data: { projectId: project.id } });
    expect(resolve.ok(), await resolve.text()).toBeTruthy();
    const bundle = await resolve.json();
    const cut = await readFile(join(bundle.bundlePath, 'timeline.fcpxml'), 'utf8');
    expect(cut).toContain('name="Close-up" lane="1" offset="0/30s" start="0/30s" duration="60/30s"');
    expect(cut).toContain('name="Bridge creak · Imported 1" lane="-5" offset="68/30s"');
    expect(cut).toContain('name="Wide shot" lane="1" offset="60/30s" start="15/30s" duration="105/30s"');

    await page.goto(`/?projectId=${project.id}&workspace=nodes`);
    await expect(page.getByRole('combobox', { name: 'Video script branch' })).toHaveCount(0);
    await expect(page.locator('[data-node-stage="assembly"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cut variant: Cut 1', exact: true })).toBeVisible();

  } finally {
    await request.post(`${api}/remove`, { data: { moveToTrash: false } });
  }
});
