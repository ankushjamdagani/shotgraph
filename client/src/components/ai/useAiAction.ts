import { useEffect, useRef, useState } from 'react';
import { AI_ACTIONS, type AiActionId, type AiOutputMedia } from '../../../../server/src/domain/aiActions';
import type { AiModelCatalog, AiModelOption } from '../../../../server/src/services/aiModelCatalog';
import { apiJson, projectRevision } from '../../services/api';
import type { FilmProject, ModelEngine } from '../../types';

export type { AiActionId, AiModelOption, AiOutputMedia };

export interface UseAiActionOptions {
  requireReference?: boolean;
}

export interface AiActionState {
  action: AiActionId;
  output: AiOutputMedia;
  model?: AiModelOption;
  options: AiModelOption[];
  defaultId?: string;
  loading: boolean;
  ready: boolean;
  choosing: boolean;
  isOverridden: boolean;
  unavailableReason?: string;
  choose: (modelId: string | null) => Promise<void>;
}

const catalogCache = new Map<string, AiModelCatalog>();
const inflightRequests = new Map<string, Promise<AiModelCatalog | undefined>>();
const catalogListeners = new Map<string, Set<() => void>>();

/** Keys whose last catalog request failed; cleared by the next success. */
const catalogErrors = new Set<string>();

/** Pending `choose` mutations keyed by `${projectId}:${action}`. */
const pendingChoices = new Set<string>();
const pendingListeners = new Map<string, Set<() => void>>();

function notifyListeners(map: Map<string, Set<() => void>>, key: string) {
  const listeners = map.get(key);
  if (!listeners) return;
  for (const listener of listeners) listener();
}

async function fetchCatalog(projectId: string, output: AiOutputMedia, force = false): Promise<AiModelCatalog | undefined> {
  const key = `${projectId}:${output}`;
  if (!force && catalogCache.has(key)) return catalogCache.get(key);
  const existing = inflightRequests.get(key);
  if (existing) return existing;

  const request = apiJson<AiModelCatalog>(
    `/api/projects/${encodeURIComponent(projectId)}/ai/models?output=${encodeURIComponent(output)}`,
    { errorToast: false },
  )
    .then((data) => {
      const catalog: AiModelCatalog = {
        models: data.models ?? [],
        defaultId: data.defaultId,
      };
      catalogCache.set(key, catalog);
      catalogErrors.delete(key);
      notifyListeners(catalogListeners, key);
      return catalog;
    })
    .catch(() => {
      if (!catalogCache.has(key)) {
        catalogErrors.add(key);
        notifyListeners(catalogListeners, key);
      }
      return catalogCache.get(key);
    })
    .finally(() => {
      inflightRequests.delete(key);
    });

  inflightRequests.set(key, request);
  return request;
}

export function clearAiCatalogCache() {
  catalogCache.clear();
  catalogErrors.clear();
  inflightRequests.clear();
  pendingChoices.clear();
}

export function textModelEngine(modelId?: string): ModelEngine | undefined {
  if (!modelId?.startsWith('engine:')) return undefined;
  return modelId.slice('engine:'.length) as ModelEngine;
}

export function parseImageModelId(modelId?: string): { providerId: string; modelId?: string; workflowId?: string } | undefined {
  if (!modelId) return undefined;
  if (modelId.startsWith('workflow:')) {
    return { providerId: 'comfyui', workflowId: modelId.slice('workflow:'.length) };
  }
  if (modelId.startsWith('provider:')) {
    const rest = modelId.slice('provider:'.length);
    const slash = rest.indexOf('/');
    if (slash <= 0) return undefined;
    return { providerId: rest.slice(0, slash), modelId: rest.slice(slash + 1) };
  }
  return undefined;
}

export function parseVideoWorkflowId(modelId?: string): string | undefined {
  if (!modelId?.startsWith('workflow:')) return undefined;
  return modelId.slice('workflow:'.length);
}

export function parseVoiceModelId(modelId?: string): { providerId: string; modelId: string } | undefined {
  if (!modelId?.startsWith('voice:')) return undefined;
  const rest = modelId.slice('voice:'.length);
  const slash = rest.indexOf('/');
  if (slash <= 0) return undefined;
  return { providerId: rest.slice(0, slash), modelId: rest.slice(slash + 1) };
}

export function resolveAiActionState(params: {
  catalog?: AiModelCatalog;
  failed: boolean;
  choosing: boolean;
  rememberedId?: string;
  requireReference?: boolean;
}) {
  const { catalog, failed, choosing, rememberedId, requireReference } = params;
  const loading = !catalog && !failed;
  const options: AiModelOption[] = (catalog?.models ?? []).map((item) => {
    if (requireReference && item.acceptsReference === false) {
      return {
        ...item,
        available: false,
        reason: item.available ? "Can't take a reference image" : item.reason,
      };
    }
    return item;
  });

  const effectiveId = rememberedId ?? catalog?.defaultId;
  const model = effectiveId ? options.find((item) => item.id === effectiveId) : undefined;
  const isOverridden = Boolean(rememberedId && rememberedId !== catalog?.defaultId);

  let unavailableReason: string | undefined;
  if (loading) {
    unavailableReason = 'Loading models…';
  } else if (failed) {
    unavailableReason = "Couldn't load models — refocus the window to retry";
  } else if (catalog) {
    if (!effectiveId) {
      unavailableReason = 'No model selected — choose a model';
    } else if (!model) {
      unavailableReason = 'Saved model is unavailable — choose a model';
    } else if (!model.available) {
      unavailableReason = `${model.reason || `${model.label} is unavailable`} — choose a model`;
    }
  }

  const ready = Boolean(!loading && !failed && !choosing && catalog && model && model.available);

  return {
    model,
    options,
    defaultId: catalog?.defaultId,
    loading,
    ready,
    choosing,
    isOverridden,
    unavailableReason,
  };
}

export function useAiAction(
  project: Pick<FilmProject, 'id' | 'revision' | 'aiActionModels'>,
  action: AiActionId,
  onUpdateProject?: (updated: FilmProject) => void,
  hookOptions?: UseAiActionOptions,
): AiActionState {
  const output = AI_ACTIONS[action];
  const catalogKey = `${project.id}:${output}`;
  const choiceKey = `${project.id}:${action}`;
  const [, setVersion] = useState(0);
  const projectIdRef = useRef(project.id);
  projectIdRef.current = project.id;
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const listener = () => setVersion((v) => v + 1);

    let cSet = catalogListeners.get(catalogKey);
    if (!cSet) {
      cSet = new Set();
      catalogListeners.set(catalogKey, cSet);
    }
    cSet.add(listener);

    let pSet = pendingListeners.get(choiceKey);
    if (!pSet) {
      pSet = new Set();
      pendingListeners.set(choiceKey, pSet);
    }
    pSet.add(listener);

    if (!catalogCache.has(catalogKey)) {
      void fetchCatalog(project.id, output);
    }

    const onFocus = () => {
      void fetchCatalog(project.id, output, true);
    };
    window.addEventListener('focus', onFocus);

    return () => {
      mountedRef.current = false;
      window.removeEventListener('focus', onFocus);
      cSet?.delete(listener);
      if (cSet?.size === 0) catalogListeners.delete(catalogKey);
      pSet?.delete(listener);
      if (pSet?.size === 0) pendingListeners.delete(choiceKey);
    };
  }, [catalogKey, choiceKey, output, project.id]);

  const catalog = catalogCache.get(catalogKey);
  const failed = !catalog && catalogErrors.has(catalogKey);
  const choosing = pendingChoices.has(choiceKey);

  const resolved = resolveAiActionState({
    catalog,
    failed,
    choosing,
    rememberedId: project.aiActionModels?.[action],
    requireReference: hookOptions?.requireReference,
  });

  const choose = async (modelId: string | null) => {
    const targetProjectId = project.id;
    const targetChoiceKey = `${targetProjectId}:${action}`;
    pendingChoices.add(targetChoiceKey);
    notifyListeners(pendingListeners, targetChoiceKey);
    try {
      const result = await apiJson<{ project: FilmProject }>(
        `/api/projects/${encodeURIComponent(targetProjectId)}/ai/action-models`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            revision: projectRevision(targetProjectId) || project.revision || 0,
            action,
            modelId,
          }),
        },
      );
      if (result.project && mountedRef.current && projectIdRef.current === targetProjectId) {
        onUpdateProject?.(result.project);
      }
    } finally {
      pendingChoices.delete(targetChoiceKey);
      notifyListeners(pendingListeners, targetChoiceKey);
    }
  };

  return {
    action,
    output,
    ...resolved,
    choose,
  };
}
