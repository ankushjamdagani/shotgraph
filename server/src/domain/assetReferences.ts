import {
  buildProjectAsset,
  type AssetNodeLike,
  type AssetProjectLike,
  type ProjectAsset,
} from './assets.js';
import {
  ensureUniqueScreenplayElementIds,
  type SceneSetting,
  type ScreenplayScene,
  type ScriptBeat,
} from './screenplay.js';
import { removeCamera, shotLocation } from './shotCameras.js';

export interface ParsedSlugline {
  setting: SceneSetting;
  location: string;
  timeOfDay: string;
}

export interface AssetReferenceUse {
  nodeId: string;
  sceneId: string;
  beatId?: string;
  planId?: string;
  /** `shot`: a shot happens there. `subject`: a shot shows it. `reference`: a shot copies its picture. `camera`: a shot keeps a camera made there. */
  kind: 'speaker' | 'location' | 'shot' | 'subject' | 'reference' | 'camera';
}

/** Shots can go on without someone they show; a line needs its speaker and a scene its place. */
export function blocksDeletion(use: AssetReferenceUse): boolean {
  return !['subject', 'reference', 'camera'].includes(use.kind);
}

/** Lines, scenes and shots, each counted once. */
export function countAssetUses(uses: readonly AssetReferenceUse[]): number {
  return new Set(uses.map((use) => `${use.nodeId}/${use.sceneId}/${use.beatId ?? use.planId ?? ''}`)).size;
}

/** Leaves the asset out of every shot that shows it or copies its picture, and takes away the cameras made there. */
export function removeFromShots(project: AssetProjectLike, assetId: string): void {
  for (const node of Object.values(project.nodes)) {
    for (const plan of node.shotList ?? []) {
      if (plan.subjectAssetIds) plan.subjectAssetIds = plan.subjectAssetIds.filter((id) => id !== assetId);
      if (plan.referenceAssetId === assetId) {
        delete plan.reference;
        delete plan.referenceAssetId;
        delete plan.referenceVariantId;
      }
    }
    for (const [planId, shot] of Object.entries(node.previsShots ?? {})) {
      for (const { id, locationId } of [...shot.cameras]) {
        if (locationId === assetId) removeCamera(shot, id, shotLocation(project, node, planId));
      }
    }
  }
}

export interface AmbiguousAssetReference {
  kind: 'character' | 'location';
  name: string;
}

export interface StoryCastMatch {
  proposalName: string;
  candidates: Array<{ assetId: string; name: string }>;
}

export interface StoryCastChoice {
  proposalName: string;
  assetId: string;
}

export interface BindScreenplayAssetsResult {
  scenes: ScreenplayScene[];
  ambiguous: AmbiguousAssetReference[];
}

function asAssetList(
  assets: Record<string, ProjectAsset> | readonly ProjectAsset[] | undefined,
): ProjectAsset[] {
  if (!assets) return [];
  return Array.isArray(assets) ? [...assets] : Object.values(assets);
}

export type AssetMatchResult =
  | { status: 'found'; asset: ProjectAsset }
  | { status: 'missing' }
  | { status: 'ambiguous'; candidates: ProjectAsset[] };

export function resolveAssetByName(
  candidates: ProjectAsset[],
  name: string,
  preferStoryId?: string,
): AssetMatchResult {
  const clean = name.trim().toLowerCase();
  if (!clean) return { status: 'missing' };

  const exact = candidates.filter((asset) => asset.name.trim().toLowerCase() === clean);
  if (exact.length === 1) return { status: 'found', asset: exact[0] };
  if (exact.length > 1) {
    if (preferStoryId) {
      const preferred = exact.filter((asset) => asset.storyId === preferStoryId);
      if (preferred.length === 1) return { status: 'found', asset: preferred[0] };
    }
    return { status: 'ambiguous', candidates: exact };
  }

  const aliases = candidates.filter((asset) =>
    asset.aliases?.some((alias) => alias.trim().toLowerCase() === clean),
  );
  if (aliases.length === 1) return { status: 'found', asset: aliases[0] };
  if (aliases.length > 1) {
    if (preferStoryId) {
      const preferred = aliases.filter((asset) => asset.storyId === preferStoryId);
      if (preferred.length === 1) return { status: 'found', asset: preferred[0] };
    }
    return { status: 'ambiguous', candidates: aliases };
  }
  return { status: 'missing' };
}

function matchAssetByName(
  candidates: ProjectAsset[],
  name: string,
  preferStoryId?: string,
): ProjectAsset | undefined {
  const result = resolveAssetByName(candidates, name, preferStoryId);
  return result.status === 'found' ? result.asset : undefined;
}

export function parseSlugline(text: string): ParsedSlugline {
  const trimmed = text.trim();
  const prefixMatch = /^(INT\/EXT|I\/E|INT|EXT)(?:\.|\s+|$)/i.exec(trimmed);

  let setting: SceneSetting = 'INT';
  let remainder = trimmed;
  if (prefixMatch) {
    const rawPrefix = prefixMatch[1].toUpperCase();
    setting = rawPrefix === 'I/E' || rawPrefix === 'INT/EXT'
      ? 'INT/EXT'
      : rawPrefix === 'EXT'
        ? 'EXT'
        : 'INT';
    remainder = trimmed.slice(prefixMatch[0].length).trim();
  }

  const splitIdx = remainder.lastIndexOf(' - ');
  if (splitIdx >= 0) {
    return {
      setting,
      location: remainder.slice(0, splitIdx).trim(),
      timeOfDay: remainder.slice(splitIdx + 3).trim(),
    };
  }

  return {
    setting,
    location: remainder,
    timeOfDay: '',
  };
}

export function formatSlugline(
  scene: Pick<ScreenplayScene, 'setting' | 'locationId' | 'timeOfDay'>,
  assets?: Record<string, ProjectAsset>,
): string {
  const locationName = (assets?.[scene.locationId]?.name ?? '').trim() || 'LOCATION';
  const time = scene.timeOfDay?.trim();
  return `${scene.setting}. ${locationName.toUpperCase()}${time ? ` - ${time.toUpperCase()}` : ''}`;
}

export function findCharacterByName(
  assets: Record<string, ProjectAsset> | readonly ProjectAsset[] | undefined,
  name: string,
  preferStoryId?: string,
): ProjectAsset | undefined {
  const characters = asAssetList(assets).filter((asset) => asset.category === 'character');
  return matchAssetByName(characters, name, preferStoryId);
}

export function findLocationByName(
  assets: Record<string, ProjectAsset> | readonly ProjectAsset[] | undefined,
  name: string,
): ProjectAsset | undefined {
  const environments = asAssetList(assets).filter((asset) => asset.category === 'environment');
  return matchAssetByName(environments, name);
}

function findStoryAncestor(
  project: AssetProjectLike,
  node: AssetNodeLike | undefined,
): AssetNodeLike | undefined {
  let cursor = node;
  const visited = new Set<string>();
  while (cursor) {
    if (cursor.stage === 'story') return cursor;
    if (!cursor.parentId || visited.has(cursor.id)) break;
    visited.add(cursor.id);
    cursor = project.nodes[cursor.parentId];
  }
  return undefined;
}

export function bindScreenplayAssets(
  project: AssetProjectLike,
  scriptNode: AssetNodeLike | undefined,
  scenes: ReadonlyArray<{
    id: string;
    setting?: SceneSetting;
    locationId?: string;
    timeOfDay?: string;
    slugline?: string;
    objective?: string;
    elements: ReadonlyArray<Record<string, any>>;
  }>,
): BindScreenplayAssetsResult {
  project.assets = project.assets ?? {};
  const storyNode = findStoryAncestor(project, scriptNode);
  const storyId = storyNode?.id;
  const storyCastByName = new Map<string, ProjectAsset>();
  for (const proposal of ((storyNode as any)?.artifacts?.characters ?? []) as Array<{ name?: string; assetId?: string }>) {
    if (!proposal?.assetId || !proposal?.name) continue;
    const asset = project.assets[proposal.assetId];
    if (asset?.category === 'character') {
      storyCastByName.set(proposal.name.trim().toLowerCase(), asset);
      storyCastByName.set(asset.name.trim().toLowerCase(), asset);
    }
  }

  const locationCache = new Map<string, ProjectAsset>();
  const characterCache = new Map<string, ProjectAsset>();
  const ambiguous: AmbiguousAssetReference[] = [];
  const ambiguousKeys = new Set<string>();
  const recordAmbiguous = (kind: 'character' | 'location', name: string) => {
    const key = `${kind}:${name.trim().toLowerCase()}`;
    if (ambiguousKeys.has(key)) return;
    ambiguousKeys.add(key);
    ambiguous.push({ kind, name: name.trim() });
  };

  const boundScenes = scenes.map((scene) => {
    const parsed = parseSlugline(scene.slugline ?? '');
    const setting: SceneSetting = scene.setting ?? parsed.setting;
    const timeOfDay = (scene.timeOfDay ?? parsed.timeOfDay).trim();

    let locationAsset =
      scene.locationId && project.assets![scene.locationId]?.category === 'environment'
        ? project.assets![scene.locationId]
        : undefined;

    if (!locationAsset) {
      const locationName = parsed.location.trim() || 'Location';
      const locKey = locationName.toLowerCase();
      locationAsset = locationCache.get(locKey);
      if (!locationAsset) {
        const environments = asAssetList(project.assets).filter((a) => a.category === 'environment');
        const match = resolveAssetByName(environments, locationName);
        if (match.status === 'found') {
          locationAsset = match.asset;
          locationCache.set(locKey, locationAsset);
        } else if (match.status === 'ambiguous') {
          recordAmbiguous('location', locationName);
        } else {
          locationAsset = buildProjectAsset({
            name: locationName,
            category: 'environment',
          });
          project.assets![locationAsset.id] = locationAsset;
          locationCache.set(locKey, locationAsset);
        }
      }
    }

    const elements: ScriptBeat[] = (scene.elements ?? []).map((beat) => {
      if (beat.kind !== 'dialogue') return beat as ScriptBeat;

      let characterAsset =
        typeof beat.speakerId === 'string' &&
        project.assets![beat.speakerId]?.category === 'character'
          ? project.assets![beat.speakerId]
          : undefined;

      if (!characterAsset) {
        const speakerName = (typeof beat.speaker === 'string' ? beat.speaker.trim() : '') || 'Character';
        const charKey = speakerName.toLowerCase();
        characterAsset = storyCastByName.get(charKey) ?? characterCache.get(charKey);
        if (!characterAsset) {
          const characters = asAssetList(project.assets).filter((a) => a.category === 'character');
          const match = resolveAssetByName(characters, speakerName, storyId);
          if (match.status === 'found') {
            characterAsset = match.asset;
            characterCache.set(charKey, characterAsset);
          } else if (match.status === 'ambiguous') {
            recordAmbiguous('character', speakerName);
          } else {
            characterAsset = buildProjectAsset({
              name: speakerName,
              category: 'character',
              ...(storyId ? { storyId } : {}),
            });
            project.assets![characterAsset.id] = characterAsset;
            characterCache.set(charKey, characterAsset);
          }
        }
      }

      return {
        ...beat,
        speakerId: characterAsset?.id ?? '',
        speaker: characterAsset?.name ?? (typeof beat.speaker === 'string' ? beat.speaker.trim() : ''),
      } as ScriptBeat;
    });

    const boundScene: ScreenplayScene = {
      id: scene.id,
      setting,
      locationId: locationAsset?.id ?? '',
      timeOfDay,
      slugline: locationAsset
        ? formatSlugline({ setting, locationId: locationAsset.id, timeOfDay }, project.assets)
        : (scene.slugline ?? '').trim(),
      objective: (scene.objective ?? '').trim(),
      elements,
    };
    return boundScene;
  });

  return { scenes: ensureUniqueScreenplayElementIds(boundScenes), ambiguous };
}

export function formatAmbiguousAssetError(ambiguous: readonly AmbiguousAssetReference[]): string {
  const first = ambiguous[0];
  const label = first.kind === 'character' ? 'characters' : 'locations';
  return `Several ${label} are named ${first.name}. Rename one, then retry.`;
}

export function deriveAssetReferenceText(project: AssetProjectLike): void {
  const assets = project.assets ?? {};
  for (const node of Object.values(project.nodes)) {
    if (node.stage !== 'script' || !Array.isArray(node.artifacts?.scenes)) continue;
    for (const scene of node.artifacts.scenes as ScreenplayScene[]) {
      if (scene.locationId && assets[scene.locationId]) {
        scene.slugline = formatSlugline(scene, assets);
      }
      for (const beat of scene.elements ?? []) {
        if (beat.kind === 'dialogue' && beat.speakerId && assets[beat.speakerId]) {
          beat.speaker = assets[beat.speakerId].name;
        }
      }
    }
  }
}

export function assetReferenceUses(
  project: AssetProjectLike,
  assetId: string,
): AssetReferenceUse[] {
  const uses: AssetReferenceUse[] = [];
  for (const node of Object.values(project.nodes)) {
    for (const plan of node.shotList ?? []) {
      if (plan.locationId === assetId) uses.push({ nodeId: node.id, sceneId: node.id, planId: plan.id, kind: 'shot' });
      if (plan.subjectAssetIds?.includes(assetId)) uses.push({ nodeId: node.id, sceneId: node.id, planId: plan.id, kind: 'subject' });
      if (plan.referenceAssetId === assetId) uses.push({ nodeId: node.id, sceneId: node.id, planId: plan.id, kind: 'reference' });
    }
    for (const [planId, shot] of Object.entries(node.previsShots ?? {})) {
      const sceneId = node.parentId ?? node.id;
      if (shot.cameras.some(({ locationId }) => locationId === assetId)) uses.push({ nodeId: sceneId, sceneId, planId, kind: 'camera' });
    }
    if (node.stage !== 'script' || !Array.isArray(node.artifacts?.scenes)) continue;
    for (const scene of node.artifacts.scenes as ScreenplayScene[]) {
      if (scene.locationId === assetId) {
        uses.push({ nodeId: node.id, sceneId: scene.id, kind: 'location' });
      }
      for (const beat of scene.elements ?? []) {
        if (beat.kind === 'dialogue' && beat.speakerId === assetId) {
          uses.push({ nodeId: node.id, sceneId: scene.id, beatId: beat.id, kind: 'speaker' });
        }
      }
    }
  }
  return uses;
}

function formatProposalDescription(role?: string, description?: string): string {
  const cleanRole = role?.trim() ?? '';
  const cleanDesc = description?.trim() ?? '';
  if (cleanRole && cleanDesc) return `${cleanRole}: ${cleanDesc}`;
  return cleanRole || cleanDesc;
}

export function resolveStoryCastProposals(
  project: AssetProjectLike,
  storyNode: (AssetNodeLike & { artifacts?: { characters?: Array<{ name: string; role?: string; description?: string; assetId?: string }> } }) | undefined,
): { castMatches: StoryCastMatch[]; createdCount: number } {
  if (!storyNode || storyNode.stage !== 'story') {
    return { castMatches: [], createdCount: 0 };
  }
  const proposals = storyNode.artifacts?.characters;
  if (!Array.isArray(proposals) || proposals.length === 0) {
    return { castMatches: [], createdCount: 0 };
  }

  project.assets = project.assets ?? {};
  const characterAssets = asAssetList(project.assets).filter((a) => a.category === 'character');
  const castMatches: StoryCastMatch[] = [];
  const seenProposals = new Set<string>();
  let createdCount = 0;

  for (const proposal of proposals) {
    if (!proposal || typeof proposal.name !== 'string') continue;
    const cleanName = proposal.name.trim();
    if (!cleanName) continue;
    if (proposal.assetId && project.assets[proposal.assetId]?.category === 'character') {
      continue;
    }

    const key = cleanName.toLowerCase();
    const candidates = characterAssets.filter((a) => a.name.trim().toLowerCase() === key);
    if (candidates.length >= 1) {
      if (!seenProposals.has(key)) {
        seenProposals.add(key);
        castMatches.push({
          proposalName: cleanName,
          candidates: candidates.map((a) => ({ assetId: a.id, name: a.name })),
        });
      }
      continue;
    }

    const created = buildProjectAsset({
      name: cleanName,
      category: 'character',
      coreDescription: formatProposalDescription(proposal.role, proposal.description),
      storyId: storyNode.id,
    });
    project.assets[created.id] = created;
    characterAssets.push(created);
    proposal.assetId = created.id;
    createdCount += 1;
  }

  return { castMatches, createdCount };
}

export function applyStoryCastChoices(
  project: AssetProjectLike,
  storyNode: AssetNodeLike & { artifacts?: { characters?: Array<{ name: string; role?: string; description?: string; assetId?: string }> } },
  choices: readonly StoryCastChoice[],
): { createdCount: number; linkedCount: number } {
  project.assets = project.assets ?? {};
  const proposals = Array.isArray(storyNode.artifacts?.characters) ? storyNode.artifacts!.characters : [];
  const characterAssets = asAssetList(project.assets).filter((a) => a.category === 'character');

  // Collect unresolved proposals grouped by normalized name
  const unresolvedByKey = new Map<string, Array<{ name: string; role?: string; description?: string; assetId?: string }>>();
  for (const p of proposals) {
    if (!p || typeof p.name !== 'string') continue;
    const cleanName = p.name.trim();
    if (!cleanName) continue;
    if (p.assetId && project.assets[p.assetId]?.category === 'character') continue;
    const key = cleanName.toLowerCase();
    const list = unresolvedByKey.get(key) ?? [];
    list.push(p);
    unresolvedByKey.set(key, list);
  }

  const seenChoiceKeys = new Set<string>();
  type CastProposalList = Array<{ name: string; role?: string; description?: string; assetId?: string }>;
  const resolvedActions: Array<
    | { kind: 'new'; cleanName: string; matching: CastProposalList }
    | { kind: 'link'; candidate: ProjectAsset; matching: CastProposalList }
  > = [];

  for (const choice of choices) {
    const cleanName = choice.proposalName.trim();
    if (!cleanName) {
      throw Object.assign(new Error('Cast choice proposalName cannot be empty.'), { statusCode: 400 });
    }
    const key = cleanName.toLowerCase();
    if (seenChoiceKeys.has(key)) {
      throw Object.assign(new Error(`Duplicate cast choice for "${cleanName}".`), { statusCode: 400 });
    }
    seenChoiceKeys.add(key);

    const matching = unresolvedByKey.get(key);
    if (!matching || matching.length === 0) {
      throw Object.assign(new Error(`No unresolved cast proposal named "${cleanName}".`), { statusCode: 400 });
    }

    const candidates = characterAssets.filter((a) => a.name.trim().toLowerCase() === key);
    if (choice.assetId === 'new') {
      resolvedActions.push({ kind: 'new', cleanName, matching });
    } else {
      const candidate = candidates.find((a) => a.id === choice.assetId);
      if (!candidate) {
        throw Object.assign(
          new Error(`Asset "${choice.assetId}" is not a valid candidate for "${cleanName}".`),
          { statusCode: 400 },
        );
      }
      resolvedActions.push({ kind: 'link', candidate, matching });
    }
  }

  for (const [key, list] of unresolvedByKey.entries()) {
    const hasCandidates = characterAssets.some((a) => a.name.trim().toLowerCase() === key);
    if (hasCandidates && !seenChoiceKeys.has(key)) {
      throw Object.assign(
        new Error(`Missing cast resolution choice for "${list[0].name.trim()}".`),
        { statusCode: 400 },
      );
    }
  }

  let createdCount = 0;
  let linkedCount = 0;
  for (const action of resolvedActions) {
    if (action.kind === 'new') {
      const sample = action.matching[0];
      const created = buildProjectAsset({
        name: action.cleanName,
        category: 'character',
        coreDescription: formatProposalDescription(sample?.role, sample?.description),
        storyId: storyNode.id,
      });
      project.assets[created.id] = created;
      for (const proposal of action.matching) {
        proposal.assetId = created.id;
      }
      createdCount += 1;
    } else {
      for (const proposal of action.matching) {
        proposal.assetId = action.candidate.id;
        proposal.name = action.candidate.name;
      }
      linkedCount += 1;
    }
  }

  return { createdCount, linkedCount };
}
