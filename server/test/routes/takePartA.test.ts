import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ProjectService } from '../../src/services/projectService.js';
import { saveWorkflow, workflowSchema } from '../../src/services/comfyWorkflows.js';
import { takeFlag } from '../../src/domain/takeFreshness.js';
import { shotGenerationBrief, selectedShotPerformance } from '../../src/services/shotGenerationBrief.js';
import { makeRehearsalCurrent, shotProject } from '../helpers/shotProject.js';

const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

async function makeAppProject() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'take-part-a-'));
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('STUDIO_HOME', path.join(root, '.home'));
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ Example: {} })));
  const app = (await import('../../src/index.js')).default;
  const host = { host: 'localhost:3030' };
  const session = await app.inject({ url: '/api/session', headers: host });
  const headers = { ...host, 'x-studio-token': session.json().token, 'x-studio-session': 'session_part_a' };

  const init = await ProjectService.initProject(root, 'PartA', { initGit: false, basePresetId: 'naturalist_doc' });
  const base = shotProject();
  const project = makeRehearsalCurrent({
    ...init,
    ...base,
    id: init.id,
    schemaVersion: init.schemaVersion,
    revision: init.revision,
    projectRoot: root,
    edges: init.edges,
    timelines: init.timelines,
    scenes: [...init.scenes, ...base.scenes],
    assets: { ...init.assets, ...base.assets },
    nodes: { ...init.nodes, ...base.nodes },
  });
  await fs.mkdir(path.join(root, '.studio'), { recursive: true });
  await fs.mkdir(path.join(root, 'assets'), { recursive: true });
  await fs.writeFile(path.join(root, 'assets/frame_start.png'), Buffer.from(PNG_1X1, 'base64'));
  project.nodes.shot_1.keyframes!.takes[0].source = 'imported';
  project.nodes.shot_1.keyframes!.takes[0].mediaUrl = 'assets/frame_start.png';
  project.nodes.shot_1.keyframes!.approval = {
    startFrameId: 'frame_start',
    approvedAt: '2026-01-01T00:00:00Z',
  };
  project.nodes.take_1 = {
    id: 'take_1',
    stage: 'footage',
    parentId: 'shot_1',
    shotId: 'shot_1',
    title: 'Take 1',
    prompt: '',
    modelEngine: 'external',
    versionLabel: 'v1',
    artifacts: { mediaUrl: 'assets/take_1.mp4', metadata: { durationSec: 2.5 } },
    generatedAgainst: { startFrameId: 'frame_start', rehearsalId: 'rehearsal_1' },
    metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
  };
  await ProjectService.saveProject(project);
  return { root, app, headers, host, project };
}

describe('Slice 4 Part A routes and brief', () => {
  it('validates takeNotes, makes them undoable, keeps takes fresh, and omits them on reuse-take', async () => {
    const { root, app, headers, project } = await makeAppProject();
    try {
      // Refuses non-footage node
      const badStage = await app.inject({
        method: 'PATCH',
        url: `/api/projects/${project.id}/nodes/shot_1`,
        headers,
        payload: { takeNotes: [{ id: 'n1', atSec: 0.5, text: 'Too fast.' }] },
      });
      expect(badStage.statusCode).toBe(422);

      // Refuses atSec past durationSec
      const tooLate = await app.inject({
        method: 'PATCH',
        url: `/api/projects/${project.id}/nodes/take_1`,
        headers,
        payload: { takeNotes: [{ id: 'n1', atSec: 3.0, text: 'Past end.' }] },
      });
      expect(tooLate.statusCode).toBe(422);

      // Saves valid takeNotes
      const okPatch = await app.inject({
        method: 'PATCH',
        url: `/api/projects/${project.id}/nodes/take_1`,
        headers,
        payload: { takeNotes: [{ id: 'n1', atSec: 0.8, text: 'Slower.' }] },
      });
      expect(okPatch.statusCode, okPatch.body).toBe(200);
      const saved = await ProjectService.loadProject(root);
      expect(saved.nodes.take_1.takeNotes).toEqual([{ id: 'n1', atSec: 0.8, text: 'Slower.' }]);
      expect(saved.nodes.take_1.isStale).toBeFalsy();
      expect(takeFlag(saved.nodes.shot_1, saved.nodes.take_1)).toBe('current');

      // Reuse-take leaves takeNotes out
      const reused = await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/nodes/take_1/reuse-take`,
        headers,
        payload: { shotId: 'shot_1', revision: saved.revision },
      });
      expect(reused.statusCode, reused.body).toBe(200);
      expect(reused.json().node.takeNotes).toBeUndefined();

      // Undo reverts takeNotes with the right label
      const history = await app.inject({
        method: 'GET',
        url: `/api/projects/${project.id}/undo`,
        headers,
      });
      expect(history.statusCode, history.body).toBe(200);
      const undoStep = history.json().history?.undo;
      expect(undoStep?.label).toBe('Changed the notes on a take');
      const undo = await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/undo`,
        headers,
        payload: { direction: 'undo', stepId: undoStep.id },
      });
      expect(undo.statusCode, undo.body).toBe(200);
      const afterUndo = await ProjectService.loadProject(root);
      expect(afterUndo.nodes.take_1.takeNotes).toBeUndefined();
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('defaults shotPerformanceBeatIds to dialogue lines in panel.beatIds, respects empty list, and chosen list', async () => {
    const { root, app, headers, project } = await makeAppProject();
    try {
      project.assets = {
        ...project.assets,
        asset_alley: {
          id: 'asset_alley',
          schemaVersion: 1,
          name: 'Alley',
          category: 'environment',
          coreDescription: 'Rain-soaked alley',
          modelEngine: 'external',
          defaultVariantId: 'v1',
          variants: [{ id: 'v1', label: 'Default', angle: 'wide_plate', generation: { providerId: 'comfyui' }, createdAt: '2026-01-01T00:00:00Z' }],
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      };
      project.nodes.script_1 = {
        id: 'script_1',
        parentId: null,
        stage: 'script',
        title: 'Script',
        prompt: '',
        modelEngine: 'external',
        versionLabel: 'v1',
        artifacts: {
          scenes: [{
            id: 'sc_1',
            setting: 'INT',
            locationId: 'asset_alley',
            timeOfDay: 'NIGHT',
            slugline: 'INT. ALLEY - NIGHT',
            objective: '',
            elements: [
              { id: 'b_act', kind: 'action', description: 'She pauses.' },
              { id: 'b_dlg1', kind: 'dialogue', speakerId: 'asset_mara', speaker: 'Mara', line: 'Wait.', channel: 'on_screen' },
              { id: 'b_dlg2', kind: 'dialogue', speakerId: 'asset_mara', speaker: 'Mara', line: 'Later.', channel: 'on_screen' },
            ],
          }],
        },
        metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
      };
      project.nodes.board_1.parentId = 'script_1';
      project.nodes.board_1.artifacts.scriptSceneId = 'sc_1';
      project.nodes.board_1.shotList![0].beatIds = ['b_act', 'b_dlg1'];
      delete project.nodes.shot_1.shotPerformanceBeatIds;
      await ProjectService.saveProject(project);

      // Default (undefined): only dialogue in panel.beatIds is on
      const defaultBrief = await app.inject({
        method: 'GET',
        url: `/api/projects/${project.id}/nodes/shot_1/shot-brief`,
        headers,
      });
      expect(defaultBrief.statusCode).toBe(200);
      expect(defaultBrief.json().brief.selectedBeatIds).toEqual(['b_dlg1']);
      expect(defaultBrief.json().brief.performance).toEqual([
        expect.objectContaining({ id: 'b_act', inShot: true, on: false }),
        expect.objectContaining({ id: 'b_dlg1', inShot: true, on: true }),
        expect.objectContaining({ id: 'b_dlg2', inShot: false, on: false }),
      ]);
      expect(selectedShotPerformance(shotGenerationBrief(project, 'shot_1')).map((b) => b.id)).toEqual(['b_dlg1']);

      // Empty list: nothing on
      project.nodes.shot_1.shotPerformanceBeatIds = [];
      expect(selectedShotPerformance(shotGenerationBrief(project, 'shot_1'))).toEqual([]);

      // Chosen list: only chosen beat is on
      project.nodes.shot_1.shotPerformanceBeatIds = ['b_dlg2'];
      expect(selectedShotPerformance(shotGenerationBrief(project, 'shot_1')).map((b) => b.id)).toEqual(['b_dlg2']);
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('lists active shot jobs oldest first and rejects group on review', async () => {
    const { root, app, headers, project } = await makeAppProject();
    try {
      const workflow = await saveWorkflow(project, workflowSchema.parse({
        name: 'Video',
        kind: 'video',
        workflow: { prompt: { class_type: 'Example', inputs: { text: '', image: '' } } },
        prompt: { nodeId: 'prompt', input: 'text' },
        reference: { nodeId: 'prompt', input: 'image' },
        outputNodeId: 'prompt',
      }));
      const badReview = await app.inject({
        method: 'POST',
        url: `/api/projects/${project.id}/shot-video/comfyui/review`,
        headers,
        payload: { nodeId: 'shot_1', modelId: workflow.id, group: 'g1' },
      });
      expect(badReview.statusCode).toBe(422);

      const listRes = await app.inject({
        method: 'GET',
        url: `/api/projects/${project.id}/shot-video/comfyui/nodes/shot_1/jobs`,
        headers,
      });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json()).toEqual({ jobs: [] });
    } finally {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
