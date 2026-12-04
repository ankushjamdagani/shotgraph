import { executeProcess, RunOptions, RunResult } from './base.js';
import * as fs from 'fs/promises';
import * as path from 'path';

export interface SilenceGap {
  startSec: number;
  endSec: number;
  durationSec: number;
}

/**
 * FFmpeg and yt-dlp Local Media Processing Engine
 */
export class MediaRunner {
  /**
   * Downloads a reference video using yt-dlp.
   */
  static async downloadReference(
    url: string,
    outputDir: string,
    options: RunOptions = {}
  ): Promise<{ outputPath: string; runResult: RunResult }> {
    const template = path.join(outputDir, '%(title).50s [%(id)s].%(ext)s');
    const args = ['-f', 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best', '-o', template, url];

    const runResult = await executeProcess('yt-dlp', args, {
      cwd: outputDir,
      timeoutMs: options.timeoutMs ?? 180000,
      onStdoutChunk: options.onStdoutChunk,
      onStderrChunk: options.onStderrChunk,
    });

    if (runResult.exitCode !== 0) {
      throw new Error(`yt-dlp download failed: ${runResult.stderr || runResult.stdout}`);
    }

    return { outputPath: outputDir, runResult };
  }

  /**
   * Extracts keyframes from a video file at a specified interval for AI visual analysis.
   */
  static async extractKeyframes(
    videoPath: string,
    outputDir: string,
    fps = 1, // 1 frame per second
    options: RunOptions = {}
  ): Promise<{ framePattern: string; runResult: RunResult }> {
    const framePattern = path.join(outputDir, 'frame_%04d.jpg');
    const args = ['-y', '-i', videoPath, '-vf', `fps=${fps},scale=720:-1`, '-q:v', '2', framePattern];

    const runResult = await executeProcess('ffmpeg', args, {
      cwd: outputDir,
      timeoutMs: options.timeoutMs ?? 120000,
      onStderrChunk: options.onStderrChunk,
    });

    if (runResult.exitCode !== 0) {
      throw new Error(`FFmpeg frame extraction failed: ${runResult.stderr}`);
    }

    return { framePattern, runResult };
  }

  /**
   * Detects silent dead air gaps in speech audio using FFmpeg silencedetect.
   */
  static async detectSilence(
    audioOrVideoPath: string,
    noiseDb = -30,
    minDurationSec = 0.5,
    options: RunOptions = {}
  ): Promise<SilenceGap[]> {
    const args = [
      '-i',
      audioOrVideoPath,
      '-af',
      `silencedetect=noise=${noiseDb}dB:d=${minDurationSec}`,
      '-f',
      'null',
      '-',
    ];

    const runResult = await executeProcess('ffmpeg', args, {
      timeoutMs: options.timeoutMs ?? 60000,
    });

    const output = runResult.stderr;
    const gaps: SilenceGap[] = [];

    const startMatches = [...output.matchAll(/silence_start: ([\d.]+)/g)];
    const endMatches = [...output.matchAll(/silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g)];

    for (let i = 0; i < Math.min(startMatches.length, endMatches.length); i++) {
      const start = parseFloat(startMatches[i][1]);
      const end = parseFloat(endMatches[i][1]);
      const duration = parseFloat(endMatches[i][2]);
      gaps.push({ startSec: start, endSec: end, durationSec: duration });
    }

    return gaps;
  }

  /**
   * Trims media losslessly / fast between start and end timestamps.
   */
  static async trimMedia(
    inputPath: string,
    outputPath: string,
    startSec: number,
    durationSec: number,
    options: RunOptions = {}
  ): Promise<{ outputPath: string; runResult: RunResult }> {
    const args = [
      '-y',
      '-ss',
      startSec.toString(),
      '-i',
      inputPath,
      '-t',
      durationSec.toString(),
      '-c',
      'copy',
      outputPath,
    ];

    const runResult = await executeProcess('ffmpeg', args, {
      timeoutMs: options.timeoutMs ?? 60000,
    });

    if (runResult.exitCode !== 0) {
      throw new Error(`FFmpeg trim failed: ${runResult.stderr}`);
    }

    return { outputPath, runResult };
  }

  /**
   * Speech-triggered audio ducking & EBU R128 loudness mastering:
   * Uses FFmpeg sidechaincompress so music/ambience ducks dynamically under voice activity,
   * then normalizes to the target LUFS.
   */
  static async duckAndMasterAudio(
    voiceWavPath: string,
    musicWavPath: string,
    outputWavPath: string,
    duckDb = 15,
    targetLufs = -14,
    options: RunOptions = {}
  ): Promise<{ outputPath: string; runResult: RunResult }> {
    const ratio = Math.min(20, Math.max(2, Math.round(duckDb / 2)));
    const filter = `[0:a]asplit=2[voice_mix][voice_sc];[1:a][voice_sc]sidechaincompress=threshold=0.02:ratio=${ratio}:attack=25:release=300[ducked_music];[voice_mix][ducked_music]amix=inputs=2:duration=longest:normalize=0[mixed];[mixed]loudnorm=I=${targetLufs}:TP=-1.5:LRA=11[out]`;

    const args = [
      '-y',
      '-i',
      voiceWavPath,
      '-i',
      musicWavPath,
      '-filter_complex',
      filter,
      '-map',
      '[out]',
      outputWavPath,
    ];

    const runResult = await executeProcess('ffmpeg', args, {
      timeoutMs: options.timeoutMs ?? 120000,
    });

    if (runResult.exitCode !== 0) {
      throw new Error(`FFmpeg audio mastering failed: ${runResult.stderr}`);
    }

    return { outputPath: outputWavPath, runResult };
  }

  /**
   * Measures integrated loudness (LUFS), loudness range (LRA), and true peak (dBTP)
   * using FFmpeg's EBU R128 loudnorm analyzer.
   */
  static async measureAudioLoudness(
    audioOrVideoPath: string,
    options: RunOptions = {}
  ): Promise<{ integratedLufs: number; truePeakDb: number; lra: number } | undefined> {
    const args = [
      '-v',
      'info',
      '-i',
      audioOrVideoPath,
      '-af',
      'loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json',
      '-f',
      'null',
      '-',
    ];
    const runResult = await executeProcess('ffmpeg', args, {
      timeoutMs: options.timeoutMs ?? 60000,
    });
    if (runResult.exitCode !== 0) return undefined;
    const match = runResult.stderr.match(/\{[\s\S]*"input_i"\s*:[\s\S]*\}/);
    if (!match) return undefined;
    try {
      const parsed = JSON.parse(match[0]);
      const integratedLufs = Number(parsed.input_i);
      const truePeakDb = Number(parsed.input_tp);
      const lra = Number(parsed.input_lra);
      if (!Number.isFinite(integratedLufs) || !Number.isFinite(truePeakDb)) return undefined;
      return {
        integratedLufs,
        truePeakDb,
        lra: Number.isFinite(lra) ? lra : 0,
      };
    } catch {
      return undefined;
    }
  }

  /**
   * Synthesizes a procedural 48kHz stereo WAV room-tone/ambience bed with
   * timecoded Foley/stinger accents using FFmpeg lavfi sources.
   */
  static async synthesizeProceduralFoleyStem(
    cues: Array<{
      timestampSec?: number;
      timeSec?: number;
      type: string;
      intensity?: string;
      soundType?: string;
      pan?: 'left' | 'center' | 'right';
      gainDb?: number;
      levelDb?: number;
    }>,
    durationSec: number,
    outputWavPath: string,
    options: RunOptions & { silencePresent?: boolean } = {},
  ): Promise<{ outputPath: string; durationSec: number; runResult: RunResult }> {
    const safeDuration = Math.max(1, Math.min(120, Number(durationSec) || 5));
    await fs.mkdir(path.dirname(outputWavPath), { recursive: true });

    const bedDb = options.silencePresent ? -48 : -26;
    const inputs: string[] = [];
    const mixLabels: string[] = ['[bed]'];
    inputs.push(
      `anoisesrc=color=brown:amplitude=0.25:duration=${safeDuration},lowpass=f=${options.silencePresent ? 260 : 480},aformat=channel_layouts=stereo,volume=${bedDb}dB[bed]`,
    );

    const activeCues = cues
      .filter((c) => c.type === 'foley' || c.type === 'stinger')
      .slice(0, 8);

    activeCues.forEach((cue, idx) => {
      const tSec = Number(cue.timestampSec ?? cue.timeSec ?? 0);
      const delayMs = Math.max(0, Math.min(Math.round((safeDuration - 0.25) * 1000), Math.round(tSec * 1000)));
      const level = Math.max(-42, Math.min(-4, Number(cue.gainDb ?? cue.levelDb ?? (cue.intensity === 'strong' ? -8 : -16))));
      const panFilter =
        cue.pan === 'left'
          ? 'pan=stereo|c0=0.85*c0|c1=0.25*c0'
          : cue.pan === 'right'
            ? 'pan=stereo|c0=0.25*c0|c1=0.85*c0'
            : 'pan=stereo|c0=0.7*c0|c1=0.7*c0';
      const label = `cue${idx}`;
      if (cue.soundType === 'Chime') {
        inputs.push(
          `sine=frequency=880:duration=0.24,afade=t=in:st=0:d=0.005,afade=t=out:st=0.035:d=0.205,volume=${level}dB,${panFilter},adelay=${delayMs}|${delayMs}[${label}]`,
        );
      } else if (cue.type === 'stinger') {
        inputs.push(
          `sine=frequency=90:duration=0.45,afade=t=in:st=0:d=0.02,afade=t=out:st=0.1:d=0.35,volume=${level}dB,${panFilter},adelay=${delayMs}|${delayMs}[${label}]`,
        );
      } else {
        inputs.push(
          `anoisesrc=color=pink:amplitude=0.35:duration=0.22,bandpass=f=900:width_type=h:w=700,afade=t=in:st=0:d=0.015,afade=t=out:st=0.05:d=0.17,volume=${level}dB,${panFilter},adelay=${delayMs}|${delayMs}[${label}]`,
        );
      }
      mixLabels.push(`[${label}]`);
    });

    const filterComplex = `${inputs.join(';')};${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:normalize=0,apad,atrim=duration=${safeDuration}[out]`;
    const args = [
      '-v',
      'error',
      '-y',
      '-filter_complex',
      filterComplex,
      '-map',
      '[out]',
      '-ar',
      '48000',
      '-ac',
      '2',
      '-c:a',
      'pcm_s16le',
      outputWavPath,
    ];
    const runResult = await executeProcess('ffmpeg', args, {
      timeoutMs: options.timeoutMs ?? 60000,
    });
    if (runResult.exitCode !== 0) {
      throw new Error(`FFmpeg procedural foley synthesis failed: ${runResult.stderr}`);
    }
    return { outputPath: outputWavPath, durationSec: safeDuration, runResult };
  }
}
