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
    look: 'L -> R',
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
      panel: makePanel({ travel: 'runs left', lookTarget: 'door' }),
      style: 'storyboard_sketch',
      supportedAspectRatios: ['16:9', '1:1'],
    });

    expect(result.prompt).toContain('Black-and-white cinematic storyboard drawing');
    expect(result.prompt).toContain('(Travel runs left) (Look target door) (Look L -> R)');
    expect(result.prompt).toContain('Framing: MCU · 50mm · Push-In');
    expect(result.prompt).toContain('Action beat: Mara steps into the rain');
    expect(result.prompt).toContain('Dialogue/audio cue: "You came."');
    expect(result.prompt).toContain('Location: Rain-soaked alley behind the precinct');
    expect(result.prompt).toContain('draw just this panel\'s action beat, not events from other moments of the scene): Mara screen-left');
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

  it('ends sketch prompts with the greyscale rule, even when the spec is truncated, and not cinematic ones', () => {
    const { project, node } = makeProject();
    const long = makePanel({ beat: 'Neon-green tuner under sodium-orange lamps. '.repeat(200) });
    const sketch = buildStoryboardFramePrompt({ project, node, panel: long, style: 'storyboard_sketch', supportedAspectRatios: ['16:9'] });
    expect(sketch.prompt).toMatch(/Rendering rule: draw this as a black-and-white pencil storyboard[^]*everything else stays grey\.$/);
    expect(sketch.negativePrompt).toContain('full-colour painting');

    const cinematic = buildStoryboardFramePrompt({ project, node, panel: makePanel(), style: 'cinematic_frame', supportedAspectRatios: ['16:9'] });
    expect(cinematic.prompt).not.toContain('Rendering rule');
    expect(cinematic.negativePrompt).not.toContain('full-colour painting');
  });

  it('tells POV panels to draw through the character\'s eyes, and only POV panels', () => {
    const { project, node } = makeProject();
    const build = (panel: StoryboardPanel) =>
      buildStoryboardFramePrompt({ project, node, panel, style: 'storyboard_sketch', supportedAspectRatios: ['16:9'] }).prompt;
    expect(build(makePanel({ shotSize: 'POV', movement: 'Tilt' }))).toContain('Point-of-view shot: draw exactly what the character sees');
    expect(build(makePanel({ shotSize: 'MS', label: 'Panel 02: Talon Dodge POV' }))).toContain('Point-of-view shot');
    expect(build(makePanel())).not.toContain('Point-of-view shot');
    expect(build(makePanel({ label: 'Panel 03: Povray test' }))).not.toContain('Point-of-view shot');
  });

  it('gives the scene start state only to the opening panel and the end state only to the closing one', () => {
    const { project, node } = makeProject();
    node.storyboardPanels = [makePanel({ id: 'pnl-1' }), makePanel({ id: 'pnl-2' }), makePanel({ id: 'pnl-3' })];
    const prompt = (id: string) =>
      buildStoryboardFramePrompt({ project, node, panel: makePanel({ id }), style: 'storyboard_sketch', supportedAspectRatios: ['16:9'] }).prompt;

    expect(prompt('pnl-1')).toContain('Continuity entering state: Coat already soaked');
    expect(prompt('pnl-1')).not.toContain('Coat torn at the sleeve');
    expect(prompt('pnl-2')).not.toContain('Coat already soaked');
    expect(prompt('pnl-2')).not.toContain('Coat torn at the sleeve');
    expect(prompt('pnl-3')).not.toContain('Coat already soaked');
    expect(prompt('pnl-3')).toContain('Continuity exiting state: Coat torn at the sleeve');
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

  it('keeps one reference slot for the previous frame when the cast fills them all, without changing the hash', () => {
    const { project, node } = makeProject();
    const scene = project.nodes.scene_1 as VersionNode;
    for (const id of ['asset_car', 'asset_truck']) {
      (project.assets as any)[id] = { ...assets.asset_hero, id, name: id, variants: [{ ...assets.asset_hero.variants[0], media: { mediaUrl: `assets/library/${id}/ref.png` } }] };
      scene.assetBindings = [...(scene.assetBindings ?? []), { assetId: id }] as VersionNode['assetBindings'];
    }
    const cast = makePanel({ id: 'pnl-2', reference: 'assets/storyboard/sketch.png', subjectAssetIds: ['asset_hero', 'asset_car', 'asset_truck'] });
    const build = () => buildStoryboardFramePrompt({ project, node, panel: cast, style: 'storyboard_sketch', supportedAspectRatios: ['16:9'] });

    node.storyboardPanels = [makePanel({ id: 'pnl-1' }), cast];
    const alone = build();
    expect(alone.referenceImagePaths).toEqual([
      'assets/storyboard/sketch.png',
      'assets/library/asset_hero/ref.png',
      'assets/library/asset_car/ref.png',
      'assets/library/asset_truck/ref.png',
    ]);

    node.storyboardPanels = [makePanel({ id: 'pnl-1', frame: { id: 'f1', mediaUrl: 'assets/sb/prev.png', style: 'storyboard_sketch' } as StoryboardPanel['frame'] }), cast];
    const afterFrame = build();
    expect(afterFrame.referenceImagePaths).toEqual([
      'assets/storyboard/sketch.png',
      'assets/library/asset_hero/ref.png',
      'assets/library/asset_car/ref.png',
      'assets/sb/prev.png',
    ]);
    expect(afterFrame.promptHash).toBe(alone.promptHash);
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

describe('continuity reference frames', () => {
  const panel = (id: string, frame?: string, style = 'storyboard_sketch') =>
    ({ id, label: id, beat: '', notes: '', duration: 2, ...(frame ? { frame: { id: `f_${id}`, mediaUrl: frame, style } } : {}) }) as unknown as StoryboardPanel;
  const board = (id: string, sceneId: string, panels: StoryboardPanel[]) =>
    ({ id, stage: 'storyboard', sceneId, parentId: null, title: id, artifacts: {}, storyboardPanels: panels }) as unknown as VersionNode;
  const film = () => {
    const one = board('b1', 's1', [panel('a1', 'assets/sb/a1.png'), panel('a2', 'assets/sb/a2.png')]);
    const two = board('b2', 's2', [panel('c1'), panel('c2', 'assets/sb/c2.png'), panel('c3'), panel('c4', 'assets/sb/c4.png', 'cinematic_frame')]);
    const project = {
      id: 'p', aspectRatio: '16:9', nodes: { b1: one, b2: two },
      scenes: [{ id: 's2', order: 2, scriptId: 'script' }, { id: 's1', order: 1, scriptId: 'script' }],
    } as unknown as FilmProject;
    return { project, one, two };
  };

  it('uses the nearest earlier frame and the film\'s first frame, in the same style, never the panel itself', async () => {
    const { continuityReferenceFrames } = await import('../../src/services/storyboardFramePrompt.js');
    const { project, two } = film();
    // c1 opens scene 2: nearest earlier frame is the end of scene 1.
    expect(continuityReferenceFrames(project, two, two.storyboardPanels![0], 'storyboard_sketch')).toEqual(['assets/sb/a2.png', 'assets/sb/a1.png']);
    expect(continuityReferenceFrames(project, two, two.storyboardPanels![2], 'storyboard_sketch')).toEqual(['assets/sb/c2.png', 'assets/sb/a1.png']);
    // Regenerating c2 must not reference its own current frame.
    expect(continuityReferenceFrames(project, two, two.storyboardPanels![1], 'storyboard_sketch')).toEqual(['assets/sb/a2.png', 'assets/sb/a1.png']);
    // Only earlier frames, so the film's first frame has none and later ones can't affect it.
    const { one } = film();
    expect(continuityReferenceFrames(project, one, one.storyboardPanels![0], 'storyboard_sketch')).toEqual([]);
    // Other styles are ignored.
    expect(continuityReferenceFrames(project, two, two.storyboardPanels![3], 'cinematic_frame')).toEqual([]);
  });

  it('tells panels apart across storyboards that reuse panel ids', async () => {
    const { continuityReferenceFrames } = await import('../../src/services/storyboardFramePrompt.js');
    const one = board('b1', 's1', [panel('pnl-1', 'assets/sb/one-1.png'), panel('pnl-2', 'assets/sb/one-2.png')]);
    const two = board('b2', 's2', [panel('pnl-1'), panel('pnl-2')]);
    const project = { id: 'p', nodes: { b1: one, b2: two }, scenes: [{ id: 's1', order: 1, scriptId: 'x' }, { id: 's2', order: 2, scriptId: 'x' }] } as unknown as FilmProject;
    expect(continuityReferenceFrames(project, two, two.storyboardPanels![0], 'storyboard_sketch')).toEqual(['assets/sb/one-2.png', 'assets/sb/one-1.png']);
  });

  it('attaches them after cast references and tells the model what to take from them', () => {
    const { project, two } = film();
    const prompt = buildStoryboardFramePrompt({ project, node: two, panel: two.storyboardPanels![2], style: 'storyboard_sketch', supportedAspectRatios: ['16:9'] });
    expect(prompt.referenceImagePaths).toEqual(['assets/sb/c2.png', 'assets/sb/a1.png']);
    expect(prompt.prompt).toContain('continuity references');
    expect(prompt.prompt).toContain('composition, camera angle and action only from this prompt');
  });

  it('keeps continuity frames out of the staleness hash', () => {
    const { project, two } = film();
    const build = () => buildStoryboardFramePrompt({ project, node: two, panel: two.storyboardPanels![2], style: 'storyboard_sketch', supportedAspectRatios: ['16:9'] });
    const withFrames = build();
    for (const panel of [...(project.nodes.b1.storyboardPanels ?? []), ...(two.storyboardPanels ?? [])]) delete (panel as { frame?: unknown }).frame;
    const without = build();
    expect(without.referenceImagePaths).toEqual([]);
    expect(without.promptHash).toBe(withFrames.promptHash);
  });
});
