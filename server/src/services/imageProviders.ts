import * as os from 'node:os';
import type { CliTelemetry } from '../runners/cliTelemetry.js';
import { z } from 'zod';
import { createLocalImageProviders } from './localImageProviders.js';
import { ATTR, recordEvent, recordOutput, recordPrompt, recordUsage, setAttrs, withSpan } from '../observability/trace.js';
import { getProviderPreferences } from './providerPreferences.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { nanoid } from 'nanoid';
import { runAntigravityCLI } from '../runners/antigravityRunner.js';
import { runCodexImage } from '../runners/codexRunner.js';
import { ComfyClient } from './comfyClient.js';
import { getAIProviders } from './aiProviders.js';
import { listWorkflows, runComfyImageWorkflow, type Workflow } from './comfyWorkflows.js';
import { containedPath } from './fileSafety.js';
import { ProjectService } from './projectService.js';
import { ImagePipelineError, detectImageFormat } from './imageMediaPipeline.js';

export interface ImageProviderCapabilities {
  textToImage: boolean;
  imageToImage: boolean;
  multiReference: boolean;
  maxVariations: number;
  aspectRatios: string[];
}

export interface ImageProviderAvailability {
  status: 'ready' | 'missing_credentials' | 'unavailable';
  reason?: string;
}

export interface ImageProviderModel {
  id: string;
  label: string;
  note?: string;
}

export interface ImageGenerationRequest {
  projectRoot: string;
  assetId: string;
  prompt: string;
  negativePrompt?: string;
  modelId: string;
  aspectRatio?: string;
  seed?: number;
  count?: number;
  referenceImagePaths?: string[];
  referenceStrength?: number;
  /** Project ComfyUI workflow to run; only used by the `comfyui` provider. */
  workflowId?: string;
}

/**
 * generationConfig for Gemini generateContent image models. Aspect ratio is sent as
 * `generationConfig.imageConfig.aspectRatio` (Gemini API image generation docs); only `gemini-*image*` models take
 * it, so it stays behind this capability check. Without it the model picks its own ratio (usually 1:1).
 */
export function geminiGenerationConfig(modelId: string, aspectRatio?: string) {
  const imageModel = /^gemini-.*image/i.test(modelId);
  return {
    responseModalities: ['IMAGE', 'TEXT'],
    ...(imageModel && aspectRatio ? { imageConfig: { aspectRatio } } : {}),
  };
}

export interface GeneratedImagePayload {
  bytes: Buffer;
  mimeType: string;
  seed?: number;
}

export interface ImageGenerationResult {
  images: GeneratedImagePayload[];
  providerId: string;
  modelId: string;
  responseModel?: string;
}

export interface ImageProvider {
  readonly id: string;
  readonly label: string;
  readonly defaultModelId: string;
  readonly modelPolicy: 'catalog' | 'cli_open' | 'workflow';
  readonly models: ReadonlyArray<ImageProviderModel>;
  readonly capabilities: ImageProviderCapabilities;
  availability(): Promise<ImageProviderAvailability>;
  generate(request: ImageGenerationRequest, abortSignal: AbortSignal): Promise<ImageGenerationResult>;
}

export function resolveModelForProvider(
  provider: ImageProvider,
  requested: string | null | undefined,
  source: 'explicit' | 'inherited',
  inheritedProviderId = provider.id,
): string {
  if (!requested) return provider.defaultModelId;
  const supported = requested === provider.defaultModelId || provider.modelPolicy === 'cli_open' ||
    (provider.modelPolicy === 'catalog' && provider.models.some(model => model.id === requested));
  if (inheritedProviderId === provider.id && supported) {
    return requested;
  }
  if (source === 'explicit') {
    throw new ImagePipelineError('INVALID_INPUT', `Model "${requested}" is not supported by image provider "${provider.id}".`);
  }
  recordEvent('model.resolve', { providerId: provider.id, requested, inheritedProviderId, modelId: provider.defaultModelId });
  return provider.defaultModelId;
}

export interface ImageProviderDescriptor {
  id: string;
  label: string;
  defaultModelId: string;
  models: ReadonlyArray<ImageProviderModel>;
  capabilities: ImageProviderCapabilities;
  availability: ImageProviderAvailability;
}

/**
 * Every image generation, from any route, becomes an `image.call` span with the exact prompt, negative prompt,
 * references, model and output summary. Wrapping at registration covers storyboard, asset and fallback paths.
 */
export function tracedImageProvider(provider: ImageProvider): ImageProvider {
  const traced = Object.create(provider) as ImageProvider;
  Object.defineProperty(traced, 'generate', {
    value: (request: ImageGenerationRequest, abortSignal: AbortSignal) =>
      withSpan(`image.call ${provider.id}`, 'image', { [ATTR.provider]: provider.id, [ATTR.model]: request.modelId, 'studio.asset.id': request.assetId, 'studio.image.aspect_ratio': request.aspectRatio, 'studio.image.seed': request.seed, 'studio.image.workflow_id': request.workflowId }, async span => {
        recordPrompt({ prompt: request.prompt, negative: request.negativePrompt, references: request.referenceImagePaths });
        const result = await provider.generate.call(provider, request, abortSignal);
        if (result.responseModel && result.responseModel !== 'default') setAttrs({ [ATTR.responseModel]: result.responseModel }, span);
        recordOutput({ providerId: result.providerId, modelId: result.modelId, images: result.images.map(image => ({ mimeType: image.mimeType, bytes: image.bytes.length, seed: image.seed })) }, span);
        return result;
      }),
  });
  return traced;
}

export class ImageProviderRegistry {
  private readonly providers = new Map<string, ImageProvider>();

  constructor(initial: ImageProvider[] = []) {
    for (const provider of initial) this.register(provider);
  }

  register(provider: ImageProvider): void {
    this.providers.set(provider.id, tracedImageProvider(provider));
  }

  get(providerId: string): ImageProvider {
    const provider = this.providers.get(providerId);
    if (!provider) {
      throw new ImagePipelineError('UNSUPPORTED_PROVIDER', `Unknown image provider: ${providerId}.`, 400);
    }
    return provider;
  }

  async listDescriptors(): Promise<ImageProviderDescriptor[]> {
    const out: ImageProviderDescriptor[] = [];
    for (const provider of this.providers.values()) {
      out.push({
        id: provider.id,
        label: provider.label,
        defaultModelId: provider.defaultModelId,
        models: provider.models,
        capabilities: provider.capabilities,
        availability: await provider.availability(),
      });
    }
    return out;
  }
}

async function geminiResponseError(response: Response): Promise<ImagePipelineError> {
  const text = await response.text().catch(() => '');
  const payload = z.object({
    error: z.object({
      status: z.string().optional(),
      message: z.string().optional(),
      details: z.array(z.unknown()).optional(),
    }),
  }).safeParse(parseJson(text));
  const error = payload.success ? payload.data.error : undefined;
  const message = error?.message || text || response.statusText;
  const retryDelay = error?.details?.flatMap(detail => {
    if (!detail || typeof detail !== 'object' || !('retryDelay' in detail)) return [];
    return typeof detail.retryDelay === 'string' && /^\d+(?:\.\d+)?s$/.test(detail.retryDelay) ? [detail.retryDelay] : [];
  })[0];
  const retryAfter = response.headers.get('retry-after');
  const retryDelaySec = retryDelay ? parseFloat(retryDelay)
    : retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : undefined;
  const quota = response.status === 429;
  const summary = quota
    ? `Gemini image quota exceeded${retryDelaySec === undefined ? '' : `, retry in ${Math.ceil(retryDelaySec)}s`}. Choose another image provider to continue.`
    : `Gemini image request failed (${response.status})${message ? `: ${message.trim().split(/\r?\n/, 1)[0]}` : '.'}`;
  return Object.assign(new ImagePipelineError(quota ? 'QUOTA_EXHAUSTED' : 'PROVIDER_ERROR', summary,
    quota ? 429 : 502, quota || response.status >= 500,
    { status: error?.status ?? response.status, message, retryDelaySec }), { providerBody: parseJson(text) ?? text });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export class GeminiImageProvider implements ImageProvider {
  readonly modelPolicy = 'catalog';
  readonly id = 'gemini';
  readonly label = 'Google Gemini';
  readonly models: ReadonlyArray<ImageProviderModel>;
  readonly defaultModelId: string;

  constructor() {
    const builtInModels = [
      { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image' },
      { id: 'gemini-3-pro-image-preview', label: 'Gemini 3 Pro Image Preview' },
    ];
    const configuredIds = [...new Set((process.env.GEMINI_IMAGE_MODELS ?? '').split(',')
      .map(id => id.trim()).filter(id => id && !id.startsWith('imagen-')))];
    this.models = configuredIds.length
      ? configuredIds.map(id => builtInModels.find(model => model.id === id) ?? { id, label: id })
      : builtInModels;
    this.defaultModelId = this.models[0].id;
  }

  readonly capabilities: ImageProviderCapabilities = {
    textToImage: true,
    imageToImage: true,
    multiReference: true,
    maxVariations: 4,
    aspectRatios: ['1:1', '3:4', '4:3', '16:9', '9:16'],
  };

  async availability(): Promise<ImageProviderAvailability> {
    if (!process.env.GEMINI_API_KEY?.trim()) {
      return { status: 'missing_credentials', reason: 'Set GEMINI_API_KEY on the server to use Gemini image generation.' };
    }
    return { status: 'ready' };
  }

  async generate(request: ImageGenerationRequest, abortSignal: AbortSignal): Promise<ImageGenerationResult> {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      throw new ImagePipelineError('MISSING_CREDENTIALS', 'GEMINI_API_KEY is not configured.', 503);
    }
    const count = Math.max(1, Math.min(4, request.count ?? 1));
    const modelId = request.modelId || this.defaultModelId;
    const images: GeneratedImagePayload[] = [];

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
    const refParts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
    for (const relPath of request.referenceImagePaths ?? []) {
      const abs = containedPath(request.projectRoot, relPath);
      const raw = await fs.readFile(abs).catch(() => null);
      if (!raw) continue;
      const fmt = detectImageFormat(raw);
      if (fmt) refParts.push({ inlineData: { mimeType: fmt.mimeType, data: raw.toString('base64') } });
    }
    let responseModel: string | undefined;
    let inputTokens = 0;
    let outputTokens = 0;
    let outputImageTokens = 0;
    let hasCompleteOutputBreakdown = true;
    let hasInputTokens = false;
    let hasOutputTokens = false;
    try {
      for (let i = 0; i < count; i += 1) {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
          signal: abortSignal,
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [...refParts, { text: request.prompt }] }],
            generationConfig: geminiGenerationConfig(modelId, request.aspectRatio),
          }),
        });
        if (!response.ok) throw await geminiResponseError(response);
        const payload = (await response.json()) as {
          modelVersion?: string;
          candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { data: string; mimeType?: string } }> } }>;
          usageMetadata?: {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            candidatesTokensDetails?: Array<{ modality: string; tokenCount: number }>;
          };
        };
        responseModel = payload.modelVersion ?? responseModel;
        if (typeof payload.usageMetadata?.promptTokenCount === 'number') {
          inputTokens += payload.usageMetadata.promptTokenCount;
          hasInputTokens = true;
        }
        if (typeof payload.usageMetadata?.candidatesTokenCount === 'number') {
          outputTokens += payload.usageMetadata.candidatesTokenCount;
          hasOutputTokens = true;
          const details = payload.usageMetadata.candidatesTokensDetails;
          if (details && details.every(item => item.modality === 'IMAGE' || item.modality === 'TEXT')
            && details.reduce((sum, item) => sum + item.tokenCount, 0) === payload.usageMetadata.candidatesTokenCount) {
            outputImageTokens += details.filter(item => item.modality === 'IMAGE').reduce((sum, item) => sum + item.tokenCount, 0);
          } else {
            hasCompleteOutputBreakdown = false;
          }
        } else {
          hasCompleteOutputBreakdown = false;
        }
        const part = payload.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
        if (part?.inlineData?.data) {
          images.push({
            bytes: Buffer.from(part.inlineData.data, 'base64'),
            mimeType: part.inlineData.mimeType || 'image/png',
            seed: typeof request.seed === 'number' ? request.seed + i : undefined,
          });
        }
      }
    } finally {
      setAttrs({
        [ATTR.responseModel]: responseModel,
        [ATTR.outputImageTokens]: hasCompleteOutputBreakdown && hasOutputTokens ? outputImageTokens : undefined,
      });
      if (hasInputTokens || hasOutputTokens) {
        recordUsage({
          ...(hasInputTokens ? { input: inputTokens } : {}),
          ...(hasOutputTokens ? { output: outputTokens } : {}),
        });
      }
    }

    if (!images.length) {
      throw new ImagePipelineError('EMPTY_OUTPUT', 'Gemini did not return any image bytes.', 502, true);
    }
    return { images, providerId: this.id, modelId, responseModel };
  }
}

/** Where the command line tools keep what they draw, when they do not copy it to where they were asked to. */
const CLI_IMAGE_HOMES = [path.join(os.homedir(), '.gemini'), path.join(os.homedir(), '.codex'), os.tmpdir()];

/**
 * The image a tool says it saved. Only a file in the project or in a folder of the tools counts, and never one of the
 * pictures it was given: its answer is text a model wrote, which may name any file on this computer.
 */
async function imageNamedByCli(text: string, projectRoot: string, given: string[]): Promise<string | null> {
  const real = (file: string) => fs.realpath(file).catch(() => null);
  const homes = (await Promise.all([projectRoot, ...CLI_IMAGE_HOMES].map(real))).filter((home) => home !== null);
  const refused = await Promise.all(given.map(real));
  const named = text.match(/(?:file:\/\/)?(?:\/[^\s"'`<>]+|[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp))/gi) ?? [];
  for (const match of named.reverse()) {
    const raw = match.replace(/^file:\/\//i, '').trim();
    if (!/\.(?:png|jpe?g|webp)$/i.test(raw)) continue;
    const file = await real(path.resolve(projectRoot, raw));
    if (file && !refused.includes(file) && homes.some((home) => file.startsWith(home + path.sep))) return file;
  }
  return null;
}

type CliImageRunner = (prompt: string, options: { cwd: string; signal: AbortSignal; timeoutMs: number; model?: string; referenceImages: string[] }) => Promise<{ text: string } & CliTelemetry>;

export class HeadlessCliImageProvider implements ImageProvider {
  readonly modelPolicy = 'cli_open';
  readonly defaultModelId = 'default';
  readonly models: ReadonlyArray<ImageProviderModel>;

  constructor(
    readonly id = 'antigravity-cli',
    readonly label = 'Antigravity CLI (Headless)',
    private readonly run: CliImageRunner = (prompt, { referenceImages: _references, ...options }) =>
      runAntigravityCLI(prompt, { ...options, mode: 'auto' }),
  ) {
    this.models = [{ id: 'default', label: 'Default CLI Image Agent', note: 'Invokes headless CLI with project-contained output path' }];
  }
  readonly capabilities: ImageProviderCapabilities = {
    textToImage: true,
    imageToImage: true,
    multiReference: true,
    maxVariations: 4,
    aspectRatios: ['1:1', '3:4', '4:3', '16:9', '9:16'],
  };

  async availability(): Promise<ImageProviderAvailability> {
    return { status: 'ready' };
  }

  async generate(request: ImageGenerationRequest, abortSignal: AbortSignal): Promise<ImageGenerationResult> {
    const count = Math.max(1, Math.min(4, request.count ?? 1));
    const images: GeneratedImagePayload[] = [];
    let responseModel: string | undefined;
    const usage: NonNullable<CliTelemetry['usage']> = {};
    const safeAssetId = request.assetId.replace(/[^a-zA-Z0-9_-]/g, '_');

    for (let i = 0; i < count; i += 1) {
      const tmpRel = path.posix.join('assets', 'library', safeAssetId, `cli_tmp_${nanoid(6)}.png`);
      const tmpAbs = containedPath(request.projectRoot, tmpRel);
      await fs.mkdir(path.dirname(tmpAbs), { recursive: true });
      const given = (request.referenceImagePaths ?? []).map((p) => containedPath(request.projectRoot, p));
      const refLines = given.map((p) => `- Reference image: ${p}`).join('\n');
      const cliPrompt = [
        `Generate a single image and copy/save the final image file directly to: ${tmpAbs}`,
        `Wait for image generation to finish and ensure ${tmpAbs} exists on disk before replying. Reply with only the saved file path.`,
        request.aspectRatio ? `Aspect ratio: ${request.aspectRatio}` : '',
        refLines,
        `Prompt: ${request.prompt}`,
        request.negativePrompt ? `Avoid: ${request.negativePrompt}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      try {
        const { text, model, usage: reported } = await this.run(cliPrompt, {
          cwd: request.projectRoot,
          signal: abortSignal,
          timeoutMs: 240000,
          referenceImages: given,
          ...(request.modelId && request.modelId !== 'default' ? { model: request.modelId } : {}),
        });
        responseModel = model ?? responseModel;
        for (const key of ['input', 'output', 'total'] as const) {
          const count = reported?.[key];
          if (count !== undefined) usage[key] = (usage[key] ?? 0) + count;
        }
        recordUsage(usage);
        let bytes = await fs.readFile(tmpAbs).catch(() => null);
        let format = bytes ? detectImageFormat(bytes) : null;
        if (!format) {
          const fallbackPath = await imageNamedByCli(text, request.projectRoot, given);
          if (fallbackPath) {
            bytes = await fs.readFile(fallbackPath).catch(() => null);
            format = bytes ? detectImageFormat(bytes) : null;
          }
        }
        if (!bytes || !format) {
          // The CLI narrates first and states the cause last (capacity, safety filter), so keep the tail.
          const output = text.trim();
          const detail = output.length > 240 ? '…' + output.slice(-240) : output;
          const quota = /exhausted your capacity|quota will reset after ([\dhms]+)/i.exec(output);
          if (quota) {
            const reset = /reset after ([\dhms]+)/i.exec(output)?.[1];
            throw Object.assign(new ImagePipelineError(
              'QUOTA_EXHAUSTED',
              `This image model's quota is used up${reset ? ` (resets in ${reset})` : ''}. Choose another frame model and try again.`,
              429,
            ), { providerBody: output });
          }
          throw Object.assign(new ImagePipelineError(
            'EMPTY_OUTPUT',
            detail
              ? `Headless CLI did not produce a valid image file (${detail}).`
              : 'Headless CLI did not produce a valid image file at the target path.',
            502,
          ), { providerBody: output });
        }
        images.push({
          bytes,
          mimeType: format.mimeType,
          seed: typeof request.seed === 'number' ? request.seed + i : undefined,
        });
      } finally {
        await fs.rm(tmpAbs, { force: true }).catch(() => {});
      }
    }

    return { images, providerId: this.id, modelId: request.modelId || this.defaultModelId, responseModel };
  }
}

export class ComfyImageProvider implements ImageProvider {
  readonly modelPolicy = 'workflow';
  readonly id = 'comfyui';
  readonly label = 'ComfyUI (Local / Server)';
  readonly defaultModelId = 'default';
  readonly models: ReadonlyArray<ImageProviderModel> = [
    { id: 'default', label: 'Configured Image Workflow', note: 'Runs project ComfyUI image workflow' },
  ];
  readonly capabilities: ImageProviderCapabilities = {
    textToImage: true,
    imageToImage: true,
    multiReference: false,
    maxVariations: 4,
    aspectRatios: ['1:1', '3:4', '4:3', '16:9', '9:16'],
  };

  async availability(): Promise<ImageProviderAvailability> {
    try {
      const cfg = await getAIProviders();
      if (!cfg.comfyEndpoint) return { status: 'unavailable', reason: 'No ComfyUI endpoint configured.' };
      await new ComfyClient(cfg.comfyEndpoint).inspect(AbortSignal.timeout(2_000));
      return { status: 'ready' };
    } catch {
      return { status: 'unavailable', reason: 'ComfyUI is not reachable. Start or connect the runtime.' };
    }
  }

  async generate(
    request: ImageGenerationRequest,
    abortSignal: AbortSignal,
  ): Promise<ImageGenerationResult> {
    const modelId = resolveModelForProvider(this, request.modelId, 'explicit');
    const project = await ProjectService.loadProject(request.projectRoot);
    const preferences = await getProviderPreferences();
    const workflows = (await listWorkflows(project)).filter((workflow): workflow is Workflow => {
      if (!workflow || workflow.kind !== 'image') return false;
      const access = preferences.models['workflow:' + workflow.id];
      return !access || (access.enabled && access.allowed.includes('Image'));
    });
    if (workflows.length === 0) {
      throw new ImagePipelineError(
        'NO_COMFY_WORKFLOW',
        'No ComfyUI image workflow is configured. Import one in Settings → AI Providers, then choose it here.',
        400,
      );
    }
    const workflow = request.workflowId
      ? workflows.find((candidate) => candidate.id === request.workflowId)
      : workflows.find(candidate => 'workflow:' + candidate.id === preferences.defaults.Image) ?? workflows[0];
    if (!workflow) {
      throw new ImagePipelineError(
        'COMFY_WORKFLOW_NOT_FOUND',
        'The selected ComfyUI image workflow is no longer available. Choose another workflow.',
        400,
      );
    }

    const count = Math.max(1, Math.min(4, request.count ?? 1));
    const referencePath = request.referenceImagePaths?.[0];
    const images: GeneratedImagePayload[] = [];
    for (let index = 0; index < count; index += 1) {
      const seed =
        typeof request.seed === 'number'
          ? request.seed + index
          : Math.floor(Math.random() * 2 ** 32);
      const result = await runComfyImageWorkflow({
        projectRoot: request.projectRoot,
        workflow,
        prompt: request.prompt,
        negativePrompt: request.negativePrompt,
        ...(referencePath ? { referencePath } : {}),
        seed,
        ...(request.aspectRatio ? { aspectRatio: request.aspectRatio } : {}),
        signal: abortSignal,
      });
      images.push({ bytes: result.bytes, mimeType: result.mimeType, seed: result.seed });
    }
    return {
      images,
      providerId: this.id,
      modelId,
      responseModel: modelId,
    };
  }
}

export class ExternalPromptImageProvider implements ImageProvider {
  readonly modelPolicy = 'catalog';
  readonly id = 'external';
  readonly label = 'External Generator (Prompt Copy + Import)';
  readonly defaultModelId = 'midjourney';
  readonly models: ReadonlyArray<ImageProviderModel> = [
    { id: 'midjourney', label: 'Midjourney' },
    { id: 'flux', label: 'Flux' },
    { id: 'generic', label: 'Generic Prompt' },
  ];
  readonly capabilities: ImageProviderCapabilities = {
    textToImage: false,
    imageToImage: false,
    multiReference: false,
    maxVariations: 1,
    aspectRatios: ['1:1', '3:4', '4:3', '16:9', '9:16'],
  };

  async availability(): Promise<ImageProviderAvailability> {
    return { status: 'ready' };
  }

  async generate(): Promise<ImageGenerationResult> {
    throw new ImagePipelineError('EXTERNAL_ONLY', 'External provider synthesizes copyable prompts; import the resulting image instead.', 400);
  }
}

export function createRuntimeImageRegistry(): ImageProviderRegistry {
  return new ImageProviderRegistry([
    ...createLocalImageProviders(),
    new ComfyImageProvider(),
    new GeminiImageProvider(),
    new HeadlessCliImageProvider(),
    new HeadlessCliImageProvider('chatgpt', 'ChatGPT (Codex CLI)', (prompt, { referenceImages, ...options }) =>
      runCodexImage(prompt, { ...options, referenceImages })),
    new ExternalPromptImageProvider(),
  ]);
}
