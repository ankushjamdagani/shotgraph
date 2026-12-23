interface TakeNode {
  parentId?: string | null;
  stage: string;
  videoTakeArchived?: boolean;
  artifacts?: { mediaUrl?: string | null };
}

/** The rendered takes of a Shot that can go into the film, oldest first. */
export function usableShotTakes<N extends TakeNode>(project: { nodes: Record<string, N> }, shotId: string): N[] {
  return Object.values(project.nodes ?? {}).filter(
    (take) => take.parentId === shotId && take.stage === 'footage' && !take.videoTakeArchived && Boolean(take.artifacts?.mediaUrl),
  );
}
