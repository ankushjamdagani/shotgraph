import { randomInt } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { executeProcess } from '../runners/base.js';
import { detectImageFormat, ImagePipelineError } from './imageMediaPipeline.js';
import type { ImageGenerationRequest, ImageProvider } from './imageProviders.js';
import { localRuntimeOrigin, runtimeSignal } from './localRuntime.js';

const dimensions: Record<string, [number, number]> = {
  '1:1': [512, 512], '16:9': [512, 288], '9:16': [288, 512],
  '4:3': [512, 384], '3:4': [384, 512], '3:2': [576, 384], '2:3': [384, 576],
  '4:5': [384, 480], '5:4': [480, 384], '21:9': [672, 288],
};
const capabilities = {
  textToImage: true, imageToImage: false, multiReference: false,
  maxVariations: 1, aspectRatios: Object.keys(dimensions),
};
const bonsaiBackend = 'bonsai-binary-mlx';
const bonsaiOrigin = () => localRuntimeOrigin(process.env.STUDIO_BONSAI_URL, 'http://127.0.0.1:8000');

type LocalImageModel = {
  id: string;
  label: string;
  setup: string;
  check: () => Promise<boolean>;
  render: (input: { prompt: string; width: number; height: number; seed: number; signal: AbortSignal }) => Promise<Buffer>;
};

async function kleinExecutable() {
  const configured = process.env.STUDIO_MFLUX_BIN?.trim();
  const candidates = configured
    ? (isAbsolute(configured) ? [configured] : [])
    : (process.env.PATH ?? '').split(delimiter).filter(isAbsolute).map(directory => join(directory, 'mflux-generate-flux2'));
  for (const executable of candidates) {
    if (await access(executable, constants.X_OK).then(() => true, () => false)) return executable;
  }
}

export function createLocalImageProviders(): ImageProvider[] {
  const models: LocalImageModel[] = [{
    id: 'bonsai', label: 'Bonsai Image 4B · MLX 1-bit',
    setup: 'Start PrismML Bonsai Image Demo in binary mode. Shotgraph checks its loopback backend on port 8000 by default.',
    async check() {
      const response = await fetch(bonsaiOrigin() + '/backends', { signal: runtimeSignal(1200), redirect: 'error' });
      return response.ok && (await response.json()).default === bonsaiBackend;
    },
    async render({ prompt, width, height, seed, signal }) {
      const response = await fetch(bonsaiOrigin() + '/generate', {
        method: 'POST', redirect: 'error', signal: runtimeSignal(300000, signal),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backend: bonsaiBackend, prompt, width, height, seed, steps: 4 }),
      });
      if (!response.ok) throw new ImagePipelineError('PROVIDER_ERROR', `Bonsai returned HTTP ${response.status}.`, 502, true);
      return Buffer.from(await response.arrayBuffer());
    },
  }, {
    id: 'klein', label: 'FLUX.2 Klein 4B · MLX 4-bit',
    setup: 'Install mflux for Apple Silicon. Put mflux-generate-flux2 on the server PATH or set STUDIO_MFLUX_BIN to its absolute path.',
    async check() { return Boolean(await kleinExecutable()); },
    async render({ prompt, width, height, seed, signal }) {
      const executable = await kleinExecutable();
      if (!executable) throw new ImagePipelineError('PROVIDER_ERROR', 'The mflux executable is unavailable.', 503);
      const directory = await mkdtemp(join(tmpdir(), 'shotgraph-klein-'));
      const output = join(directory, 'frame.png');
      try {
        const result = await executeProcess(executable, [
          '--model', 'flux2-klein-4b', '--quantize', '4', '--steps', '4', '--prompt=' + prompt,
          '--width', String(width), '--height', String(height), '--seed', String(seed), '--output', output,
        ], { cwd: directory, timeoutMs: 600000, signal });
        if (result.exitCode !== 0) throw new ImagePipelineError('PROVIDER_ERROR', 'Klein generation failed. Check the mflux installation and model weights.', 502, true);
        return await readFile(output);
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  }];
  return models.map(model => new LocalImageProvider(model));
}

// Queue across both local image providers so their renders do not compete for shared memory.
let localImageTail: Promise<unknown> = Promise.resolve();
class LocalImageProvider implements ImageProvider {
  readonly modelPolicy = 'catalog';
  readonly capabilities = capabilities;
  constructor(private readonly model: LocalImageModel) {}
  get id() { return this.model.id; }
  get label() { return this.model.label; }
  get defaultModelId() { return this.model.id + '-4b'; }
  get models() { return [{ id: this.defaultModelId, label: this.label, note: 'Local text to image, one preview at a time' }]; }

  async availability() {
    const ready = process.platform === 'darwin' && process.arch === 'arm64' && await this.model.check().catch(() => false);
    return ready ? { status: 'ready' as const } : { status: 'unavailable' as const, reason: this.model.setup };
  }

  async generate(request: ImageGenerationRequest, abortSignal: AbortSignal) {
    if (request.modelId && request.modelId !== this.defaultModelId) throw new ImagePipelineError('INVALID_INPUT', 'Select a supported local image model.');
    if (request.referenceImagePaths?.length) throw new ImagePipelineError('INVALID_INPUT', 'This local provider accepts text prompts only.');
    const run = localImageTail.then(async () => {
      abortSignal.throwIfAborted();
      const availability = await this.availability();
      if (availability.status !== 'ready') throw new ImagePipelineError('PROVIDER_ERROR', availability.reason, 503);
      const [width, height] = dimensions[request.aspectRatio ?? '1:1'] ?? dimensions['1:1'];
      const seed = request.seed === undefined ? randomInt(0x80000000) : request.seed % 0x80000000;
      const bytes = await this.model.render({ prompt: request.prompt, width, height, seed, signal: abortSignal });
      const format = detectImageFormat(bytes);
      if (!format) throw new ImagePipelineError('PROVIDER_ERROR', 'The local runtime returned an invalid image.', 502);
      return { providerId: this.id, modelId: this.defaultModelId, images: [{ bytes, mimeType: format.mimeType, seed }] };
    });
    localImageTail = run.catch(() => undefined);
    return run;
  }
}
