import type {
  SceneSetting,
  ScreenplayScene,
  ScriptBeat,
} from '../../../../server/src/domain/screenplay';
import { resolveAssetByName, type AssetMatchResult } from '../../../../server/src/domain/assetReferences'; import type { ProjectAsset } from '../../types';
import type { SceneRemovalCandidate } from '../canvas/hud/SceneRemovalDialog';

export interface ParsedSlugline {
  setting: SceneSetting;
  locationName: string;
  timeOfDay: string;
}

export interface PendingAssetConfirmation {
  key: string;
  category: 'environment' | 'character';
  name: string;
}

export interface ScriptValidationIssue {
  reason: string;
  sceneIndex?: number;
  elementId?: string;
  field?: 'slugline' | 'speaker' | 'line' | 'delivery' | 'description' | 'beatNote';
  /** The assets a shared name could mean. */
  candidates?: string[];
}

export interface ScriptValidationResult extends Partial<ScriptValidationIssue> {
  valid: boolean;
}

export function assetConfirmationKey(category: 'environment' | 'character', name: string): string {
  return `${category}:${name.trim().toLowerCase()}`;
}

export function parseSluglineParts(slugline: string): ParsedSlugline {
  const trimmed = slugline.trim();
  let setting: SceneSetting = 'INT';
  let rest = trimmed;
  if (/^INT\.?\/EXT\.?\s*/i.test(trimmed)) {
    setting = 'INT/EXT';
    rest = trimmed.replace(/^INT\.?\/EXT\.?\s*/i, '');
  } else if (/^EXT\.?\s*/i.test(trimmed)) {
    setting = 'EXT';
    rest = trimmed.replace(/^EXT\.?\s*/i, '');
  } else if (/^INT\.?\s*/i.test(trimmed)) {
    setting = 'INT';
    rest = trimmed.replace(/^INT\.?\s*/i, '');
  }

  const dashIdx = rest.lastIndexOf(' - ');
  if (dashIdx > 0) {
    return {
      setting,
      locationName: rest.slice(0, dashIdx).trim(),
      timeOfDay: rest.slice(dashIdx + 3).trim(),
    };
  }
  const trailingDash = rest.match(/^(.*?)\s*-\s*$/);
  if (trailingDash) {
    return {
      setting,
      locationName: trailingDash[1].trim(),
      timeOfDay: '',
    };
  }
  return {
    setting,
    locationName: rest.trim(),
    timeOfDay: rest.trim() ? 'DAY' : '',
  };
}

export function isPlaceholderLocationName(name: string): boolean {
  const clean = name.trim();
  if (clean.length < 2) return true;
  if (/^LOCATION(\s+\d+)?$/i.test(clean)) return true;
  if (/^SCENE(\s+\d+)?$/i.test(clean)) return true;
  if (/^(UNTITLED|TBD|PLACEHOLDER)$/i.test(clean)) return true;
  return false;
}

export function isPlaceholderSpeakerName(name: string): boolean {
  const clean = name.trim();
  if (clean.length < 2) return true;
  if (/^CHARACTER(\s+\d+)?$/i.test(clean)) return true;
  if (/^(SPEAKER|NAME|UNKNOWN|TBD|PLACEHOLDER)(\s+\d+)?$/i.test(clean)) return true;
  return false;
}

export function isScriptElementValid(el: ScriptBeat): boolean {
  if (el.kind === 'action') {
    const len = el.description.trim().length;
    return len > 0 && len <= 4000;
  }
  if (el.kind === 'dialogue') {
    const speaker = el.speaker.trim();
    const lineLen = el.line.trim().length;
    const deliveryLen = el.delivery?.trim().length ?? 0;
    return (
      speaker.length > 0 &&
      speaker.length <= 80 &&
      !isPlaceholderSpeakerName(speaker) &&
      lineLen > 0 &&
      lineLen <= 4000 &&
      deliveryLen <= 300
    );
  }
  if (el.kind === 'silence') {
    const len = el.beatNote.trim().length;
    return len > 0 && len <= 1000;
  }
  if (el.kind === 'cue') {
    const len = el.description.trim().length;
    return len > 0 && len <= 1000;
  }
  return false;
}

export function collectScriptDraftIssues(
  scenes: ScreenplayScene[],
  assets?: Record<string, ProjectAsset>,
  storyId?: string,
): ScriptValidationIssue[] {
  const issues: ScriptValidationIssue[] = [];
  const sceneIds = new Set<string>();
  const elementIds = new Set<string>();

  for (let i = 0; i < scenes.length; i += 1) {
    const scene = scenes[i];
    const sceneLabel = `Scene ${i + 1}`;
    if (!scene.id || sceneIds.has(scene.id)) {
      issues.push({ reason: `${sceneLabel} has a missing or duplicate id.`, sceneIndex: i });
    } else {
      sceneIds.add(scene.id);
    }

    const slug = scene.slugline.trim();
    if (!slug || slug.length > 240) {
      issues.push({
        reason: `Enter a scene heading for ${sceneLabel}.`,
        sceneIndex: i,
        field: 'slugline',
      });
    } else {
      const parts = parseSluglineParts(slug);
      if (
        scene.objective.length > 1000 ||
        parts.timeOfDay.length > 40 ||
        parts.locationName.length > 80
      ) {
        issues.push({
          reason: sceneLabel + ' exceeds the location, time or objective length limit.',
          sceneIndex: i,
          field: 'slugline',
        });
      } else if (!parts.locationName || isPlaceholderLocationName(parts.locationName)) {
        issues.push({
          reason: `Replace the placeholder location in ${sceneLabel}.`,
          sceneIndex: i,
          field: 'slugline',
        });
      }
    }

    if (!Array.isArray(scene.elements) || scene.elements.length === 0) {
      issues.push({ reason: `${sceneLabel} needs at least one beat.`, sceneIndex: i });
      continue;
    }

    for (const el of scene.elements) {
      if (!el.id || elementIds.has(el.id)) {
        issues.push({ reason: `${sceneLabel} has a duplicate beat id.`, sceneIndex: i });
        continue;
      }
      elementIds.add(el.id);
      if (!isScriptElementValid(el)) {
        if (el.kind === 'dialogue') {
          const speaker = el.speaker.trim();
          if (!speaker || speaker.length > 80 || isPlaceholderSpeakerName(speaker)) {
            issues.push({
              reason: `Enter a character name in ${sceneLabel}.`,
              sceneIndex: i,
              elementId: el.id,
              field: 'speaker',
            });
          } else if ((el.delivery?.trim().length ?? 0) > 300) {
            issues.push({
              reason: `Shorten the parenthetical in ${sceneLabel}.`,
              sceneIndex: i,
              elementId: el.id,
              field: 'delivery',
            });
          } else {
            issues.push({
              reason: `Enter dialogue text in ${sceneLabel}.`,
              sceneIndex: i,
              elementId: el.id,
              field: 'line',
            });
          }
        } else if (el.kind === 'silence') {
          issues.push({
            reason: `Complete or remove the empty silence beat in ${sceneLabel}.`,
            sceneIndex: i,
            elementId: el.id,
            field: 'beatNote',
          });
        } else if (el.kind === 'cue') {
          issues.push({
            reason: `Complete or remove the empty cue in ${sceneLabel}.`,
            sceneIndex: i,
            elementId: el.id,
            field: 'description',
          });
        } else {
          issues.push({
            reason: `Complete or remove the empty action line in ${sceneLabel}.`,
            sceneIndex: i,
            elementId: el.id,
            field: 'description',
          });
        }
      }
    }
  }

  return assets ? [...issues, ...collectAmbiguousNames(scenes, assets, storyId)] : issues;
}

export function validateScriptDraft(
  scenes: ScreenplayScene[],
  assets?: Record<string, ProjectAsset>,
  storyId?: string,
): ScriptValidationResult {
  const issues = collectScriptDraftIssues(scenes, assets, storyId);
  if (issues.length === 0) return { valid: true };
  return { valid: false, ...issues[0] };
}

/** By name, then by another name it is called; the same rule the server binds with. */
export function matchAsset(
  assets: Record<string, ProjectAsset> | undefined,
  name: string,
  category: 'environment' | 'character',
  storyId?: string,
): AssetMatchResult {
  return resolveAssetByName(
    Object.values(assets ?? {}).filter((asset) => asset.category === category),
    name,
    category === 'character' ? storyId : undefined,
  );
}

export function findAssetByName(
  assets: Record<string, ProjectAsset> | undefined,
  name: string,
  category: 'environment' | 'character',
  storyId?: string,
): ProjectAsset | undefined {
  const match = matchAsset(assets, name, category, storyId);
  return match.status === 'found' ? match.asset : undefined;
}

/** Names several assets answer to. Nothing is created or guessed for these: the user picks one. */
function collectAmbiguousNames(
  scenes: ScreenplayScene[],
  assets: Record<string, ProjectAsset>,
  storyId?: string,
): ScriptValidationIssue[] {
  return scenes.flatMap((scene, sceneIndex) => {
    const issues: ScriptValidationIssue[] = [];
    if (!assets[scene.locationId]) {
      const { locationName } = parseSluglineParts(scene.slugline);
      const match = matchAsset(assets, locationName, 'environment');
      if (match.status === 'ambiguous') {
        issues.push({
          reason: `Several places are called ${locationName.trim()}. Pick one.`,
          sceneIndex,
          field: 'slugline',
          candidates: match.candidates.map((asset) => asset.id),
        });
      }
    }
    for (const el of scene.elements ?? []) {
      if (el.kind !== 'dialogue' || assets[el.speakerId]) continue;
      const match = matchAsset(assets, el.speaker, 'character', storyId);
      if (match.status === 'ambiguous') {
        issues.push({
          reason: `Several people are called ${el.speaker.trim()}. Pick one.`,
          sceneIndex,
          elementId: el.id,
          field: 'speaker',
          candidates: match.candidates.map((asset) => asset.id),
        });
      }
    }
    return issues;
  });
}

export function collectUnresolvedAssets(
  scenes: ScreenplayScene[],
  assets: Record<string, ProjectAsset> | undefined,
): PendingAssetConfirmation[] {
  const pending = new Map<string, PendingAssetConfirmation>();

  for (const scene of scenes) {
    const hasValidLocationId = Boolean(scene.locationId && assets?.[scene.locationId]);
    if (!hasValidLocationId) {
      const { locationName } = parseSluglineParts(scene.slugline);
      if (locationName && !isPlaceholderLocationName(locationName)) {
        const match = matchAsset(assets, locationName, 'environment');
        if (match.status === 'missing') {
          const key = assetConfirmationKey('environment', locationName);
          if (!pending.has(key)) {
            pending.set(key, {
              key,
              category: 'environment',
              name: locationName,
            });
          }
        }
      }
    }

    for (const el of scene.elements ?? []) {
      if (el.kind !== 'dialogue') continue;
      const hasValidSpeakerId = Boolean(el.speakerId && assets?.[el.speakerId]);
      if (hasValidSpeakerId) continue;
      const speaker = el.speaker.trim();
      if (!speaker || isPlaceholderSpeakerName(speaker)) continue;
      const match = matchAsset(assets, speaker, 'character');
      if (match.status === 'missing') {
        const key = assetConfirmationKey('character', speaker);
        if (!pending.has(key)) {
          pending.set(key, {
            key,
            category: 'character',
            name: speaker,
          });
        }
      }
    }
  }

  return [...pending.values()];
}

export function canAutoCreateFirstSceneLocation(params: {
  initialScenes: ScreenplayScene[];
  scenes: ScreenplayScene[];
  unresolvedAssets: PendingAssetConfirmation[];
}): boolean {
  const { initialScenes, scenes, unresolvedAssets } = params;
  if (initialScenes.length !== 0 || scenes.length !== 1) return false;
  if (unresolvedAssets.length !== 1) return false;
  const [only] = unresolvedAssets;
  return (
    /^(INT|EXT|INT\/EXT)\.\s+.+ - \S+/i.test(scenes[0].slugline) &&
    only.category === 'environment' &&
    !isPlaceholderLocationName(only.name)
  );
}

export function restoreRemovedScenes(
  currentScenes: ScreenplayScene[],
  previousScenes: ScreenplayScene[],
  candidates: SceneRemovalCandidate[],
): ScreenplayScene[] {
  const candidateIds = new Set(candidates.map((c) => c.scriptSceneId));
  const currentById = new Map(currentScenes.map((sc) => [sc.id, sc]));
  const result: ScreenplayScene[] = [];
  const emitted = new Set<string>();

  for (const prevScene of previousScenes) {
    const current = currentById.get(prevScene.id);
    if (current) {
      result.push(current);
      emitted.add(current.id);
    } else if (candidateIds.has(prevScene.id)) {
      result.push(prevScene);
      emitted.add(prevScene.id);
    }
  }

  for (const curScene of currentScenes) {
    if (!emitted.has(curScene.id)) {
      result.push(curScene);
      emitted.add(curScene.id);
    }
  }

  return result;
}

export function reconcileConcurrentDraft(
  currentDraft: ScreenplayScene[],
  savedNormalized: ScreenplayScene[],
): ScreenplayScene[] {
  const savedById = new Map(savedNormalized.map((sc) => [sc.id, sc]));
  return currentDraft.map((scene) => {
    const savedScene = savedById.get(scene.id);
    if (!savedScene) return scene;

    const savedParts = parseSluglineParts(savedScene.slugline);
    const curParts = parseSluglineParts(scene.slugline);
    const locationId =
      !scene.locationId &&
      savedScene.locationId &&
      curParts.locationName.toLowerCase() === savedParts.locationName.toLowerCase()
        ? savedScene.locationId
        : scene.locationId;

    const savedElById = new Map(savedScene.elements.map((el) => [el.id, el]));
    const elements = scene.elements.map((el) => {
      if (el.kind !== 'dialogue' || el.speakerId) return el;
      const savedEl = savedElById.get(el.id);
      if (
        savedEl &&
        savedEl.kind === 'dialogue' &&
        savedEl.speakerId &&
        savedEl.speaker.trim().toLowerCase() === el.speaker.trim().toLowerCase()
      ) {
        return { ...el, speakerId: savedEl.speakerId };
      }
      return el;
    });

    return { ...scene, locationId, elements };
  });
}

/** Puts the saved place back in the scenes whose cameras stay, and keeps everything else in the draft. */
export function withSavedPlaces(
  draft: ScreenplayScene[],
  saved: ScreenplayScene[] | undefined,
  left: ReadonlyArray<{ scriptSceneId?: string }>,
): ScreenplayScene[] {
  const stay = new Set(left.map(({ scriptSceneId }) => scriptSceneId));
  return draft.map((scene) => {
    const before = stay.has(scene.id) ? saved?.find(({ id }) => id === scene.id) : undefined;
    if (!before) return scene;
    const { setting, timeOfDay } = parseSluglineParts(scene.slugline);
    const { locationName } = parseSluglineParts(before.slugline);
    return {
      ...scene,
      locationId: before.locationId,
      slugline: `${setting}. ${locationName.toUpperCase()}${timeOfDay ? ` - ${timeOfDay}` : ''}`,
    };
  });
}
