import { test, expect } from './fixtures';

async function openHud(page: any, id: string, title: string) {
  await page.getByRole('button', { name: 'Find node', exact: true }).click();
  const find = page.getByRole('textbox', { name: 'Find node' });
  await find.fill(title);
  await find.press('Enter');
  await find.press('Escape');
  const button = page
    .locator(`.react-flow__node[data-id="${id}"]`)
    .getByRole('button', { name: 'Open HUD', exact: true });
  await button.focus();
  await button.press('Enter');
}

test('Taste grain=0 persists, invalid preset fails cleanly, and Shot constraints survive Prompt & Skills synthesis', async ({
  page,
  request,
  project,
}) => {
  const base = `/api/projects/${project.id}`;

  // 1. Invalid preset fails explicitly (HTTP 400), never falling back silently to liquid_glass
  const badPresetRes = await request.post(`${base}/style/resolve`, {
    data: { basePresetId: 'nonexistent_preset_e2e' },
  });
  expect(badPresetRes.status()).toBe(400);

  // 2. Setting grainIntensity = 0 persists via Taste HUD and survives reload
  const existingTaste = Object.values(project.nodes).find(
    (n: any) => n.stage === 'taste' && n.type !== 'direction.look' && n.type !== 'direction.mood',
  ) as any;
  const tasteNode =
    existingTaste ??
    (
      await (
        await request.post(`${base}/nodes`, {
          data: { stage: 'taste', type: 'taste', title: 'Director Taste DNA' },
        })
      ).json()
    ).node;
  await page.goto('/?projectId=' + project.id);
  await openHud(page, tasteNode.id, tasteNode.title);

  const slider = page.getByLabel('Film stock grain intensity');
  await slider.fill('0');
  await page.getByLabel('Lighting direction and atmosphere').selectOption('Natural Available Light');
  const saveReq = page.waitForResponse((r) => r.url().includes('/style/resolve') && r.request().method() === 'POST');
  await page.getByRole('button', { name: /Lock Taste DNA/i }).click();
  expect((await saveReq).status()).toBe(200);

  await expect
    .poll(async () => (await (await request.get(base)).json()).styleTokens?.grainIntensity)
    .toBe(0);

  // Close Taste HUD & open Shot HUD
  await page.keyboard.press('Escape');
  const shotNode = project.nodes.node_shot_01;
  await openHud(page, shotNode.id, shotNode.title);

  // Set 4:3, Static Lock, f/8.0, Haze None
  await page.getByLabel('Shot aspect ratio').selectOption('4:3');
  await page.getByRole('button', { name: 'Static Lock' }).click();
  await page.getByRole('button', { name: 'f/8.0' }).click();
  await page.getByLabel('Atmosphere haze').selectOption('none');

  await page.getByRole('button', { name: 'Continuity', exact: true }).click();
  await page.getByLabel('Screen direction').selectOption('towards_camera');
  await page.getByLabel('Eyeline target').fill('camera-left');
  await page.getByRole('button', { name: /Add Character/i }).click();
  await page.getByLabel('Character 1 name').fill('Meera');
  await page.getByLabel('Character 1 handedness').selectOption('left');
  await page.getByLabel('Character 1 props').fill('brass key');
  await page.getByRole('button', { name: 'Approve Continuity' }).click();

  await page.getByRole('button', { name: 'Prompt & Skills', exact: true }).click();
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await expect(inspector).toContainText('f/8.0');
  await expect(inspector).toContainText('static lock');
  await expect(inspector).toContainText('no haze');
  await expect(inspector).toContainText('clean grain-free');
  await expect(inspector).toContainText('eyeline: camera-left');
  await expect(inspector).toContainText('Meera');
  await expect(inspector).toContainText('brass key');

  await page.keyboard.press('Escape');
  await expect
    .poll(async () => (await (await request.get(base)).json()).continuityLedger?.entries?.[shotNode.id]?.approvedBy)
    .toBe('Director');
});

test('Script screenplay mode, Earshot cue disclaimer, Readiness checks, Timeline blend mode & 23.976 export', async ({
  page,
  request,
  project,
}) => {
  const base = `/api/projects/${project.id}`;
  await page.goto('/?projectId=' + project.id);

  // 1. Checks readiness dialog reports project state accurately
  await page.getByRole('button', { name: /^Checks/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Project Delivery Readiness' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Local single-user studio');
  await page.keyboard.press('Escape');

  // 2. Earshot cue generation shows cue_description_only disclaimer, procedural Foley creates WAV sound node, and Cast Voices creates per-character controllers
  const scriptNode = project.nodes.node_scene_01_v1;
  await openHud(page, scriptNode.id, scriptNode.title);
  const inspector = page.getByRole('region', { name: 'Selected node inspector' });
  await inspector.locator('textarea').first().fill('MEERA: Did the train pass?\nAUNT: Ten minutes ago.');
  await page.getByLabel('Script format mode').selectOption('screenplay');
  await page.getByRole('button', { name: 'Create Cast Voices' }).click();
  await expect
    .poll(async () => {
      const p = await (await request.get(base)).json();
      const castNodes = Object.values(p.nodes).filter(
        (n: any) => n.type === 'gen.voice' && n.metadata?.castRole?.scriptNodeId === scriptNode.id,
      ) as any[];
      return castNodes.map((n) => n.metadata.castRole.characterName).sort();
    })
    .toEqual(['AUNT', 'MEERA']);

  await page.getByRole('button', { name: 'Generate Cues' }).click();
  await expect(inspector).toContainText('Cue descriptions only');
  await page.getByRole('button', { name: 'Synthesize Foley (.wav)' }).click();
  await expect
    .poll(async () => {
      const p = await (await request.get(base)).json();
      return Object.values(p.nodes).some(
        (n: any) =>
          n.type === 'source.audio' &&
          n.artifacts?.metadata?.sourceStatus === 'synthesized_procedural' &&
          typeof n.artifacts?.audioUrl === 'string' &&
          n.artifacts.audioUrl.endsWith('.wav'),
      );
    })
    .toBe(true);
  await page.keyboard.press('Escape');

  // 3. DaVinci export supports 23.976 FPS and Master Conform handoff selection
  await page.getByRole('button', { name: 'DaVinci handoff', exact: true }).click();
  const exportDialog = page.getByRole('dialog', { name: 'Export project' });
  await expect(exportDialog.getByRole('button', { name: '23.976 fps' })).toBeVisible();
  await exportDialog.getByRole('button', { name: '23.976 fps' }).click();
  await exportDialog.getByRole('button', { name: /Master Conform/i }).click();
  await exportDialog.getByRole('button', { name: 'Close export', exact: true }).first().click();

  // 4. Overlay blend mode & ProRes 422 HQ deliveryProfile save cleanly into active timeline
  const videoId = project.activeWorkingCutId;
  const current = await (await request.get(base)).json();
  const doc = current.timelines[videoId];
  const overlayLayerRes = await request.patch(`${base}/timelines/${videoId}`, {
    data: {
      revision: current.revision,
      sources: [
        {
          id: 'txt_blend_test',
          text: 'BLEND TEST',
          font: 'sans-serif',
          size: 32,
          color: '#ffffff',
          align: 'center',
        },
      ],
      document: {
        ...doc,
        deliveryProfile: 'prores_422_hq',
        colorSpace: 'rec709',
        lanes: [
          ...(doc.lanes || []),
          { id: 'Text', name: 'Text', kind: 'text', muted: false, volume: 1 },
        ],
        layers: [
          ...(doc.layers || []),
          {
            id: 'blend_test_layer',
            nodeId: 'txt_blend_test',
            kind: 'text',
            laneId: 'Text',
            startFrame: 0,
            frames: 30,
            blendMode: 'additive',
          },
        ],
      },
    },
  });
  expect(overlayLayerRes.ok(), await overlayLayerRes.text()).toBeTruthy();
  const savedProject = (await overlayLayerRes.json()).project;
  expect(savedProject.timelines[videoId].deliveryProfile).toBe('prores_422_hq');
  expect(savedProject.timelines[videoId].colorSpace).toBe('rec709');
  expect(savedProject.timelines[videoId].layers.find((l: any) => l.id === 'blend_test_layer')?.blendMode).toBe(
    'additive',
  );

  // 5. Workspace focus modes collapse/restore preview & timeline docks cleanly
  const focusGroup = page.getByRole('group', { name: 'Workspace focus' });
  await expect(focusGroup).toBeVisible();
  await focusGroup.getByRole('button', { name: 'Story', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Restore timeline' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Restore preview' })).toBeVisible();
  await focusGroup.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Collapse timeline' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Collapse preview' })).toBeVisible();
  await focusGroup.getByRole('button', { name: 'All', exact: true }).click();
});
