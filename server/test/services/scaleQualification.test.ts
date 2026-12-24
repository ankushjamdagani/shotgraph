import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { emptyTimeline, timelineSchema, framesToSeconds } from '../../src/domain/timeline.js';
import { evaluateProjectReadiness } from '../../src/domain/readiness.js';
import { ProjectService, type FilmProject } from '../../src/services/projectService.js';
import { skillFCPXMLBuilder } from '../../src/skills/export/skillFCPXMLBuilder.js';

describe('Scale Qualification & Master Finishing Contracts (F25, F26)', () => {
  it('supports ProRes 422 HQ master profile & colorSpace on timelineSchema while enforcing 1000-placement cap', () => {
    const valid = timelineSchema.parse({
      version: 1,
      fps: 23.976,
      width: 1920,
      height: 1080,
      deliveryProfile: 'prores_422_hq',
      colorSpace: 'rec709',
      sequence: [
        { id: 'c1', shotId: 's1', sceneId: 'sc1', sourceId: 'f1', frames: 120, sourceStartSec: 0, volume: 1 },
      ],
      lanes: [],
      layers: [],
    });
    expect(valid.deliveryProfile).toBe('prores_422_hq');
    expect(valid.colorSpace).toBe('rec709');

    const overCap = Array.from({ length: 1001 }, (_, i) => ({
      id: `c_${i}`,
      frames: 24,
      sourceStartSec: 0,
      volume: 1,
    }));
    expect(() =>
      timelineSchema.parse({
        version: 1,
        fps: 24,
        width: 1920,
        height: 1080,
        sequence: overCap,
        lanes: [],
        layers: [],
      }),
    ).toThrow();
  });

  it('handles a 10-minute (600s) 23.976fps project with 120 scenes/shots, 240 placements & continuity ledger cleanly', async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), 'shotgraph-scale-10m-'));
    try {
      const created = await ProjectService.initProject(projectRoot, 'Ten Minute Short', {
        aspectRatio: '2.39:1',
        fps: 23.976,
        targetDurationSec: 600,
        basePresetId: 'editorial_grain',
      });

      const scenes: FilmProject['scenes'] = [];
      const nodes: FilmProject['nodes'] = { ...created.nodes };
      const entries: NonNullable<FilmProject['continuityLedger']>['entries'] = {};
      const sequence: FilmProject['timelines'][string]['sequence'] = [];
      const fcpxmlClips: Array<{
        id: string;
        name: string;
        relativeFilePath: string;
        startSec: number;
        durationSec: number;
        track: 'V1_footage';
        reelName: string;
      }> = [];

      const framesPerPlacement = 60; // 2.5s at 24000/1001
      for (let s = 0; s < 120; s++) {
        const sceneId = `scene_scale_${s}`;
        const shotId = `shot_scale_${s}`;
        const takeId = `take_scale_${s}`;
        scenes.push({ id: sceneId, name: `Scene ${s + 1}`, order: s + 1, targetDurationSec: 5 });
        const sceneNodeId = `board_scale_${s}`;
        nodes[sceneNodeId] = {
          id: sceneNodeId, stage: 'scene', parentId: null, sceneId, title: `Board ${s + 1}`,
          versionLabel: 'v1', modelEngine: 'external', prompt: '', artifacts: {},
          metadata: { createdAt: '2026-11-25T00:00:00.000Z', status: 'ready' },
          shotList: [{ id: 'panel', action: `Beat ${s + 1}`, notes: ''}],
        };
        nodes[`previs_scale_${s}`] = { ...nodes[sceneNodeId], id: `previs_scale_${s}`, stage: 'previs', parentId: sceneNodeId, shotList: undefined };
        nodes[shotId] = {
          id: shotId,
          stage: 'shot',
          parentId: `previs_scale_${s}`,
          sceneId,
          title: `Shot ${s + 1}`,
          versionLabel: 'v1.0',
          prompt: `Beat ${s + 1}`,
          modelEngine: 'external',
          plannedDurationSec: 5,
          position: { x: 400, y: s * 120 },
          artifacts: { metadata: { planId: 'panel' } },
          metadata: { createdAt: '2026-11-25T00:00:00.000Z', status: 'ready' },
        };
        nodes[takeId] = {
          id: takeId,
          stage: 'footage',
          parentId: shotId,
          shotId,
          sceneId,
          title: `Take ${s + 1}`,
          versionLabel: 'v1.0',
          prompt: `Beat ${s + 1}`,
          modelEngine: 'external',
          position: { x: 760, y: s * 120 },
          artifacts: { mediaUrl: `assets/take_${s}.mp4`, metadata: { durationSec: 6 } },
          metadata: { createdAt: '2026-11-25T00:00:00.000Z', status: 'ready' },
        };
        entries[shotId] = {
          shotId,
          sceneId,
          screenDirection: 'left_to_right',
          practicalsOn: [],
          characterStates: [],
          checks: {
            eyelineMatch: 'verified',
            actionMatch: 'verified',
            wardrobePropMatch: 'verified',
            geographyMatch: 'verified',
            audioPerspectiveMatch: 'verified',
          },
        };
        for (let k = 0; k < 2; k++) {
          const idx = s * 2 + k;
          sequence.push({
            id: `clip_${idx}`,
            shotId,
            sceneId,
            sourceId: takeId,
            frames: framesPerPlacement,
            sourceStartSec: 0,
            volume: 1,
          });
          fcpxmlClips.push({
            id: `fc_${idx}`,
            name: `Shot ${s + 1}.${k + 1}`,
            relativeFilePath: `V1_footage/take_${s}.mp4`,
            startSec: framesToSeconds(idx * framesPerPlacement, 23.976),
            durationSec: framesToSeconds(framesPerPlacement, 23.976),
            track: 'V1_footage',
            reelName: `REEL_${String(s + 1).padStart(3, '0')}`,
          });
        }
      }

      const cutId = created.activeWorkingCutId ?? 'node_assembly_scale';
      created.activeWorkingCutId = cutId;
      if (!nodes[cutId]) {
        nodes[cutId] = {
          id: cutId,
          type: 'editor.video',
          stage: 'assembly',
          parentId: null,
          title: 'Master Cut',
          versionLabel: 'v1.0',
          prompt: '',
          modelEngine: 'external',
          position: { x: 1400, y: 120 },
          artifacts: {},
          metadata: { createdAt: '2026-11-25T00:00:00.000Z', status: 'ready' },
        };
      }
      created.scenes = scenes;
      created.nodes = nodes;
      created.continuityLedger = { schemaVersion: 1, entries };
      created.timelines[cutId] = {
        ...emptyTimeline(23.976, 1920, 804),
        ...(created.timelines[cutId] ?? {}),
        fps: 23.976,
        width: 1920,
        height: 804,
        deliveryProfile: 'prores_422_hq',
        colorSpace: 'rec709',
        sequence,
      };

      const t0 = performance.now();
      await ProjectService.saveProject(created);
      const reloaded = await ProjectService.loadProject(created.projectRoot);
      const readiness = evaluateProjectReadiness(reloaded);
      const fcpxml = await skillFCPXMLBuilder.execute(
        {
          projectName: reloaded.name,
          totalDurationSec: framesToSeconds(240 * framesPerPlacement, 23.976),
          fps: 23.976,
          width: 1920,
          height: 804,
          clips: fcpxmlClips,
        },
        { projectRoot },
      );
      const elapsedMs = performance.now() - t0;

      expect(Object.keys(reloaded.nodes).length).toBeGreaterThanOrEqual(240);
      expect(reloaded.timelines[cutId].sequence).toHaveLength(240);
      expect(reloaded.timelines[cutId].deliveryProfile).toBe('prores_422_hq');
      expect(readiness.limits.maxTimelinePlacements).toBe(1000);
      expect(fcpxml.timebase.frameDuration).toBe('1001/24000s');
      expect(fcpxml.fcpxmlContent).toContain('Shot 120.2');
      expect(fcpxml.edlContent).toContain('REEL_120');
      expect(elapsedMs).toBeLessThan(5000);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
});
