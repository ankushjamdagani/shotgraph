interface Source { stage: string; type?: string; isStale?: boolean; artifacts: { mediaUrl?: string; metadata?: Record<string, any> } }
export function isMotionVideoSource(source: Source) { return source.type === 'source.motion' || source.type === 'editor.motion'; }
export function supportsVideoSource(source: Source) {
  return source.stage === 'footage' || source.type === 'assembly.overlay' && !!source.artifacts.mediaUrl || isMotionVideoSource(source) && !!source.artifacts.mediaUrl;
}
export function availableVideoSource(source: Source) { return supportsVideoSource(source) && (!isMotionVideoSource(source) || !source.isStale); }
export function videoSourceDuration(source: Source) {
  return source.artifacts.metadata?.image ? undefined : source.artifacts.metadata?.video?.durationSec ?? source.artifacts.metadata?.durationSec;
}
