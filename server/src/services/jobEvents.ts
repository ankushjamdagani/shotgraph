import { EventEmitter } from 'node:events';

const emitter = new EventEmitter();
emitter.setMaxListeners(0);

/** Notify SSE listeners that a job in `projectId` was created, updated, or finished. */
export function emitJobChange(projectId: string): void {
  if (!projectId) return;
  emitter.emit(`jobs:${projectId}`, { projectId, timestamp: Date.now() });
}

export function onJobChange(
  projectId: string,
  listener: (payload: { projectId: string; timestamp: number }) => void,
): () => void {
  const event = `jobs:${projectId}`;
  emitter.on(event, listener);
  return () => {
    emitter.off(event, listener);
  };
}
