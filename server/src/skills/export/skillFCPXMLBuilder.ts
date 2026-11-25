import { z } from 'zod';
import { SkillDefinition } from '../core/types.js';
import {
  SUPPORTED_PROJECT_FPS,
  framesToTimecode,
  normalizeProjectFps,
  rationalFrameRate,
} from '../../domain/timebase.js';

export const TimelineClipItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  relativeFilePath: z.string(),
  startSec: z.number().nonnegative(),
  durationSec: z.number().positive(),
  sourceStartSec: z.number().nonnegative().optional(),
  sourceDurationSec: z.number().positive().optional(),
  track: z.enum(['V1_footage', 'V2_overlay', 'A1_dialogue', 'A2_sfx', 'A3_music']),
  text: z.string().optional(),
  lane: z.number().int().optional(),
  volume: z.number().min(0).max(1).optional(),
  hasAudio: z.boolean().optional(),
  sourceTimecode: z.string().optional(),
  reelName: z.string().optional(),
  blendMode: z.enum(['normal', 'screen', 'multiply', 'additive']).optional(),
});
export type TimelineClipItem = z.infer<typeof TimelineClipItemSchema>;

const fpsInputSchema = z
  .union([
    z.number().finite().positive(),
    z.string().min(1),
    z.object({ numerator: z.number().positive(), denominator: z.number().positive() }),
  ])
  .transform((val, ctx) => {
    const normalized = normalizeProjectFps(val);
    if (!normalized) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Unsupported frame rate "${String(val)}". Supported rates: ${SUPPORTED_PROJECT_FPS.join(', ')} (or 24000/1001, 30000/1001, 60000/1001).`,
      });
      return z.NEVER;
    }
    return normalized;
  });

export const FCPXMLBuilderInputSchema = z.object({
  projectName: z.string(),
  totalDurationSec: z.number().positive(),
  fps: fpsInputSchema.default(30),
  width: z.number().default(1080),
  height: z.number().default(1920),
  clips: z.array(TimelineClipItemSchema),
});
export type FCPXMLBuilderInput = z.input<typeof FCPXMLBuilderInputSchema>;

export const FCPXMLBuilderOutputSchema = z.object({
  fcpxmlContent: z.string(),
  edlContent: z.string(),
  srtContent: z.string(),
  exportedFileCount: z.number(),
  timebase: z.object({
    fps: z.number(),
    numerator: z.number(),
    denominator: z.number(),
    frameDuration: z.string(),
    tcFormat: z.literal('NDF'),
  }),
  instructions: z.string(),
});
export type FCPXMLBuilderOutput = z.infer<typeof FCPXMLBuilderOutputSchema>;

const xml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]!)
  );

export const skillFCPXMLBuilder: SkillDefinition<FCPXMLBuilderInput, FCPXMLBuilderOutput> = {
  id: 'skill-fcpxml-builder',
  name: 'DaVinci Resolve Multi-Track FCPXML Builder',
  description: 'Build a rational-timebase frame-aligned timeline referencing validated bundle media.',
  version: '2.1.0',
  inputSchema: FCPXMLBuilderInputSchema,
  outputSchema: FCPXMLBuilderOutputSchema,

  async execute(rawInput) {
    const input = FCPXMLBuilderInputSchema.parse(rawInput);
    const rate = rationalFrameRate(input.fps);
    const { numerator, denominator } = rate;
    const frames = (sec: number) => Math.round((sec * denominator) / numerator);
    const time = (sec: number) => `${frames(sec) * numerator}/${denominator}s`;
    const tc = (sec: number) => framesToTimecode(frames(sec), rate.fps);

    const resources = input.clips
      .map(
        (clip, i) =>
          `<asset id="a${i}" name="${xml(clip.name)}" start="0s" duration="${time(
            clip.sourceDurationSec ?? clip.durationSec
          )}" hasVideo="${clip.track.startsWith('V') ? 1 : 0}" hasAudio="${
            clip.hasAudio || clip.track.startsWith('A') ? 1 : 0
          }"${
            clip.track.startsWith('V')
              ? ' format="f1"'
              : ' audioSources="1" audioChannels="2" audioRate="48000"'
          }><media-rep kind="original-media" src="${xml(
            'file:./' + clip.relativeFilePath.split('/').map(encodeURIComponent).join('/')
          )}"/></asset>`
      )
      .join('\n');

    const clips = input.clips
      .map(
        (clip, i) =>
          `<asset-clip ref="a${i}" name="${xml(clip.name)}" lane="${
            clip.lane ??
            { V1_footage: 1, V2_overlay: 2, A1_dialogue: -1, A2_sfx: -2, A3_music: -3 }[clip.track]
          }" offset="${time(clip.startSec)}" start="${time(clip.sourceStartSec ?? 0)}" duration="${time(
            clip.durationSec
          )}">${
            clip.volume !== undefined
              ? `<adjust-volume amount="${clip.volume === 0 ? '-96' : (20 * Math.log10(clip.volume)).toFixed(2)}dB"/>`
              : ''
          }</asset-clip>`
      )
      .join('\n');

    const fcpxmlContent = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.10"><resources><format id="f1" frameDuration="${rate.fcpxmlFrameDuration}" width="${input.width}" height="${input.height}"/>${resources}</resources><library><event name="${xml(
      input.projectName
    )}"><project name="${xml(input.projectName)}"><sequence format="f1" duration="${time(
      input.totalDurationSec
    )}" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k"><spine><gap name="Timeline" offset="0s" start="0s" duration="${time(
      input.totalDurationSec
    )}">${clips}</gap></spine></sequence></project></event></library></fcpxml>`;

    const edlContent = [
      `TITLE: ${input.projectName.replace(/[\r\n]/g, ' ')}`,
      'FCM: NON-DROP FRAME',
      '',
      ...input.clips
        .filter((c) => c.track === 'V1_footage')
        .flatMap((clip, i) => [
          `${String(i + 1).padStart(3, '0')}  ${(clip.reelName || 'AX').slice(0, 8).padEnd(8)} V     C        ${tc(
            clip.sourceStartSec ?? 0
          )} ${tc((clip.sourceStartSec ?? 0) + clip.durationSec)} ${tc(clip.startSec)} ${tc(
            clip.startSec + clip.durationSec
          )}`,
          `* FROM CLIP NAME: ${clip.name.replace(/[\r\n]/g, ' ')}`,
          `* FILE PATH: ${clip.relativeFilePath}`,
          ...(clip.sourceTimecode ? [`* SOURCE TIMECODE: ${clip.sourceTimecode}`] : []),
          '',
        ]),
    ].join('\n');

    const srtTime = (sec: number) => {
      const ms = Math.round(sec * 1000);
      return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(
        Math.floor(ms / 60000) % 60
      ).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')},${String(
        ms % 1000
      ).padStart(3, '0')}`;
    };
    const srtContent = input.clips
      .filter((c) => c.text?.trim())
      .map((c, i) => `${i + 1}\n${srtTime(c.startSec)} --> ${srtTime(c.startSec + c.durationSec)}\n${c.text}\n`)
      .join('\n');

    const hasBlendOverlays = input.clips.some(
      (c) => c.blendMode && c.blendMode !== 'normal'
    );

    return {
      fcpxmlContent,
      edlContent,
      srtContent,
      exportedFileCount: input.clips.length,
      timebase: {
        fps: rate.fps,
        numerator,
        denominator,
        frameDuration: rate.fcpxmlFrameDuration,
        tcFormat: 'NDF',
      },
      instructions:
        'Import timeline.fcpxml in DaVinci Resolve. Keep the media folders beside the timeline. Timecode is Non-Drop Frame (NDF) at ' +
        rate.label +
        '. EDL contains the primary video track only.' +
        (hasBlendOverlays
          ? ' Note: overlay blend modes are preserved in Shotgraph MP4 exports and recorded in manifest.json; FCPXML v1.10 clips do not reconstruct custom blend modes automatically.'
          : ''),
    };
  },
};
