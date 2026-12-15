import { buildStoryboardFramePrompt, resolveShotComposition } from '../../src/services/storyboardFramePrompt.js';
import type { FilmProject, VersionNode } from '../../src/services/projectService.js';

export const PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function node(id: string, stage: VersionNode['stage'], fields: Partial<VersionNode> = {}): VersionNode {
  return {
    id, stage, parentId: null, title: id, prompt: '', modelEngine: 'external', versionLabel: 'v1',
    artifacts: {}, metadata: { status: 'ready', createdAt: '2026-01-01T00:00:00Z' },
    ...fields,
  };
}

/** A project with one placed Shot whose panel has an approved keyframe, an approved rehearsal and one character. */
export function shotProject(options: { approvedKeyframe?: boolean; withReference?: boolean } = {}): FilmProject {
  const { approvedKeyframe = true, withReference = true } = options;
  const layout = {
    camera: { subjects: ['Mara'], angle: 'eye', side: 'right', follow: false },
    objects: [{
      name: 'Mara', kind: 'actor', shape: 'cylinder', color: '#aabbcc', size: [0.5, 1.7, 0.5],
      position: [0, 0.85, 0], endPosition: [3, 0.85, 0],
    }],
  } as const;
  const rehearsal = {
    id: 'rehearsal_1', durationSec: 2, aspectRatio: '16:9', fps: 24,
    camera: { cameraMovement: 'push_in', lensFocalLength: '85mm', aperture: 'f/2' },
    blocking: structuredClone(layout),
    frames: { startUrl: 'assets/rehearsal/previs_1/start.png', endUrl: 'assets/rehearsal/previs_1/end.png', capturedAt: '2026-01-01T00:00:00Z' },
    context: {
      panel: { id: 'panel_1', beat: 'Mara crosses the doorway and stops at the brass key.', look: 'R->L' },
      scene: { environment: { locationLook: 'Rain-soaked alley', timeAndWeather: 'Night', lightingSetup: 'Sodium practicals' } },
      assets: [{ id: 'asset_mara', name: 'Mara', coreDescription: 'Detective in a blue jacket', variantId: 'v1', variantLabel: 'Default', mediaUrl: withReference ? 'assets/library/mara.png' : undefined }],
    },
  };
  const frame = {
    id: 'frame_start', mediaUrl: 'assets/storyboard/board_1/panel_1/start.png', source: 'generated' as const, createdAt: '2026-01-01T00:00:00Z',
    kind: 'keyframe' as const, which: 'start' as const,
    compositionSource: { kind: 'previs' as const, rehearsalId: 'rehearsal_1', previsNodeId: 'previs_1', frameUrl: 'assets/rehearsal/previs_1/start.png', which: 'start' as const },
  };
  const board = node('board_1', 'storyboard', {
    parentId: 'scene_1', sceneId: 'scene_a',
    storyboardPanels: [{
      id: 'panel_1', beat: 'Mara crosses the doorway and stops at the brass key.', notes: '', shotSize: 'CU', lens: '85mm',
      movement: 'Push-In', look: 'R->L', duration: 2, linkedPrevisId: 'previs_1', linkedShotId: 'shot_1',
    }],
  });
  const previs = node('previs_1', 'previs', {
    parentId: 'board_1', sceneId: 'scene_a', type: 'previs.threejs', plannedDurationSec: 2,
    approvedRehearsal: rehearsal as never, previsBlocking: structuredClone(layout) as never,
  });
  const shot = node('shot_1', 'shot', {
    parentId: 'previs_1', sceneId: 'scene_a', title: 'Doorway', plannedDurationSec: 2,
    keyframes: { takes: [frame], selection: { startFrameId: frame.id },
      approval: approvedKeyframe ? { startFrameId: frame.id, approvedAt: frame.createdAt } : undefined },
    sourceRehearsal: structuredClone(rehearsal) as never,
  });
  const project = {
    id: 'project_1', name: 'Fixture', projectRoot: '/tmp/shot-fixture', targetDurationSec: 2, styleMarkdown: '',
    styleTokens: { imageTreatment: { renderStyle: 'photographic' } }, fps: 24, aspectRatio: '16:9',
    scenes: [{ id: 'scene_a', name: 'Alley', order: 0, targetDurationSec: 2 }],
    timelines: {},
    assets: {
      asset_mara: {
        id: 'asset_mara', schemaVersion: 1, name: 'Mara', category: 'character', coreDescription: 'Detective in a blue jacket',
        defaultVariantId: 'v1', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
        variants: [{
          id: 'v1', label: 'Default', angle: 'portrait', generation: { providerId: 'comfyui' }, createdAt: '2026-01-01T00:00:00Z',
          ...(withReference ? { media: { mediaUrl: 'assets/library/mara.png', source: 'generated', contentHash: 'h', createdAt: '2026-01-01T00:00:00Z' } } : {}),
        }],
      },
    } as never,
    nodes: { board_1: board, previs_1: previs, shot_1: shot } as Record<string, VersionNode>,
  } as FilmProject;
  refreshFixtureFrames(project);
  return project;
}

export function refreshFixtureFrames(project: FilmProject) {
  const shot = project.nodes.shot_1;
  const node = project.nodes.board_1;
  const panel = node.storyboardPanels![0];
  for (const frame of shot.keyframes!.takes) {
    const composition = resolveShotComposition(project, shot, frame.which!);
    const { panelSignature, promptHash, styleHash } = buildStoryboardFramePrompt({
      project, node, panel, composition, keyframe: true, style: 'storyboard_sketch', supportedAspectRatios: [],
    });
    Object.assign(frame, { panelSignature, promptHash, styleHash, compositionSource: composition && {
      which: frame.which, rehearsalId: composition.rehearsalId, previsNodeId: composition.previsNodeId, frameUrl: composition.path, kind: 'previs',
    } });
  }
}
