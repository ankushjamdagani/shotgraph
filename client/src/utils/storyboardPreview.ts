import { canonicalAspectRatio } from '../../../server/src/domain/aspectRatio';

export function storyboardAspectRatio(nodeRatio: string | undefined, projectRatio: string | undefined) {
  return canonicalAspectRatio(nodeRatio) ?? canonicalAspectRatio(projectRatio) ?? '16:9';
}

export function resolveMediaPreviewSrc(projectId: string, reference?: string) {
  const path = reference?.trim();
  if (!path) return undefined;
  if (/^https?:\/\//i.test(path) || path.startsWith('data:') || path.startsWith('/api/')) return path;
  const relative = path.replace(/^\//, '').split('/').map(encodeURIComponent).join('/');
  return `/api/projects/${encodeURIComponent(projectId)}/media/${relative}`;
}
