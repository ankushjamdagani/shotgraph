import { nanoid } from 'nanoid';
import { z } from 'zod';
import { placeIdSchema } from './builtPlace.js';
import { voiceSettingsSchema } from './voiceContracts.js';
import type { ShotPlan } from './storyboard.js';
import { findAssetMentions } from './assetMentions.js';
import { activePrevis, type ChoiceProject } from './activeChoices.js';
import { resolvePlan } from './shotPlan.js';

export const ASSET_BINDABLE_STAGES = new Set([
  'story',
  'script',
  'scene',
  'shot',
  'previs',
  'footage',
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
  name: z.string().trim().min(1).max(80),
  category: assetCategorySchema.default('character'),
  coreDescription: z.string().default(''),
  negativeGuards: z.string().optional(),
  /** Other names the script uses for this asset. The only list used to match text. */
  aliases: z.array(z.string().trim().min(1).max(80)).optional(),
  /** The user's own groups. Never used to match text. */
  tags: z.array(z.string().trim().min(1).max(60)).optional(),
  storyId: z.string().min(1).nullable().optional(),
  modelEngine: z
    .enum(['antigravity-cli', 'codex-cli', 'claude-cli', 'ollama', 'external'])
    .default('antigravity-cli'),
  modelName: z.string().optional(),
  defaultVariantId: z.string().min(1),
  variants: z.array(assetVariantSchema).min(1),
  builtPlaceId: placeIdSchema.optional(),
  voiceProfile: assetVoiceProfileSchema.optional(),
  voiceVariants: z.array(assetVoiceVariantSchema).optional(),
  defaultVoiceVariantId: z.string().min(1).optional(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
}).refine((asset) => !asset.builtPlaceId || asset.category === 'environment', {
  message: 'builtPlaceId is only allowed on environment assets',
  path: ['builtPlaceId'],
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
  speakerId?: string;
  line?: string;
  delivery?: string;
  beatNote?: string;
}

export interface AssetScriptSceneLike {
  id: string;
  slugline?: string;
  locationId?: string;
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
  /** The place of a scene whose Script scene was deleted. */
  keptLocationId?: string;
  versionOfId?: string;
  previsShots?: Record<string, unknown>;
  inputAssetSnapshots?: InputAssetSnapshot[];
  inputStyleHash?: string;
  shotList?: ShotPlan[];
  artifacts?: {
    scriptSceneId?: string;
    scenes?: AssetScriptSceneLike[];
    environment?: { weather?: string; practicals?: string[] };
    continuity?: { enteringState?: string; exitingState?: string };
    metadata?: Record<string, any>;
  };
  isStale?: boolean;
  staleReason?: string;
}

export interface AssetProjectLike extends Omit<ChoiceProject, 'nodes'> {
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

export interface BuildProjectAssetInput {
  id?: string;
  name: string;
  category?: AssetCategory;
  coreDescription?: string;
  negativeGuards?: string;
  aliases?: string[];
  tags?: string[];
  storyId?: string | null;
  modelEngine?: ProjectAsset['modelEngine'];
  modelName?: string;
  angle?: AssetAngle;
  generation?: Partial<AssetVariantGeneration>;
  now?: string;
}

export function buildProjectAsset(input: BuildProjectAssetInput): ProjectAsset {
  const category = input.category ?? 'character';
  const framing = defaultAssetFraming(category);
  const now = input.now ?? new Date().toISOString();
  const assetId = input.id ?? `asset_${nanoid(6)}`;
  const defaultVarId = `var_${nanoid(6)}`;

  return projectAssetSchema.parse({
    id: assetId,
    schemaVersion: 1,
    name: input.name,
    category,
    coreDescription: input.coreDescription ?? '',
    ...(input.negativeGuards ? { negativeGuards: input.negativeGuards } : {}),
    ...(input.aliases ? { aliases: input.aliases } : {}),
    ...(input.tags ? { tags: input.tags } : {}),
    ...(input.storyId !== undefined ? { storyId: input.storyId } : {}),
    modelEngine: input.modelEngine ?? 'antigravity-cli',
    ...(input.modelName ? { modelName: input.modelName } : {}),
    defaultVariantId: defaultVarId,
    variants: [
      {
        id: defaultVarId,
        label: 'Default',
        angle: input.angle ?? framing.angle,
        generation: {
          providerId: 'gemini',
          aspectRatio: framing.aspectRatio,
          ...input.generation,
        },
        createdAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  });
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

/** The scene's Script location, which its Shots inherit unless they happen somewhere else. */
export function sceneLocationId(project: AssetProjectLike, scene: AssetNodeLike | undefined): string | undefined {
  return scene && (findScriptSceneForSceneNode(project, scene)?.locationId ?? scene.keptLocationId);
}

/** Where a shot happens: its own place, or its scene's. */
export function shotPlaceId(
  project: AssetProjectLike, scene: AssetNodeLike | undefined, plan: Pick<ShotPlan, 'locationId'>,
): string | undefined {
  return plan.locationId ?? sceneLocationId(project, scene);
}

/**
 * Assets the script puts in a scene. Dialogue is left out: people talk about those who are absent.
 * `source` stands in for a Script scene that is no longer in the project.
 */
export function scriptSceneAssetIds(
  project: AssetProjectLike, scene: AssetNodeLike,
  source: AssetScriptSceneLike | undefined = findScriptSceneForSceneNode(project, scene),
): string[] {
  const elements = source?.elements ?? [];
  const text = [
    ...elements.filter((el) => el.kind === 'action').map((el) => el.description),
    ...(scene.artifacts?.environment?.practicals ?? []),
    scene.artifacts?.continuity?.enteringState,
    scene.artifacts?.continuity?.exitingState,
  ].filter(Boolean).join('\n');
  const named = findAssetMentions(text, Object.values(project.assets ?? {})).map((mention) => mention.assetId);
  return [...new Set([source?.locationId, ...elements.map((el) => el.speakerId), ...named])]
    .filter((id): id is string => !!id && !!project.assets?.[id]);
}

/** Absent subjects mean everyone; a list, also an empty one, means exactly those. The shot's place is always in it. */
export function shotCast(
  project: AssetProjectLike, scene: AssetNodeLike,
  plan: Pick<ShotPlan, 'locationId' | 'subjectAssetIds'>,
  entries: ResolvedAssetEntry[] = resolveNodeAssets(project, scene.id),
): ResolvedAssetEntry[] {
  const here = assetsAtPlace(project, scene.id, entries, plan.locationId);
  if (!plan.subjectAssetIds) return here;
  const place = shotPlaceId(project, scene, plan);
  const byId = new Map(here.map((entry) => [entry.asset.id, entry]));
  return [...plan.subjectAssetIds.filter((id) => id !== place), place]
    .flatMap((id) => (id && byId.get(id)) || []);
}

function linkedShot(project: AssetProjectLike, scene: AssetNodeLike, plan: ShotPlan): AssetNodeLike | undefined {
  const linked = project.nodes[plan.linkedShotId ?? ''];
  return linked?.stage === 'shot' ? linked : Object.values(project.nodes).find((node) => {
    if (node.stage !== 'shot') return false;
    const found = resolvePlan(project, node.id);
    return found?.scene.id === scene.id && found.plan.id === plan.id;
  });
}

/**
 * Who a shot shows, for every prompt, check and list. Lowest first: the Scene, its Previs, the plan's own list and
 * place, then what the linked Shot leaves out or adds. `plan` may hold edits that are not saved yet.
 */
export function planCast(
  project: AssetProjectLike, scene: AssetNodeLike, plan: ShotPlan, previs?: AssetNodeLike,
): ResolvedAssetEntry[] {
  const shot = linkedShot(project, scene, plan);
  const source = previs ?? (shot && shotSource(project, shot)) ?? activePrevis(project, scene.id) ?? scene;
  const cast = shotCast(project, scene, plan, resolveNodeAssets(project, source.id));
  return shot ? withOwnBindings(project, shot, cast) : cast;
}

/** Who is shown and with which picture. An approval stores it, so a later change to either asks again. */
export function castSignature(entries: ResolvedAssetEntry[]): string {
  return entries
    .map(({ asset, variant }) => `${asset.id}:${variant.id}:${variant.media?.contentHash ?? variant.media?.mediaUrl ?? ''}`)
    .sort().join('|');
}

/** People first (the lead leads), then the place, then props: the order pictures and descriptions are sent in. */
export function orderedCast(entries: ResolvedAssetEntry[]): ResolvedAssetEntry[] {
  const rank = ({ asset }: ResolvedAssetEntry) => asset.category === 'character' ? 0 : asset.category === 'environment' ? 1 : 2;
  return [...entries].sort((a, b) => rank(a) - rank(b));
}

/** A shot's subjects after one is added or removed. Adding to "everyone" changes nothing. */
export function toggledSubjects(
  current: string[] | undefined, assetId: string, present: boolean, everyone: string[],
): string[] | undefined {
  if (present) return !current || current.includes(assetId) ? current : [...current, assetId];
  return (current ?? everyone).filter((id) => id !== assetId);
}

/** Assets for a shot at another place: that place's Asset stands in for the scene's own location. */
export function assetsAtPlace(
  project: AssetProjectLike, viaNodeId: string, entries: ResolvedAssetEntry[], locationId: string | undefined,
): ResolvedAssetEntry[] {
  const place = locationId ? project.assets?.[locationId] : undefined;
  if (!place) return entries;
  const node = project.nodes[viaNodeId];
  const own = sceneLocationId(project, node?.stage === 'scene' ? node : node && findOwnershipAncestor(project, node, 'scene'));
  const entry: ResolvedAssetEntry = entries.find(item => item.asset.id === place.id)
    ?? { asset: place, variant: resolveAssetVariant(place), source: 'inherited', viaNodeId };
  const rest = entries.filter(item => item.asset.id !== place.id);
  return rest.some(item => item.asset.id === own)
    ? rest.map(item => item.asset.id === own ? entry : item)
    : [...rest, entry];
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

/** The node a Shot takes its assets from. */
function shotSource(project: AssetProjectLike, shot: AssetNodeLike): AssetNodeLike | undefined {
  return findOwnershipAncestor(project, shot, 'previs')
    ?? findOwnershipAncestor(project, shot, 'scene')
    ?? Object.values(project.nodes).find((entry) => entry.stage === 'scene' && !!shot.sceneId && entry.sceneId === shot.sceneId);
}

function withOwnBindings(project: AssetProjectLike, node: AssetNodeLike, inherited: ResolvedAssetEntry[]): ResolvedAssetEntry[] {
  const excluded = new Set(node.excludedAssetIds ?? []);
  const resolved = new Map<string, ResolvedAssetEntry>();
  for (const entry of inherited) {
    if (!excluded.has(entry.asset.id)) resolved.set(entry.asset.id, { ...entry, source: 'inherited' });
  }
  for (const binding of directBindingsForNode(project, node)) {
    const asset = project.assets?.[binding.assetId];
    if (!asset || excluded.has(asset.id)) continue;
    resolved.set(asset.id, { asset, variant: resolveAssetVariant(asset, binding.variantId), source: 'direct', viaNodeId: node.id });
  }
  return [...resolved.values()];
}

/**
 * Resolves the effective assets and active variant for any production node:
 * - story: direct bindings on Story.
 * - script: parent Story bindings + Script direct bindings.
 * - scene: Story + Script bindings, whoever the script puts in the scene, then Scene bindings (cascades to Shot,
 *   Take, Previs).
 * - previs: inherited scene assets plus local bindings and exclusions.
 * - shot: inherits the production chain through Previs, narrowed by its plan (`shotCast`), plus direct bindings and
 *   exclusions.
 * - footage (AI, imported or code takes): inherits the source Shot, or the parent that generated it, plus direct bindings and exclusions.
 */
export function resolveNodeAssets(project: AssetProjectLike, nodeId: string): ResolvedAssetEntry[] {
  const node = project.nodes[nodeId];
  if (!node) return [];

  if (['shot', 'previs', 'footage'].includes(node.stage)) {
    const from = node.stage === 'previs' ? findOwnershipAncestor(project, node, 'scene')
      : node.stage === 'shot' ? shotSource(project, node)
      : (node.shotId ? project.nodes[node.shotId] : undefined) ?? findOwnershipAncestor(project, node, 'shot')
        // A picture made from a Scene has no Shot.
        ?? project.nodes[node.parentId ?? ''];
    if (!from) return withOwnBindings(project, node, []);
    let inherited = resolveNodeAssets(project, from.id);
    if (node.stage === 'shot') {
      const found = resolvePlan(project, node.id);
      const scene = found?.scene ?? findOwnershipAncestor(project, node, 'scene') ?? (from.stage === 'scene' ? from : undefined);
      const plan = found?.plan ?? scene?.shotList?.find((entry) => entry.linkedShotId === node.id);
      if (scene && plan) inherited = shotCast(project, scene, plan, inherited);
    }
    return withOwnBindings(project, node, inherited);
  }

  const excluded = new Set(node.excludedAssetIds ?? []);
  const resolved = new Map<string, ResolvedAssetEntry>();
  const bind = (from: AssetNodeLike) => {
    for (const binding of directBindingsForNode(project, from)) {
      const asset = project.assets?.[binding.assetId];
      if (!asset || excluded.has(asset.id)) continue;
      resolved.set(asset.id, {
        asset, variant: resolveAssetVariant(asset, binding.variantId),
        source: from === node ? 'direct' : 'inherited', viaNodeId: from.id,
      });
    }
  };
  const story = ['script', 'scene'].includes(node.stage) ? findOwnershipAncestor(project, node, 'story') : undefined;
  const script = node.stage === 'scene' ? findOwnershipAncestor(project, node, 'script') : undefined;
  if (story) bind(story);
  if (script) bind(script);
  if (node.stage === 'scene') {
    // A look fixed on the Story or Script stays: only assets nobody bound yet are added.
    for (const id of scriptSceneAssetIds(project, node)) {
      const asset = project.assets![id];
      if (resolved.has(id) || excluded.has(id)) continue;
      resolved.set(id, { asset, variant: resolveAssetVariant(asset), source: 'inherited', viaNodeId: script?.id ?? node.id });
    }
  }
  bind(node);
  return [...resolved.values()];
}

/** The same, with the assets this node leaves out listed apart. */
export function resolveNodeAssetsWithMuted(
  project: AssetProjectLike, nodeId: string,
): { active: ResolvedAssetEntry[]; muted: ResolvedAssetEntry[] } {
  const active = resolveNodeAssets(project, nodeId);
  const node = project.nodes[nodeId];
  if (!node?.excludedAssetIds?.length) return { active, muted: [] };
  const here = new Set(active.map((entry) => entry.asset.id));
  const open = { ...project, nodes: { ...project.nodes, [nodeId]: { ...node, excludedAssetIds: undefined } } };
  return { active, muted: resolveNodeAssets(open, nodeId).filter((entry) => !here.has(entry.asset.id)) };
}

function findScriptSceneForSceneNode(
  project: AssetProjectLike,
  sceneNode: AssetNodeLike,
): AssetScriptSceneLike | undefined {
  const scriptSceneId = sceneNode.artifacts?.scriptSceneId;
  if (!scriptSceneId) return undefined;
  const parent = sceneNode.parentId ? project.nodes[sceneNode.parentId] : undefined;
  if (parent?.stage === 'script') return parent.artifacts?.scenes?.find((s) => s.id === scriptSceneId);
  for (const candidate of Object.values(project.nodes)) {
    if (candidate.stage === 'script' && Array.isArray(candidate.artifacts?.scenes)) {
      const match = candidate.artifacts.scenes.find((s) => s.id === scriptSceneId);
      if (match) return match;
    }
  }
  return undefined;
}
