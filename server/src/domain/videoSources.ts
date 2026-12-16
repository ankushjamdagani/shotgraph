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
export function isCodeTake(source: Source) { return source.type === 'source.motion'; }
/** A code take renders natively in the timeline (no pre-render); it plays once it has a composition source. */
export function hasCodeSource(source: Source) { return typeof source.artifacts.metadata?.motionSourceRoot === 'string'; }
export function supportsVideoSource(source: Source) {
  if (isCodeTake(source)) return hasCodeSource(source);
  return source.stage === 'footage' || source.type === 'assembly.overlay' && !!source.artifacts.mediaUrl;
}
export const availableVideoSource = supportsVideoSource;
export function videoSourceDuration(source: Source) {
  if (isCodeTake(source)) return source.artifacts.metadata?.motion?.durationSec;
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
  if (isCodeTake(node)) return 'motion';
  const { mediaUrl, metadata } = node.artifacts;
  if (mediaUrl && (metadata?.image === true || imageMedia.test(mediaUrl))) return 'still';
  if (node.filmTimelineSource?.placeholder) return 'placeholder';
  if (node.stage === 'footage' && (node.parentId || node.shotId) && hasVideoMedia(node)) return 'real_take';
  return 'missing';
}

/** The Shot's own picture: a generated or imported video, or a code take with its composition source. */
export function isTakeForShot(source: Source | undefined, shotId: string) {
  if (!source || (source.parentId !== shotId && source.shotId !== shotId)) return false;
  const kind = classifyTimelineSource(source);
  return kind === 'real_take' || kind === 'motion' && hasCodeSource(source);
}
