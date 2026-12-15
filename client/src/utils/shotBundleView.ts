// Pure view helpers for the Shot bundle tab and the storyboard schematic: no React, no network.
import type { BundleDifference, BundleSource, ShotBundle } from '../../../server/src/domain/shotBundle';
import type { AdapterNote } from '../../../server/src/services/videoAdapters/types';

/** The schematic drawn by code from the panel spec; `aspectRatio` only matters when the panel names none. */
export function schematicUrl(projectId: string, storyboardId: string, panelId: string, aspectRatio?: string, cacheKey?: string): string {
  const base = `/api/projects/${encodeURIComponent(projectId)}/nodes/${encodeURIComponent(storyboardId)}/storyboard-panels/${encodeURIComponent(panelId)}/schematic.svg`;
  const query = new URLSearchParams();
  if (aspectRatio) query.set('aspectRatio', aspectRatio);
  if (cacheKey) query.set('v', cacheKey);
  const text = query.toString();
  return text ? `${base}?${text}` : base;
}

export function bundleUrl(projectId: string, shotId: string, options: { seed?: number; variations?: number; trimIn?: number; trimOut?: number; workflowId?: string } = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(options)) if (value !== undefined && value !== '') query.set(key, String(value));
  const text = query.toString();
  return `/api/projects/${encodeURIComponent(projectId)}/shots/${encodeURIComponent(shotId)}/bundle${text ? `?${text}` : ''}`;
}

const seconds = (value: number) => `${Number(value.toFixed(2))}s`;

export interface BundleFieldRow {
  /** Provenance key, e.g. "motion.camera". */
  path: string;
  label: string;
  value: string;
  source?: BundleSource;
}

/** The structured fields of a bundle as label/value rows, each tied to its provenance entry. */
export function bundleFieldRows(bundle: ShotBundle): BundleFieldRow[] {
  const { motion, text, controls, audio, provenance } = bundle;
  const camera = [motion.camera.move.replaceAll('_', ' '), motion.camera.direction, motion.camera.intensity].filter(Boolean).join(' · ');
  const rows: BundleFieldRow[] = [
    { path: 'motion.action', label: 'Action', value: [motion.action.main, ...motion.action.then].filter(Boolean).join(' → ') || 'None' },
    { path: 'motion.camera', label: 'Camera', value: `${camera}${motion.camera.locked ? ' · locked off' : ''}` },
    { path: 'motion.duration', label: 'Duration', value: `cut ${seconds(motion.cutDurationSec)} · generate ${seconds(motion.generateDurationSec)} · trim ${seconds(motion.trim.inSec)} to ${seconds(motion.trim.outSec)}` },
    { path: 'motion.handles', label: 'Handles', value: `head ${seconds(motion.handles.effective.headSec)} (req ${seconds(motion.handles.requested.headSec)}) · tail ${seconds(motion.handles.effective.tailSec)} (req ${seconds(motion.handles.requested.tailSec)})` },
    ...(motion.actionMarks?.length
      ? [{
          path: 'motion.actionMarks',
          label: 'Action marks',
          value: motion.actionMarks.map(mark => `${seconds(mark.atSec)} (gen ${seconds(mark.atGeneratedSec)}): ${mark.label}`).join(' · '),
        }]
      : []),
    ...(motion.cameraReport ? [{ path: 'motion.cameraReport', label: 'Camera report', value: motion.cameraReport }] : []),
    { path: 'motion.fps', label: 'Frame rate', value: `${motion.fps} fps` },
    { path: 'motion.aspectRatio', label: 'Aspect ratio', value: motion.aspectRatio },
    ...(['subject', 'action', 'camera', 'environment', 'style'] as const).map(key => ({
      path: `text.sections.${key}`, label: `Prompt: ${key}`, value: text.sections[key] || 'Empty',
    })),
    { path: 'text.negative', label: 'Negative prompt', value: text.negative || 'None' },
    { path: 'controls', label: 'Controls', value: [
      controls.seed !== undefined ? `seed ${controls.seed}` : 'seed unset',
      controls.motionStrength !== undefined ? `motion ${controls.motionStrength}` : undefined,
      `${controls.variations} variation${controls.variations === 1 ? '' : 's'}`,
    ].filter(Boolean).join(' · ') },
  ];
  if (audio) rows.push({ path: 'audio', label: 'Dialogue', value: `${audio.speaker ? `${audio.speaker}: ` : ''}${audio.dialogue}` });
  return rows.map(row => ({ ...row, source: sourceFor(provenance, row.path) }));
}

/** Provenance lookup that falls back to the parent path ("text.sections.subject" then "text.sections", "text"). */
export function sourceFor(provenance: Record<string, BundleSource>, path: string): BundleSource | undefined {
  for (let current = path; current; current = current.includes('.') ? current.slice(0, current.lastIndexOf('.')) : '') {
    if (provenance[current]) return provenance[current];
  }
  return undefined;
}

export function sourceLabel(source: BundleSource): string {
  return [source.stage, source.path].filter(Boolean).join(' · ');
}

export function formatDiffValue(value: unknown): string {
  if (value === undefined) return 'none';
  if (typeof value === 'string') return value === '' ? 'empty' : value;
  return JSON.stringify(value);
}

export interface DiffRow { path: string; before: string; after: string; kind: 'added' | 'removed' | 'changed' }

export function diffRows(changes: BundleDifference[]): DiffRow[] {
  return changes.map(change => ({
    path: change.path,
    before: formatDiffValue(change.before),
    after: formatDiffValue(change.after),
    kind: change.before === undefined ? 'added' : change.after === undefined ? 'removed' : 'changed',
  }));
}

/** One line per dropped or degraded note, for the request preview. */
export function noteLines(notes: AdapterNote[]): string[] {
  return notes.map(note => `${note.field}: ${note.reason}`);
}

export function prettyJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
