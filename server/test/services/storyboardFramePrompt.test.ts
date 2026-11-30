import { describe, expect, it } from 'vitest';
import type { FilmProject, VersionNode } from '../../src/services/projectService.js';
import type { StoryboardPanel } from '../../src/domain/storyboard.js';
import {
  buildStoryboardFramePrompt,
  capReferenceImages,
  pickProviderAspectRatio,
} from '../../src/services/storyboardFramePrompt.js';

const assets = {
  asset_hero: {
    id: 'asset_hero',
    name: 'Mara',
    category: 'character',
    coreDescription: 'Weathered detective, charcoal trench coat',
    defaultVariantId: 'var_default',
    variants: [
      {
        id: 'var_default',
        label: 'Default',
        promptDelta: 'Rain-soaked coat',
        angle: 'portrait',
        media: { mediaUrl: 'assets/library/asset_hero/ref.png' },
      },
    ],
  },
  asset_alley: {
    id: 'asset_alley',
    name: 'Alley',
    category: 'environment',
    coreDescription: 'Narrow neon alley with wet asphalt',
    defaultVariantId: 'var_default',
    variants: [
      {
        id: 'var_default',
        label: 'Night',
        promptDelta: 'Puddle reflections',
        angle: 'wide_plate',
        media: { mediaUrl: 'assets/library/asset_alley/plate.png' },
      },
    ],
  },
} as any;

function makeProject(): { project: FilmProject; node: VersionNode } {
  const scene = {
    id: 'scene_1',
    stage: 'scene',
    parentId: null,
    sceneId: 'prod_scene_1',
    title: 'Alley confrontation',
    versionLabel: 'v1',
    modelEngine: 'antigravity-cli',
    prompt: '',
    assetBindings: [{ assetId: 'asset_hero' }, { assetId: 'asset_alley' }],
    artifacts: {
      environment: {
        locationLook: 'Rain-soaked alley behind the precinct',
        timeAndWeather: 'Night, heavy rain',
        lightingSetup: 'Hard sodium key, neon rim',
      },
      blocking: {
        spatialLayout: 'Mara screen-left, exit sign deep frame',
        cameraAxisNote: 'Stay camera-left of Mara',
      },
      continuity: {
        enteringState: 'Coat already soaked',
        exitingState: 'Coat torn at the sleeve',
      },
      metadata: { aspectRatio: '2.39:1' },
    },
    metadata: { createdAt: '2026-11-29T00:00:00.000Z', status: 'idle' },
  };

  const node = {
    id: 'sb_1',
    stage: 'storyboard',
    parentId: 'scene_1',
    sceneId: 'prod_scene_1',
    title: 'Alley board',
    versionLabel: 'v1',
    modelEngine: 'antigravity-cli',
    prompt: '',
    artifacts: { metadata: { aspectRatio: '2.39:1' } },
    metadata: { createdAt: '2026-11-29T00:00:00.000Z', status: 'idle' },
  };

  const project = {
    id: 'project_1',
    name: 'Test',
    projectRoot: '/tmp/test-project',
    revision: 0,
    aspectRatio: '16:9',
    assets,
    scenes: [],
    edges: {},
    timelines: {},
    nodes: { scene_1: scene, sb_1: node },
  } as unknown as FilmProject;

  return { project, node: node as unknown as VersionNode };
}

function makePanel(overrides: Partial<StoryboardPanel> = {}): StoryboardPanel {
  return {
    id: 'pnl-1',
    beat: 'Mara steps into the rain and looks up.',
    shotSize: 'MCU',
    lens: '50mm',
    movement: 'Push-In',
    eyeline: 'L -> R',
    notes: 'Neon rim light, deep focus',
    dialogueCue: '"You came."',
    duration: 4,
    ...overrides,
  };
}

describe('buildStoryboardFramePrompt', () => {
  it('combines panel, scene environment, blocking, continuity, direction and assets', () => {
    const { project, node } = makeProject();
    const result = buildStoryboardFramePrompt({
      project,
      node,
      panel: makePanel(),
      style: 'storyboard_sketch',
      supportedAspectRatios: ['16:9', '1:1'],
    });

    expect(result.prompt).toContain('Cinematic storyboard frame illustration');
    expect(result.prompt).toContain('Framing: MCU · 50mm · Push-In');
    expect(result.prompt).toContain('Action beat: Mara steps into the rain');
    expect(result.prompt).toContain('Dialogue/audio cue: "You came."');
    expect(result.prompt).toContain('Location: Rain-soaked alley behind the precinct');
    expect(result.prompt).toContain('Spatial layout: Mara screen-left');
    expect(result.prompt).toContain('Camera axis / 180-degree line: Stay camera-left of Mara');
    expect(result.prompt).toContain('Continuity entering state: Coat already soaked');
    expect(result.prompt).toContain('Mara');
    expect(result.prompt).toContain('Weathered detective');
    expect(result.aspectRatio).toBe('2.39:1');
    expect(result.renderAspectRatio).toBe('16:9');
    expect(result.letterboxed).toBe(true);
    expect(result.panelSignature).toMatch(/^sbf_[0-9a-f]{8}$/);
    expect(result.promptHash).toHaveLength(64);
  });

  it('honours per-panel subject casting and orders the explicit reference first', () => {
    const { project, node } = makeProject();
    const result = buildStoryboardFramePrompt({
      project,
      node,
      panel: makePanel({
        reference: 'assets/storyboard/sketch.png',
        subjectAssetIds: ['asset_hero'],
      }),
      style: 'storyboard_sketch',
      supportedAspectRatios: ['16:9'],
    });

    expect(result.subjectAssets.map((entry) => entry.asset.id)).toEqual(['asset_hero']);
    expect(result.referenceImagePaths).toEqual([
      'assets/storyboard/sketch.png',
      'assets/library/asset_hero/ref.png',
    ]);
    expect(result.prompt).toContain('Subjects/Assets in frame: Mara');
    expect(result.prompt).not.toContain('Narrow neon alley');
  });

  it('uses the whole inherited pool when no cast is set and never leaks remote URLs as local refs', () => {
    const { project, node } = makeProject();
    const result = buildStoryboardFramePrompt({
      project,
      node,
      panel: makePanel({ reference: 'https://example.com/sketch.png' }),
      style: 'cinematic_frame',
      supportedAspectRatios: ['16:9'],
    });
    expect(result.subjectAssets).toHaveLength(2);
    expect(result.referenceImagePaths).toEqual([
      'assets/library/asset_hero/ref.png',
      'assets/library/asset_alley/plate.png',
    ]);
    expect(result.prompt).toContain('Cinematic film still frame');
  });
});

describe('provider aspect and reference handling', () => {
  it('picks the closest supported ratio instead of falling back to the first one', () => {
    expect(pickProviderAspectRatio('2.39:1', ['16:9', '1:1'])).toEqual({
      renderAspectRatio: '16:9',
      letterboxed: true,
    });
    expect(pickProviderAspectRatio('9:16', ['16:9', '9:16'])).toEqual({
      renderAspectRatio: '9:16',
      letterboxed: false,
    });
    expect(pickProviderAspectRatio('2.39:1', ['2.39:1'])).toEqual({
      renderAspectRatio: '2.39:1',
      letterboxed: false,
    });
  });

  it('drops references for text-only providers and caps multi-reference providers', () => {
    expect(
      capReferenceImages(['a', 'b'], { imageToImage: false, multiReference: true }),
    ).toEqual([]);
    expect(capReferenceImages(['a'], { imageToImage: true, multiReference: false })).toEqual(['a']);
    expect(
      capReferenceImages(['a', 'b', 'c', 'd', 'e'], { imageToImage: true, multiReference: true }),
    ).toEqual(['a', 'b', 'c', 'd']);
  });
});
