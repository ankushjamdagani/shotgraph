import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { VoiceProvider, VoiceSynthesisRequest } from './voiceProviders.js';
import type { VoiceProviderAvailability } from '../domain/voiceContracts.js';

const run = promisify(execFile);

export function parseSystemVoices(output: string) {
  return output.split(/\r?\n/).flatMap(row => {
    const match = /^\s*(.+?)\s+([a-z]{2,3}[_-][A-Z]{2})\s+#/.exec(row);
    return match ? [{ id: match[1], name: match[1], languages: [match[2].replace('_', '-')] }] : [];
  });
}

export class SystemVoiceProvider implements VoiceProvider {
  readonly id = 'system';
  readonly label = 'Scratch (macOS)';
  readonly defaultModelId = 'say';
  readonly adapterVersion = 'say-wav-1';
  readonly models = [{ id: 'say', label: 'Scratch (macOS)' }];
  readonly capabilities = {
    direction: false, preview: true, cloning: false, streaming: false, multiSpeaker: false,
    supportedLanguages: ['en-US'], maxInputChars: 12000, previewMaxChars: 500,
  } satisfies VoiceProvider['capabilities'];

  async availability(): Promise<VoiceProviderAvailability> {
    if (process.platform !== 'darwin') return { status: 'unsupported_platform', reason: 'Requires macOS.' };
    try {
      await Promise.all([run('say', ['-v', '?'], { timeout: 5000 }), run('ffmpeg', ['-version'], { timeout: 5000 })]);
      return { status: 'ready' };
    } catch {
      return { status: 'unavailable', reason: 'Requires say and ffmpeg on PATH.' };
    }
  }

  async listVoices() {
    if (process.platform !== 'darwin') return [];
    return parseSystemVoices((await run('say', ['-v', '?'], { timeout: 5000 })).stdout);
  }

  async synthesize(request: VoiceSynthesisRequest, signal: AbortSignal) {
    if (process.platform !== 'darwin') throw new Error('Scratch voice requires macOS.');
    const dir = await mkdtemp(join(tmpdir(), 'shotgraph-say-'));
    try {
      const options = { cwd: dir, timeout: request.timeoutMs, signal };
      await writeFile(join(dir, 'line.txt'), request.transcript);
      await run('say', ['-v', request.voiceId, '-o', 'line.aiff', '-f', 'line.txt'], options);
      await run('ffmpeg', ['-nostdin', '-v', 'error', '-i', 'line.aiff', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', 'line.wav'], options);
      return { audioBytes: await readFile(join(dir, 'line.wav')), mimeType: 'audio/wav',
        sampleRate: 24000, channels: 1, adapterVersion: this.adapterVersion };
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}
