interface Source {
  stage: string;
  type?: string;
  isStale?: boolean;
  parentId?: string | null;
  shotId?: string;
  videoTakeArchived?: boolean;
  filmTimelineSource?: { placeholder: boolean };
  artifacts: { mediaUrl?: string; metadata?: Record<string, any> };
}
export function isMotionVideoSource(source: Source) { return source.type === 'source.motion' || source.type === 'editor.motion'; }
export function supportsVideoSource(source: Source) {
  // A code take is footage too, but only its render can play.
  if (isMotionVideoSource(source)) return !!source.artifacts.mediaUrl;
  return source.stage === 'footage' || source.type === 'assembly.overlay' && !!source.artifacts.mediaUrl;
}
export function availableVideoSource(source: Source) { return supportsVideoSource(source) && (!isMotionVideoSource(source) || !source.isStale); }
export function videoSourceDuration(source: Source) {
  return source.artifacts.metadata?.image ? undefined : source.artifacts.metadata?.video?.durationSec ?? source.artifacts.metadata?.durationSec;
}

const imageMedia = /^(?:data:image\/)|\.(?:png|jpe?g|webp|gif|bmp|tiff?|avif|heic|svg)(?:[?#]|$)/i;
const videoMedia = /^(?:data:video\/)|\.(?:mp4|mov|webm|mkv|m4v|avi|mxf|mpg|mpeg|mts|m2ts|ogv)(?:[?#]|$)/i;

export function hasVideoMedia(source: Source) {
  const { mediaUrl, metadata } = source.artifacts;
  return !!mediaUrl && metadata?.image !== true && !imageMedia.test(mediaUrl) &&
    (!!metadata?.video || videoMedia.test(mediaUrl));
}

export function classifyTimelineSource(node: Source | undefined): 'real_take' | 'still' | 'placeholder' | 'motion' | 'missing' {
  if (!node || node.videoTakeArchived) return 'missing';
  if (isMotionVideoSource(node)) return 'motion';
  const { mediaUrl, metadata } = node.artifacts;
  if (mediaUrl && (metadata?.image === true || imageMedia.test(mediaUrl))) return 'still';
  if (node.filmTimelineSource?.placeholder) return 'placeholder';
  if (node.stage === 'footage' && (node.parentId || node.shotId) && hasVideoMedia(node)) return 'real_take';
  return 'missing';
}

export function isRealTakeForShot(source: Source | undefined, shotId: string) {
  return !!source && classifyTimelineSource(source) === 'real_take' &&
    (source.parentId === shotId || source.shotId === shotId);
}
