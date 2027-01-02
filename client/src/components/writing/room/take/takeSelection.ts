export interface TakeSelection {
  isNew?: boolean;
  id?: string;
}

/** Which take is shown, or undefined when "New take" is selected or there are no takes. */
export function selectedTake<T extends { id: string }>(
  selection: TakeSelection | undefined,
  visibleTakes: readonly T[],
  fallback?: T,
): T | undefined {
  if (selection?.isNew || visibleTakes.length === 0) return undefined;
  if (selection?.id) return visibleTakes.find((take) => take.id === selection.id) ?? fallback;
  return fallback;
}

/**
 * When the first take of a group arrives, show it only if the user is still looking at where it was asked from
 * (New take, or the take it was asked from). Never pull them away from another take.
 */
export function takeArriveSelection(
  current: TakeSelection | undefined,
  askedFrom: { isNew: boolean; afterId?: string },
  arrivedId: string,
  isFirstOfGroup: boolean,
): TakeSelection | undefined {
  if (!isFirstOfGroup) return current;
  if (askedFrom.isNew && current?.isNew) return { id: arrivedId };
  if (!askedFrom.isNew && askedFrom.afterId && current?.id === askedFrom.afterId) return { id: arrivedId };
  return current;
}

/** Leaving Take for Frame drops "New take" so returning shows the take. */
export function leaveTakeSelection(current: TakeSelection | undefined): TakeSelection | undefined {
  return current?.isNew ? undefined : current;
}
