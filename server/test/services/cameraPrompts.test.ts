import { expect, it } from 'vitest';
import { buildPlatformPromptsFromPlan } from '../../src/domain/creativePlan.js';
import { resolveNodeCreativePlan } from '../../src/services/comfyWorkflows.js';
import { buildShotBundle } from '../../src/services/shotBundleBuilder.js';
import { renderAllAdapters } from '../../src/services/videoAdapters/index.js';
import { PromptSynthesizerInputSchema, skillPromptSynthesizer } from '../../src/skills/prompt/skillPromptSynthesizer.js';
import { refreshFixtureFrames, shotProject } from '../helpers/shotProject.js';

it('uses the approved gaze, including the drawn fallback without blocking', () => {
  const project = shotProject();
  const rehearsal = project.nodes.shot_1.sourceRehearsal!;
  rehearsal.blocking!.camera!.angle = 'high';
  const plan = () => resolveNodeCreativePlan(project, 'shot_1')!;
  expect(plan().cameraElevation.value).toBe('High Angle');
  expect(buildPlatformPromptsFromPlan(plan(), 'Rain').active.prompt).toMatch(/high angle(?! angle)/);
  rehearsal.blocking = undefined;
  rehearsal.camera.cameraOffset = [0, 100, 0];
  expect(plan().cameraElevation.value).toBe('Overhead');
});

it.each(['static', 'push_in'])('replaces %s with one measured move everywhere', async movement => {
  const project = shotProject();
  project.nodes.board_1.shotList![0].movement = movement;
  const camera = project.nodes.shot_1.sourceRehearsal!.camera;
  camera.cameraMovement = movement;
  camera.path = { easing: 'linear', keys: [
    { at: 0, position: [0, 4, 4], target: [0, 0, 0], fov: 40 },
    { at: 1, position: [2, 4, 4], target: [2, 0, 0], fov: 40 },
  ] };
  refreshFixtureFrames(project);
  const check = (prompt: string) => {
    expect(prompt.match(/drifts right/gi)).toHaveLength(1);
    expect(prompt).toContain('high angle');
    expect(prompt).not.toMatch(/angle angle|locked|static camera|push(es)? (forward|in)|--trajectory|camera:/i);
  };
  const plan = resolveNodeCreativePlan(project, 'shot_1')!;
  const { allPlatformPrompts } = buildPlatformPromptsFromPlan(plan, 'Rain');
  for (const key of ['runway', 'kling', 'luma', 'minimax', 'generic', 'comfyui']) check(allPlatformPrompts[key].fullString);
  expect(allPlatformPrompts.kling.parameters).not.toHaveProperty('camera');
  expect(allPlatformPrompts.runway.parameters).not.toHaveProperty('cameraTag');
  const result = await skillPromptSynthesizer.execute(PromptSynthesizerInputSchema.parse({
    targetPlatform: 'comfyui', shotConcept: 'Rain', cameraMovement: movement,
    cameraMoveWords: 'Drifts right', cameraElevation: 'High Angle',
  }), { projectRoot: '/tmp' });
  check(result.finalPrompt);
  const bundle = buildShotBundle(project, 'shot_1').bundle!;
  expect(bundle.motion.camera).toEqual({ move: 'path', locked: false });
  expect(bundle.controls.motionStrength).toBeUndefined();
  const adapters = renderAllAdapters(bundle);
  expect(adapters.comfyui.request.bindings).toMatchObject({ prompt: adapters.comfyui.prompt });
  for (const rendering of Object.values(adapters)) {
    check(rendering.prompt);
    expect(rendering.request).not.toHaveProperty('camera_control');
    expect(rendering.request).not.toHaveProperty('motion_id');
  }
});
