import fs from 'node:fs/promises';
import path from 'node:path';
import { containedPath } from '../fileSafety.js';

const PLACE_WORK_DIR = '.studio/place-work';
/** Folders of builds running now. Two places of one film can be built at the same time. */
const activeWorkDirs = new Set<string>();
const DEFAULT_MAX_FILE_BYTES = 16 * 1024 * 1024;

export async function createPlaceWorkDir(projectRoot: string, jobId: string): Promise<string> {
  const workRoot = containedPath(projectRoot, PLACE_WORK_DIR);
  const workDir = containedPath(projectRoot, `${PLACE_WORK_DIR}/${jobId}`);

  // Remove folders left by runs that never finished, such as after a crash.
  const entries = await fs.readdir(workRoot, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const leftover = path.join(workRoot, entry.name);
    if (activeWorkDirs.has(leftover)) continue;
    await fs.rm(leftover, { recursive: true, force: true }).catch(() => {});
  }

  activeWorkDirs.add(workDir);
  await fs.mkdir(workDir, { recursive: true });
  return workDir;
}

export async function removePlaceWorkDir(workDir: string): Promise<void> {
  activeWorkDirs.delete(workDir);
  await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
}

/**
 * Reads an expected JSON file from the work folder.
 * Rejects missing files, symlinks/non-regular files, oversized files, and invalid JSON.
 */
export async function readExpectedJsonFile(
  workDir: string,
  filename: string,
  maxBytes = DEFAULT_MAX_FILE_BYTES,
): Promise<unknown> {
  const target = containedPath(workDir, filename);
  let stat;
  try {
    stat = await fs.lstat(target);
  } catch {
    throw new Error(`Missing ${filename}`);
  }
  if (!stat.isFile()) {
    throw new Error(`${filename} must be a regular file`);
  }
  if (stat.size > maxBytes) {
    throw new Error(`${filename} exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit (${stat.size} bytes)`);
  }
  const raw = await fs.readFile(target, 'utf8');
  try {
    return JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'invalid JSON';
    throw new Error(`Unreadable ${filename}: ${msg}`);
  }
}

export async function copyRuntimeFiles(runtimeDir: string, workDir: string): Promise<void> {
  const files = ['KIT.md', 'kit.js', 'describe.js', 'environment.js'];
  await Promise.all(
    files.map((name) => fs.copyFile(path.join(runtimeDir, name), path.join(workDir, name))),
  );
}
