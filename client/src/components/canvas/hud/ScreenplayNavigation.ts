import { createContext, useContext } from 'react';
import type { FilmProject, VersionNode } from '../../../types';

export interface ScreenplayTarget {
  scriptNodeId: string;
  sceneId: string;
  beatId?: string;
  edit?: boolean;
}

export interface InspectorPosition {
  tab?: string;
  soundItemId?: string;
  screenplayExpanded?: boolean;
}

export interface ScreenplayNavigation {
  target?: ScreenplayTarget;
  restore?: InspectorPosition;
  back?: { label: string; go: () => void };
  openEditor: (nodeId: string) => void;
  openScript: (target: ScreenplayTarget, position?: InspectorPosition) => void;
}

export const ScreenplayNavigationContext = createContext<ScreenplayNavigation | null>(null);
export const useScreenplayNavigation = () => useContext(ScreenplayNavigationContext);

export function findSceneScript(project: FilmProject, scene?: VersionNode): VersionNode | undefined {
  let parent = project.nodes[scene?.parentId ?? ''];
  while (parent && parent.stage !== 'script') parent = project.nodes[parent.parentId ?? ''];
  return parent;
}
