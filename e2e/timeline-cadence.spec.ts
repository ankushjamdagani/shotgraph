import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { test, expect } from '@playwright/test';
import { emptyTimeline } from '../server/src/domain/timeline';

for (const indexed of [true, false]) {
  test(`24 fps WebM (${indexed ? 'indexed' : 'streamed'}) captures every frame and steps while paused`, async ({ page }, info) => {
    // WebM timestamps are in milliseconds. Frame 1 starts at 42 ms even though
    // its unrounded time on the timeline is 41.667 ms.
    const shades = Array.from({ length: 24 }, (_, i) => 14 + i * 9);
    const file = info.outputPath('shades.webm');
    const streamed = execFileSync('ffmpeg', [
      '-v', 'error', '-f', 'rawvideo', '-s', '32x32', '-pix_fmt', 'rgb24', '-r', '24', '-i', 'pipe:0',
      '-c:v', 'libvpx-vp9', '-lossless', '1', '-pix_fmt', 'yuv420p', '-f', 'webm', indexed ? file : 'pipe:1',
    ], { input: Buffer.concat(shades.map(level => Buffer.alloc(32 * 32 * 3, level))) });
    const encoded = indexed ? readFileSync(file) : streamed;
    const player = await build({
      entryPoints: ['client/src/components/timeline/timelinePlayer.ts'],
      bundle: true, platform: 'browser', write: false,
    });
    const timeline = emptyTimeline(24, 32, 32);
    timeline.sequence.push({ id: 'clip', sourceId: 'take', sourceStartSec: 0, frames: shades.length, volume: 0 });
    await page.evaluate(setup => { Object.assign(window, { __TIMELINE_SETUP: setup }); }, {
      document: timeline, sources: [{ kind: 'video', id: 'take', url: 'data:video/webm;base64,' + encoded.toString('base64') }],
    });
    await page.addScriptTag({ content: player.outputFiles[0].text });
    await page.waitForFunction(() => window.__TIMELINE_READY);
    const samples = await page.evaluate(async count => {
      const source = document.querySelector('video')!;
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const levels = [];
      for (let frame = 0; frame < count; ++frame) {
        await window.__TIMELINE_RENDER(frame);
        ctx.drawImage(source, 0, 0);
        levels.push(ctx.getImageData(16, 16, 1, 1).data[0]);
      }
      return levels;
    }, shades.length);
    for (const [i, value] of samples.entries()) {
      expect(Math.abs(value - shades[i]), 'decoded frame ' + i).toBeLessThanOrEqual(3);
    }
    await page.evaluate(() => window.postMessage({ channel: 'shotgraph-timeline', type: 'seek', frame: 22 }, '*'));
    await expect.poll(() => page.locator('video').evaluate(v => (v as HTMLVideoElement).currentTime)).toBeCloseTo(22 / 24, 2);
  });
}
