import { describe, expect, it } from 'vitest';
import type { FilmProject, VersionNode } from '../../src/services/projectService.js';
import type { StoryboardPanel } from '../../src/domain/storyboard.js';
import { buildStoryboardFramePrompt } from '../../src/services/storyboardFramePrompt.js';
import { effectiveDirection, effectiveDirectionTrace } from '../../src/domain/direction.js';

const node = (fields: Record<string, unknown>) => ({
  versionLabel: 'v1', modelEngine: 'antigravity-cli', prompt: '', parentId: null,
  metadata: { createdAt: '2026-12-01T00:00:00.000Z', status: 'idle' }, artifacts: {}, ...fields,
});

function makeProject() {
  const nodes: Record<string, unknown> = {
    idea: node({ id: 'idea', stage: 'ideation', title: 'Idea' }),
    story: node({
      id: 'story', stage: 'story', parentId: 'idea', title: 'Story',
      artifacts: { metadata: { genesisConfig: { mood: 'tense', branches: [{ aesthetic: 'genesis look' }], directorDirective: 'genesis notes' } } },
    }),
    mood: node({ id: 'mood', stage: 'ideation', type: 'direction.mood', parentId: 'idea', title: 'Mood', direction: { mood: 'melancholic', tone: 'quiet' } }),
    look: node({ id: 'look', stage: 'ideation', type: 'direction.look', title: 'Look', direction: { look: 'teal noir, wet streets' } }),
    scene: node({
      id: 'scene', stage: 'scene', parentId: 'story', sceneId: 'prod_1', title: 'Scene',
      artifacts: {
        environment: { locationLook: 'Rain alley', timeAndWeather: 'Night', lightingSetup: 'Sodium key' },
        blocking: { spatialLayout: 'Mara left', cameraAxisNote: 'Camera left' },
        continuity: { enteringState: 'Coat soaked', exitingState: 'Coat torn' },
      },
    }),
    sb: node({ id: 'sb', stage: 'storyboard', parentId: 'scene', sceneId: 'prod_1', title: 'Board', direction: { notes: 'own board notes' } }),
  };
  const project = {
    id: 'p', name: 'P', projectRoot: '/tmp/p', revision: 0, aspectRatio: '16:9', assets: {}, scenes: [], timelines: {},
    edges: { e1: { id: 'e1', type: 'direction_look', sourceNodeId: 'look', targetNodeId: 'scene' } },
    nodes,
  } as unknown as FilmProject;
  return { project, sb: nodes.sb as VersionNode };
}

const panel = (overrides: Partial<StoryboardPanel> = {}): StoryboardPanel => ({
  id: 'pnl-1', beat: 'Mara looks up.', shotSize: 'MCU', lens: '50mm', movement: 'Static', notes: 'Rim light', duration: 3, ...overrides,
});

describe('effectiveDirectionTrace', () => {
  it('returns the same direction as effectiveDirection and names the winning layer per field', () => {
    const { project, sb } = makeProject();
    const traced = effectiveDirectionTrace(project, sb);
    expect(traced.direction).toEqual(effectiveDirection(project, sb));
    const byField = Object.fromEntries(traced.fields.map(field => [field.field, field]));
    expect(byField.mood).toMatchObject({ value: 'melancholic', via: 'root_mood', nodeId: 'mood' });
    expect(byField.mood.overridden).toEqual([{ value: 'tense', via: 'genesis', nodeId: 'story' }]);
    expect(byField.look).toMatchObject({ value: 'teal noir, wet streets', via: 'edge_look', nodeId: 'look', forNodeId: 'scene' });
    expect(byField.notes).toMatchObject({ value: 'own board notes', via: 'own', nodeId: 'sb' });
    expect(traced.chain).toEqual(['idea', 'story', 'scene', 'sb']);
  });
});

describe('storyboard frame prompt sections', () => {
  it('place every section at its exact position in the final prompt', () => {
    const { project, sb } = makeProject();
    const result = buildStoryboardFramePrompt({ project, node: sb, panel: panel(), style: 'storyboard_sketch', supportedAspectRatios: ['16:9'] });
    for (const section of result.sections) {
      expect(result.prompt.slice(section.offset, section.offset! + section.length!)).toBe(section.text);
    }
    const covered = result.sections.reduce((total, section, index) => total + section.length! + (index > 0 && section.key !== 'style_closer' && section.key !== 'continuity_note' ? 1 : 0), 0);
    expect(covered).toBe(result.prompt.length);
  });

  it('names the owning node and field of scene and direction sections', () => {
    const { project, sb } = makeProject();
    const result = buildStoryboardFramePrompt({ project, node: sb, panel: panel(), style: 'cinematic_frame', supportedAspectRatios: ['16:9'] });
    const byKey = Object.fromEntries(result.sections.map(section => [section.key, section]));
    expect(byKey.lighting.source).toMatchObject({ stage: 'scene', nodeId: 'scene', path: 'artifacts.environment.lightingSetup' });
    expect(byKey.beat.source).toMatchObject({ stage: 'storyboard', nodeId: 'sb', path: 'storyboardPanels[pnl-1].beat' });
    expect(byKey.look.source).toMatchObject({ stage: 'direction', nodeId: 'look' });
    expect(byKey.look.source.via).toContain('look:edge_look@look');
    expect(byKey.mood_tone.source.via).toContain('mood:root_mood@mood');
    expect(byKey.director_notes.source).toMatchObject({ nodeId: 'sb' });
    expect(byKey.exiting_state.source).toMatchObject({ nodeId: 'scene', path: 'artifacts.continuity.exitingState', note: 'closing panel only' });
  });

  it('marks sections cut by the length cap', () => {
    const { project, sb } = makeProject();
    const result = buildStoryboardFramePrompt({ project, node: sb, panel: panel({ beat: 'x'.repeat(13000) }), style: 'storyboard_sketch', supportedAspectRatios: ['16:9'] });
    const beat = result.sections.find(section => section.key === 'beat')!;
    expect(beat.truncated).toBe('partial');
    expect(result.prompt.slice(beat.offset, beat.offset! + beat.length!)).toBe(beat.text.slice(0, beat.length));
    expect(result.sections.filter(section => section.truncated === 'dropped').map(section => section.key)).toContain('location');
    expect(result.prompt.endsWith(result.sections.at(-1)!.text)).toBe(true);
  });
});

import { buildPlatformPromptsFromPlan, creativePlanFieldSources, resolveCreativePlan } from '../../src/domain/creativePlan.js';
import { locateSections } from '../../src/domain/promptProvenance.js';
import { buildMotionGenerationPrompt } from '../../src/skills/motion/threejsKnowledge.js';

describe('platform and motion prompt provenance', () => {
  it('locates every plan section inside each platform prompt and names the plan field source', () => {
    const plan = resolveCreativePlan({
      shotConcept: 'A sparrow lands on a wet railing.', targetPlatform: 'runway', durationSec: 4, fps: 24,
      shotType: 'medium_shot', lensFocalLength: '35mm', aperture: 'f/8', mood: 'tense',
    } as never);
    const { allPlatformPrompts, sections } = buildPlatformPromptsFromPlan(plan, plan.shotConcept);
    for (const detail of Object.values(allPlatformPrompts)) {
      for (const section of locateSections(detail.prompt, sections)) {
        if (section.truncated) continue;
        expect(detail.prompt.slice(section.offset!, section.offset! + section.length!)).toBe(section.text);
      }
    }
    const generic = locateSections(allPlatformPrompts.generic.prompt, sections);
    expect(generic.find(section => section.key === 'shotType')).toMatchObject({ source: { stage: 'shot', path: 'creativePlan.shotType' } });
    expect(generic.find(section => section.key === 'concept')?.truncated).toBeUndefined();
    expect(creativePlanFieldSources(plan).aperture).toEqual({ value: 'f/8', source: 'shot' });
  });

  it('builds the motion prompt from sections whose offsets slice back to their text', () => {
    const built = buildMotionGenerationPrompt({ planning: { shot: { title: 'A' } }, motionDirection: 'a 3D flock', hasPrevisBlocking: true, owners: { motionNodeId: 'm1', shotId: 's1' } });
    expect(built.sections.map(section => section.text).join('')).toBe(built.prompt);
    for (const section of built.sections) expect(built.prompt.slice(section.offset!, section.offset! + section.length!)).toBe(section.text);
    expect(built.sections.find(section => section.key === 'motionDirection')?.source).toMatchObject({ stage: 'motion_take', nodeId: 'm1' });
  });

  it('marks sections missing from a prompt as dropped', () => {
    const [found, missing] = locateSections('alpha, beta', [
      { key: 'a', text: 'beta', source: { stage: 's', path: 'p' } },
      { key: 'b', text: 'gamma', source: { stage: 's', path: 'p' } },
    ]);
    expect(found).toMatchObject({ offset: 7, length: 4 });
    expect(missing.truncated).toBe('dropped');
  });
});
