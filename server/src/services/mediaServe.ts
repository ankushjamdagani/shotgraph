import { realpath } from 'node:fs/promises';
import { containedPath } from './fileSafety.js';

export async function resolveProjectMedia(projectRoot: string, relativePath: string) {
  const fullPath = containedPath(projectRoot, relativePath);
  try {
    const realRoot = await realpath(projectRoot);
    return containedPath(realRoot, await realpath(fullPath));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw Object.assign(new Error('Media not found', { cause: error }), { statusCode: 404 });
    }
    throw error;
  }
}
