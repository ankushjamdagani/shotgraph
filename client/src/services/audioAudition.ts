let active: AbortController | undefined;
let context: AudioContext | undefined;

export function startAudition() {
  active?.abort();
  active = new AbortController();
  return active;
}

export function stopAudition() { active?.abort(); }

export function waitForPause(seconds: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, seconds * 1000);
    signal.addEventListener('abort', finish, { once: true });
  });
}

export function playClip(url: string, signal: AbortSignal, onTime?: (seconds: number) => void) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return resolve();
    const audio = new Audio(url);
    const finish = (error?: Error) => {
      signal.removeEventListener('abort', stop);
      audio.onended = null;
      audio.onerror = null;
      audio.ontimeupdate = null;
      if (error) reject(error);
      else resolve();
    };
    const stop = () => { audio.pause(); finish(); };
    audio.onended = () => finish();
    if (onTime) audio.ontimeupdate = () => onTime(audio.currentTime);
    audio.onerror = () => finish(new Error('Could not play this audio.'));
    signal.addEventListener('abort', stop, { once: true });
    void audio.play().catch((error) => finish(error));
  });
}

export async function playMixedClip(url: string, signal: AbortSignal, mix: {
  trimStartSec?: number; trimEndSec?: number; fadeInSec: number; fadeOutSec: number;
  gainDb: number; loop: boolean;
}) {
  context ??= new AudioContext();
  const output = context;
  await output.resume();
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Could not load this audio.');
  const buffer = await output.decodeAudioData(await response.arrayBuffer());
  if (signal.aborted) return;
  const start = mix.trimStartSec ?? 0;
  const end = Math.min(mix.trimEndSec ?? buffer.duration, buffer.duration);
  if (!Number.isFinite(start) || start < 0 || !(end > start)) throw new Error('Trim must leave a playable range.');
  const duration = end - start;
  const gain = output.createGain();
  const source = output.createBufferSource();
  const envelope = output.createBuffer(1, Math.max(1, Math.round(duration * output.sampleRate)), output.sampleRate);
  const values = envelope.getChannelData(0);
  const volume = 10 ** (mix.gainDb / 20);
  for (let index = 0; index < values.length; index++) {
    const offset = index / output.sampleRate;
    values[index] = volume * Math.min(1, mix.fadeInSec ? offset / mix.fadeInSec : 1,
      mix.fadeOutSec ? Math.max(0, duration - offset) / mix.fadeOutSec : 1);
  }
  const automation = output.createBufferSource();
  automation.buffer = envelope;
  automation.loop = mix.loop;
  gain.gain.value = 0;
  automation.connect(gain.gain);
  source.buffer = buffer;
  source.loop = mix.loop;
  source.loopStart = start;
  source.loopEnd = end;
  source.connect(gain).connect(output.destination);
  await new Promise<void>((resolve) => {
    const finish = () => {
      signal.removeEventListener('abort', stop);
      source.disconnect();
      automation.disconnect();
      gain.disconnect();
      resolve();
    };
    const stop = () => { source.stop(); };
    source.onended = finish;
    signal.addEventListener('abort', stop, { once: true });
    const now = output.currentTime;
    automation.start(now);
    if (mix.loop) source.start(now, start);
    else source.start(now, start, duration);
    source.addEventListener('ended', () => automation.stop(), { once: true });
  });
}
