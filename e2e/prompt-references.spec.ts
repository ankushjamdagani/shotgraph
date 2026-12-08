import { test, expect, createBoundAsset, PNG_1X1 } from './fixtures';

test('Shot and Take prompts omit unverified style references and include verified bound assets', async ({ request, project }) => {
  const base = `/api/projects/${project.id}`;
  const invalid = await request.patch(base, { data: { masterStyleAnchorAssetUrl: 'assets/library/anya/three_quarter.png' } });
  // This field is managed by its dedicated endpoint; an unbound project must advertise nothing.
  expect([200, 400]).toContain(invalid.status());
  const references = async () => (await (await request.post(`${base}/nodes/node_shot_01/synthesize-prompt`, { data: { targetPlatform: 'midjourney' } })).json()).result.referenceImageUrls;
  expect(await references()).toEqual([]);
  const { asset } = await createBoundAsset(request, base, 'node_shot_01', { name: 'Anchor', coreDescription: 'Anchor subject', imagePng: PNG_1X1 });
  const anchor = asset.variants.find((variant: any) => variant.id === asset.defaultVariantId).media.mediaUrl as string;
  expect(await references()).toEqual([anchor]);
});
