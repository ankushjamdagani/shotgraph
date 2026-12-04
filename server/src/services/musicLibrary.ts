import { createReadStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { atomicWrite, containedPath } from './fileSafety.js';
import { parseAudioMimeType, probeAudioStream, splitAudioMimeType } from './voiceAudioPipeline.js';
import { musicCreditSchema, SOUND_IMPORT_MAX_BYTES } from '../domain/audio.js';

export const musicTrackId = z.string().uuid();
const trackSchema = musicCreditSchema.extend({
  id: musicTrackId,
  title: z.string().trim().min(1).max(160),
  path: z.string().min(1),
  mimeType: z.string().min(1),
  durationSec: z.number().nonnegative(),
});
type MusicTrack = z.infer<typeof trackSchema>;
const library = () => join(process.env.STUDIO_HOME || join(homedir(), '.studio'), 'music-library');
const trackFolder = (id: string) => join(library(), musicTrackId.parse(id));
const publicTrack = ({ path: _path, ...track }: MusicTrack) => track;

async function readTrack(id: string) {
  try {
    return trackSchema.parse(JSON.parse(await readFile(join(trackFolder(id), 'track.json'), 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw Object.assign(new Error('Music track not found.'), { statusCode: 404 });
    }
    throw error;
  }
}

export async function listMusicTracks() {
  const items = await readdir(library(), { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const tracks = await Promise.all(items.filter(item => item.isDirectory() && musicTrackId.safeParse(item.name).success)
    .map(item => readTrack(item.name)));
  return tracks.sort((left, right) => left.title.localeCompare(right.title)).map(publicTrack);
}

export async function saveMusicTrack(input: z.infer<typeof musicCreditSchema> & { title: string; mimeType: string; audioBytes: Buffer }) {
  if (!input.audioBytes.length) throw Object.assign(new Error('Choose a nonempty audio file.'), { statusCode: 400 });
  if (input.audioBytes.length > SOUND_IMPORT_MAX_BYTES) throw Object.assign(new Error('Audio file exceeds the 32 MB import limit.'), { statusCode: 413 });
  await mkdir(library(), { recursive: true, mode: 0o700 });
  const staging = await mkdtemp(join(library(), '.upload-'));
  try {
    const format = parseAudioMimeType(input.mimeType);
    if (format.kind !== 'container') throw Object.assign(new Error('Choose a file such as MP3, WAV, or M4A.'), { statusCode: 400 });
    const path = 'track' + format.extension;
    const audioPath = join(staging, path);
    await writeFile(audioPath, input.audioBytes);
    const { durationSec } = await probeAudioStream(audioPath);
    const track = trackSchema.parse({
      id: randomUUID(), title: input.title, sourceUrl: input.sourceUrl, license: input.license, attribution: input.attribution,
      path, mimeType: splitAudioMimeType(input.mimeType).baseMime, durationSec,
    });
    await atomicWrite(join(staging, 'track.json'), JSON.stringify(track));
    await rename(staging, trackFolder(track.id));
    return publicTrack(track);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

export async function readMusicTrackAudio(id: string) {
  const track = await readTrack(id);
  return { track: publicTrack(track), audioBytes: await readFile(containedPath(trackFolder(id), track.path)) };
}

export async function streamMusicTrack(id: string) {
  const track = await readTrack(id);
  return { mimeType: track.mimeType, stream: createReadStream(containedPath(trackFolder(id), track.path)) };
}
