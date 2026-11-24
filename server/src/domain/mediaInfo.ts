export interface ProbedVideo {
  codec?: string;
  width?: number;
  height?: number;
  fps?: number;
  displayAspectRatio?: number;
  durationSec?: number;
  mediaUrl?: string;
}
export function positiveNumber(value: unknown): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : undefined;
}
export function mediaRate(value: unknown): number | undefined {
  if (typeof value !== 'string') return positiveNumber(value);
  const pieces = value.split(/[/:]/);
  return pieces.length === 2 ? positiveNumber(Number(pieces[0]) / Number(pieces[1])) : positiveNumber(value);
}

/** Only trust probe data bound to the currently attached file. */
export function takeMediaInfo(artifacts: { mediaUrl?: string; metadata?: Record<string, any> }) {
  const hasSource = Boolean(artifacts.mediaUrl);
  const raw = artifacts.metadata?.video as ProbedVideo | undefined;
  const video = hasSource && raw?.mediaUrl === artifacts.mediaUrl ? raw : undefined;
  const width = positiveNumber(video?.width), height = positiveNumber(video?.height);
  const fps = positiveNumber(video?.fps), durationSec = positiveNumber(video?.durationSec);
  const ratio = positiveNumber(video?.displayAspectRatio) ?? (width && height ? width / height : undefined);
  const common = [['9:16', 9 / 16], ['16:9', 16 / 9], ['1:1', 1], ['2.39:1', 2.39], ['4:3', 4 / 3]] as const;
  const aspectRatio = ratio ? common.find(([, number]) => Math.abs(number - ratio) < 0.005)?.[0] ?? `${Number(ratio.toFixed(3))}:1` : undefined;
  const codecs: Record<string, string> = { h264: 'H.264', hevc: 'HEVC', prores: 'ProRes', vp9: 'VP9', av1: 'AV1', mpeg4: 'MPEG-4' };
  const codec = video?.codec ? codecs[video.codec] ?? video.codec : undefined;
  const dimensions = width && height ? `${width} × ${height}` : undefined;
  return {
    hasSource, fps, durationSec,
    formatLabel: !hasSource ? 'No source' : [codec, dimensions].filter(Boolean).join(' · ') || 'Format unknown',
    fpsLabel: fps ? `${Number(fps.toFixed(3))} FPS` : hasSource ? 'FPS unknown' : 'No source',
    aspectLabel: aspectRatio ?? (hasSource ? 'Aspect unknown' : 'No source'),
    durationLabel: durationSec ? `${Number(durationSec.toFixed(3))}s` : hasSource ? 'Duration unknown' : 'No source',
  };
}
