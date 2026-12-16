import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import { executeProcess } from '../runners/base.js';
import { containedPath } from './fileSafety.js';
import type { FilmProject, ShotLayer } from './projectService.js';
import type { WorkingCut } from './workingCutSequence.js';
import { panelPreview } from '../domain/panelTiming.js';
export const assemblyDimensions: Record<
  FilmProject['aspectRatio'],
  [number, number]
> = {
  '16:9': [1920, 1080],
  '9:16': [1080, 1920],
  '1:1': [1080, 1080],
  '2.39:1': [1920, 804],
  '4:3': [1440, 1080],
};
const xml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&apos;',
      })[c]!,
  );
/** Pure title raster description, shared by tests and the delivery materializer. */
export function titleSvg(
  text: string,
  style: Record<string, any>,
  layer: ShotLayer,
  width: number,
  height: number,
) {
  const size =
    Math.max(8, Math.min(120, Number(style.size) || 32)) * (layer.scale ?? 1);
  const lines = text.split('\n');
  const align =
    style.align === 'left'
      ? 'start'
      : style.align === 'right'
        ? 'end'
        : 'middle';
  const x =
    (width * (layer.x ?? 50)) / 100 +
    (align === 'start' ? -width * 0.45 : align === 'end' ? width * 0.45 : 0);
  const y = (height * (layer.y ?? 50)) / 100 - (lines.length - 1) * size * 0.6;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><g fill="${/^#[a-f\d]{6}$/i.test(style.color) ? style.color : '#ffffff'}" opacity="${layer.opacity ?? 1}" font-family="${style.font === 'serif' ? 'serif' : style.font === 'monospace' ? 'monospace' : 'sans-serif'}" font-size="${size}" text-anchor="${align}" dominant-baseline="central">${lines.map((line, i) => `<text x="${x}" y="${y + i * size * 1.2}">${xml(line)}</text>`).join('')}</g></svg>`;
}
/**
 * A placement with no picture yet hands off its best available stand-in as a still: the previs capture or
 * shot schematic of its shot plan, or else a slate card naming it. Returns a project-relative image path.
 */
export async function materializeSlate(project: FilmProject, sourceId: string, width: number, height: number) {
  const source = project.nodes[sourceId];
  const preview = panelPreview(project, sourceId);
  if (preview?.file) return preview.file;
  const svg = preview?.url
    ? decodeURIComponent(preview.url.slice(preview.url.indexOf(',') + 1))
    : `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#16181b"/>`
      + `<g fill="#e8e6e1" font-family="sans-serif" text-anchor="middle" dominant-baseline="central">`
      + `<text x="${width / 2}" y="${height / 2}" font-size="${Math.round(height / 18)}">${xml(source?.title ?? 'Shot')}</text>`
      + `<text x="${width / 2}" y="${height / 2 + height / 12}" font-size="${Math.round(height / 36)}" opacity=".6">Picture not made yet</text></g></svg>`;
  const relative = `.studio/assembly-cache/slate-${createHash('sha256').update(JSON.stringify([svg, width, height])).digest('hex').slice(0, 24)}.png`;
  const file = containedPath(project.projectRoot, relative);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: { loadSystemFonts: true } }).render().asPng());
  return relative;
}

export async function materializeAssemblyLayer(
  project: FilmProject,
  cut: WorkingCut | undefined,
  layer: ShotLayer,
  fps: number,
) {
  const lane = cut?.lanes?.find((l) => l.id === layer.laneId);
  if (lane?.muted) return undefined;
  const node = project.nodes[layer.nodeId];
  if (!node) throw new Error('Missing assembly source.');
  const kind = layer.kind;
  const file =
    kind === 'sound'
      ? node.artifacts.audioUrl
      : (node.artifacts.alphaOverlayUrl ?? node.artifacts.mediaUrl);
  let input: string | undefined;
  let stamp = '';
  if (kind !== 'text') {
    if (!file) throw new Error(`${node.title}: missing media.`);
    input = containedPath(project.projectRoot, file);
    containedPath(
      await fs.realpath(project.projectRoot),
      await fs.realpath(input),
    );
    const stat = await fs.stat(input);
    stamp = `${stat.size}:${stat.mtimeMs}`;
  }
  const [width, height] = assemblyDimensions[project.aspectRatio];
  const hash = createHash('sha256')
    .update(
      JSON.stringify({
        layer,
        lane,
        text: node.artifacts.textContent,
        style: node.artifacts.metadata?.textStyle,
        file,
        stamp,
        fps,
        width,
        height,
      }),
    )
    .digest('hex');
  const relative = `.studio/assembly-cache/${hash}.${kind === 'sound' ? 'wav' : 'mov'}`;
  const output = containedPath(project.projectRoot, relative);
  await fs.mkdir(path.dirname(output), { recursive: true });
  try {
    await fs.access(output);
    // Cache hit: mark as recently used so cache pruning keeps it.
    const now = new Date();
    await fs.utimes(output, now, now).catch(() => {});
  } catch {
    const temporary = output + `.tmp.${kind === 'sound' ? 'wav' : 'mov'}`;
    let args: string[];
    if (kind === 'sound') {
      const volume = (layer.volume ?? 1) * (lane?.volume ?? 1);
      const filters = [
        `volume=${volume}`,
        `afade=t=in:st=0:d=${layer.fadeInSec ?? 0}`,
        `afade=t=out:st=${Math.max(0, layer.durationSec - (layer.fadeOutSec ?? 0))}:d=${layer.fadeOutSec ?? 0}`,
      ];
      args = [
        '-y',
        '-ss',
        String(layer.sourceStartSec ?? 0),
        '-i',
        input!,
        '-t',
        String(layer.durationSec),
        '-vn',
        '-af',
        filters.join(','),
        '-c:a',
        'pcm_s16le',
        temporary,
      ];
    } else {
      const image =
        kind === 'text' ||
        node.artifacts.metadata?.image === true ||
        /\.(png|jpe?g|webp)$/i.test(file ?? '');
      if (kind === 'text') {
        const png = containedPath(
          project.projectRoot,
          `.studio/assembly-cache/${hash}.png`,
        );
        await fs.writeFile(
          png,
          new Resvg(
            titleSvg(
              node.artifacts.textContent ?? '',
              node.artifacts.metadata?.textStyle ?? {},
              layer,
              width,
              height,
            ),
            { font: { loadSystemFonts: true } },
          )
            .render()
            .asPng(),
        );
        input = png;
      }
      const sourceArgs = image
        ? ['-loop', '1', '-framerate', String(fps), '-i', input!]
        : ['-ss', String(layer.sourceStartSec ?? 0), '-i', input!];
      if (kind === 'text')
        args = [
          '-y',
          ...sourceArgs,
          '-t',
          String(layer.durationSec),
          '-an',
          '-c:v',
          'qtrle',
          '-pix_fmt',
          'argb',
          temporary,
        ];
      else {
        const scale = layer.scale ?? 1;
        const filter = `[1:v]scale=w=${Math.round((width * scale) / 2) * 2}:h=${Math.round((height * scale) / 2) * 2}:force_original_aspect_ratio=decrease,format=rgba,colorchannelmixer=aa=${layer.opacity ?? 1}[ov];[0:v][ov]overlay=x=W*${(layer.x ?? 50) / 100}-w/2:y=H*${(layer.y ?? 50) / 100}-h/2:format=auto,format=argb[out]`;
        args = [
          '-y',
          '-f',
          'lavfi',
          '-i',
          `color=c=black@0:s=${width}x${height}:r=${fps},format=rgba`,
          ...sourceArgs,
          '-filter_complex',
          filter,
          '-map',
          '[out]',
          '-t',
          String(layer.durationSec),
          '-an',
          '-c:v',
          'qtrle',
          '-pix_fmt',
          'argb',
          temporary,
        ];
      }
    }
    try {
      const run = await executeProcess('ffmpeg', args, { timeoutMs: 180000 });
      if (run.exitCode)
        throw new Error(
          `${node.title}: assembly rendering failed. ${run.stderr.slice(-400)}`,
        );
      await fs.rename(temporary, output);
    } finally {
      await fs.rm(temporary, { force: true });
    }
  }
  const laneIndex = cut?.lanes?.findIndex((l) => l.id === layer.laneId) ?? -1;
  return {
    relative,
    lane:
      kind === 'sound'
        ? laneIndex < 0
          ? -2
          : -(3 + laneIndex)
        : 2 + Math.max(0, laneIndex),
  };
}
