import { useEffect, useState } from 'react';

/** Loudness values kept for each second of sound. */
export const PEAKS_PER_SEC = 20;
const known = new Map<string, Promise<number[]>>();

async function read(url: string): Promise<number[]> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('The sound could not be read.');
  // Decoding needs no speakers, and a low rate is enough to draw from.
  const audio = await new OfflineAudioContext(1, 1, 8000).decodeAudioData(await response.arrayBuffer());
  const samples = audio.getChannelData(0);
  const size = Math.max(1, Math.floor(audio.sampleRate / PEAKS_PER_SEC));
  const peaks: number[] = [];
  let loudest = 0;
  for (let at = 0; at < samples.length; at += size) {
    let peak = 0;
    for (let i = at; i < Math.min(samples.length, at + size); i += 1) peak = Math.max(peak, Math.abs(samples[i]));
    peaks.push(peak);
    loudest = Math.max(loudest, peak);
  }
  return loudest ? peaks.map((peak) => peak / loudest) : peaks;
}

/** The loudness of a sound file over time, from 0 to 1. Nothing until it is read, or if it cannot be. */
export function useAudioPeaks(url: string | undefined): number[] | undefined {
  const [peaks, setPeaks] = useState<{ url: string; values: number[] }>();
  useEffect(() => {
    if (!url) return;
    let current = true;
    if (!known.has(url)) known.set(url, read(url));
    known.get(url)!.then((values) => { if (current) setPeaks({ url, values }); }, () => known.delete(url));
    return () => { current = false; };
  }, [url]);
  return peaks?.url === url ? peaks?.values : undefined;
}
