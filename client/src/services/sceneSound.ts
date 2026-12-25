import { SOUND_IMPORT_MAX_BYTES } from '../../../server/src/domain/audio';
import type { FilmProject } from '../types';
import { apiJson } from './api';
import { rebasedWrite } from './rebasedWrite';

const headers = { 'Content-Type': 'application/json' };
const soundUrl = (projectId: string, nodeId: string) => `/api/projects/${projectId}/nodes/${nodeId}/sound`;

/** Adding the same cue twice gives the item it already has. */
export const addSoundItem = (projectId: string, nodeId: string, body: { cueId: string } | { title: string }) =>
  rebasedWrite(projectId, (_revision, rebases) =>
    apiJson<{ project: FilmProject; itemId: string }>(`${soundUrl(projectId, nodeId)}/items`, {
      method: 'POST', headers, errorToast: false, rebases, body: JSON.stringify(body),
    }));

/** `words` makes a rough sound on this computer, for free. `track` is in the music library. */
export type SoundSource =
  | { kind: 'words'; prompt: string; durationSec?: number }
  | { kind: 'track'; musicTrackId: string }
  | { kind: 'file'; file: File };

const readFile = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result ?? ''));
  reader.onerror = () => reject(new Error('Failed to read audio file'));
  reader.readAsDataURL(file);
});

async function payload(source: SoundSource) {
  if (source.kind === 'words') return { prompt: source.prompt.trim().slice(0, 1000), durationSec: source.durationSec };
  if (source.kind === 'track') return { musicTrackId: source.musicTrackId };
  const { file } = source;
  if (file.size > SOUND_IMPORT_MAX_BYTES) throw new Error('Audio file exceeds the 32 MB import limit.');
  return {
    base64: await readFile(file),
    mimeType: file.type || 'audio/wav',
    label: file.name.replace(/\.[^.]+$/, '').slice(0, 60) || 'Imported',
  };
}

/** `select` puts the new take in use even when the item has one. */
export async function addSoundTake(projectId: string, nodeId: string, itemId: string, source: SoundSource, select?: boolean) {
  const body = await payload(source);
  const route = source.kind === 'words' ? 'generate' : 'import';
  const { project } = await rebasedWrite(projectId, (revision, rebases) =>
    apiJson<{ project: FilmProject }>(`${soundUrl(projectId, nodeId)}/${route}?itemId=${encodeURIComponent(itemId)}`, {
      method: 'POST', headers, errorToast: false, rebases, body: JSON.stringify({ revision, ...body, select }),
    }));
  return project;
}
