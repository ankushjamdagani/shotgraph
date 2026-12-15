import type { RatedOutput, RatingValue } from './outputRatings';

/** Mirrors `server/src/services/generationLedger.ts` and `generationGallery.ts`. */
export type GenerationKind =
  | 'frame' | 'shotVideo' | 'motionRender' | 'motionSource' | 'export' | 'voiceTake' | 'voiceCache' | 'voiceSample'
  | 'soundTake' | 'foley' | 'overlay' | 'image';

export const GENERATION_KIND_LABELS: Record<GenerationKind, string> = {
  frame: 'Keyframes',
  shotVideo: 'Shot videos',
  motionRender: 'Motion renders',
  motionSource: 'Motion sources',
  export: 'Exports',
  voiceTake: 'Voice takes',
  voiceCache: 'Voice cache',
  voiceSample: 'Voice samples',
  soundTake: 'Sound takes',
  foley: 'Foley',
  overlay: 'Overlays',
  image: 'Images',
};

/** Singular label for one generated file, e.g. in a list of recent results. */
export const GENERATION_KIND_ITEM_LABELS: Record<GenerationKind, string> = {
  frame: 'Keyframe',
  shotVideo: 'Shot video',
  motionRender: 'Motion render',
  motionSource: 'Motion source',
  export: 'Export',
  voiceTake: 'Voice take',
  voiceCache: 'Voice cache',
  voiceSample: 'Voice sample',
  soundTake: 'Sound take',
  foley: 'Foley',
  overlay: 'Overlay',
  image: 'Image',
};

interface GenerationMediaRef {
  field: string;
  nodeId?: string;
  assetId?: string;
  timelineId?: string;
  soft: boolean;
}

export interface GenerationOwner {
  nodeId?: string;
  assetId?: string;
  kind?: 'node' | 'asset';
  title: string;
  stage: string;
  sceneId?: string;
  sceneName?: string;
  sceneOrder?: number;
}

export interface GenerationRow {
  id: string;
  path?: string;
  kind: GenerationKind;
  status?: 'complete' | 'failed';
  attemptId?: string;
  error?: string;
  target?: string;
  recorded: boolean;
  exists: boolean;
  bytes: number;
  mime?: string;
  createdAt: string;
  traceId?: string;
  provider?: string;
  ref?: { planId?: string; frameId?: string; takeId?: string; lineId?: string; assetId?: string; variantId?: string };
  owner?: GenerationOwner;
  inUse: GenerationMediaRef[];
  current: boolean;
  canUse: boolean;
  rating?: { output: RatedOutput; value?: RatingValue };
}

export const isMediaRow = (row: Pick<GenerationRow, 'path' | 'status'>): row is Pick<GenerationRow, 'path' | 'status'> & { path: string } =>
  Boolean(row.path) && row.status !== 'failed';

export interface ProjectStorage {
  total: number;
  generated: { total: number; byKind: Partial<Record<GenerationKind, number>> };
  imported: number;
  caches: number;
  traces: number;
  history: number;
  other: number;
  computedAt: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** exponent;
  return `${exponent === 0 ? value : value.toFixed(value >= 10 ? 0 : 1)} ${units[exponent]}`;
}

export type MediaPreviewKind = 'none' | 'image' | 'video' | 'audio' | 'folder' | 'file';
export function previewKind(row: Pick<GenerationRow, 'mime' | 'path' | 'kind' | 'status'>): MediaPreviewKind {
  if (!row.path || row.status === 'failed') return 'none';
  const mime = row.mime ?? '';
  if (mime === 'inode/directory' || row.kind === 'motionSource') return 'folder';
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(row.path)) return 'image';
  if (mime.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(row.path)) return 'video';
  if (mime.startsWith('audio/') || /\.(wav|mp3|m4a|ogg|flac)$/i.test(row.path)) return 'audio';
  return 'file';
}

export type GalleryGrouping = 'scene' | 'kind' | 'date';
type GalleryUsage = 'all' | 'inUse' | 'unused';
type GalleryRating = 'all' | 'up' | 'down' | 'unrated';
export type GallerySort = 'date' | 'size';

export interface GalleryFilters {
  usage: GalleryUsage;
  rating: GalleryRating;
  kind: GenerationKind | 'all';
  /** Only rows older than this many days (0 = any age). */
  olderThanDays: number;
  nodeId?: string;
}

export const DEFAULT_GALLERY_FILTERS: GalleryFilters = { usage: 'all', rating: 'all', kind: 'all', olderThanDays: 0 };

/** In use: something in the project points at the file, so it cannot be deleted. */
export const isInUse = (row: GenerationRow) => row.inUse.length > 0;

export function filterGenerations(rows: GenerationRow[], filters: GalleryFilters, now = Date.now()): GenerationRow[] {
  const cutoff = filters.olderThanDays > 0 ? now - filters.olderThanDays * 86_400_000 : undefined;
  return rows.filter((row) => {
    if (filters.nodeId && row.owner?.nodeId !== filters.nodeId) return false;
    if (filters.usage === 'inUse' && !isInUse(row)) return false;
    if (filters.usage === 'unused' && isInUse(row)) return false;
    if (filters.kind !== 'all' && row.kind !== filters.kind) return false;
    if (filters.rating === 'unrated' && row.rating?.value) return false;
    if ((filters.rating === 'up' || filters.rating === 'down') && row.rating?.value !== filters.rating) return false;
    if (cutoff !== undefined && Date.parse(row.createdAt) > cutoff) return false;
    return true;
  });
}

export function sortGenerations(rows: GenerationRow[], sort: GallerySort): GenerationRow[] {
  return [...rows].sort((a, b) => sort === 'size'
    ? b.bytes - a.bytes || b.createdAt.localeCompare(a.createdAt)
    : b.createdAt.localeCompare(a.createdAt));
}

export interface GenerationGroup {
  key: string;
  label: string;
  /** Second-level groups (Scene → node); empty for flat groupings. */
  sections: Array<{ key: string; label: string; rows: GenerationRow[] }>;
  bytes: number;
  count: number;
}

const STAGE_ORDER = ['script', 'scene', 'previs', 'shot', 'footage', 'motion_take', 'voice', 'voice_take', 'sound', 'vfx', 'assembly'];
const stageRank = (stage?: string) => { const index = STAGE_ORDER.indexOf(stage ?? ''); return index < 0 ? STAGE_ORDER.length : index; };

function dayLabel(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? 'Unknown date' : date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

/** Group already-sorted rows; row order inside each section is preserved. */
export function groupGenerations(rows: GenerationRow[], grouping: GalleryGrouping): GenerationGroup[] {
  const groups = new Map<string, GenerationGroup & { order: number[]; sectionMap: Map<string, { key: string; label: string; rows: GenerationRow[]; order: number }> }>();
  rows.forEach((row) => {
    let key: string; let label: string; let order: number[];
    let sectionKey = ''; let sectionLabel = ''; let sectionOrder = 0;
    if (grouping === 'kind') {
      key = row.kind; label = GENERATION_KIND_LABELS[row.kind];
      order = [Object.keys(GENERATION_KIND_LABELS).indexOf(row.kind)];
    } else if (grouping === 'date') {
      key = row.createdAt.slice(0, 10); label = dayLabel(row.createdAt);
      order = [-Date.parse(key)];
    } else {
      const sceneId = row.owner?.sceneId;
      const assetId = row.owner?.assetId;
      if (sceneId) {
        key = `scene:${sceneId}`;
        label = row.owner?.sceneName ?? 'Scene';
        order = [0, row.owner?.sceneOrder ?? Number.MAX_SAFE_INTEGER];
        sectionKey = row.owner?.nodeId ?? (row.recorded ? 'unowned' : 'unrecorded');
        sectionLabel = row.owner?.title ?? (row.recorded ? 'No owning node' : 'Unrecorded files');
        sectionOrder = row.owner ? stageRank(row.owner.stage) : STAGE_ORDER.length + 1;
      } else if (assetId) {
        key = 'assets';
        label = 'Assets';
        order = [1, 0];
        sectionKey = `asset:${assetId}`;
        sectionLabel = row.owner?.title ?? 'Asset';
        sectionOrder = 0;
      } else {
        key = 'project';
        label = 'Project-wide';
        order = [2, Number.MAX_SAFE_INTEGER];
        sectionKey = row.owner?.nodeId ?? (row.recorded ? 'unowned' : 'unrecorded');
        sectionLabel = row.owner?.title ?? (row.recorded ? 'No owning node' : 'Unrecorded files');
        sectionOrder = row.owner ? stageRank(row.owner.stage) : STAGE_ORDER.length + 1;
      }
    }
    let group = groups.get(key);
    if (!group) {
      group = { key, label, sections: [], bytes: 0, count: 0, order, sectionMap: new Map() };
      groups.set(key, group);
    }
    group.bytes += row.bytes; group.count += 1;
    let section = group.sectionMap.get(sectionKey);
    if (!section) { section = { key: sectionKey, label: sectionLabel, rows: [], order: sectionOrder }; group.sectionMap.set(sectionKey, section); }
    section.rows.push(row);
  });
  const compare = (a: number[], b: number[]) => { for (let i = 0; i < Math.max(a.length, b.length); i += 1) { const d = (a[i] ?? 0) - (b[i] ?? 0); if (d) return d; } return 0; };
  return [...groups.values()]
    .sort((a, b) => compare(a.order, b.order) || a.label.localeCompare(b.label))
    .map(({ order: _order, sectionMap, ...group }) => ({
      ...group,
      sections: [...sectionMap.values()].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label)).map(({ order: _o, ...section }) => section),
    }));
}

/** Split a bulk delete into deletable media rows and rows that are skipped (in use or pathless). */
export function partitionForDelete(rows: GenerationRow[]) {
  const deletable = rows.filter((row) => isMediaRow(row) && !isInUse(row));
  const skipped = rows.filter((row) => !isMediaRow(row) || isInUse(row));
  return { deletable, skipped, bytes: deletable.reduce((sum, row) => sum + row.bytes, 0) };
}

const OPEN_EVENT = 'studio:open-generations';
/** Open the full-screen gallery from anywhere (status bar, node popovers), optionally filtered to one node. */
export function openGenerationsGallery(options: { nodeId?: string } = {}) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: options }));
}
export function onOpenGenerationsGallery(listener: (options: { nodeId?: string }) => void) {
  const handler = (event: Event) => listener((event as CustomEvent<{ nodeId?: string }>).detail ?? {});
  window.addEventListener(OPEN_EVENT, handler);
  return () => window.removeEventListener(OPEN_EVENT, handler);
}

const FILES_EVENT = 'studio:project-files-changed';
/** Fired for `project:updated` and `project:file_changed` socket events, so size and gallery views refetch. */
export function notifyProjectFilesChanged(projectId: string) {
  window.dispatchEvent(new CustomEvent(FILES_EVENT, { detail: { projectId } }));
}
export function onProjectFilesChanged(projectId: string, listener: () => void) {
  const handler = (event: Event) => { if ((event as CustomEvent<{ projectId: string }>).detail?.projectId === projectId) listener(); };
  window.addEventListener(FILES_EVENT, handler);
  return () => window.removeEventListener(FILES_EVENT, handler);
}

export interface StorageSegment {
  id: 'generated' | 'imported' | 'caches' | 'traces' | 'history' | 'other';
  label: string;
  /** Short qualifier shown after the label. */
  detail?: string;
  bytes: number;
  /** Share of the project total, 0–1. */
  share: number;
  /** Generation kinds, largest first. Only on the generated segment. */
  kinds?: Array<{ kind: GenerationKind; label: string; bytes: number }>;
}

/** Non-empty storage categories in a fixed order, so the bar and legend keep their places as sizes change. */
export function storageSegments(storage: ProjectStorage): StorageSegment[] {
  const share = (bytes: number) => storage.total > 0 ? bytes / storage.total : 0;
  const kinds = (Object.entries(storage.generated.byKind) as Array<[GenerationKind, number | undefined]>)
    .filter(([, bytes]) => (bytes ?? 0) > 0)
    .map(([kind, bytes]) => ({ kind, label: GENERATION_KIND_LABELS[kind] ?? kind, bytes: bytes ?? 0 }))
    .sort((a, b) => b.bytes - a.bytes);
  const segments: StorageSegment[] = [
    { id: 'generated', label: 'Generations', bytes: storage.generated.total, share: 0, kinds },
    { id: 'imported', label: 'Imported media', bytes: storage.imported, share: 0 },
    { id: 'caches', label: 'Caches', detail: 'auto-pruned', bytes: storage.caches, share: 0 },
    { id: 'traces', label: 'Traces', bytes: storage.traces, share: 0 },
    { id: 'history', label: 'Project history', bytes: storage.history, share: 0 },
    { id: 'other', label: 'Other', bytes: storage.other, share: 0 },
  ];
  return segments.filter(segment => segment.bytes > 0).map(segment => ({ ...segment, share: share(segment.bytes) }));
}

/** Whole percent, with "<1%" so a small but present category never reads as nothing. */
export function formatShare(share: number): string {
  if (share <= 0) return '0%';
  if (share < 0.01) return '<1%';
  return `${Math.round(share * 100)}%`;
}
