import { mediaRate, positiveNumber, type ProbedVideo } from '../domain/mediaInfo.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { executeProcess } from '../runners/base.js';
import { containedPath } from './fileSafety.js';
const exec = promisify(execFile);
export async function probeMedia(file: string) {
    return (await inspectMedia(file)).info;
}

async function inspectMedia(file: string) {
    const run = await executeProcess('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file], { timeoutMs: 30000 });
    if (run.exitCode)
        throw new Error('Media could not be read. Install FFmpeg and use a supported video or audio file.');
    const data = JSON.parse(run.stdout);
    const stream = data.streams.find((item: any) => item.codec_type === 'video' && !item.disposition?.attached_pic);
    const duration = Number(data.format?.duration || 0);
    const video: ProbedVideo | undefined = stream ? {
        codec: typeof stream.codec_name === 'string' ? stream.codec_name : undefined,
        width: positiveNumber(stream.width), height: positiveNumber(stream.height),
        fps: mediaRate(stream.avg_frame_rate) ?? mediaRate(stream.r_frame_rate),
        displayAspectRatio: mediaRate(stream.display_aspect_ratio), durationSec: positiveNumber(duration),
    } : undefined;
    const info = { duration, hasVideo: Boolean(stream), hasAudio: data.streams.some((s: any) => s.codec_type === 'audio'), video };
    const singleH264 = data.streams.length === 1 && stream?.codec_name === 'h264' && stream?.pix_fmt === 'yuv420p'
        && stream?.codec_tag_string === 'avc1' && Number(stream.start_time) === 0 && !stream.side_data_list?.length
        && Math.abs(Number(stream.duration) - duration) < 0.001;
    return { info, singleH264 };
}
export async function computeAudioWaveform(filePath: string): Promise<number[]> {
    const waveform: number[] = [];
    const { stdout } = await exec('ffmpeg', ['-v', 'error', '-i', filePath, '-vn', '-ac', '1', '-ar', '1000', '-f', 'f32le', 'pipe:1'], { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, timeout: 30000 });
    const samples = Math.floor(stdout.length / 4);
    const step = Math.max(1, Math.ceil(samples / 120));
    for (let i = 0; i < samples; i += step) {
        let peak = 0;
        for (let j = i; j < Math.min(samples, i + step); j++)
            peak = Math.max(peak, Math.abs(stdout.readFloatLE(j * 4)));
        waveform.push(Number(peak.toFixed(4)));
    }
    return waveform;
}

export async function importMedia(root: string, bytes: Buffer, filename: string, start: number, duration: number, options: { preserveAlpha?: boolean } = {}) {
    const id = crypto.randomUUID();
    const ext = path.extname(filename).toLowerCase();
    if (!['.mp4', '.mov', '.webm', '.mkv', '.wav', '.mp3', '.m4a', '.png', '.jpg', '.jpeg', '.webp'].includes(ext))
        throw Object.assign(new Error('Unsupported media type'), { statusCode: 400 });
    const source = containedPath(root, `raw_footage/${id}${ext}`);
    await fs.mkdir(path.dirname(source), { recursive: true });
    await fs.writeFile(source, bytes);
    const { info, singleH264 } = await inspectMedia(source);
    const image = ['.png', '.jpg', '.jpeg', '.webp'].includes(ext);
    if (!image && (!Number.isFinite(info.duration) || start < 0 || duration <= 0 || start + duration > info.duration + 0.1))
        throw Object.assign(new Error('Trim exceeds source duration. The original file was retained.'), { statusCode: 400 });
    const relative = image ? `raw_footage/${id}${ext}` : `assets/${info.hasVideo ? 'video_clips' : 'voice'}/${id}.${info.hasVideo ? options.preserveAlpha ? 'webm' : 'mp4' : 'wav'}`;
    const output = containedPath(root, relative);
    await fs.mkdir(path.dirname(output), { recursive: true });
    if (!image) {
        // Remux a complete, silent, browser-ready take. A trim still needs
        // frame-accurate decoding, as do rotation, alpha and codec changes.
        const intact = singleH264 && ext === '.mp4' && start === 0 && !options.preserveAlpha && Math.abs(info.duration - duration) < .001;
        const args = intact
            ? ['-y', '-i', source, '-map', '0:v:0', '-map_metadata', '-1', '-c:v', 'copy', '-movflags', '+faststart', output]
            : ['-y', '-ss', String(start), '-i', source, '-t', String(duration), ...(info.hasVideo ? options.preserveAlpha ? ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-c:a', 'libopus'] : ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart'] : ['-vn', '-c:a', 'pcm_s16le']), output];
        const run = await executeProcess('ffmpeg', args, { timeoutMs: 180000 });
        if (run.exitCode)
            throw new Error('Trim failed. The original file was retained.');
    }
    const processed = image ? info : await probeMedia(output);
    const waveform = info.hasAudio ? await computeAudioWaveform(output) : [];
    return { relative, source: path.relative(root, source), duration: image ? duration : processed.duration, hasVideo: processed.hasVideo, hasAudio: processed.hasAudio, video: !image && processed.video ? { ...processed.video, mediaUrl: relative } : undefined, waveform, image };
}
