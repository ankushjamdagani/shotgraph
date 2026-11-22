import { motionSegments } from './motionAssembly.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import type { FilmProject, VersionNode } from './projectService.js';
import { containedPath } from './fileSafety.js';
import { motionCompositionSchema, type MotionComposition } from '../domain/motionComposition.js';
const excluded = new Set(['node_modules', '.git', '.studio', '.next', '.cache', 'out']);
function allowed(name: string) { return !excluded.has(name) && !['.npmrc', '.pypirc'].includes(name) && !name.startsWith('.env') && !name.endsWith('.pem') && !name.endsWith('.key'); }
export function motionNode(project: FilmProject, id: string) {
  const node = project.nodes[id];
  if (node?.type === 'editor.motion') {
    if (node.stage !== 'motion' || node.parentId !== null || node.sceneId || node.shotId) throw new Error('Motion must be an independent composition node.');
    return node;
  }
  if (node?.type !== 'source.motion') throw Object.assign(new Error('Motion node not found.'), { statusCode: 404 });
  const shot = project.nodes[node.shotId ?? ''];
  if (node.stage !== 'motion_take' || shot?.stage !== 'shot' || node.parentId !== shot.id || node.sceneId !== shot.sceneId) throw Object.assign(new Error('Motion Take must belong to its planned Shot.'), { statusCode: 422 });
  return node;
}
export function motionRoot(project: FilmProject, node: VersionNode) {
  const root = node.artifacts.metadata?.motionSourceRoot;
  if (typeof root !== 'string' || !root.startsWith('compositions/motion/')) throw Object.assign(new Error('Generate or import a source composition first.'), { statusCode: 422 });
  return containedPath(project.projectRoot, root);
}
export async function sourceFiles(root: string): Promise<{ path: string; size: number }[]> {
  const result: { path: string; size: number }[] = [];
  const walk = async (directory: string, prefix = '') => {
    for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
      if (!allowed(entry.name)) continue;
      if (entry.isSymbolicLink()) throw Object.assign(new Error('Composition source must not contain symbolic links.'), { statusCode: 400 });
      const file = path.join(directory, entry.name), relative = prefix + entry.name;
      if (entry.isDirectory()) await walk(file, relative + '/');
      else if (entry.isFile()) { const stat = await fs.stat(file); result.push({ path: relative, size: stat.size }); }
      if (result.length > 5000) throw new Error('A Motion project can contain at most 5000 source files.');
    }
  };
  await walk(root); return result.sort((a, b) => a.path.localeCompare(b.path));
}
export async function sourceSignature(root: string, composition: MotionComposition) {
  const hash = createHash('sha256').update(JSON.stringify(composition));
  for (const file of await sourceFiles(root)) { hash.update(file.path); hash.update(await fs.readFile(containedPath(root, file.path))); }
  return hash.digest('hex');
}
export async function importMotionSource(project: FilmProject, sourcePath: string, composition: MotionComposition) {
  const from = await fs.realpath(sourcePath);
  if (!(await fs.stat(from)).isDirectory()) throw new Error('Choose the source project folder.');
  const relative = `compositions/motion/${randomUUID()}`, destination = containedPath(project.projectRoot, relative);
  const files = await sourceFiles(from);
  let total = 0;
  try {
    for (const file of files) { total += file.size; if (total > 512 * 1024 * 1024) throw new Error('Composition source exceeds 512 MB. Exclude render output and caches.'); const out = containedPath(destination, file.path); await fs.mkdir(path.dirname(out), { recursive: true }); await fs.copyFile(containedPath(from, file.path), out); }
    await fs.access(containedPath(destination, composition.entry));
    if (composition.audioFile) await fs.access(containedPath(destination, composition.audioFile));
    return relative;
  } catch (error) { await fs.rm(destination, { recursive: true, force: true }); throw error; }
}
export async function writeMotionSource(project: FilmProject, files: Record<string, string>, composition: MotionComposition) {
  const relative = `compositions/motion/${randomUUID()}`, root = containedPath(project.projectRoot, relative);
  try {
    let total = 0;
    for (const [name, content] of Object.entries(files)) {
      if (!name.split('/').every(allowed)) throw new Error('Generated source contains an unsupported file.');
      total += Buffer.byteLength(content); if (total > 10 * 1024 * 1024) throw new Error('Generated source exceeds 10 MB.');
      const file = containedPath(root, name); await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, content);
    }
    await fs.access(containedPath(root, composition.entry)); return relative;
  } catch (error) { await fs.rm(root, { force: true, recursive: true }); throw error; }
}
export async function motionDescription(project: FilmProject, node: VersionNode) {
  const composition = motionCompositionSchema.parse(node.artifacts.metadata?.motion);
  if (node.type === 'editor.motion') { const segments = motionSegments(project, node); return { composition, files: [], segments, beats: segments.map(s => ({ name: project.nodes[s.takeId].title, time: s.startSec })) }; }
  if (!node.artifacts.metadata?.motionSourceRoot) return { composition, files: [], beats: [] };
  const root = motionRoot(project, node), files = await sourceFiles(root), beats: { name: string; time: number }[] = [];
  try {
    const timeline = JSON.parse(await fs.readFile(path.join(root, 'timeline.json'), 'utf8'));
    const walk = (value: unknown, name: string) => {
      if (typeof value === 'number' && value >= 0 && value <= composition.durationSec && !['fps', 'duration', 'width', 'height'].includes(name)) beats.push({ name, time: value });
      else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) walk(child, name ? name + '.' + key : key);
    };
    walk(timeline, '');
  } catch { /* A composition does not have to expose named beats. */ }
  return { composition, files, beats: beats.sort((a, b) => a.time - b.time) };
}
export function updateMotionSource(node: VersionNode, composition: MotionComposition, sourceRoot?: string) {
  node.artifacts.metadata = { ...node.artifacts.metadata, motion: composition, ...(sourceRoot ? { motionSourceRoot: sourceRoot } : {}) };
  if (node.artifacts.mediaUrl) { node.isStale = true; node.staleReason = 'The Motion source changed. Render again to update its output.'; }
}
