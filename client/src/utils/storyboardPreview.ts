export { storyboardAspectRatio } from '../../../server/src/domain/aspectRatio';

export function resolveMediaPreviewSrc(projectId: string, reference?: string) {
  const path = reference?.trim();
  if (!path) return undefined;
  if (/^https?:\/\//i.test(path) || path.startsWith('data:') || path.startsWith('/api/')) return path;
  const relative = path.replace(/^\//, '').split('/').map(encodeURIComponent).join('/');
  return `/api/projects/${encodeURIComponent(projectId)}/media/${relative}`;
}
