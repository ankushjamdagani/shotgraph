import { randomUUID } from 'node:crypto';
import { access, mkdir, unlink, writeFile } from 'node:fs/promises';
import type { FrameChange, StoryboardFrame } from '../domain/storyboard.js';
import { dirname } from 'node:path';
import { containedPath } from './fileSafety.js';
import { detectImageFormat, validateAndReadImageDimensions } from './imageMediaPipeline.js';

export function changePrompt({ direction, notes }: FrameChange, numbered: boolean) {
  return [
    'Change picture 1 only as asked. Keep everything else exactly the same: framing, people, faces, clothes, place, light, colours and style.',
    direction,
    numbered && 'Picture 2 only shows where the numbers are. None of the numbers or circles may appear in the result.',
    ...notes.map(({ x, y, text }, i) => {
      const row = y < 1/3 ? 'upper' : y > 2/3 ? 'lower' : 'middle';
      const column = x < 1/3 ? 'left' : x > 2/3 ? 'right' : 'centre';
      return `${numbered ? i + 1 + '. ' : ''}${row} ${column}, ${Math.round(x * 100)}% from the left, ${Math.round(y * 100)}% from the top: ${text}`;
    }),
  ].filter(Boolean).join('\n');
}

export async function prepareChange(root: string, frame: StoryboardFrame | undefined, change: FrameChange, limit: number, marked?: string) {
  const refuse = (message: string, statusCode = 422): never => { throw Object.assign(new Error(message), { statusCode }); };
  if (!frame) return refuse('Choose an existing frame of this end.');
  if (!limit) return refuse('Choose a model that takes pictures.');
  await access(containedPath(root, frame.mediaUrl)).catch(() => refuse('The frame picture is missing.'));
  const paths = [frame.mediaUrl];
  let copy;
  if (marked !== undefined) {
    const bytes = Buffer.from(marked.replace(/^data:image\/(jpeg|png);base64,/, ''), 'base64');
    if (bytes.length > 6 * 1024 * 1024) return refuse('Marked picture exceeds 6 MB.', 413);
    const ext = detectImageFormat(bytes)?.ext;
    if (ext !== 'jpg' && ext !== 'png') return refuse('Expected a JPEG or PNG.', 400);
    validateAndReadImageDimensions(bytes, ext);
    if (limit > 1 && change.notes.length) {
      const path = `.studio/tmp/frame-notes-${randomUUID()}.${ext}`;
      paths.push(path);
      copy = { path: containedPath(root, path), bytes };
    }
  }
  return { frame, change, paths, copy };
}

export type PreparedChange = Awaited<ReturnType<typeof prepareChange>>;

export async function withMarkedCopy<T>(copy: PreparedChange['copy'], run: () => Promise<T>) {
  if (!copy) return run();
  try {
    await mkdir(dirname(copy.path), { recursive: true });
    await writeFile(copy.path, copy.bytes, { flag: 'wx' });
    return await run();
  } finally {
    await unlink(copy.path).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}
