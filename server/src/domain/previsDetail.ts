export const PREVIS_DETAIL_LEVELS = ['blocking', 'staging', 'look'] as const;

export type PrevisDetailLevel = typeof PREVIS_DETAIL_LEVELS[number];

export const DEFAULT_PREVIS_DETAIL: PrevisDetailLevel = 'blocking';
