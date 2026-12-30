import { SETS_MISSING } from '../../../server/src/domain/cameraReasons';
import { textModelEngine, type AiActionState } from '../components/ai/useAiAction';
import { ApiError, apiJson, decisionRequired } from './api';
import { listWords } from './cameraMoves';
import { rebasedWrite } from './rebasedWrite';

export interface MissingSet { locationId: string; name: string }

type Ask = (sets: MissingSet[]) => Promise<boolean>;
let ask: Ask | undefined;
/** The dialog that asks, mounted once for the whole app. */
export function onMissingSets(next: Ask): () => void {
  ask = next;
  return () => { if (ask === next) ask = undefined; };
}

/**
 * Asks for cameras. `agreed` are the locations whose 3D set the button said it makes; for any other the user is asked
 * first, since a set can take long. Gives undefined when they would rather not.
 */
export async function withMissingSets<T>(agreed: readonly string[], send: (locationIds: readonly string[]) => Promise<T>): Promise<T | undefined> {
  try {
    return await send(agreed);
  } catch (error) {
    const sets = decisionRequired<MissingSet>(error);
    if (!sets || !ask || (error as ApiError & { body: { code?: string } }).body.code !== SETS_MISSING) throw error;
    if (!(await ask(sets))) return undefined;
    return send([...agreed, ...sets.map(({ locationId }) => locationId)]);
  }
}

/** The part of a request for cameras that says which sets to make, and with what. */
export function makeSets(action: AiActionState, locationIds: readonly string[]) {
  if (!locationIds.length) return {};
  const engine = textModelEngine(action.model?.id);
  if (!action.ready || !engine) throw new Error(action.unavailableReason || 'Choose a model for making 3D sets first.');
  return { makeSets: { locationIds, engine, ...(action.model?.modelName ? { model: action.model.modelName } : {}) } };
}

/** Sets up cameras for these shots, after making the 3D sets of `agreed` and of those the user agrees to when asked. */
export function startCameras(projectId: string, sceneId: string, planIds: readonly string[], sets: AiActionState, agreed: readonly string[] = []) {
  return withMissingSets(agreed, (locationIds) => rebasedWrite(projectId, (revision, rebases) => apiJson<{ job: { id: string } }>(
    `/api/projects/${projectId}/nodes/${sceneId}/previs-batch`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, errorToast: false, rebases,
      body: JSON.stringify({ revision, planIds, ...makeSets(sets, locationIds) }),
    })));
}

export function missingSetWords(sets: readonly MissingSet[]): { title: string; text: string; button: string } {
  const one = sets.length === 1, names = listWords(sets.map(({ name }) => name));
  return {
    title: `Make the 3D ${one ? 'set' : 'sets'} of ${names} first?`,
    text: `Cameras are placed in the 3D set of a location. ${one ? 'It is' : 'Each is'} made once and used by every shot there. This can take a while, and you can keep working.`,
    button: one ? 'Make the 3D set' : 'Make the 3D sets',
  };
}
