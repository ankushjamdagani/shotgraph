import {
  buildProjectAsset,
  type AssetNodeLike,
  type AssetProjectLike,
  type ProjectAsset,
} from './assets.js';
import type {
  SceneSetting,
  ScreenplayScene,
  ScriptBeat,
} from './screenplay.js';

export interface ParsedSlugline {
  setting: SceneSetting;
  location: string;
  timeOfDay: string;
}

export interface AssetReferenceUse {
  nodeId: string;
  sceneId: string;
  beatId?: string;
  kind: 'speaker' | 'location';
}

export interface AmbiguousAssetReference {
  kind: 'character' | 'location';
  name: string;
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

type AssetMatchResult =
  | { status: 'found'; asset: ProjectAsset }
  | { status: 'missing' }
  | { status: 'ambiguous' };

function resolveAssetByName(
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
    return { status: 'ambiguous' };
  }

  const aliases = candidates.filter((asset) =>
    asset.tags?.some((tag) => tag.trim().toLowerCase() === clean),
  );
  if (aliases.length === 1) return { status: 'found', asset: aliases[0] };
  if (aliases.length > 1) {
    if (preferStoryId) {
      const preferred = aliases.filter((asset) => asset.storyId === preferStoryId);
      if (preferred.length === 1) return { status: 'found', asset: preferred[0] };
    }
    return { status: 'ambiguous' };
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
  const storyFolder = storyNode ? (storyNode.title || 'Story').trim() || 'Story' : undefined;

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
            folder: 'Locations',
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
        characterAsset = characterCache.get(charKey);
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
              ...(storyFolder ? { folder: storyFolder } : {}),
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

  return { scenes: boundScenes, ambiguous };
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
