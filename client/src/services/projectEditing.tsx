import { createContext, useContext, useSyncExternalStore } from 'react';
import { projectSaveState, type ProjectSaveState } from './projectSaveState';

export const ProjectEditingContext = createContext<ProjectSaveState | undefined>(undefined);
export function useProjectSaveState(projectId: string) {
  const state = projectSaveState(projectId);
  return useSyncExternalStore(state.subscribe, state.getSnapshot);
}
export function useProjectEditor() { return useContext(ProjectEditingContext); }
