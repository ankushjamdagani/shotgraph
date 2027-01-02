import { describe, expect, it } from 'vitest';
import { mediaRate, takeMediaInfo } from '../../src/domain/mediaInfo.js';
import { importMedia, probeMedia } from '../../src/services/mediaService.js';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as os from 'node:os';

describe('Take media information', () => {
  it('does not treat plan values as measured media', () => {
    expect(takeMediaInfo({ metadata: { fps: 24, width: 4096, durationSec: 8 } })).toMatchObject({ formatLabel: 'No source', fps: undefined, durationSec: undefined });
    expect(takeMediaInfo({ mediaUrl: 'old.mp4', metadata: { fps: 24 } })).toMatchObject({ formatLabel: 'Format unknown', fpsLabel: 'FPS unknown' });
  });
  it('discards format metadata attached to a different file', () => {
    expect(takeMediaInfo({ mediaUrl: 'new.mp4', metadata: { video: { mediaUrl: 'old.mp4', codec: 'prores', width: 4096, height: 2160, fps: 24 } } }).formatLabel).toBe('Format unknown');
  });
  it('formats measured codec, dimensions, fractional FPS and display aspect', () => {
    expect(takeMediaInfo({ mediaUrl: 'clip.mp4', metadata: { video: { mediaUrl: 'clip.mp4', codec: 'h264', width: 720, height: 1280, fps: 30000 / 1001, displayAspectRatio: 9 / 16, durationSec: 2 } } })).toMatchObject({
      formatLabel: 'H.264 · 720 × 1280', fpsLabel: '29.97 FPS', aspectLabel: '9:16', durationLabel: '2s',
    });
    expect(mediaRate('30000/1001')).toBeCloseTo(29.97, 2);
    expect(mediaRate('0/0')).toBeUndefined();
    expect(mediaRate('25/0')).toBeUndefined();
  });
  it('keeps the encoded video of an intact silent H.264 take and still trims on a requested frame', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'take-copy-'));
    try {
      const source = path.join(root, 'source.mp4');
      execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=24:d=1', '-c:v', 'libx264', '-crf', '14', '-pix_fmt', 'yuv420p', source]);
      const bytes = await fs.readFile(source);
      const media = await importMedia(root, bytes, 'take.mp4', 0, 1);
      const packets = (file: string) => execFileSync('ffmpeg', ['-v','error','-i',file,'-map','0:v','-c:v','copy','-f','hash','pipe:1'], {encoding:'utf8'});
      expect(packets(path.join(root,media.relative))).toBe(packets(source));
      const cut = await importMedia(root, bytes, 'take.mp4', .25, .5);
      expect(cut.duration).toBeCloseTo(.5,2);
      expect(packets(path.join(root,cut.relative))).not.toBe(packets(source));
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
  it('preserves the audio stream when a full H.264 take is imported', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'take-audio-'));
    try {
      const source = path.join(root, 'with-audio.mp4');
      execFileSync('ffmpeg', [
        '-v', 'error', '-f', 'lavfi', '-i', 'color=s=160x90:r=24:d=1',
        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', source,
      ]);
      const take = await importMedia(root, await fs.readFile(source), 'take.mp4', 0, 1);
      expect(take).toMatchObject({ hasAudio: true, hasVideo: true });
      expect(take.waveform.some(level => level > 0)).toBe(true);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });

  it('probes the encoded output rather than carrying over source codec metadata', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'take-format-'));
    try {
      const source = path.join(root, 'source.mov');
      execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:r=25:d=2', '-c:v', 'prores_ks', '-profile:v', '2', '-pix_fmt', 'yuv422p10le', '-threads', '1', source]);
      expect((await probeMedia(source)).video?.codec).toBe('prores');
      const media = await importMedia(root, await fs.readFile(source), 'source.mov', 0, 1.2);
      expect(media.video).toMatchObject({ codec: 'h264', width: 320, height: 240, fps: 25, mediaUrl: media.relative });
      expect(media.duration).toBeCloseTo(1.2, 1);
      expect(media.video?.durationSec).toBeCloseTo(1.2, 1);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
});
