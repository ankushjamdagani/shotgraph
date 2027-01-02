import type { ShotPlan } from '../../../../../../server/src/domain/storyboard';
import type { Way } from '../../../../../../server/src/skills/storyboard/otherWays';

export function wayPatch(plan: ShotPlan, way: Way): Partial<ShotPlan> {
  const { action, notes, shotType, seenFrom, movement, duration } = way;
  return { action, notes, shotType, seenFrom, movement, duration,
    ...(shotType !== plan.shotType || seenFrom !== plan.seenFrom ? { lens: undefined } : {}) };
}

function signature(plan: ShotPlan) {
  return JSON.stringify([plan.action, plan.notes, plan.subjectAssetIds, plan.locationId, plan.shotType,
    plan.seenFrom, plan.movement, plan.duration, plan.beatIds]);
}

interface State {
  direction: string;
  ways: Way[];
  previous: string[];
  matches: string[];
  unseen?: boolean;
  error?: string;
  running?: { controller: AbortController; start: number };
}

export function changedSince(state: State, plan: ShotPlan) {
  return state.matches.length > 0 && !state.matches.includes(signature(plan));
}

function createStore() {
  let state: State = { direction: '', ways: [], previous: [], matches: [] };
  const listeners = new Set<() => void>();
  function update(change: Partial<State>) {
    state = { ...state, ...change };
    listeners.forEach(listener => listener());
  }
  function cancel() {
    state.running?.controller.abort();
    update({ running: undefined });
  }
  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    direct: (direction: string) => update({ direction }),
    seen: () => update({ unseen: false }),
    cancel,
    async ask(plan: ShotPlan, request: (signal: AbortSignal) => Promise<Way[]>) {
      state.running?.controller.abort();
      const controller = new AbortController();
      update({ running: { controller, start: Date.now() }, error: undefined });
      try {
        const ways = await request(controller.signal);
        if (controller.signal.aborted) return;
        update({
          ways, running: undefined, unseen: true,
          previous: [...state.previous, ...ways.map(way => way.title)].slice(-12),
          matches: [signature(plan), ...ways.map(way => signature({ ...plan, ...wayPatch(plan, way) }))],
        });
      } catch (error) {
        if (!controller.signal.aborted) update({ running: undefined,
          error: error instanceof Error ? error.message : 'The model could not suggest other ways.' });
      }
    },
  };
}

// A copied scene can reuse plan ids. Keep pending requests with their owning scene.
const stores = new Map<string, ReturnType<typeof createStore>>();
export function waysStore(project: string, scene: string, shot: string) {
  const key = JSON.stringify([project, scene, shot]);
  if (!stores.has(key)) stores.set(key, createStore());
  return stores.get(key)!;
}
