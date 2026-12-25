import { useRef } from 'react';

/** The newest version of each project that an undo or redo brought. */
const undone = new Map<string, number>();

/** Runs one undo or redo request. What it brings is known as undone before anything on the page shows it. */
export async function whileUndoing<T>(projectId: string, work: () => Promise<T>): Promise<T> {
  const saved = (event: Event) => {
    const project = (event as CustomEvent<{ id: string; revision?: number }>).detail;
    if (project?.id === projectId) undone.set(projectId, project.revision ?? 0);
  };
  window.addEventListener('studio:project-saved', saved);
  try {
    return await work();
  } finally {
    window.removeEventListener('studio:project-saved', saved);
  }
}

export const isUndone = (projectId: string, revision: number | undefined) => undone.get(projectId) === (revision ?? 0);

/**
 * A key that changes when an undo or redo brought another `saved` value. An editor that fills its form once takes it as
 * its key: otherwise the old form looks like an unsaved edit and is saved over what came back.
 */
export function useUndoneKey(project: { id: string; revision?: number }, saved: unknown): number {
  const value = JSON.stringify(saved);
  const last = useRef({ value, key: 0 });
  if (last.current.value !== value) {
    last.current = { value, key: last.current.key + (isUndone(project.id, project.revision) ? 1 : 0) };
  }
  return last.current.key;
}
