import { useCallback, useMemo } from 'react';
import { activeSceneNode, sceneNames, type SceneNames } from '../../../../server/src/domain/sceneNames';
import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';
import type { FilmProject, VersionNode } from '../../types';

/** What shared names mean in the scenes of a draft. A scene that was not edited keeps its answer, so only one is read again. */
export function useSceneNames(project: FilmProject, script: VersionNode | undefined): (scene: ScreenplayScene) => SceneNames {
  const known = useMemo(() => ({ project, script, names: new WeakMap<ScreenplayScene, SceneNames>() }), [project, script]);
  return useCallback((scene) => {
    const before = known.names.get(scene);
    if (before) return before;
    const node = known.script && activeSceneNode(known.project, known.script.id, scene.id);
    const names = sceneNames(known.project, node, scene, known.script);
    known.names.set(scene, names);
    return names;
  }, [known]);
}
