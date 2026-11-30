import { nanoid } from 'nanoid';
import { resolveNodeAssets } from '../domain/assets.js';
import type { VoiceLineCue } from '../domain/voiceContracts.js';
import type { ScreenplayScene } from '../domain/screenplay.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { VoicePipelineError } from './voiceAudioPipeline.js';

function matchCharacterAssetId(project: FilmProject, sceneNodeId: string, speaker: string): string | undefined {
  const name = speaker.trim().toLowerCase();
  if (!name) return undefined;
  const characters = resolveNodeAssets(project, sceneNodeId)
    .map(({ asset }) => asset)
    .filter((asset) => asset.category === 'character');
  const exact = characters.filter((asset) => asset.name.trim().toLowerCase() === name);
  if (exact.length === 1) return exact[0].id;
  if (exact.length > 1) return undefined;
  const aliases = characters.filter((asset) => asset.tags?.some((tag) => tag.trim().toLowerCase() === name));
  return aliases.length === 1 ? aliases[0].id : undefined;
}

export function findScriptSceneForNode(project: FilmProject, sceneNode: VersionNode): {
  scriptNode: VersionNode;
  scriptScene: ScreenplayScene;
} {
  const scriptSceneId = sceneNode.artifacts.scriptSceneId;
  let scriptNode = project.nodes[sceneNode.parentId ?? ''];
  while (scriptNode && scriptNode.stage !== 'script') {
    scriptNode = project.nodes[scriptNode.parentId ?? ''];
  }
  const scriptScene = scriptNode?.artifacts.scenes?.find((scene) => scene.id === scriptSceneId);
  if (sceneNode.stage !== 'scene' || !scriptNode || !scriptScene) {
    throw new VoicePipelineError('INVALID_INPUT', 'Link this Scene to a screenplay scene before syncing dialogue.', 422);
  }
  return { scriptNode, scriptScene };
}

export function buildSceneVoiceLines(
  project: FilmProject,
  sceneNode: VersionNode,
  existingLines: VoiceLineCue[] = [],
): { lines: VoiceLineCue[]; scriptNodeId: string; scriptSceneId: string } {
  const { scriptNode, scriptScene } = findScriptSceneForNode(project, sceneNode);
  const existingByElement = new Map(existingLines.map((l) => [l.elementId, l]));
  const lines: VoiceLineCue[] = [];
  let order = 0;

  for (const el of scriptScene.elements) {
    if (el.kind !== 'dialogue' && el.kind !== 'silence') continue;
    const previous = existingByElement.get(el.id);
    if (el.kind === 'dialogue') {
      const characterName = el.speaker;
      const prev = previous?.kind === 'dialogue' ? previous : undefined;
      const castOverride = prev?.characterName === characterName ? prev?.castOverride : undefined;
      lines.push({
        id: prev?.id ?? `vl_${nanoid(8)}`,
        elementId: el.id,
        order: order++,
        kind: 'dialogue',
        characterName,
        characterAssetId: castOverride ? prev?.characterAssetId : matchCharacterAssetId(project, sceneNode.id, characterName),
        castOverride,
        text: el.line,
        parenthetical: el.delivery,
        pauseSec: prev?.pauseSec ?? 0.35,
        settingsOverride: prev?.characterName === characterName ? prev?.settingsOverride : undefined,
        takes: prev?.takes ?? [],
        selectedTakeId: prev?.selectedTakeId,
        latestJobId: prev?.latestJobId,
      });
    } else {
      const prev = previous?.kind === 'silence' ? previous : undefined;
      lines.push({
        id: prev?.id ?? `vl_${nanoid(8)}`,
        elementId: el.id,
        order: order++,
        kind: 'silence',
        pauseSec: prev?.pauseSec ?? 1.5,
        takes: [],
      });
    }
  }

  return { lines, scriptNodeId: scriptNode.id, scriptSceneId: scriptScene.id };
}


export function refreshSceneVoiceLines(project: FilmProject) {
  for (const node of Object.values(project.nodes)) {
    const controller = node.voiceController;
    if (!controller || controller.source.mode !== 'linked-scene') continue;
    const scene = project.nodes[controller.source.sceneNodeId];
    if (!scene) continue;
    try {
      const binding = findScriptSceneForNode(project, scene);
      const sameBinding = controller.source.scriptSceneId === binding.scriptScene.id &&
        controller.source.scriptNodeId === binding.scriptNode.id;
      const next = buildSceneVoiceLines(project, scene, sameBinding ? controller.lines : []);
      controller.source = { ...controller.source, scriptNodeId: next.scriptNodeId, scriptSceneId: next.scriptSceneId };
      controller.lines = next.lines;
    } catch (error) {
      if (!(error instanceof VoicePipelineError)) throw error;
    }
  }
}
