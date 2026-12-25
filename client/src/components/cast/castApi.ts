import { assetNameUses } from '../../../../server/src/domain/assetRename';
import type { AssetReferenceUse } from '../../../../server/src/domain/assetReferences';
import type {
  AssetAngle,
  AssetCategory,
  AssetVariantGeneration,
  ProjectAsset,
} from '../../../../server/src/domain/assets';
import type { CastChange } from '../../../../server/src/domain/castChanges';
import { knownAboutWords, type NameChoice } from '../../../../server/src/domain/nameChoices';
import type { PlaceBookmark } from '../../../../server/src/domain/builtPlace';
import { ApiError, apiFetch, decisionRequired } from '../../services/api';
import { projectSaveState } from '../../services/projectSaveState';
import type { FilmProject } from '../../types';
import type { ScriptDraftState } from '../writing/ScriptEditor';

export type AssetPatch = Partial<Pick<ProjectAsset,
  'name' | 'category' | 'coreDescription' | 'negativeGuards' | 'aliases' | 'tags' | 'defaultVariantId'>> & {
    builtPlaceId?: string | null;
    updateText?: boolean;
  };

/** Everything else the asset routes accept, so voice, studio and uploads use the same queue. */
export type AssetSettings = Partial<Pick<ProjectAsset, 'voiceProfile' | 'voiceVariants' | 'defaultVoiceVariantId'>> & {
  variantPatch?: {
    id: string;
    label?: string;
    angle?: AssetAngle;
    promptDelta?: string;
    generation?: Partial<AssetVariantGeneration>;
  };
};

export interface GenerateLook {
  variantId: string;
  mode: 'generate' | 'refine';
  instruction?: string;
  /** The name of a new look. */
  label?: string;
  count?: number;
  outputTarget?: 'variant' | 'replace';
}

type Failure = { ok: false; reason: 'busy' | 'unsaved' | 'conflict' | 'refused' | 'failed'; message: string };
export type CastResult<T = void> = { ok: true; value: T } | Failure;
export interface DeleteBlock { uses: AssetReferenceUse[]; canRemoveFromShots: boolean }

export interface CastActions {
  change(changes: CastChange[]): Promise<CastResult>;
  patchAsset(assetId: string, patch: AssetPatch & AssetSettings): Promise<CastResult>;
  createAsset(input: { name: string; category: AssetCategory; bindToNodeId?: string }): Promise<CastResult<string>>;
  deleteAsset(assetId: string, removeFromShots: boolean): Promise<CastResult | { ok: false; reason: 'inUse'; block: DeleteBlock }>;
  generateLook(assetId: string, input: GenerateLook): Promise<CastResult<{ jobId: string }>>;
  /** Answers the new look's id. */
  addLook(assetId: string, input: { label: string; sourceVariantId: string }): Promise<CastResult<string>>;
  deleteLook(assetId: string, variantId: string): Promise<CastResult>;
  /** Answers the copy's id. */
  duplicateAsset(assetId: string): Promise<CastResult<string>>;
  importPicture(assetId: string, variantId: string, base64: string): Promise<CastResult>;
  /** Saves open edits, checks the script draft and returns the revision the counts belong to. */
  prepareRename(assetId: string): Promise<CastResult<{ revision: number; uses: ReturnType<typeof assetNameUses> }>>;
  rename(assetId: string, name: string, updateText: boolean, revision: number): Promise<CastResult>;
  /** Says what words in the script mean. */
  chooseName(choice: NameChoice): Promise<CastResult>;
  patchPlace(placeId: string, patch: { name?: string; versionId?: string; locked?: string[]; bookmarks?: PlaceBookmark[] }): Promise<CastResult>;
  deletePlace(placeId: string): Promise<CastResult>;
  planPlace(input: {
    assetIds: string[];
    placeId?: string;
    change?: string;
    engine?: string;
    model?: string;
  }): Promise<CastResult<{ jobId: string }>>;
  buildPlace(
    placeId: string,
    input?: { rounds?: number; engine?: string; model?: string },
  ): Promise<CastResult<{ jobId: string }>>;
  rebuildPlacePart(
    placeId: string,
    zoneId: string,
    input: { ask: string; engine?: string; model?: string },
  ): Promise<CastResult<{ jobId: string }>>;
}

export interface CastDeps {
  getProject: () => FilmProject;
  onUpdate: (project: FilmProject) => void;
  /** Saves every open editor; false when one could not be saved. */
  flush: () => Promise<boolean>;
  scriptDraftState: () => ScriptDraftState;
}

/** The server said no before changing anything; 503 is a picture provider that is not ready. */
const refused = (error: ApiError) => error.status < 500 || error.status === 503;

/** Every cast write goes through one queue: save open edits, read the latest project, send, show the answer. */
export function createCastActions(deps: CastDeps): CastActions {
  let tail: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(work: () => Promise<T>): Promise<T> => {
    const next = tail.then(work, work);
    tail = next.catch(() => {});
    return next;
  };

  const ready = async (needsScript: boolean): Promise<Failure | undefined> => {
    if (!(await deps.flush())) {
      return { ok: false, reason: 'unsaved', message: 'Finish or fix your open edits first.' };
    }
    if (needsScript && deps.scriptDraftState() !== 'saved') {
      return { ok: false, reason: 'unsaved', message: 'Finish the change in the script first.' };
    }
    return undefined;
  };

  const send = async (path: string, method: string, body?: object, rebases = false) => {
    const { id } = deps.getProject();
    const state = projectSaveState(id);
    const before = state.getSnapshot().status;
    try {
      const response = await apiFetch(`/api/projects/${encodeURIComponent(id)}${path}`, {
        method,
        errorToast: false,
        rebases,
        ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
      });
      const data = await response.json();
      if (data.project) deps.onUpdate(data.project);
      return data;
    } catch (error) {
      // Nothing was saved and the user is told here, so other editors may go on saving.
      if (error instanceof ApiError && refused(error) && before !== 'conflict' && before !== 'error') {
        if (error.status !== 409) state.clearFailure();
        else if (!decisionRequired(error) && state.getSnapshot().dirty === 0) {
          const latest = await apiFetch(`/api/projects/${encodeURIComponent(id)}`, { errorToast: false }).then((res) => res.json()).catch(() => null);
          if (latest?.nodes) {
            state.clearFailure();
            deps.onUpdate(latest);
          }
        }
      }
      throw error;
    }
  };

  const failure = (error: unknown): Failure => {
    const message = error instanceof Error ? error.message : 'The change could not be saved.';
    if (!(error instanceof ApiError)) return { ok: false, reason: 'failed', message };
    // A place can refuse for a reason of its own, such as a build that is running. An outdated revision has only one.
    if (error.status === 409) {
      const outdated = !message || /revision conflict/i.test(message);
      return { ok: false, reason: 'conflict', message: outdated ? 'The project changed elsewhere. Try again.' : message };
    }
    return { ok: false, reason: refused(error) ? 'refused' : 'failed', message };
  };

  const run = <T>(needsScript: boolean, work: (revision: number) => Promise<T>): Promise<CastResult<T>> =>
    inOrder(async () => {
      const blocked = await ready(needsScript);
      if (blocked) return blocked;
      try {
        return { ok: true, value: await work(deps.getProject().revision ?? 0) };
      } catch (error) {
        return failure(error);
      }
    });

  const asset = (assetId: string) => `/assets/${encodeURIComponent(assetId)}`;

  return {
    change: (changes) => run(false, async (revision) => void (await send('/cast', 'POST', { revision, changes }))),
    patchAsset: (assetId, patch) =>
      run(patch.name !== undefined || patch.aliases !== undefined, async (revision) =>
        void (await send(asset(assetId), 'PATCH', { revision, ...patch }))),
    createAsset: (input) =>
      // A new name can also change what the script links to.
      run(true, async (revision) => (await send('/assets', 'POST', { revision, ...input })).asset.id as string),
    deleteAsset: (assetId, removeFromShots) =>
      inOrder(async () => {
        const blocked = await ready(true);
        if (blocked) return blocked;
        try {
          await send(`${asset(assetId)}${removeFromShots ? '?removeFromShots=true' : ''}`, 'DELETE');
          return { ok: true, value: undefined };
        } catch (error) {
          const uses = decisionRequired<AssetReferenceUse>(error);
          if (!uses) return failure(error);
          const canRemoveFromShots = Boolean(((error as ApiError).body as { canRemoveFromShots?: boolean }).canRemoveFromShots);
          return { ok: false, reason: 'inUse', block: { uses, canRemoveFromShots } };
        }
      }),
    generateLook: (assetId, { instruction, label, ...input }) =>
      run(false, async (revision) => {
        const from = deps.getProject().assets?.[assetId]?.variants.find((variant) => variant.id === input.variantId);
        const data = await send(`${asset(assetId)}/generations`, 'POST', {
          revision,
          requestId: crypto.randomUUID(),
          ...input,
          ...(label ? { variantDeltas: [{ label, promptDelta: from?.promptDelta ?? '' }] } : {}),
          ...(instruction ? { [input.mode === 'refine' ? 'refinementInstruction' : 'additionalPrompt']: instruction } : {}),
        });
        return { jobId: (data.job?.id ?? data.jobId) as string };
      }),
    addLook: (assetId, input) =>
      run(false, async (revision) => (await send(`${asset(assetId)}/variants`, 'POST', { revision, ...input })).variant.id as string),
    deleteLook: (assetId, variantId) =>
      run(false, async () => void (await send(`${asset(assetId)}/variants/${encodeURIComponent(variantId)}`, 'DELETE'))),
    duplicateAsset: (assetId) =>
      run(false, async (revision) => (await send(`${asset(assetId)}/duplicate`, 'POST', { revision })).asset.id as string),
    importPicture: (assetId, variantId, base64) =>
      run(false, async () =>
        void (await send(`${asset(assetId)}/variants/${encodeURIComponent(variantId)}/import`, 'POST', { base64 }))),
    prepareRename: (assetId) =>
      run(true, async (revision) => ({ revision, uses: assetNameUses(deps.getProject(), assetId) })),
    rename: (assetId, name, updateText, revision) =>
      run(true, async () => void (await send(asset(assetId), 'PATCH', { revision, name, updateText }))),
    chooseName: (choice) =>
      run(true, async (revision) => {
        const known = knownAboutWords(deps.getProject(), choice);
        try {
          await send('/asset-names', 'POST', { revision, choice }, true);
        } catch (error) {
          // The failed try has loaded the newer project. The answer stands there unless someone else gave one too.
          const latest = deps.getProject().revision ?? 0;
          if (!(error instanceof ApiError) || error.status !== 409 || latest === revision
            || knownAboutWords(deps.getProject(), choice) !== known) throw error;
          await send('/asset-names', 'POST', { revision: latest, choice }, true);
        }
      }),
    patchPlace: (placeId, patch) =>
      run(false, async (revision) =>
        void (await send(`/built-places/${encodeURIComponent(placeId)}`, 'PATCH', { revision, ...patch }))),
    deletePlace: (placeId) =>
      inOrder(async () => {
        const blocked = await ready(false);
        if (blocked) return blocked;
        try {
          await send(`/built-places/${encodeURIComponent(placeId)}`, 'DELETE');
          return { ok: true, value: undefined };
        } catch (error) {
          if (decisionRequired(error)) {
            return { ok: false, reason: 'refused', message: error instanceof Error ? error.message : 'This 3D place is still in use.' };
          }
          return failure(error);
        }
      }),
    planPlace: (input) =>
      run(false, async () => {
        const data = await send('/built-places/plan', 'POST', input);
        return { jobId: (data.job?.id ?? data.jobId) as string };
      }),
    buildPlace: (placeId, input = {}) =>
      run(false, async () => {
        const data = await send(`/built-places/${encodeURIComponent(placeId)}/build`, 'POST', input);
        return { jobId: (data.job?.id ?? data.jobId) as string };
      }),
    rebuildPlacePart: (placeId, zoneId, input) =>
      run(false, async () => {
        const data = await send(
          `/built-places/${encodeURIComponent(placeId)}/parts/${encodeURIComponent(zoneId)}/rebuild`,
          'POST',
          input,
        );
        return { jobId: (data.job?.id ?? data.jobId) as string };
      }),
  };
}
