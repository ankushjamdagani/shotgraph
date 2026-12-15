import { useEffect, useState } from 'react';
import type { ImageProviderDescriptor } from '../../../../../server/src/services/imageProviders';
import type { StoryboardFrameStyle, StoryboardPanel } from '../../../../../server/src/domain/storyboard';
import type { ModelEngine } from '../../../types';
import { apiJson } from '../../../services/api';
import { nodeLanguageEngines } from '../graph/GraphNodeControls';

type TextEngine = (typeof nodeLanguageEngines)[number][0];
type TextAccess = { enabled: boolean; allowed: string[] };
interface TextPreferences {
  models: Record<string, TextAccess>;
  defaults: { Text?: string };
  ollamaModel?: string;
}

const textLabel = (id: string) => nodeLanguageEngines.find(([engine]) => engine === id)?.[1] ?? id;

export function useStoryboardTextModels(nodeEngine?: ModelEngine, nodeModel?: string) {
  const [preferences, setPreferences] = useState<TextPreferences>();
  const [installed, setInstalled] = useState<string[]>([]);
  const [choices, setChoices] = useState<Partial<Record<'breakdown' | 'refine', { id: string; model?: string }>>>({});
  useEffect(() => {
    const controller = new AbortController();
    void apiJson<TextPreferences>('/api/ai/providers/preferences', { signal: controller.signal, errorToast: false })
      .then(setPreferences).catch(() => {});
    void apiJson<{ installed: string[] }>('/api/ai/providers/ollama', { signal: controller.signal, errorToast: false })
      .then(({ installed }) => setInstalled(installed ?? [])).catch(() => {});
    return () => controller.abort();
  }, []);

  const options = nodeLanguageEngines.map(([id, label]) => {
    const access = preferences?.models[`engine:${id}`];
    return { id, label, disabled: !!access && (!access.enabled || !access.allowed.includes('Text')) };
  });
  const enabled = options.filter(({ disabled }) => !disabled);
  const inherited = enabled.find(({ id }) => id === nodeEngine)
    ?? enabled.find(({ id }) => `engine:${id}` === preferences?.defaults.Text)
    ?? enabled[0];
  const allOptions = inherited ? [{ id: 'inherited', label: `Default · ${inherited.label}` }, ...options] : options;
  return (action: 'breakdown' | 'refine') => {
    const choice = choices[action];
    const value = choice?.id ?? (inherited ? 'inherited' : '');
    const engine = (value === 'inherited' ? inherited?.id : value || undefined) as TextEngine | undefined;
    const configuredModel = engine === nodeEngine && nodeModel?.trim() ? nodeModel.trim() : undefined;
    const model = value === 'inherited'
      ? configuredModel
      : choice?.model?.trim() || configuredModel;
    return {
      value,
      options: allOptions,
      label: model || (engine ? textLabel(engine) : 'No models available'),
      engine,
      model,
      modelInput: choice?.model ?? '',
      configuredModel: configuredModel ?? (engine === 'ollama' ? preferences?.ollamaModel : undefined),
      installed,
      available: !!engine && enabled.some(({ id }) => id === engine),
      onChange: (id: string) => setChoices((current) => ({ ...current, [action]: { id } })),
      onModelChange: (model: string) => setChoices((current) => ({ ...current, [action]: { id: engine ?? value, model } })),
    };
  };
}

interface FrameModelOption {
  id: string;
  label: string;
  providerId: string;
  workflowId?: string;
  modelId?: string;
  disabled: boolean;
}

export type StoryboardTextModel = ReturnType<ReturnType<typeof useStoryboardTextModels>>;

export function useStoryboardFrameModels(projectId: string) {
  const [providers, setProviders] = useState<ImageProviderDescriptor[]>([]);
  const [workflows, setWorkflows] = useState<{ id: string; name: string; kind: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [catalogDefault, setCatalogDefault] = useState<{ defaultProviderId?: string; defaultModelId?: string }>({});
  const [defaultWorkflowId, setDefaultWorkflowId] = useState<string>();
  const [choices, setChoices] = useState<Record<string, { model?: string; style?: StoryboardFrameStyle }>>({});
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal, errorToast: false };
    void Promise.allSettled([
      apiJson<{ providers: ImageProviderDescriptor[]; defaultProviderId?: string; defaultModelId?: string }>('/api/assets/providers', options),
      apiJson<{ workflows: typeof workflows; defaultWorkflowIds?: { image?: string } }>(`/api/projects/${projectId}/comfy/workflows`, options),
    ]).then(([catalog, projectWorkflows]) => {
      if (controller.signal.aborted) return;
      setProviders(catalog.status === 'fulfilled' ? catalog.value.providers ?? [] : []);
      setCatalogDefault(catalog.status === 'fulfilled' ? catalog.value : {});
      setWorkflows(projectWorkflows.status === 'fulfilled' ? (projectWorkflows.value.workflows ?? []).filter(({ kind }) => kind === 'image') : []);
      setDefaultWorkflowId(projectWorkflows.status === 'fulfilled' ? projectWorkflows.value.defaultWorkflowIds?.image : undefined);
      setLoading(false);
    });
    return () => controller.abort();
  }, [projectId]);

  const options = providers.filter(({ capabilities }) => capabilities?.textToImage !== false)
    .filter(({ id }) => id !== 'external')
    .flatMap<FrameModelOption>((provider) => {
      const disabled = provider.availability.status !== 'ready';
      if (provider.id === 'comfyui') {
        return workflows.map(({ id, name }) => ({
          id: `comfyui:${id}`, label: `${name} · ComfyUI`, providerId: provider.id, workflowId: id, modelId: undefined, disabled,
        }));
      }
      const models = provider.models?.length ? provider.models : [{ id: provider.defaultModelId, label: provider.label }];
      // Two CLI agents both call their model "Default CLI Image Agent": name the provider so the menu tells them apart.
      const twin = (label: string) => providers.some(other => other.id !== provider.id && other.models?.some(model => model.label === label));
      return models.map(({ id, label }) => ({
        id: `${provider.id}:${id}`, label: twin(label) ? `${label} · ${provider.label}` : label,
        providerId: provider.id, modelId: id, disabled,
      }));
    });
  const ready = options.filter(({ disabled }) => !disabled);
  const preferred = ready.find(({ workflowId }) => !!workflowId && workflowId === defaultWorkflowId)
    ?? ready.find(({ providerId }) => ['bonsai', 'klein'].includes(providerId))
    ?? ready.find(({ providerId }) => providerId === 'antigravity-cli')
    ?? ready.find(({ providerId }) => providerId === 'comfyui')
    ?? ready.find(({ providerId, modelId }) => providerId === catalogDefault.defaultProviderId
      && modelId === (providers.find(({ id }) => id === providerId)?.defaultModelId ?? catalogDefault.defaultModelId))
    ?? ready.find(({ providerId, modelId }) => modelId === providers.find(({ id }) => id === providerId)?.defaultModelId)
    ?? ready[0];

  return (panel: Pick<StoryboardPanel, 'id' | 'frame'>) => {
    const choice = choices[panel.id];
    const frame = panel.frame;
    const previousModel = frame?.source === 'generated' ? ready.find((option) =>
      option.providerId === frame.providerId &&
      (frame.workflowId ? option.workflowId === frame.workflowId : option.modelId === frame.modelId),
    ) : undefined;
    const option = options.find(({ id }) => id === choice?.model) ?? previousModel ?? preferred;
    const update = (patch: { model?: string; style?: StoryboardFrameStyle }) =>
      setChoices((current) => ({ ...current, [panel.id]: { ...current[panel.id], ...patch } }));
    return {
      option,
      loading,
      options,
      style: choice?.style ?? panel.frame?.style ?? 'storyboard_sketch',
      onChange: (model: string) => update({ model }),
      onStyleChange: (style: StoryboardFrameStyle) => update({ style }),
    };
  };
}
