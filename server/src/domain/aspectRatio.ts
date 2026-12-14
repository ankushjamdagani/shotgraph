export const ASPECT_RATIOS = ['9:16', '16:9', '1:1', '2.39:1', '4:3'] as const;
export type AspectRatio = typeof ASPECT_RATIOS[number];

export function canonicalAspectRatio(value: unknown): AspectRatio | undefined {
  if (typeof value !== 'string') return undefined;
  const match = value.trim().match(/^(9:16|16:9|1:1|2\.39:1|4:3)(?:\s+.*)?$/);
  return match?.[1] as AspectRatio | undefined;
}

export function storyboardAspectRatio(boardRatio: unknown, projectRatio: unknown): AspectRatio {
  return canonicalAspectRatio(boardRatio) ?? canonicalAspectRatio(projectRatio) ?? '16:9';
}

export function effectiveShotAspectRatio(override: unknown, projectRatio: unknown): AspectRatio {
  return canonicalAspectRatio(override) ?? canonicalAspectRatio(projectRatio) ?? '9:16';
}
