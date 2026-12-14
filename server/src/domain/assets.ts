import { createHash } from 'node:crypto';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { voiceSettingsSchema } from './voiceContracts.js';
import { computeStyleHash } from './styleTreatment.js';
import type { StoryboardPanel } from './storyboard.js';

export const ASSET_BINDABLE_STAGES = new Set([
  'story',
  'script',
  'scene',
  'storyboard',
  'shot',
  'previs',
  'vfx',
  'footage',
  'motion_take',
]);

export const assetCategorySchema = z.enum(['character', 'prop', 'environment', 'product']);
export type AssetCategory = z.infer<typeof assetCategorySchema>;

export const assetAngleSchema = z.enum([
  'portrait',
  'three_quarter',
  'full_body',
  'macro_detail',
  'wide_plate',
  'elevation',
  'custom',
]);
export type AssetAngle = z.infer<typeof assetAngleSchema>;

export const assetMediaRecordSchema = z.object({
  mediaUrl: z.string().min(1),
  source: z.enum(['generated', 'imported']),
  providerId: z.string().min(1).optional(),
  modelId: z.string().min(1).optional(),
  contentHash: z.string().min(1),
  styleHash: z.string().min(1).optional(),
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  jobId: z.string().min(1).optional(),
  seed: z.number().int().optional(),
  createdAt: z.string().min(1),
});
export type AssetMediaRecord = z.infer<typeof assetMediaRecordSchema>;

export const assetVariantGenerationSchema = z.object({
  providerId: z.string().min(1).default('comfyui'),
  modelId: z.string().min(1).nullable().optional(),
  comfyWorkflowId: z.string().trim().min(1).max(200).nullable().optional(),
  aspectRatio: z.string().min(1).optional(),
  additionalPrompt: z.string().optional(),
  refinementInstruction: z.string().optional(),
  referenceVariantId: z.string().min(1).nullable().optional(),
  referenceStrength: z.number().min(0).max(1).optional(),
});
export type AssetVariantGeneration = z.infer<typeof assetVariantGenerationSchema>;

export const assetVariantSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  angle: assetAngleSchema.default('portrait'),
  promptDelta: z.string().optional(),
  generation: assetVariantGenerationSchema.default({ providerId: 'comfyui' }),
  media: assetMediaRecordSchema.optional(),
  createdAt: z.string().min(1),
});
export type AssetVariant = z.infer<typeof assetVariantSchema>;

export const assetVoiceProfileSchema = z
  .object({
    settings: voiceSettingsSchema,
    sampleText: z.string().max(1000).optional(),
    sampleAudioUrl: z.string().min(1).optional(),
    updatedAt: z.string().min(1),
  })
  .strict();
export type AssetVoiceProfile = z.infer<typeof assetVoiceProfileSchema>;

export const assetVoiceVariantSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().trim().min(1).max(120),
    settings: voiceSettingsSchema,
    sampleText: z.string().max(1000).optional(),
    sampleAudioUrl: z.string().min(1).optional(),
    createdAt: z.string().min(1),
    updatedAt: z.string().min(1),
  })
  .strict();
export type AssetVoiceVariant = z.infer<typeof assetVoiceVariantSchema>;

export const projectAssetSchema = z.object({
  id: z.string().min(1),
  schemaVersion: z.literal(1).default(1),
  name: z.string().trim().min(1),
  category: assetCategorySchema.default('character'),
  folder: z.string().trim().max(120).optional(),
  coreDescription: z.string().default(''),
  negativeGuards: z.string().optional(),
  tags: z.array(z.string()).optional(),
  storyId: z.string().min(1).nullable().optional(),
  modelEngine: z
    .enum(['antigravity-cli', 'codex-cli', 'claude-cli', 'ollama', 'external'])
    .default('antigravity-cli'),
  modelName: z.string().optional(),
  defaultVariantId: z.string().min(1),
  variants: z.array(assetVariantSchema).min(1),
  voiceProfile: assetVoiceProfileSchema.optional(),
  voiceVariants: z.array(assetVoiceVariantSchema).optional(),
  defaultVoiceVariantId: z.string().min(1).optional(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type ProjectAsset = z.infer<typeof projectAssetSchema>;

export const assetBindingSchema = z.object({
  assetId: z.string().min(1),
  variantId: z.string().min(1).optional(),
});
export type AssetBinding = z.infer<typeof assetBindingSchema>;

export const inputAssetSnapshotSchema = z.object({
  assetId: z.string().min(1),
  variantId: z.string().min(1),
  mediaContentHash: z.string().min(1).optional(),
  descriptionHash: z.string().min(1),
  styleHash: z.string().min(1).optional(),
});
export type InputAssetSnapshot = z.infer<typeof inputAssetSnapshotSchema>;

export interface AssetScriptElementLike {
  kind?: string;
  description?: string;
  speaker?: string;
  line?: string;
  delivery?: string;
  beatNote?: string;
}

export interface AssetScriptSceneLike {
  id: string;
  slugline?: string;
  objective?: string;
  elements?: AssetScriptElementLike[];
}

export interface AssetNodeLike {
  id: string;
  stage: string;
  title: string;
  prompt?: string;
  parentId?: string | null;
  sceneId?: string;
  shotId?: string;
  assetBindings?: AssetBinding[];
  excludedAssetIds?: string[];
  inputAssetSnapshots?: InputAssetSnapshot[];
  inputStyleHash?: string;
  storyboardPanels?: StoryboardPanel[];
  artifacts?: {
    scriptSceneId?: string;
    scenes?: AssetScriptSceneLike[];
    environment?: { locationLook?: string; timeAndWeather?: string; lightingSetup?: string };
    blocking?: { spatialLayout?: string; cameraAxisNote?: string };
    continuity?: { enteringState?: string; exitingState?: string };
  };
  isStale?: boolean;
  staleReason?: string;
}

export interface AssetProjectLike {
  assets?: Record<string, ProjectAsset>;
  nodes: Record<string, AssetNodeLike>;
  styleTokens?: Record<string, any>;
  aspectRatio?: string;
}

export interface ResolvedAssetEntry {
  asset: ProjectAsset;
  variant: AssetVariant;
  source: 'direct' | 'inherited';
  viaNodeId: string;
}

export function resolveAssetVariant(asset: ProjectAsset, variantId?: string): AssetVariant {
  if (variantId) {
    const found = asset.variants.find((v) => v.id === variantId);
    if (found) return found;
  }
  return asset.variants.find((v) => v.id === asset.defaultVariantId) ?? asset.variants[0];
}

export function defaultAssetFraming(category: AssetCategory): {
  angle: AssetAngle;
  aspectRatio: string;
} {
  if (category === 'environment') {
    return { angle: 'wide_plate', aspectRatio: '16:9' };
  }
  if (category === 'product' || category === 'prop') {
    return { angle: 'portrait', aspectRatio: '1:1' };
  }
  return { angle: 'portrait', aspectRatio: '3:4' };
}

/**
 * Updates `asset.defaultVariantId` to `nextDefaultVariantId` and repoints only
 * implicit node bindings for that asset.
 *
 * Implicit vs explicit binding rule: a binding with no `variantId` follows
 * `asset.defaultVariantId` (via `resolveAssetVariant`), so changing the default
 * moves it. Server-created bindings never pin a variant. A binding with a
 * `variantId` is an explicit pin chosen by the user and is never rewritten.
 */
export function setAssetDefaultVariant(
  project: AssetProjectLike,
  assetId: string,
  nextDefaultVariantId: string,
): boolean {
  const asset = project.assets?.[assetId];
  if (!asset) return false;
  if (!asset.variants.some((v) => v.id === nextDefaultVariantId)) return false;

  asset.defaultVariantId = nextDefaultVariantId;

  return true;
}

function directBindingsForNode(project: AssetProjectLike, node: AssetNodeLike): AssetBinding[] {
  const bindings: AssetBinding[] = [];
  const seen = new Set<string>();

  for (const binding of node.assetBindings ?? []) {
    if (!project.assets?.[binding.assetId]) continue;
    const idx = bindings.findIndex((b) => b.assetId === binding.assetId);
    if (idx >= 0) bindings[idx] = binding;
    else {
      seen.add(binding.assetId);
      bindings.push(binding);
    }
  }

  return bindings;
}

function findOwnershipAncestor(
  project: AssetProjectLike,
  node: AssetNodeLike,
  targetStage: string,
): AssetNodeLike | undefined {
  const seen = new Set<string>();
  let current: AssetNodeLike | undefined = node.parentId ? project.nodes[node.parentId] : undefined;
  while (current && !seen.has(current.id)) {
    if (current.stage === targetStage) return current;
    seen.add(current.id);
    current = current.parentId ? project.nodes[current.parentId] : undefined;
  }
  return undefined;
}

/**
 * Resolves the effective assets and active variant for any production node:
 * - story: direct bindings on Story.
 * - script: parent Story bindings + Script direct bindings.
 * - scene: Story + Script + Scene direct bindings (cascades to Storyboard, Shot, Take, Motion Take, Previs).
 * - storyboard: resolved Scene (Story -> Script -> Scene) + Storyboard direct bindings, minus excludedAssetIds.
 * - previs: inherited Storyboard assets plus local bindings and exclusions.
 * - shot: inherits the production chain through Previs, plus direct bindings and exclusions.
 * - footage / motion_take / vfx: inherits the source Shot plus direct bindings and exclusions.
 */
export function resolveNodeAssets(project: AssetProjectLike, nodeId: string): ResolvedAssetEntry[] {
  const node = project.nodes[nodeId];
  if (!node) return [];
  const assetsMap = project.assets ?? {};

  const layers: Array<{ node: AssetNodeLike; source: 'direct' | 'inherited' }> = [];

  if (node.stage === 'story') {
    layers.push({ node, source: 'direct' });
  } else if (node.stage === 'script') {
    const storyNode = findOwnershipAncestor(project, node, 'story');
    if (storyNode) layers.push({ node: storyNode, source: 'inherited' });
    layers.push({ node, source: 'direct' });
  } else if (node.stage === 'scene') {
    const storyNode = findOwnershipAncestor(project, node, 'story');
    const scriptNode = findOwnershipAncestor(project, node, 'script');
    if (storyNode) layers.push({ node: storyNode, source: 'inherited' });
    if (scriptNode) layers.push({ node: scriptNode, source: 'inherited' });
    layers.push({ node, source: 'direct' });
  } else if (node.stage === 'storyboard') {
    const sceneNode = findOwnershipAncestor(project, node, 'scene');
    const excluded = new Set(node.excludedAssetIds ?? []);
    const resolved = new Map<string, ResolvedAssetEntry>();
    if (sceneNode) {
      for (const entry of resolveNodeAssets(project, sceneNode.id)) {
        if (excluded.has(entry.asset.id)) continue;
        resolved.set(entry.asset.id, { ...entry, source: 'inherited' });
      }
    }
    for (const binding of directBindingsForNode(project, node)) {
      if (excluded.has(binding.assetId)) continue;
      const asset = assetsMap[binding.assetId];
      if (!asset) continue;
      resolved.set(asset.id, {
        asset,
        variant: resolveAssetVariant(asset, binding.variantId),
        source: 'direct',
        viaNodeId: node.id,
      });
    }
    return Array.from(resolved.values());
  } else if (['shot', 'previs', 'footage', 'motion_take', 'vfx'].includes(node.stage)) {
    const inheritedFrom = node.stage === 'previs' ? findOwnershipAncestor(project, node, 'storyboard')
      : node.stage === 'shot' ? findOwnershipAncestor(project, node, 'previs')
        ?? findOwnershipAncestor(project, node, 'storyboard')
        ?? findOwnershipAncestor(project, node, 'scene')
        ?? Object.values(project.nodes).find(entry => entry.stage === 'scene' && !!node.sceneId && entry.sceneId === node.sceneId)
      : (node.shotId ? project.nodes[node.shotId] : undefined) ?? findOwnershipAncestor(project, node, 'shot');
    if (inheritedFrom) {
      const inherited = resolveNodeAssets(project, inheritedFrom.id);
      const excluded = new Set(node.excludedAssetIds ?? []);
      const resolved = new Map<string, ResolvedAssetEntry>();
      for (const entry of inherited) {
        if (excluded.has(entry.asset.id)) continue;
        resolved.set(entry.asset.id, { ...entry, source: 'inherited' });
      }
      for (const binding of directBindingsForNode(project, node)) {
        if (excluded.has(binding.assetId)) continue;
        const asset = assetsMap[binding.assetId];
        if (!asset) continue;
        resolved.set(asset.id, {
          asset,
          variant: resolveAssetVariant(asset, binding.variantId),
          source: 'direct',
          viaNodeId: node.id,
        });
      }
      return Array.from(resolved.values());
    }
    layers.push({ node, source: 'direct' });
  } else {
    layers.push({ node, source: 'direct' });
  }

  const excluded = new Set(node.excludedAssetIds ?? []);
  const resolved = new Map<string, ResolvedAssetEntry>();

  for (const layer of layers) {
    for (const binding of directBindingsForNode(project, layer.node)) {
      if (excluded.has(binding.assetId)) continue;
      const asset = assetsMap[binding.assetId];
      if (!asset) continue;
      resolved.set(asset.id, {
        asset,
        variant: resolveAssetVariant(asset, binding.variantId),
        source: layer.source,
        viaNodeId: layer.node.id,
      });
    }
  }

  return Array.from(resolved.values());
}

export function computeAssetDescriptionHash(asset: ProjectAsset, variant: AssetVariant): string {
  const payload = JSON.stringify({
    name: asset.name,
    category: asset.category,
    coreDescription: asset.coreDescription,
    negativeGuards: asset.negativeGuards ?? '',
    variantLabel: variant.label,
    angle: variant.angle,
    promptDelta: variant.promptDelta ?? '',
  });
  return createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

export function computeAssetSnapshots(entries: ResolvedAssetEntry[], styleHash?: string): InputAssetSnapshot[] {
  return entries
    .map(({ asset, variant }) => ({
      assetId: asset.id,
      variantId: variant.id,
      ...(variant.media?.contentHash ? { mediaContentHash: variant.media.contentHash } : {}),
      descriptionHash: computeAssetDescriptionHash(asset, variant),
      ...(styleHash ? { styleHash } : {}),
    }))
    .sort((a, b) => a.assetId.localeCompare(b.assetId));
}

export function detectAssetStaleness(
  node: AssetNodeLike,
  resolvedEntries: ResolvedAssetEntry[],
  currentStyleHash?: string,
): { stale: boolean; reason?: string } {
  if (currentStyleHash && node.inputStyleHash && node.inputStyleHash !== currentStyleHash) {
    return { stale: true, reason: 'Project style changed since this render was generated.' };
  }
  if (!node.inputAssetSnapshots) return { stale: false };
  const expected = computeAssetSnapshots(resolvedEntries, currentStyleHash);
  const recorded = [...node.inputAssetSnapshots].sort((a, b) => a.assetId.localeCompare(b.assetId));
  if (expected.length !== recorded.length) {
    return { stale: true, reason: 'Bound assets changed since this render was generated.' };
  }
  for (let i = 0; i < expected.length; i += 1) {
    const exp = expected[i];
    const rec = recorded[i];
    if (exp.assetId !== rec.assetId || exp.variantId !== rec.variantId) {
      const name = resolvedEntries.find((e) => e.asset.id === exp.assetId)?.asset.name || exp.assetId;
      return { stale: true, reason: `Bound asset or variant for "${name}" changed.` };
    }
    if (exp.mediaContentHash !== rec.mediaContentHash) {
      const name = resolvedEntries.find((e) => e.asset.id === exp.assetId)?.asset.name || exp.assetId;
      return { stale: true, reason: `Reference image for "${name}" changed.` };
    }
    if (exp.descriptionHash !== rec.descriptionHash) {
      const name = resolvedEntries.find((e) => e.asset.id === exp.assetId)?.asset.name || exp.assetId;
      return { stale: true, reason: `Description for "${name}" changed.` };
    }
    if (currentStyleHash && rec.styleHash && rec.styleHash !== currentStyleHash) {
      return { stale: true, reason: 'Project style changed since this render was generated.' };
    }
  }
  return { stale: false };
}

export function syncDownstreamAssetStaleness(project: AssetProjectLike): void {
  const renderStages = new Set(['footage', 'motion_take', 'previs', 'storyboard', 'vfx']);
  const currentStyleHash = computeStyleHash(project.styleTokens);
  const storyboardStyleReason = 'Project style changed since this storyboard was generated.';
  for (const node of Object.values(project.nodes)) {
    if (!renderStages.has(node.stage)) continue;
    if (node.inputAssetSnapshots || node.inputStyleHash) {
      const resolved = resolveNodeAssets(project, node.id);
      const check = detectAssetStaleness(node, resolved, currentStyleHash || undefined);
      if (check.stale) {
        node.isStale = true;
        node.staleReason = check.reason;
        continue;
      }
    }
    if (node.stage === 'storyboard' && currentStyleHash && Array.isArray(node.storyboardPanels)) {
      const hasStyleChange = node.storyboardPanels.some(panel =>
        panel.frame?.source === 'generated' && panel.frame.styleHash !== currentStyleHash,
      );
      if (hasStyleChange) {
        node.isStale = true;
        node.staleReason = storyboardStyleReason;
      } else if (node.staleReason === storyboardStyleReason) {
        delete node.isStale;
        delete node.staleReason;
      }
    }
  }
}

export function syncStoryCharacterAssets<
  T extends { name: string; role?: string; assetId?: string },
>(
  project: AssetProjectLike,
  storyNode: AssetNodeLike,
  characters: T[],
): T[] {
  project.assets = project.assets ?? {};
  const folderName = (storyNode.title || 'Story').trim() || 'Story';
  const boundIds = new Set((storyNode.assetBindings ?? []).map((b) => b.assetId));
  const now = new Date().toISOString();

  return characters.map((char) => {
    const cleanName = char.name.trim();
    const key = cleanName.toLowerCase();

    let asset: ProjectAsset | undefined =
      char.assetId && project.assets![char.assetId] ? project.assets![char.assetId] : undefined;

    if (!asset) {
      asset = Object.values(project.assets!).find(
        (a) =>
          a.category === 'character' &&
          (a.storyId === storyNode.id || boundIds.has(a.id)) &&
          a.name.trim().toLowerCase() === key,
      );
    }

    if (!asset) {
      const assetId = `asset_${nanoid(6)}`;
      const defaultVarId = `var_${nanoid(6)}`;
      asset = projectAssetSchema.parse({
        id: assetId,
        schemaVersion: 1,
        name: cleanName,
        category: 'character',
        folder: folderName,
        coreDescription: '',
        storyId: storyNode.id,
        modelEngine: 'antigravity-cli',
        defaultVariantId: defaultVarId,
        variants: [
          {
            id: defaultVarId,
            label: 'Default',
            angle: 'portrait',
            generation: { providerId: 'gemini' },
            createdAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      });
      project.assets![assetId] = asset;
    }

    storyNode.assetBindings = storyNode.assetBindings ?? [];
    if (!storyNode.assetBindings.some((b) => b.assetId === asset!.id)) {
      storyNode.assetBindings.push({ assetId: asset.id });
    }
    boundIds.add(asset.id);

    return { ...char, assetId: asset.id };
  });
}

function findScriptSceneForSceneNode(
  project: AssetProjectLike,
  sceneNode: AssetNodeLike,
): AssetScriptSceneLike | undefined {
  const scriptSceneId = sceneNode.artifacts?.scriptSceneId;
  if (!scriptSceneId) return undefined;
  const parent = sceneNode.parentId ? project.nodes[sceneNode.parentId] : undefined;
  if (parent?.stage === 'script' && Array.isArray(parent.artifacts?.scenes)) {
    const match = parent.artifacts.scenes.find((s) => s.id === scriptSceneId);
    if (match) return match;
  }
  for (const candidate of Object.values(project.nodes)) {
    if (candidate.stage === 'script' && Array.isArray(candidate.artifacts?.scenes)) {
      const match = candidate.artifacts.scenes.find((s) => s.id === scriptSceneId);
      if (match) return match;
    }
  }
  return undefined;
}

/**
 * Deterministically links existing, unbound library assets whose name appears
 * (case-insensitive, word-boundary) in a scene's script text, characters, or location.
 * Bindings are added without `variantId` so they follow the asset's default variant.
 */
export function linkMatchingSceneAssets(
  project: AssetProjectLike,
  sceneNodeId: string,
  scriptSceneOverride?: AssetScriptSceneLike,
): string[] {
  const sceneNode = project.nodes[sceneNodeId];
  if (!sceneNode || sceneNode.stage !== 'scene') return [];

  const scriptScene = scriptSceneOverride ?? findScriptSceneForSceneNode(project, sceneNode);
  const textParts: string[] = [];
  const pushText = (value?: string) => {
    if (typeof value === 'string' && value.trim()) textParts.push(value.trim());
  };

  pushText(scriptScene?.slugline);
  pushText(scriptScene?.objective);
  for (const el of scriptScene?.elements ?? []) {
    pushText(el.speaker);
    pushText(el.line);
    pushText(el.description);
    pushText(el.delivery);
    pushText(el.beatNote);
  }
  pushText(sceneNode.title);
  pushText(sceneNode.prompt);
  pushText(sceneNode.artifacts?.environment?.locationLook);
  pushText(sceneNode.artifacts?.blocking?.spatialLayout);
  pushText(sceneNode.artifacts?.continuity?.enteringState);
  pushText(sceneNode.artifacts?.continuity?.exitingState);

  const haystack = textParts.join('\n');
  if (!haystack) return [];

  const resolvedIds = new Set(resolveNodeAssets(project, sceneNodeId).map((entry) => entry.asset.id));
  const directIds = new Set((sceneNode.assetBindings ?? []).map((b) => b.assetId));
  const excludedIds = new Set(sceneNode.excludedAssetIds ?? []);

  const linkedIds: string[] = [];
  for (const asset of Object.values(project.assets ?? {})) {
    if (resolvedIds.has(asset.id) || directIds.has(asset.id) || excludedIds.has(asset.id)) {
      continue;
    }
    const cleanName = asset.name.trim();
    if (!cleanName) continue;
    const escaped = cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'iu');
    if (pattern.test(haystack)) {
      sceneNode.assetBindings = sceneNode.assetBindings ?? [];
      sceneNode.assetBindings.push({ assetId: asset.id });
      directIds.add(asset.id);
      linkedIds.push(asset.id);
    }
  }

  return linkedIds;
}
