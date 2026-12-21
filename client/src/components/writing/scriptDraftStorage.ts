import type { ScreenplayScene } from '../../../../server/src/domain/screenplay';

export const INITIAL_SCRIPT_DRAFT_KEY = '__initial__';
const STORAGE_PREFIX = 'studio.write.scriptDraft.v1';

export interface StoredScriptDraft {
  projectId: string;
  scriptId: string | null;
  scenes: ScreenplayScene[];
  baseSavedSignature: string;
  baseRevision?: number;
  updatedAt: string;
}

export type DraftRecoveryStatus = 'none' | 'recovered' | 'stale_conflict';

export interface DraftRecoveryResolution {
  status: DraftRecoveryStatus;
  draft: StoredScriptDraft | null;
}

function getDefaultStorage(): Storage | undefined {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  return undefined;
}

export function scriptDraftStorageKey(projectId: string, scriptId?: string): string {
  return `${STORAGE_PREFIX}:${projectId}:${scriptId || INITIAL_SCRIPT_DRAFT_KEY}`;
}

export function loadScriptDraft(
  projectId: string,
  scriptId?: string,
  storage: Storage | undefined = getDefaultStorage(),
): StoredScriptDraft | null {
  if (!storage || !projectId) return null;
  try {
    const raw = storage.getItem(scriptDraftStorageKey(projectId, scriptId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredScriptDraft> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.projectId !== projectId ||
      !Array.isArray(parsed.scenes) ||
      typeof parsed.baseSavedSignature !== 'string'
    ) {
      return null;
    }
    return {
      projectId: parsed.projectId,
      scriptId: typeof parsed.scriptId === 'string' ? parsed.scriptId : null,
      scenes: parsed.scenes,
      baseSavedSignature: parsed.baseSavedSignature,
      ...(typeof parsed.baseRevision === 'number' ? { baseRevision: parsed.baseRevision } : {}),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveScriptDraft(
  draft: StoredScriptDraft,
  storage: Storage | undefined = getDefaultStorage(),
): boolean {
  if (!storage || !draft.projectId) return false;
  try {
    storage.setItem(
      scriptDraftStorageKey(draft.projectId, draft.scriptId ?? undefined),
      JSON.stringify(draft),
    );
    return true;
  } catch {
    return false;
  }
}

export function clearScriptDraft(
  projectId: string,
  scriptId?: string,
  storage: Storage | undefined = getDefaultStorage(),
): void {
  if (!storage || !projectId) return;
  try {
    storage.removeItem(scriptDraftStorageKey(projectId, scriptId));
  } catch {
    // Ignore storage removal errors.
  }
}

export function resolveScriptDraftRecovery(
  projectId: string,
  scriptId: string | undefined,
  currentSavedSignature: string,
  storage: Storage | undefined = getDefaultStorage(),
): DraftRecoveryResolution {
  const draft = loadScriptDraft(projectId, scriptId, storage);
  if (!draft) {
    return { status: 'none', draft: null };
  }
  if (JSON.stringify(draft.scenes) === currentSavedSignature) {
    clearScriptDraft(projectId, scriptId, storage);
    return { status: 'none', draft: null };
  }
  if (draft.baseSavedSignature !== currentSavedSignature) {
    return { status: 'stale_conflict', draft };
  }
  return { status: 'recovered', draft };
}
