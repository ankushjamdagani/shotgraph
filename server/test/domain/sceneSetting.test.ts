import { describe, expect, it } from 'vitest';
import { sceneSettingFacts, timeAndWeatherText } from '../../src/domain/sceneSetting.js';
import { sceneNodeArtifactsSchema, type LightRig } from '../../src/domain/scene.js';

const project = (environment?: Record<string, unknown>, locationId = 'loc', lightRig?: LightRig) => ({
  assets: { loc: { name: 'Diner', coreDescription: 'Chrome counter, red booths' } },
  nodes: {
    script: { id: 'script', stage: 'script', parentId: null, artifacts: { scenes: [{ id: 'ss', locationId, timeOfDay: 'NIGHT' }] } },
    scene: { id: 'scene', stage: 'scene', parentId: 'script', artifacts: { scriptSceneId: 'ss', ...(environment ? { environment } : {}) } },
    // The light rig is the Scene's Previs's.
    previs: { id: 'previs', stage: 'previs', parentId: 'scene', ...(lightRig ? { lightRig } : {}) },
  },
});

describe('sceneSettingFacts', () => {
  it('reads location and time from the Script scene, setting from the Scene and the rig from its Previs', () => {
    const facts = sceneSettingFacts(project({ weather: ' Heavy rain ', practicals: ['Neon sign', ' '] }, 'loc', { key: { source: 'window', hardness: 'soft' }, keyToFill: 4 }), 'scene');
    expect(facts).toEqual({
      location: 'Diner — Chrome counter, red booths',
      timeOfDay: 'NIGHT',
      weather: 'Heavy rain',
      practicals: ['Neon sign'],
      lightRig: { key: { source: 'window', hardness: 'soft' }, keyToFill: 4 },
    });
    expect(timeAndWeatherText(facts)).toBe('NIGHT, Heavy rain');
  });

  it('leaves out what is not set', () => {
    const facts = sceneSettingFacts(project(undefined, 'missing'), 'scene');
    expect(facts).toEqual({ location: undefined, timeOfDay: 'NIGHT', weather: undefined, practicals: [] });
    expect(sceneSettingFacts(project(), 'nope')).toEqual({ location: undefined, timeOfDay: undefined, weather: undefined, practicals: [] });
  });
});

describe('scene artifacts', () => {
  it('accept weather, practicals and notes, and reject the retired staging text', () => {
    expect(sceneNodeArtifactsSchema.safeParse({ environment: { weather: 'Fog', practicals: ['Lamp'] }, sceneNotes: 'Hold the silence.' }).success).toBe(true);
    expect(sceneNodeArtifactsSchema.safeParse({ environment: { locationLook: 'Old diner' } }).success).toBe(false);
    expect(sceneNodeArtifactsSchema.safeParse({ blocking: { spatialLayout: 'Left' } }).success).toBe(false);
  });
});
