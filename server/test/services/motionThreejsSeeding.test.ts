import { cameraOf } from '../helpers/cameras.js';
import { shotChanges } from '../../src/domain/shotSet.js';
import { describe, expect, test } from 'vitest';
import { PerspectiveCamera } from 'three';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ProjectService } from '../../src/services/projectService.js';
import {
  THREEJS_KNOWLEDGE_PACK,
  VENDORED_THREE_ADDONS_PATH,
  VENDORED_THREE_MODULE_PATH,
  buildMotionGenerationPrompt,
  motionDirectionRequests3D,
  motionGenerationCacheKey,
} from '../../src/skills/motion/threejsKnowledge.js';
import { resolveShotPrevisSeed } from '../../src/services/motionPrevisSeed.js';
import { samplePrevisObject } from '../../src/domain/previs/motion.js';
import { CameraSplineTrajectory } from '../../src/domain/previs/trajectory.js';
import type { PrevisLayout } from '../../src/services/previsLayout.js';

describe('three.js knowledge pack and gating', () => {
  test('distills r187 vendored paths, deterministic rules, disposal, and common mistakes within 1-2k tokens', () => {
    expect(THREEJS_KNOWLEDGE_PACK).toContain(VENDORED_THREE_MODULE_PATH);
    expect(THREEJS_KNOWLEDGE_PACK).toContain(VENDORED_THREE_ADDONS_PATH);
    expect(THREEJS_KNOWLEDGE_PACK).toContain('SRGBColorSpace');
    expect(THREEJS_KNOWLEDGE_PACK).toContain('toneMapping');
    expect(THREEJS_KNOWLEDGE_PACK).toContain('setTime(t)');
    expect(THREEJS_KNOWLEDGE_PACK).toContain('dispose');
    expect(THREEJS_KNOWLEDGE_PACK).toContain('COMMON MISTAKES');
    expect(THREEJS_KNOWLEDGE_PACK).not.toMatch(/https?:\/\//i);

    const approxTokens = THREEJS_KNOWLEDGE_PACK.length / 4;
    expect(approxTokens).toBeGreaterThanOrEqual(800);
    expect(approxTokens).toBeLessThanOrEqual(2200);
  });

  test('keeps 2D prompt and v4 cache key unchanged when shot has no previs blocking and direction is 2D', () => {
    const planning = { shot: { title: 'Title card' }, direction: { mood: 'Calm' } };
    const direction = 'Kinetic typography with three bullet points on a glass card';
    expect(motionDirectionRequests3D(direction)).toBe(false);

    const built = buildMotionGenerationPrompt({
      planning,
      motionDirection: direction,
      hasPrevisBlocking: false,
    });
    expect(built.includeThreeJs).toBe(false);
    expect(built.cacheKey).toBe('motion-source-v4');
    expect(built.prompt).not.toContain(THREEJS_KNOWLEDGE_PACK);
    expect(built.prompt).toContain('Create a complete motion graphics composition following this production plan: ' + JSON.stringify(planning));
  });

  test('appends knowledge pack and bumps cache key to v5 when motion direction requests 3D', () => {
    for (const direction of [
      'Render a 3D product reveal with dramatic rim light',
      'Use three.js for a floating city flythrough',
      'WebGL camera orbit around a metallic monolith',
    ]) {
      expect(motionDirectionRequests3D(direction)).toBe(true);
      const built = buildMotionGenerationPrompt({
        planning: { shot: { title: 'Reveal' } },
        motionDirection: direction,
        hasPrevisBlocking: false,
      });
      expect(built.includeThreeJs).toBe(true);
      expect(built.cacheKey).toBe('motion-source-v5');
      expect(built.prompt).toContain(THREEJS_KNOWLEDGE_PACK);
    }
  });

  test('appends knowledge pack and previs guidance when shot has previs blocking even with neutral direction', () => {
    const built = buildMotionGenerationPrompt({
      planning: { shot: { title: 'Walk' }, previs: { objects: [] } },
      motionDirection: 'Follow the approved blocking with soft dusk lighting',
      hasPrevisBlocking: true,
    });
    expect(built.includeThreeJs).toBe(true);
    expect(built.cacheKey).toBe(motionGenerationCacheKey(true));
    expect(built.cacheKey).toBe('motion-source-v5');
    expect(built.prompt).toContain('planning.previs');
    expect(built.prompt).toContain(THREEJS_KNOWLEDGE_PACK);
  });
});

describe('previs seeding for motion', () => {
  const sampleBlocking: PrevisLayout = {
    camera: {
      subjects: ['Hero'],
      angle: 'eye',
      side: 'front_three_quarter',
      anchor: 'center',
      follow: true,
    },
    objects: [
      {
        name: 'Hero',
        kind: 'actor',
        shape: 'cylinder',
        material: 'fabric',
        color: '#38bdf8',
        position: [0, 0.9, 0],
        size: [0.5, 1.8, 0.4],
        motion: [
          { at: 0, position: [0, 0.9, 0], facingDeg: 0, easing: 'linear' },
          { at: 0.5, position: [2, 0.9, 1], facingDeg: 90, easing: 'ease_in_out' },
          { at: 1, position: [2, 0.9, 4], facingDeg: 0, easing: 'ease_out' },
        ],
      },
      {
        name: 'Table',
        kind: 'table',
        shape: 'box',
        material: 'wood',
        color: '#8b5a2b',
        position: [-1.5, 0.4, 2],
        size: [1.4, 0.8, 0.9],
      },
    ],
  };

  test('returns undefined when shot has no previs blocking, keeping 2D planning untouched', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'motion-previs-seed-empty-')));
    try {
      const project = await ProjectService.initProject(root, 'Seed Empty', { initGit: false, basePresetId: 'naturalist_doc' });
      const shot = project.nodes.node_shot_01;
      expect(resolveShotPrevisSeed(project, shot, 4)).toBeUndefined();
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  test('includes approved previs objects, motion marks, camera plan, and keyframes when present', async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'motion-previs-seed-')));
    try {
      const project = await ProjectService.initProject(root, 'Seed Present', { initGit: false, basePresetId: 'naturalist_doc' });
      const previs = project.nodes.node_previs_1;
      const shot = project.nodes.node_shot_01;
      const record = cameraOf(Object.values(previs.previsShots!)[0]);
      record.approvedRehearsal = {
        ...record.approvedRehearsal!,
        durationSec: 4,
        camera: { cameraMovement: 'tracking', lensFocalLength: '50mm Prime', aspectRatio: '16:9' },
        blocking: structuredClone(sampleBlocking),
      };
      shot.sourceRehearsal = structuredClone(record.approvedRehearsal);

      const seed = resolveShotPrevisSeed(project, shot, 4);
      expect(seed).toBeDefined();
      expect(seed!.durationSec).toBe(4);
      expect(seed!.objects).toHaveLength(2);
      expect(seed!.objects[0].motion).toHaveLength(3);
      expect(seed!.cameraPlan).toEqual(sampleBlocking.camera);
      expect(seed!.camera?.lensFocalLength).toBe('50mm Prime');
      expect(seed!.cameraKeyframes.length).toBeGreaterThanOrEqual(2);
      expect(seed!.cameraKeyframes[0].timeSec).toBe(0);
      expect(seed!.cameraKeyframes[seed!.cameraKeyframes.length - 1].timeSec).toBe(4);

      // Falls back to parent previs approvedRehearsal/previsBlocking when shot.sourceRehearsal.blocking is absent
      shot.sourceRehearsal!.blocking = undefined;
      const fromPrevisApproved = resolveShotPrevisSeed(project, shot, 4);
      expect(fromPrevisApproved?.objects).toHaveLength(2);
      expect(fromPrevisApproved?.cameraPlan).toEqual(sampleBlocking.camera);

      record.approvedRehearsal.blocking = undefined;
      record.changes = shotChanges(undefined, sampleBlocking);
      const fromLiveBlocking = resolveShotPrevisSeed(project, shot, 4);
      expect(fromLiveBlocking?.objects).toHaveLength(2);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  test('ported samplePrevisObject and CameraSplineTrajectory evaluate deterministically', () => {
    const hero = sampleBlocking.objects[0];
    const start = samplePrevisObject(hero, 0);
    const mid = samplePrevisObject(hero, 0.5);
    const quarter = samplePrevisObject(hero, 0.25);
    expect(start.position.toArray()).toEqual([0, 0.9, 0]);
    expect(mid.position.toArray()).toEqual([2, 0.9, 1]);
    expect(quarter.position.x).toBeGreaterThan(0);
    expect(quarter.position.x).toBeLessThan(2);

    const trajectory = new CameraSplineTrajectory(
      [
        { timeSec: 0, position: [0, 1.5, 4], target: [0, 1, 0], fov: 40 },
        { timeSec: 2, position: [2, 1.5, 4], target: [0, 1, 0], fov: 30 },
      ],
      2,
    );
    const cam = new PerspectiveCamera(45, 16 / 9, 0.1, 100);
    trajectory.evaluate(1, cam);
    expect(cam.position.x).toBeCloseTo(1, 5);
    expect(cam.fov).toBeCloseTo(35, 5);
  });
});
