import type { ScreenplayScene } from '../domain/screenplay.js';
import type { FilmProject, VersionNode } from './projectService.js';
import { VoicePipelineError } from './voiceAudioPipeline.js';

export function findScriptSceneForNode(
  project: FilmProject,
  sceneNode: VersionNode,
): {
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
    throw new VoicePipelineError(
      'INVALID_INPUT',
      'Link this Scene to a screenplay scene before syncing dialogue.',
      422,
    );
  }
  return { scriptNode, scriptScene };
}
