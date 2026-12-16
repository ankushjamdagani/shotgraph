import { scriptVisualAction } from '../domain/scriptText.js';
import { stampTrace } from '../observability/lineage.js';
import type { LineageRef } from '../observability/lineageSnapshot.js';
import { linkMatchingSceneAssets } from '../domain/assets.js';
import { bindScreenplayAssets, formatAmbiguousAssetError } from '../domain/assetReferences.js';
import { mergeAndNormalizePlans, type ShotPlan } from '../domain/storyboard.js';
import { isDeepStrictEqual } from 'node:util';
import { ProjectService, propagateIdeaStaleness, type FilmProject } from './projectService.js';
import { syncScriptScenes } from './scriptSceneSync.js';

// Presentation edits and other nodes do not invalidate a target's generated output.
function attachmentBasis(project: FilmProject, targetId: string) {
  const target = project.nodes[targetId];
  if (!target) return undefined;
  const inputs: Record<string, unknown> = {};
  const visit = (id: string) => {
    if (id in inputs) return;
    const node = project.nodes[id];
    if (!node) { inputs[id] = null; return; }
    const { position, title, colorTag, metadata, ...content } = node;
    inputs[id] = content;
    if (node.parentId) visit(node.parentId);
    for (const edge of Object.values(project.edges ?? {})) {
      if (edge.targetNodeId === id) visit(edge.sourceNodeId);
    }
  };
  visit(targetId);
  return { inputs, styleMarkdown: project.styleMarkdown, styleTokens: project.styleTokens,
    name: project.name, aspectRatio: project.aspectRatio, fps: project.fps, targetDurationSec: project.targetDurationSec };
}

/** Re-read after generation; every retry still uses the normal revision guard. */
export async function attachSkillResult(original: FilmProject, targetId: string, result: any, options: { skillId?: string; lineage?: LineageRef } = {}) {
  const basis = attachmentBasis(original, targetId);
  for (let attempt = 0; attempt < 3; attempt++) {
    const latest = await ProjectService.loadProject(original.projectRoot, { trackOpened: false });
    if (!basis || !isDeepStrictEqual(basis, attachmentBasis(latest, targetId))) {
      return { status: 'conflict' as const, message: 'Generation finished, but its inputs or destination changed. Your edits were preserved. Review the result and regenerate before applying it.' };
    }
    const node = latest.nodes[targetId];
    if (!node) {
      return { status: 'conflict' as const, message: 'Generation finished, but its inputs or destination changed. Your edits were preserved. Review the result and regenerate before applying it.' };
    }
    let attached = false;
    if (result?.idea && node.stage === 'ideation') {
      const prevArtifacts = structuredClone(node.artifacts);
      const prevPrompt = node.prompt;
      if (typeof result.idea.pitch === 'string' && result.idea.pitch.trim()) node.artifacts.pitch = result.idea.pitch.trim();
      if (typeof result.idea.logLine === 'string') node.artifacts.logLine = result.idea.logLine;
      if (typeof result.idea.dramaticQuestion === 'string') node.artifacts.dramaticQuestion = result.idea.dramaticQuestion;
      if (typeof result.idea.payoff === 'string') node.artifacts.payoff = result.idea.payoff;
      propagateIdeaStaleness(latest, node.id, prevArtifacts, prevPrompt, node);
      attached = true;
    }
    if (node.stage === 'story' && (result?.synopsis || result?.payoff || result?.angle || result?.characters)) {
      if (typeof result.synopsis === 'string' && result.synopsis.trim()) node.artifacts.synopsis = result.synopsis;
      if (typeof result.payoff === 'string' && result.payoff.trim()) node.artifacts.payoff = result.payoff.trim();
      if (typeof result.angle === 'string' && result.angle.trim()) node.artifacts.angle = result.angle.trim();
      if (Array.isArray(result.characters)) {
        const filteredChars = result.characters.filter(
          (c: any) => c && typeof c.name === 'string' && c.name.trim(),
        );
        node.artifacts.characters = filteredChars;
      }
      attached = true;
    }
    if (Array.isArray(result?.scenes) && node.stage === 'script') {
      const previousScenes = structuredClone(node.artifacts.scenes);
      const bound = bindScreenplayAssets(latest, node, result.scenes);
      if (bound.ambiguous.length > 0) {
        throw Object.assign(new Error(formatAmbiguousAssetError(bound.ambiguous)), { statusCode: 409 });
      }
      node.artifacts.scenes = bound.scenes;
      syncScriptScenes(latest, node.id, { previousScenes });
      attached = true;
    }
    if (node.stage === 'scene' && Array.isArray(result?.panels)) {
      node.shotList = mergeAndNormalizePlans(
        node.shotList ?? [],
        result.panels as ShotPlan[],
      );
      node.sketchSelections = Object.fromEntries(node.shotList.flatMap(p => p.frame ? [[p.id, p.frame.id]] : []));
      attached = true;
    }
    if (
      node.stage === 'scene' &&
      (result?.environment ||
        result?.blocking ||
        result?.continuity ||
        result?.plannedDurationSec ||
        Array.isArray(result?.suggestedAssets))
    ) {
      if (result.environment) node.artifacts.environment = result.environment;
      if (result.blocking) node.artifacts.blocking = result.blocking;
      if (result.continuity) node.artifacts.continuity = result.continuity;
      if (typeof result.plannedDurationSec === 'number' && result.plannedDurationSec > 0) {
        node.plannedDurationSec = result.plannedDurationSec;
        // The scene record owns the duration; saving re-derives the node copy from it.
        const scene = latest.scenes.find(item => item.id === node.sceneId);
        if (scene) scene.targetDurationSec = result.plannedDurationSec;
      }
      if (Array.isArray(result.suggestedAssets)) {
        const existingNames = new Set(
          Object.values(latest.assets ?? {}).map((a) => a.name.trim().toLowerCase()),
        );
        node.artifacts.suggestedAssets = result.suggestedAssets.filter(
          (item: any) =>
            item &&
            typeof item.name === 'string' &&
            item.name.trim() &&
            !existingNames.has(item.name.trim().toLowerCase()),
        );
      }
      linkMatchingSceneAssets(latest, node.id);
      attached = true;
    }
    if (result?.fullSpokenScript) {
      if (node.stage === 'script') {
        node.prompt = result.fullSpokenScript;
        node.artifacts.textContent = scriptVisualAction(result.beats);
      } else node.artifacts.textContent = result.fullSpokenScript;
      attached = true;
    }
    if (node.stage === 'treatment' && result?.direction) {
      node.treatment = { ...node.treatment, ...result.direction };
      attached = true;
    }
    if (result?.styleMarkdown) {
      latest.styleMarkdown = result.styleMarkdown;
      if (result.palette) {
        const existingTokens = latest.styleTokens || {};
        latest.styleTokens = {
          ...existingTokens,
          ...result,
          palette: { ...(existingTokens.palette || {}), ...(result.palette || {}) },
          imageTreatment: {
            ...(result.imageTreatment || {}),
            ...(existingTokens.imageTreatment || {}),
          },
        };
      }
      attached = true;
    }
    if (!attached) {
      return {
        status: 'unsupported' as const,
        message: `Skill output cannot be attached automatically to ${node.stage} node.`,
      };
    }
    node.metadata.status = 'ready';
    stampTrace(node, undefined, { skillId: options.skillId, action: options.skillId ? `skill.${options.skillId}` : 'skill.attach', lineage: options.lineage });
    try {
      await ProjectService.saveProject(latest);
      return { status: 'attached' as const, project: latest };
    } catch (error: any) {
      if (error.statusCode !== 409) throw error;
    }
  }
  return { status: 'conflict' as const, message: 'Generation finished while the project was being edited. Your result is available for review; wait for saves to finish and regenerate before applying it.' };
}
