import { priceFor } from '../observability/pricing.js';
import type { AiOutputMedia } from '../domain/aiActions.js';
import type { VoiceProviderDescriptor } from '../domain/voice.js';
import { DEFAULT_OLLAMA_MODEL, listOllamaModels } from '../runners/ollamaRunner.js';
import { takesPictures } from '../runners/modelRunner.js';
import { commandExists } from './cliExecutable.js';
import { listWorkflows, type Workflow } from './comfyWorkflows.js';
import type { ImageProviderDescriptor } from './imageProviders.js';
import type { FilmProject } from './projectService.js';
import { getProviderPreferences } from './providerPreferences.js';

export interface AiModelOption {
  id: string;
  label: string;
  output: AiOutputMedia;
  location: 'local' | 'hosted';
  available: boolean;
  reason?: string;
  cost?: string;
  modelName?: string;
  acceptsReference?: boolean;
}

export interface AiModelCatalog {
  models: AiModelOption[];
  defaultId?: string;
}

export interface AiModelCatalogSources {
  getPreferences: typeof getProviderPreferences;
  listOllama: typeof listOllamaModels;
  hasCommand: (command: string) => Promise<boolean>;
  listImageProviders: () => Promise<ImageProviderDescriptor[]>;
  listProjectWorkflows: (project: FilmProject) => Promise<Array<Workflow | undefined>>;
  listVoiceProviders: () => Promise<VoiceProviderDescriptor[]>;
}

const TEXT_ENGINES = [
  ['antigravity-cli', 'Antigravity CLI', () => process.env.AGY_BIN_PATH || 'agy'],
  ['codex-cli', 'Codex CLI', () => 'codex'],
  ['claude-cli', 'Claude CLI', () => 'claude'],
  ['ollama', 'Ollama', () => 'ollama'],
] as const;

const LOCAL_IMAGE_PROVIDERS = new Set(['bonsai', 'klein', 'comfyui', 'antigravity-cli', 'chatgpt']);
const LOCAL_VOICE_PROVIDERS = new Set(['system', 'kokoro']);

export function createDefaultAiModelCatalogSources(deps: {
  listImageProviders: () => Promise<ImageProviderDescriptor[]>;
  listVoiceProviders: () => Promise<VoiceProviderDescriptor[]>;
}): AiModelCatalogSources {
  return {
    getPreferences: getProviderPreferences,
    listOllama: listOllamaModels,
    hasCommand: (command) => commandExists(command),
    listImageProviders: deps.listImageProviders,
    listProjectWorkflows: listWorkflows,
    listVoiceProviders: deps.listVoiceProviders,
  };
}

function accessReason(
  access: { enabled: boolean; allowed: string[] } | undefined,
  output: AiOutputMedia,
): string | undefined {
  if (!access) return undefined;
  if (!access.enabled || !access.allowed.includes(output)) {
    return `Disabled for ${output.toLowerCase()} in AI Providers`;
  }
  return undefined;
}

/**
 * The Settings default for an output, else the first available model, so a fresh
 * install can run every action. The menu marks it Default; a model the user chose
 * for an action is never replaced by it.
 */
export function resolveDefault(models: readonly AiModelOption[], configured?: string): string | undefined {
  return configured ?? models.find((model) => model.available)?.id;
}

export async function getAiModelCatalog(
  project: FilmProject,
  output: AiOutputMedia,
  sources: AiModelCatalogSources,
): Promise<AiModelCatalog> {
  const preferences = await sources.getPreferences();

  if (output === 'Text') {
    let ollamaInstalled: string[] | null = null;
    let ollamaError = false;
    try {
      const result = await sources.listOllama();
      ollamaInstalled = result.installed ?? [];
    } catch {
      ollamaError = true;
    }

    const listed: AiModelOption[] = await Promise.all(
      TEXT_ENGINES.map(async ([engineId, baseLabel, getCommand]) => {
        const id = `engine:${engineId}`;
        const disabledReason = accessReason(preferences.models[id], 'Text');
        if (disabledReason) {
          return {
            id,
            label: engineId === 'ollama'
              ? `${baseLabel} (${preferences.ollamaModel ?? DEFAULT_OLLAMA_MODEL})`
              : baseLabel,
            output: 'Text',
            location: 'local',
            available: false,
            reason: disabledReason,
          };
        }
        if (engineId === 'ollama') {
          const resolvedTag = preferences.ollamaModel ?? DEFAULT_OLLAMA_MODEL;
          const label = `${baseLabel} (${resolvedTag})`;
          if (ollamaError || ollamaInstalled === null) {
            return {
              id,
              label,
              output: 'Text',
              location: 'local',
              available: false,
              reason: 'Ollama is not running',
              modelName: resolvedTag,
            };
          }
          if (!ollamaInstalled.includes(resolvedTag)) {
            return {
              id,
              label,
              output: 'Text',
              location: 'local',
              available: false,
              reason: `Ollama model ${resolvedTag} is not installed`,
              modelName: resolvedTag,
            };
          }
          return {
            id,
            label,
            output: 'Text',
            location: 'local',
            available: true,
            modelName: resolvedTag,
          };
        }

        const installed = await sources.hasCommand(getCommand());
        if (!installed) {
          return {
            id,
            label: baseLabel,
            output: 'Text',
            location: 'local',
            available: false,
            reason: `${baseLabel} is not installed`,
          };
        }
        return {
          id,
          label: baseLabel,
          output: 'Text',
          location: 'local',
          available: true,
        };
      }),
    );
    const models = listed.map((option) => ({ ...option, acceptsReference: takesPictures(option.id.slice('engine:'.length)) }));

    return {
      models,
      defaultId: resolveDefault(models, preferences.defaults.Text),
    };
  }

  if (output === 'Image') {
    const [providers, workflows] = await Promise.all([
      sources.listImageProviders(),
      sources.listProjectWorkflows(project),
    ]);

    const imageProviders = providers.filter(
      (provider) => provider.capabilities?.textToImage !== false && provider.id !== 'external',
    );
    const models: AiModelOption[] = [];

    for (const provider of imageProviders) {
      if (provider.id === 'comfyui') {
        const imageWorkflows = workflows.filter((wf): wf is Workflow => Boolean(wf && wf.kind === 'image'));
        for (const workflow of imageWorkflows) {
          const id = `workflow:${workflow.id}`;
          const disabledReason = accessReason(preferences.models[id], 'Image');
          const providerUnavailable =
            provider.availability.status !== 'ready'
              ? provider.availability.reason || 'ComfyUI is not reachable'
              : undefined;
          const reason = disabledReason ?? providerUnavailable;
          models.push({
            id,
            label: `${workflow.name} · ComfyUI`,
            output: 'Image',
            location: 'local',
            available: !reason,
            acceptsReference: Boolean(workflow.reference),
            ...(reason ? { reason } : {}),
          });
        }
        continue;
      }

      const providerModels = provider.models?.length
        ? provider.models
        : [{ id: provider.defaultModelId, label: provider.label }];
      const location = LOCAL_IMAGE_PROVIDERS.has(provider.id) ? 'local' : 'hosted';
      const providerUnavailable =
        provider.availability.status !== 'ready'
          ? provider.availability.reason || `${provider.label} is unavailable`
          : undefined;

      for (const model of providerModels) {
        const twin = imageProviders.some(
          (other) => other.id !== provider.id && other.models?.some((candidate) => candidate.label === model.label),
        );
        models.push({
          id: `provider:${provider.id}/${model.id}`,
          label: twin ? `${model.label} · ${provider.label}` : model.label,
          output: 'Image',
          location,
          available: !providerUnavailable,
          acceptsReference: Boolean(provider.capabilities?.imageToImage),
          ...(priceFor('image', provider.id, model.id)?.billing === 'subscription' ? { cost: 'your subscription' } : {}),
          ...(providerUnavailable ? { reason: providerUnavailable } : {}),
        });
      }
    }

    return {
      models,
      defaultId: resolveDefault(models, preferences.defaults.Image),
    };
  }

  if (output === 'Video') {
    const [providers, workflows] = await Promise.all([
      sources.listImageProviders(),
      sources.listProjectWorkflows(project),
    ]);
    const comfyProvider = providers.find((provider) => provider.id === 'comfyui');
    const comfyUnavailable =
      comfyProvider && comfyProvider.availability.status !== 'ready'
        ? comfyProvider.availability.reason || 'ComfyUI is not reachable'
        : undefined;

    const videoWorkflows = workflows.filter((wf): wf is Workflow => Boolean(wf && wf.kind === 'video'));
    const models: AiModelOption[] = videoWorkflows.map((workflow) => {
      const id = `workflow:${workflow.id}`;
      const disabledReason = accessReason(preferences.models[id], 'Video');
      const reason = disabledReason ?? comfyUnavailable;
      return {
        id,
        label: `${workflow.name} · ComfyUI`,
        output: 'Video',
        location: 'local',
        available: !reason,
        ...(reason ? { reason } : {}),
      };
    });

    return {
      models,
      defaultId: resolveDefault(models, preferences.defaults.Video),
    };
  }

  // Voice
  const voiceProviders = await sources.listVoiceProviders();
  const models: AiModelOption[] = [];
  for (const provider of voiceProviders) {
    const location = LOCAL_VOICE_PROVIDERS.has(provider.id) ? 'local' : 'hosted';
    const providerUnavailable =
      provider.availability.status !== 'ready'
        ? provider.availability.reason || `${provider.label} is unavailable`
        : undefined;
    for (const model of provider.models) {
      models.push({
        id: `voice:${provider.id}/${model.id}`,
        label: `${model.label} · ${provider.label}`,
        output: 'Voice',
        location,
        available: !providerUnavailable,
        ...(providerUnavailable ? { reason: providerUnavailable } : {}),
      });
    }
  }

  return {
    models,
    defaultId: resolveDefault(models, preferences.defaults.Voice),
  };
}
