import { test, expect } from './fixtures';

// The Shot HUD and card show no ratio: it comes from the approved rehearsal or a saved override.
for (const [override, ratio] of [['16:9', '16:9'], ['4:3 Academy', '4:3']] as const) {
  test(`Shot ratio override "${override}" reaches the prompt as ${ratio}`, async ({ request, project }) => {
    const base = `/api/projects/${project.id}`;
    expect((await request.patch(base, { data: { aspectRatio: '9:16' } })).ok()).toBeTruthy();
    const patched = await request.patch(`${base}/nodes/node_shot_01`, { data: { shotContextOverrides: { aspectRatio: override } } });
    expect(patched.ok(), await patched.text()).toBeTruthy();
    const prompt = await request.post(`${base}/nodes/node_shot_01/synthesize-prompt`, { data: { targetPlatform: 'runway' } });
    expect(prompt.ok(), await prompt.text()).toBeTruthy();
    const { result } = await prompt.json();
    expect(result.technicalParameters.aspectRatio).toBe(ratio);
    expect(result.aspectRatioFlag).toBe('--ar ' + ratio);
  });
}
