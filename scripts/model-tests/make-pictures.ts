/**
 * The pictures both comparisons start from: one of each location and one sketch of each of the ten shots, made the way
 * the app makes them. One call each.
 *   npx tsx scripts/model-tests/make-pictures.ts [--sketches | --locations] [--go --max-calls 14]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { defaultAssetFraming, resolveAssetVariant } from '../../server/src/domain/assets.js';
import { generateFrame } from '../../server/src/services/frameGeneration.js';
import { createRuntimeImageRegistry, type ImageProvider } from '../../server/src/services/imageProviders.js';
import { persistAssetImage } from '../../server/src/services/imageMediaPipeline.js';
import { initializeSkills, SkillRegistry } from '../../server/src/skills/index.js';
import { baseFilm, counted, each, FILMS, flag, OUT, placeOf, readJson, real, writeJson, type FilmKey } from './shared.js';
import { SKETCHED_SHOTS } from './shots.js';

initializeSkills();
const chatgpt = createRuntimeImageRegistry().get('chatgpt');
const provider: ImageProvider = real ? chatgpt : Object.create(chatgpt, {
  generate: { value: async () => ({ providerId: 'chatgpt', modelId: 'default', images: [{ bytes: await fs.readFile('.tmp-trials/pictures/room-1-0.png'), mimeType: 'image/png' }] }) },
}) as ImageProvider;

async function location(key: FilmKey) {
  const project = await baseFilm(key), { asset } = placeOf(project), variant = resolveAssetVariant(asset);
  if (variant.media) return;
  const words = await SkillRegistry.execute('skill-asset-generator', {
    assetName: asset.name, category: asset.category, coreDescription: asset.coreDescription, variantLabel: variant.label,
    turnaroundAngle: variant.angle === 'custom' ? 'portrait' : variant.angle, targetPlatform: 'generic',
  }, { projectRoot: project.projectRoot, styleGuideMd: project.styleMarkdown, styleTokensJson: project.styleTokens } as never) as { synthesizedPrompt?: string; negativeGuards?: string };
  const { images: [image] } = await counted(`picture of ${key}`, () => provider.generate({
    projectRoot: project.projectRoot, assetId: asset.id, prompt: words.synthesizedPrompt || asset.coreDescription, negativePrompt: words.negativeGuards,
    modelId: provider.defaultModelId, aspectRatio: defaultAssetFraming(asset.category).aspectRatio, count: 1, referenceImagePaths: [],
  } as never, new AbortController().signal));
  variant.media = await persistAssetImage({ projectRoot: project.projectRoot, assetId: asset.id, variantId: variant.id, bytes: image.bytes, source: 'generated', providerId: 'chatgpt', modelId: 'default' } as never);
  await writeJson(path.join(project.projectRoot, '.studio/project.json'), project);
}

async function sketch({ film, shot }: { film: FilmKey; shot: string }) {
  const file = path.join(OUT, 'sketches', `${shot}.json`);
  if (await readJson(file)) return;
  const project = await baseFilm(film);
  const node = Object.values(project.nodes).find((entry) => entry.stage === 'scene' && entry.shotList?.some(({ id }) => id === shot))!;
  const frame = await counted(`sketch of ${shot}`, () => generateFrame({
    projectRoot: project.projectRoot, project, node, panel: node.shotList!.find(({ id }) => id === shot)!,
    frameOptions: { providerId: 'chatgpt', style: 'storyboard_sketch' }, provider,
  }));
  await writeJson(file, { film, path: frame.mediaUrl });
}

// Locations first: a sketch may be drawn after the picture of its place.
if (!flag('sketches')) await each(FILMS, 2, (key) => `picture of ${key}`, location);
if (!flag('locations')) await each(SKETCHED_SHOTS, 3, ({ shot }) => `sketch of ${shot}`, sketch);
process.exit();
